import { Platform } from 'obsidian';
import { ownerDocumentOf, ownerWindowOf } from '../../utils/element-context';

/**
 * Keyboard insets below this are browser chrome wobble (or a floating
 * toolbar), not a soft keyboard worth reserving space for.
 */
const MIN_KEYBOARD_HEIGHT = 100;

/** The keyboard animates after focus; re-measure as it settles. */
const SETTLE_DELAYS_MS = [150, 400, 800];

/** Never squeeze the list below roughly one row while reserving space. */
const MIN_LIST_HEIGHT = 44;

/** Ignore sub-pixel jitter when deciding the keyboard height changed. */
const KEYBOARD_CHANGE_PX = 8;

/** CSS property TaskListView publishes for the stylesheet to consume. */
export const KEYBOARD_INSET_PROPERTY = '--todoseq-keyboard-inset';

/**
 * The inline --keyboard-height Obsidian writes while the soft keyboard is
 * open. It lives on the document root (sometimes the body) of the document
 * that hosts the app shell.
 */
function inlineKeyboardHeight(doc: Document): number {
  let height = 0;
  for (const root of [doc.documentElement, doc.body]) {
    if (!root) continue;
    const value = Number.parseFloat(
      root.style.getPropertyValue('--keyboard-height'),
    );
    if (Number.isFinite(value)) height = Math.max(height, value);
  }
  return height;
}

/**
 * Every document the hosting window can reach: its own, then the parent /
 * top / opener chain. Obsidian 1.16 puts the phone sidebar in its own
 * document, so the keyboard height may be published outside the document
 * that owns the view.
 */
function candidateDocuments(win: Window, ownDoc: Document): Document[] {
  const docs: Document[] = [ownDoc];
  const add = (candidate: Window | null | undefined): void => {
    if (!candidate) return;
    try {
      const doc = candidate.document;
      if (doc && !docs.includes(doc)) docs.push(doc);
    } catch {
      // Cross-origin window: its styles are not readable.
    }
  };

  add(win);
  add(win.parent);
  add(win.top);
  try {
    add(win.opener as Window | null);
  } catch {
    // A window whose opener is not accessible is simply skipped.
  }
  return docs;
}

/**
 * The window whose viewport represents the physical screen (or the highest
 * window we can reach), plus the offset of `win`'s viewport inside it.
 *
 * The phone sidebar can be an iframe that does not start at the top of the
 * screen, and its own `innerHeight` says nothing about where its bottom sits
 * relative to the keyboard. Walking `frameElement` rectangles puts the panel
 * and the keyboard in one coordinate space.
 */
function screenGeometry(win: Window): { top: Window; offsetTop: number } {
  let offsetTop = 0;
  let current = win;
  try {
    while (current.parent && current.parent !== current) {
      const frame = current.frameElement as HTMLElement | null;
      if (!frame) break;
      offsetTop += frame.getBoundingClientRect().top;
      current = current.parent;
    }
  } catch {
    // Cross-origin frame: stop at the last window we can measure.
  }
  return { top: current, offsetTop };
}

/**
 * Height of the soft keyboard as reported to a view hosted in `doc`/`win`.
 *
 * Android's webview does not move `innerHeight` or `visualViewport` when the
 * keyboard opens; Obsidian publishes `--keyboard-height` instead. The
 * viewport fallbacks still cover platforms that do report the keyboard.
 */
export function readKeyboardHeight(
  doc: Document,
  win: Window,
  hostEl?: HTMLElement,
): number {
  let height = 0;

  for (const candidate of candidateDocuments(win, doc)) {
    height = Math.max(height, inlineKeyboardHeight(candidate));
  }

  if (hostEl) {
    try {
      const computed = Number.parseFloat(
        win.getComputedStyle(hostEl).getPropertyValue('--keyboard-height'),
      );
      if (Number.isFinite(computed)) height = Math.max(height, computed);
    } catch {
      // Detached or cross-realm element: the document roots above still apply.
    }
  }

  const viewport = win.visualViewport;
  if (viewport) {
    height = Math.max(
      height,
      win.innerHeight - viewport.height - viewport.offsetTop,
    );
  }

  return Math.max(0, height);
}

/**
 * How many pixels of a panel ending at `panelBottom` are hidden under the
 * keyboard. Zero when the keyboard is closed or the panel already ends above
 * it, and never more than the keyboard itself.
 *
 * `baselineHeight` is the window height before the keyboard opened. When the
 * window itself already shrank (Obsidian resizes some containers), the
 * current height is the real bottom and the keyboard must not be subtracted
 * a second time.
 */
export function keyboardOverlap(
  panelBottom: number,
  viewportHeight: number,
  keyboardHeight: number,
  baselineHeight: number = viewportHeight,
): number {
  if (keyboardHeight < MIN_KEYBOARD_HEIGHT) return 0;
  const visibleBottom = Math.min(
    viewportHeight,
    Math.max(0, baselineHeight - keyboardHeight),
  );
  return Math.max(
    0,
    Math.min(keyboardHeight, Math.round(panelBottom - visibleBottom)),
  );
}

/**
 * Reserves the part of the Task List panel covered by the mobile soft
 * keyboard.
 *
 * Measured rather than assumed: when Obsidian already shortens the hosting
 * container (a main-area leaf, or a drawer that accounts for the keyboard)
 * the overlap is zero and nothing is reserved. When it does not (the phone
 * sidebar), the list gets exactly the missing space back so its last rows can
 * scroll above the keyboard.
 */
export class TaskListKeyboardInset {
  private readonly cleanups: Array<() => void> = [];
  private observer: MutationObserver | null = null;
  private win: Window | null = null;
  private frame: number | null = null;
  private settleTimers: number[] = [];
  /** Window height before the keyboard opened, to avoid double-subtracting. */
  private baselineHeight = 0;
  private baselineWidth = 0;
  /** Last measured keyboard height, to notice opens that fire no focus event. */
  private lastKeyboardHeight = 0;

  constructor(private readonly panelEl: HTMLElement) {}

  attach(): void {
    if (!Platform.isMobile || this.win) return;

    const doc = ownerDocumentOf(this.panelEl);
    const win = ownerWindowOf(this.panelEl);
    this.win = win;
    const { top } = screenGeometry(win);
    this.baselineWidth = top.innerWidth;
    this.baselineHeight = top.innerHeight;

    const schedule = () => this.scheduleMeasure();

    const roots = new Set<Element>();
    const docs = candidateDocuments(win, doc);
    for (const candidate of docs) {
      if (candidate.documentElement) roots.add(candidate.documentElement);
      if (candidate.body) roots.add(candidate.body);
    }
    this.observer = new MutationObserver(schedule);
    for (const root of roots) {
      this.observer.observe(root, {
        attributes: true,
        attributeFilter: ['style'],
      });
    }

    const viewport = win.visualViewport;
    if (viewport) {
      viewport.addEventListener('resize', schedule);
      viewport.addEventListener('scroll', schedule);
      this.cleanups.push(() => {
        viewport.removeEventListener('resize', schedule);
        viewport.removeEventListener('scroll', schedule);
      });
    }

    win.addEventListener('resize', schedule);
    this.cleanups.push(() => win.removeEventListener('resize', schedule));

    // The drawer slides and the keyboard resizes over several frames. A
    // ResizeObserver catches the layout result even when no viewport or
    // --keyboard-height event fires (the phone sidebar on Android).
    if (typeof ResizeObserver === 'function') {
      const resizeObserver = new ResizeObserver(schedule);
      resizeObserver.observe(this.panelEl);
      this.cleanups.push(() => resizeObserver.disconnect());
    }

    doc.addEventListener('transitionend', schedule, true);
    this.cleanups.push(() =>
      doc.removeEventListener('transitionend', schedule, true),
    );

    const onFocusChange = () => {
      schedule();
      this.scheduleSettleBurst();
    };
    for (const candidate of docs) {
      candidate.addEventListener('focusin', onFocusChange, true);
      candidate.addEventListener('focusout', onFocusChange, true);
    }
    this.cleanups.push(() => {
      for (const candidate of docs) {
        candidate.removeEventListener('focusin', onFocusChange, true);
        candidate.removeEventListener('focusout', onFocusChange, true);
      }
    });

    this.measure();
  }

  private scheduleMeasure(): void {
    const win = this.win;
    if (!win || this.frame !== null) return;
    const run = () => {
      this.frame = null;
      this.measure();
    };
    this.frame =
      typeof win.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame(run)
        : win.setTimeout(run, 0);
  }

  /**
   * Re-measure a few times while the keyboard/drawer animation plays out.
   * Restarted on every observed keyboard-height change so a reopen (which
   * fires no focus event, the input is already focused) is chased too.
   */
  private scheduleSettleBurst(): void {
    const win = this.win;
    if (!win) return;
    for (const timer of this.settleTimers) win.clearTimeout(timer);
    this.settleTimers = SETTLE_DELAYS_MS.map((delay) =>
      win.setTimeout(() => this.scheduleMeasure(), delay),
    );
  }

  private measure(): void {
    const win = this.win;
    if (!win || !this.panelEl.isConnected) return;

    const doc = ownerDocumentOf(this.panelEl);
    const { top, offsetTop } = screenGeometry(win);
    const keyboardHeight = Math.max(
      readKeyboardHeight(doc, win, this.panelEl),
      readKeyboardHeight(top.document, top),
    );

    // A reopen fires no focus event (the input stayed focused), so chase any
    // change in the reported keyboard height, including emoji-panel resizes.
    if (
      Math.abs(keyboardHeight - this.lastKeyboardHeight) >= KEYBOARD_CHANGE_PX
    ) {
      this.lastKeyboardHeight = keyboardHeight;
      this.scheduleSettleBurst();
    }

    // Track the keyboard-closed height of the window that owns the screen.
    // While the keyboard is open the baseline only grows (never adopts a
    // shrunken height as the new normal); once it closes, follow the window
    // again so a real resize is not stale.
    if (keyboardHeight < MIN_KEYBOARD_HEIGHT) {
      this.baselineWidth = top.innerWidth;
      this.baselineHeight = top.innerHeight;
    } else {
      if (top.innerWidth !== this.baselineWidth) {
        this.baselineWidth = top.innerWidth;
        this.baselineHeight = top.innerHeight;
      }
      this.baselineHeight = Math.max(this.baselineHeight, top.innerHeight);
    }

    const panelRect = this.panelEl.getBoundingClientRect();
    const panelBottom = panelRect.bottom + offsetTop;
    let inset = keyboardOverlap(
      panelBottom,
      top.innerHeight,
      keyboardHeight,
      this.baselineHeight,
    );

    // Keep at least a row of the list visible: if the panel is almost entirely
    // behind the keyboard, reserving everything would leave a blank panel.
    const list = this.panelEl.querySelector<HTMLElement>(
      '.todoseq-task-list-container',
    );
    if (inset > 0 && list) {
      const listTop = list.getBoundingClientRect().top - panelRect.top;
      const maxInset = Math.max(
        0,
        panelRect.height - listTop - MIN_LIST_HEIGHT,
      );
      inset = Math.min(inset, maxInset);
    }

    this.panelEl.style.setProperty(KEYBOARD_INSET_PROPERTY, `${inset}px`);
  }

  dispose(): void {
    const win = this.win;
    this.observer?.disconnect();
    this.observer = null;

    for (const cleanup of this.cleanups.splice(0)) cleanup();

    if (win) {
      if (this.frame !== null) {
        if (typeof win.cancelAnimationFrame === 'function') {
          win.cancelAnimationFrame(this.frame);
        } else {
          win.clearTimeout(this.frame);
        }
      }
      if (this.settleTimers.length > 0) {
        for (const timer of this.settleTimers) win.clearTimeout(timer);
      }
    }

    this.frame = null;
    this.settleTimers = [];
    this.win = null;
    this.panelEl.style.removeProperty(KEYBOARD_INSET_PROPERTY);
  }
}
