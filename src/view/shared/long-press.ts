/** Optional pressed-state affordance shown while a touch is held. */
export interface PressClassOptions {
  element: HTMLElement;
  className: string;
  delayMs?: number;
}

export interface LongPressGestureOptions {
  /** Return true to leave a touch alone (it started on a child control). */
  shouldIgnoreTarget: (target: EventTarget | null) => boolean;
  /** Called with the touch position once the press has been held. */
  onLongPress: (position: { x: number; y: number }) => void;
  pressClass?: PressClassOptions;
  longPressMs?: number;
  moveThreshold?: number;
}

export interface LongPressGesture {
  /**
   * True from touchstart until the short cooldown after touchend: the
   * synthetic contextmenu that mobile browsers emit after a long press must
   * be ignored while it is.
   */
  isSuppressed: () => boolean;
}

/**
 * The touch long-press gesture both task surfaces use: hold to open a context
 * menu, cancel on movement, and suppress the follow-up contextmenu. The
 * surface supplies what to ignore and what to open.
 */
export function attachLongPressGesture(
  element: HTMLElement,
  options: LongPressGestureOptions,
): LongPressGesture {
  const longPressMs = options.longPressMs ?? 350;
  const moveThreshold = options.moveThreshold ?? 10;
  let touchTimer: number | null = null;
  let highlightTimer: number | null = null;
  let suppressNextContextMenu = false;
  let initialTouchX = 0;
  let initialTouchY = 0;

  const clearHighlight = (): void => {
    if (highlightTimer) {
      window.clearTimeout(highlightTimer);
      highlightTimer = null;
    }
    options.pressClass?.element.classList.remove(options.pressClass.className);
  };

  const clearTouch = (): void => {
    if (touchTimer) {
      window.clearTimeout(touchTimer);
      touchTimer = null;
    }
    clearHighlight();
    window.setTimeout(() => {
      suppressNextContextMenu = false;
    }, 250);
  };

  element.addEventListener(
    'touchstart',
    (evt: TouchEvent) => {
      if (evt.touches.length !== 1) return;
      if (options.shouldIgnoreTarget(evt.target)) return;

      const pressClass = options.pressClass;
      if (pressClass) {
        highlightTimer = window.setTimeout(() => {
          pressClass.element.classList.add(pressClass.className);
          highlightTimer = null;
        }, pressClass.delayMs ?? 150);
      }

      const touch = evt.touches[0];
      initialTouchX = touch.clientX;
      initialTouchY = touch.clientY;
      suppressNextContextMenu = true;
      touchTimer = window.setTimeout(() => {
        options.onLongPress({ x: touch.clientX, y: touch.clientY });
      }, longPressMs);
    },
    { passive: true },
  );

  element.addEventListener('touchend', clearTouch, { passive: true });
  element.addEventListener('touchcancel', clearTouch, { passive: true });

  element.addEventListener(
    'touchmove',
    (evt: TouchEvent) => {
      if (!touchTimer) return;
      const touch = evt.touches[0];
      const deltaX = Math.abs(touch.clientX - initialTouchX);
      const deltaY = Math.abs(touch.clientY - initialTouchY);
      if (deltaX > moveThreshold || deltaY > moveThreshold) clearTouch();
    },
    { passive: true },
  );

  return { isSuppressed: () => suppressNextContextMenu };
}
