import { Menu, type App, type EventRef, type WorkspaceLeaf } from 'obsidian';

export interface TaskListMainTabDeps {
  getApp(): App;
  getLeaf(): WorkspaceLeaf;
  getContentEl(): HTMLElement;
}

/**
 * Main-tab treatment for the Task List view: page margins / readable line
 * length tracking and the background context-menu toggle.
 */
export class TaskListMainTab {
  isInMainTab = false;
  layoutChangeObserver: EventRef | null = null;
  activeLeafObserver: EventRef | null = null;
  backgroundContextMenuHandler: ((e: MouseEvent) => void) | null = null;

  constructor(private readonly deps: TaskListMainTabDeps) {}

  /**
   * Detect if this view's leaf is in the main tab area (not sidebar)
   */
  isLeafInMainTab(): boolean {
    try {
      const root = this.deps.getLeaf().getRoot();
      const container = (root as unknown as { containerEl: HTMLElement })
        .containerEl;
      return container.classList.contains('mod-root');
    } catch {
      return false;
    }
  }

  /**
   * Check whether Obsidian's readable line length setting is enabled
   * getConfig returns boolean when set via boolean, string when set via string
   */
  getReadableLineLengthEnabled(): boolean {
    try {
      const vault = this.deps.getApp().vault as unknown as {
        getConfig: (key: string) => unknown;
      };
      const val = vault.getConfig('readableLineLength');
      return val === true || val === 'true';
    } catch {
      return false;
    }
  }

  /**
   * Update the readable line length CSS class based on Obsidian's setting
   */
  updateReadableLineLength(): void {
    try {
      this.deps
        .getContentEl()
        .toggleClass(
          'todoseq-readable-line-length',
          this.getReadableLineLengthEnabled(),
        );
    } catch {
      // Config API may not be available
    }
  }

  /**
   * Re-evaluate whether this leaf sits in the main tab area and apply or
   * remove the main-tab treatment accordingly. Runs on open and on every
   * layout change, so a leaf dragged between a sidebar and the main area
   * picks up (or drops) the page margins, line-length cap, and background
   * context menu.
   */
  refreshMainTabState(): void {
    const wasMainTab = this.isInMainTab;
    this.isInMainTab = this.isLeafInMainTab();
    this.deps
      .getContentEl()
      .toggleClass('todoseq-is-main-tab', this.isInMainTab);

    if (this.isInMainTab) {
      this.updateReadableLineLength();
      this.setupLayoutAndConfigListeners();
      this.setupBackgroundContextMenu();
    } else if (wasMainTab) {
      // Moved back into a sidebar: drop the readable-line class so the panel
      // returns to full sidebar width. Listeners and the context-menu
      // listener stay registered so the view keeps working if the leaf is
      // moved to the main area again.
      this.deps.getContentEl().removeClass('todoseq-readable-line-length');
    }
  }

  /**
   * Track changes to Obsidian's readable line length setting by listening
   * for layout changes and re-checking when our tab gains focus.
   */
  setupLayoutAndConfigListeners(): void {
    // Re-registration happens whenever the leaf re-enters a main tab; guard
    // against stacking duplicate subscriptions.
    if (this.layoutChangeObserver || this.activeLeafObserver) {
      return;
    }
    const check = () => {
      this.refreshMainTabState();
    };

    const app = this.deps.getApp();
    this.layoutChangeObserver = app.workspace.on('layout-change', check);

    // Re-check the config when our tab becomes active (catches setting
    // changes made from other tabs without polling or DOM observation)
    this.activeLeafObserver = app.workspace.on('active-leaf-change', (leaf) => {
      if (leaf === this.deps.getLeaf()) {
        check();
      }
    });
  }

  /**
   * Set up background context menu for toggling readable line length
   * Only active when view is in a main tab
   */
  setupBackgroundContextMenu(): void {
    const contentEl = this.deps.getContentEl();
    // Detach the previously registered handler *before* overwriting the field.
    // Reading the field after the assignment gives the new handler, which was
    // never added — so the old one survived and every re-registration stacked
    // another listener.
    const previous = this.backgroundContextMenuHandler;
    if (previous) {
      contentEl.removeEventListener('contextmenu', previous);
    }

    this.backgroundContextMenuHandler = (evt: MouseEvent) => {
      const target = evt.target as HTMLElement;

      // If right-clicking on a task item, let the task context menu handle it
      if (target.closest('.todoseq-task-item')) return;

      // Don't interfere with inputs and toolbar interactions
      if (target.closest('input, textarea, .todoseq-toolbar')) {
        return;
      }

      evt.preventDefault();

      const vault = this.deps.getApp().vault as unknown as {
        setConfig: (key: string, value: unknown) => void;
      };
      const isEnabled = this.getReadableLineLengthEnabled();

      const menu = new Menu();
      menu.addItem((item) => {
        item.setTitle('Readable line length');
        item.setChecked(isEnabled);
        item.onClick(() => {
          vault.setConfig('readableLineLength', !isEnabled);
          this.updateReadableLineLength();
        });
      });
      menu.showAtPosition({ x: evt.clientX, y: evt.clientY });
    };

    // Re-registration must not stack duplicate listeners (this method runs
    // again whenever the leaf re-enters a main tab).
    contentEl.addEventListener(
      'contextmenu',
      this.backgroundContextMenuHandler,
    );
  }

  /** Release layout/leaf observers and the background context-menu handler. */
  dispose(): void {
    if (this.layoutChangeObserver) {
      this.deps.getApp().workspace.offref(this.layoutChangeObserver);
      this.layoutChangeObserver = null;
    }
    if (this.activeLeafObserver) {
      this.deps.getApp().workspace.offref(this.activeLeafObserver);
      this.activeLeafObserver = null;
    }
    if (this.backgroundContextMenuHandler) {
      this.deps
        .getContentEl()
        .removeEventListener('contextmenu', this.backgroundContextMenuHandler);
      this.backgroundContextMenuHandler = null;
    }
  }
}
