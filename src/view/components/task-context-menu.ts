import { setIcon, App, Notice, setTooltip, TFile } from 'obsidian';
import { Task, WarningPeriodInfo } from '../../types/task';
import { DateRepeatInfo } from '../../types/task';
import { DateUtils } from '../../utils/date-utils';
import { isDailyNotesPluginEnabled } from '../../utils/daily-note-utils';
import { isPhoneDevice } from '../../utils/mobile-utils';
import { ownerDocumentOf, ownerWindowOf } from '../../utils/element-context';
import { DatePicker, DatePickerMode } from './date-picker-menu';
import { TaskStateManager } from '../../services/task-state-manager';
import { BaseDialog } from './base-dialog';
import type { TaskWriter } from '../../services/task-writer';
import type { TaskDependencyManager } from '../../services/task-dependency-manager';
import type { TaskUpdateCoordinator } from '../../services/task-update-coordinator';
import {
  addBlockerFromClipboard,
  copyTaskAnchor,
  copyTaskId,
  findClipboardDependency,
  type IdentityActionDeps,
  type IdentityActionResult,
} from '../../services/task-identity-actions';

/**
 * Callback types for context menu actions
 */
export type TaskContextMenuCallbacks = {
  onGoToTask: (task: Task) => void | Promise<void>;
  onCopyTask: (task: Task) => void | Promise<void>;
  onCopyTaskToToday: (task: Task) => void | Promise<void>;
  onMoveTaskToToday: (task: Task) => void | Promise<void>;
  onMigrateTaskToToday: (task: Task) => void | Promise<void>;
  onCopyTaskToPage?: (task: Task, file: TFile) => void | Promise<void>;
  onMoveTaskToPage?: (task: Task, file: TFile) => void | Promise<void>;
  onMigrateTaskToPage?: (task: Task, file: TFile) => void | Promise<void>;
  onPriorityChange: (
    task: Task,
    priority: 'high' | 'med' | 'low' | null,
  ) => void | Promise<void>;
  onScheduledDateChange: (
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ) => void | Promise<void>;
  onDeadlineDateChange: (
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ) => void | Promise<void>;
  onCompleteAnyway?: (
    task: Task,
  ) => void | Promise<
    import('../../services/task-update-coordinator').TaskUpdateOutcome | void
  >;
};

/**
 * Configuration for the context menu
 */
export interface TaskContextMenuConfig {
  weekStartsOn: 'Monday' | 'Sunday';
  migrateToTodayState?: string;
  enforceBlockedTasks?: boolean;
  taskWriter?: TaskWriter | null;
  dependencyManager?: TaskDependencyManager | null;
  taskUpdateCoordinator?: TaskUpdateCoordinator | null;
}

/**
 * Scheduled date option definition
 */
interface ScheduledDateOption {
  icon: string;
  label: string;
  getDate: () => Date | null;
  isDatePicker?: boolean; // True for "Pick date..." option
}

/**
 * Which transfer rows can render. Plans 171/175 extend this as their page
 * pickers are wired.
 */
interface TransferAvailability {
  copyToday: boolean;
  copyPage: boolean;
  moveToday: boolean;
  movePage: boolean;
  migrateToday: boolean;
  migratePage: boolean;
  some: boolean;
}

/**
 * Priority option definition
 */
interface PriorityOption {
  icon: string;
  label: string;
  priority: 'high' | 'med' | 'low' | null;
  colorClass: string;
}

/**
 * TaskContextMenu — A right-click context menu for tasks in the main task list.
 *
 * Provides quick access to:
 * - Go to task (navigate to source)
 * - Scheduled date shortcuts (Today, Tomorrow, Next week, Next weekend, No date, ...)
 * - Priority selection (A/B/C/None via flag icons)
 * - Deadline (date picker with calendar, time, and repeat support)
 *
 * Single-instance pattern: only one menu can be open at a time.
 * Supports keyboard navigation (Escape to close, arrow keys, Enter to select).
 * Supports mobile long-press.
 */
export class TaskContextMenu extends BaseDialog {
  // Override positionDialog to use context menu specific default dimensions
  protected positionDialog(x: number, y: number): void {
    super.positionDialog(x, y, 220, 300);
  }
  private task: Task | null = null;
  private callbacks: TaskContextMenuCallbacks;
  private config: TaskContextMenuConfig;
  private app: App;
  private taskStateManager: TaskStateManager | null = null;
  private datePicker: DatePicker | null = null;
  onHide: (() => void) | null = null;

  /** Open menu levels; index 0 is the root menu container. */
  private menuStack: HTMLElement[] = [];
  /** Focusable items per open level, parallel to menuStack. */
  private levelFocusables: HTMLElement[][] = [];
  /** Focused index per open level, parallel to menuStack. */
  private levelFocusedIndex: number[] = [];
  private submenuEl: HTMLElement | null = null;
  private submenuParentRow: HTMLElement | null = null;

  constructor(
    callbacks: TaskContextMenuCallbacks,
    config: TaskContextMenuConfig,
    app: App,
    taskStateManager: TaskStateManager | null = null,
  ) {
    super();
    this.callbacks = callbacks;
    this.config = config;
    this.app = app;
    this.taskStateManager = taskStateManager;
  }

  /**
   * Update the configuration (e.g. when settings change)
   */
  updateConfig(config: TaskContextMenuConfig): void {
    this.config = config;
  }

  /**
   * Show the context menu at the given position for the given task.
   * If already showing, hides the previous menu first.
   * Also closes any open date picker.
   */
  async show(
    task: Task,
    position: { x: number; y: number },
    host?: Document,
  ): Promise<void> {
    // Close any other active dialog before showing this one
    this.closeActiveDialog();

    if (this.isShowing) {
      this.hide();
    }

    // Close any open date picker
    if (this.datePicker && this.datePicker.isVisible()) {
      this.datePicker.hide();
    }

    this.task = task;
    await this.buildMenu(host);
    this.positionDialog(position.x, position.y);
    this.attachGlobalListeners();

    // Add backdrop on phones for better UX
    if (isPhoneDevice()) {
      this.addBackdrop();
    }

    this.isShowing = true;
    this.registerAsActiveDialog();
  }

  /**
   * Show the context menu at a mouse event position.
   */
  async showAtMouseEvent(
    task: Task,
    evt: MouseEvent,
    host?: Document,
  ): Promise<void> {
    evt.preventDefault();
    evt.stopPropagation();
    await this.show(task, { x: evt.clientX, y: evt.clientY }, host);
  }

  /**
   * Hide and destroy the context menu.
   */
  hide(): void {
    if (!this.isShowing) return;

    // Unregister as active dialog
    this.unregisterAsActiveDialog();

    this.detachGlobalListeners();

    // Remove backdrop
    this.removeBackdrop();

    this.menuStack = [];
    this.levelFocusables = [];
    this.levelFocusedIndex = [];
    this.submenuEl = null;
    this.submenuParentRow = null;

    if (this.containerEl && this.containerEl.parentNode) {
      this.containerEl.remove();
    }

    this.containerEl = null;
    this.task = null;
    this.isShowing = false;
    this.focusedIndex = -1;
    this.focusableItems = [];
    this.onHide?.();
    this.onHide = null;
  }

  /**
   * Whether the menu is currently visible.
   */
  isVisible(): boolean {
    return this.isShowing;
  }

  protected override handleKeyDown(e: KeyboardEvent): void {
    if (!this.isShowing) return;
    const hasSubmenu = this.menuStack.length > 1;

    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        if (hasSubmenu) this.closeSubmenu(true);
        else this.hide();
        return;

      case 'ArrowLeft':
        if (hasSubmenu) {
          e.preventDefault();
          e.stopPropagation();
          this.closeSubmenu(true);
        }
        return;

      case 'ArrowRight': {
        const item = this.focusableItems[this.focusedIndex];
        if (item?.getAttribute('aria-haspopup') === 'menu') {
          e.preventDefault();
          e.stopPropagation();
          if (this.submenuEl && this.submenuParentRow === item) {
            this.focusFirstChild();
          } else {
            item.click();
            if (this.submenuEl && this.submenuParentRow === item) {
              this.focusFirstChild();
            }
          }
        }
        return;
      }

      case 'Enter':
      case ' ': {
        const item = this.focusableItems[this.focusedIndex];
        if (item?.getAttribute('aria-haspopup') === 'menu') {
          e.preventDefault();
          e.stopPropagation();
          item.click();
          if (this.submenuEl && this.submenuParentRow === item) {
            this.focusFirstChild();
          }
          return;
        }
        super.handleKeyDown(e);
        return;
      }

      default:
        super.handleKeyDown(e);
    }
  }

  /**
   * Clean up all resources. Call when the parent view is destroyed.
   */
  cleanup(): void {
    this.hide();
    if (this.datePicker) {
      this.datePicker.cleanup();
      this.datePicker = null;
    }
  }

  // ─── DOM Building ──────────────────────────────────────────────

  private async buildMenu(host?: Document): Promise<void> {
    const doc = host ?? activeDocument;
    this.containerEl = doc.body.createDiv({
      cls: 'menu todoseq-task-context-menu',
      attr: { role: 'menu' },
    });

    this.focusableItems = [];
    this.menuStack = [this.containerEl];
    this.levelFocusables = [this.focusableItems];
    this.levelFocusedIndex = [-1];

    // One async check per build feeds every daily-note row.
    const dailyNotesEnabled = await isDailyNotesPluginEnabled(this.app);

    this.buildGoToTaskRow();
    this.addSeparator();
    this.buildPrioritySection();
    this.addSeparator();
    this.buildScheduledSection();
    this.addSeparator();
    this.buildDeadlineRow();
    this.addSeparator();

    this.buildCopyTaskRow();
    this.buildTransferSubmenuRow(dailyNotesEnabled);

    // Identity actions and the completion escape hatch.
    await this.buildDependencySection();
  }

  private buildGoToTaskRow(): void {
    if (!this.containerEl || !this.task) return;

    const row = this.createMenuRow('Go to task', 'locate', () => {
      if (this.task) {
        void this.callbacks.onGoToTask(this.task);
      }
      this.hide();
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private buildCopyTaskRow(): void {
    if (!this.containerEl || !this.task) return;

    const row = this.createMenuRow('Copy', 'copy', () => {
      if (this.task) {
        void this.callbacks.onCopyTask(this.task);
      }
      this.hide();
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private async buildDependencySection(): Promise<void> {
    if (!this.containerEl || !this.task) return;
    const writer = this.config.taskWriter ?? null;
    const manager = this.config.dependencyManager ?? null;
    const task = this.task;
    const canCompleteAnyway =
      !!this.callbacks.onCompleteAnyway &&
      this.config.enforceBlockedTasks !== false &&
      !!manager?.isBlocked(
        `${task.path}:${task.line}${
          task.isTableTask && task.tableCell
            ? `:${task.tableCell.cellIndex}`
            : ''
        }`,
      );

    if (!writer && !canCompleteAnyway) return;

    if (writer) {
      const deps: IdentityActionDeps = {
        writer,
        app: this.app,
        taskStateManager: this.taskStateManager,
        dependencyManager: this.config.dependencyManager ?? null,
        coordinator: this.config.taskUpdateCoordinator ?? null,
      };

      this.addSeparator();
      this.focusableItems.push(
        this.createMenuRow('Copy ID', 'fingerprint', () => {
          void copyTaskId(writer, task).then((result) =>
            this.finishIdentityAction(result),
          );
        }),
      );
      this.focusableItems.push(
        this.createMenuRow('Copy anchor', 'link', () => {
          void copyTaskAnchor(writer, task).then((result) =>
            this.finishIdentityAction(result),
          );
        }),
      );

      const blockerReference = await findClipboardDependency(deps, task);
      if (blockerReference) {
        this.addSeparator();
        this.focusableItems.push(
          this.createMenuRow('Add copied link as blocker', 'git-branch', () => {
            void addBlockerFromClipboard(deps, task, blockerReference).then(
              (result) => this.finishIdentityAction(result),
            );
          }),
        );
      }
    }

    if (canCompleteAnyway) {
      this.addSeparator();
      this.focusableItems.push(
        this.createMenuRow('Complete anyway', 'unlock', () => {
          void this.callbacks.onCompleteAnyway?.(task);
          this.hide();
        }),
      );
    }
  }

  private finishIdentityAction(result: IdentityActionResult): void {
    new Notice(result.message);
    if (result.status === 'success') this.hide();
  }

  private buildTransferSubmenuRow(dailyNotesEnabled: boolean): void {
    if (!this.containerEl || !this.task) return;
    const availability = this.getTransferAvailability(dailyNotesEnabled);
    if (!availability.some) return;

    const parent = this.createSubmenuRow(
      'Copy/Move to...',
      'arrow-right-left',
      () => this.buildTransferSubmenu(availability),
    );
    parent.setAttribute('role', 'menuitem');
    this.focusableItems.push(parent);
  }

  private getTransferAvailability(
    dailyNotesEnabled: boolean,
  ): TransferAvailability {
    const migrateEnabled = !!this.config.migrateToTodayState;
    const copyToday = dailyNotesEnabled;
    const copyPage = !!this.callbacks.onCopyTaskToPage;
    const moveToday = dailyNotesEnabled;
    const movePage = !!this.callbacks.onMoveTaskToPage;
    const migrateToday = dailyNotesEnabled && migrateEnabled;
    const migratePage = migrateEnabled && !!this.callbacks.onMigrateTaskToPage;
    return {
      copyToday,
      copyPage,
      moveToday,
      movePage,
      migrateToday,
      migratePage,
      some:
        copyToday ||
        copyPage ||
        moveToday ||
        movePage ||
        migrateToday ||
        migratePage,
    };
  }

  private buildTransferSubmenu(availability: TransferAvailability): void {
    const copyGroup: Array<() => void> = [];
    if (availability.copyToday)
      copyGroup.push(() => this.buildCopyToTodayRow());
    if (availability.copyPage) copyGroup.push(() => this.buildCopyToPageRow());

    const moveGroup: Array<() => void> = [];
    if (availability.moveToday)
      moveGroup.push(() => this.buildMoveToTodayRow());
    if (availability.movePage) moveGroup.push(() => this.buildMoveToPageRow());

    const migrateGroup: Array<() => void> = [];
    if (availability.migrateToday)
      migrateGroup.push(() => this.buildMigrateToTodayRow());
    if (availability.migratePage)
      migrateGroup.push(() => this.buildMigrateToPageRow());

    const groups = [copyGroup, moveGroup, migrateGroup];
    const nonEmpty = groups.filter((group) => group.length > 0);
    nonEmpty.forEach((group, index) => {
      if (index > 0) this.addSeparator();
      group.forEach((build) => build());
    });
  }

  private buildCopyToTodayRow(): void {
    if (!this.containerEl || !this.task) return;

    const row = this.createMenuRow('Copy to today', 'clipboard-paste', () => {
      if (this.task) {
        void this.callbacks.onCopyTaskToToday(this.task);
      }
      this.hide();
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private buildMoveToTodayRow(): void {
    if (!this.containerEl || !this.task) return;

    const row = this.createMenuRow('Move to today', 'arrow-right', () => {
      if (this.task) {
        void this.callbacks.onMoveTaskToToday(this.task);
      }
      this.hide();
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private buildMoveToPageRow(): void {
    if (!this.containerEl || !this.task) return;
    if (!this.callbacks.onMoveTaskToPage) return;

    const row = this.createMenuRow('Move to...', 'arrow-right', () => {
      const task = this.task; // hide() sets this.task = null
      const callbacks = this.callbacks;
      const app = this.app;
      if (!task || !callbacks.onMoveTaskToPage) return;

      this.hide();
      void import('./task-page-picker-modal').then(
        ({ TaskPagePickerModal }) => {
          const modal = new TaskPagePickerModal(app, {
            action: 'move',
            onChoose: (file) => {
              void callbacks.onMoveTaskToPage?.(task, file);
            },
          });
          modal.open();
        },
      );
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private buildCopyToPageRow(): void {
    if (!this.containerEl || !this.task) return;
    if (!this.callbacks.onCopyTaskToPage) return;

    const row = this.createMenuRow('Copy to...', 'clipboard-paste', () => {
      const task = this.task; // hide() sets this.task = null
      const callbacks = this.callbacks;
      const app = this.app;
      if (!task || !callbacks.onCopyTaskToPage) return;

      this.hide();
      void import('./task-page-picker-modal').then(
        ({ TaskPagePickerModal }) => {
          const modal = new TaskPagePickerModal(app, {
            action: 'copy',
            onChoose: (file) => {
              void callbacks.onCopyTaskToPage?.(task, file);
            },
          });
          modal.open();
        },
      );
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private buildMigrateToTodayRow(): void {
    if (!this.containerEl || !this.task) return;

    const row = this.createMenuRow('Migrate to today', 'arrow-up-right', () => {
      if (this.task) {
        void this.callbacks.onMigrateTaskToToday(this.task);
      }
      this.hide();
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private buildMigrateToPageRow(): void {
    if (!this.containerEl || !this.task) return;
    if (!this.callbacks.onMigrateTaskToPage) return;

    const row = this.createMenuRow('Migrate to...', 'arrow-up-right', () => {
      const task = this.task; // hide() sets this.task = null
      const callbacks = this.callbacks;
      const app = this.app;
      if (!task || !callbacks.onMigrateTaskToPage) return;

      this.hide();
      void import('./task-page-picker-modal').then(
        ({ TaskPagePickerModal }) => {
          const modal = new TaskPagePickerModal(app, {
            action: 'migrate',
            onChoose: (file) => {
              void callbacks.onMigrateTaskToPage?.(task, file);
            },
          });
          modal.open();
        },
      );
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private buildScheduledSection(): void {
    if (!this.containerEl || !this.task) return;

    // Section header
    const header = this.containerEl.createDiv({
      cls: 'menu-item menu-item-title todoseq-context-menu-header',
    });
    header.setText('Scheduled');

    // Icon row
    const iconRow = this.containerEl.createDiv({
      cls: 'todoseq-context-menu-icon-row',
    });

    const options = this.getScheduledDateOptions();

    for (const option of options) {
      const btn = iconRow.createEl('button', {
        cls: 'todoseq-context-menu-icon-btn',
        attr: {
          'aria-label': option.label,
          role: 'menuitem',
          tabindex: '-1',
        },
      });
      setTooltip(btn, this.getScheduledTooltip(option));

      const iconEl = btn.createSpan({
        cls: 'todoseq-context-menu-icon',
      });
      setIcon(iconEl, option.icon);

      btn.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        if (this.task) {
          if (option.isDatePicker) {
            // "Pick date..." option - show date picker and hide menu
            // The date picker will handle the callback when a date is selected
            this.showDatePicker('scheduled');
            this.hide();
          } else {
            // Regular date option (Today, Tomorrow, No date, etc.)
            // Get the current task from state manager to ensure we have the latest data
            // The stored task reference might be stale if the task was updated previously
            let currentTask = this.task;
            if (this.taskStateManager && this.task) {
              const freshTask = this.taskStateManager.findTaskByPathAndLine(
                this.task.path,
                this.task.line,
                this.task.tableCell?.cellIndex,
              );
              if (freshTask) {
                currentTask = freshTask;
              }
            }

            const date = option.getDate();

            // Preserve existing time if the task already has a scheduled date with a time component
            if (date && currentTask?.scheduledDate) {
              const existingDate = currentTask.scheduledDate;
              const hasTime =
                existingDate.getHours() !== 0 ||
                existingDate.getMinutes() !== 0;

              if (hasTime) {
                date.setHours(
                  existingDate.getHours(),
                  existingDate.getMinutes(),
                  0,
                  0,
                );
              }
            }

            // Preserve existing repeat and warning period components
            const repeat = currentTask?.scheduledDateRepeat;
            const warningPeriod = currentTask?.scheduledWarningPeriod;

            // Only pass repeat argument if it exists
            if (repeat) {
              void this.callbacks.onScheduledDateChange(
                currentTask,
                date,
                repeat,
                warningPeriod,
              );
            } else {
              void this.callbacks.onScheduledDateChange(
                currentTask,
                date,
                undefined,
                warningPeriod,
              );
            }
            this.hide();
          }
        }
      });

      this.focusableItems.push(btn);
    }
  }

  private buildPrioritySection(): void {
    if (!this.containerEl || !this.task) return;

    // Section header
    const header = this.containerEl.createDiv({
      cls: 'menu-item menu-item-title todoseq-context-menu-header',
    });
    header.setText('Priority');

    // Icon row
    const iconRow = this.containerEl.createDiv({
      cls: 'todoseq-context-menu-icon-row',
    });

    const options = this.getPriorityOptions();

    for (const option of options) {
      const btn = iconRow.createEl('button', {
        cls: ['todoseq-context-menu-icon-btn', option.colorClass],
        attr: {
          'aria-label': option.label,
          role: 'menuitem',
          tabindex: '-1',
        },
      });
      setTooltip(btn, option.label);

      const iconEl = btn.createSpan({
        cls: 'todoseq-context-menu-icon',
      });
      setIcon(iconEl, option.icon);

      btn.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        if (this.task) {
          // Get the current task from state manager to ensure we have the latest data
          // The stored task reference might be stale if the task was updated previously
          let currentTask = this.task;
          if (this.taskStateManager) {
            const freshTask = this.taskStateManager.findTaskByPathAndLine(
              this.task.path,
              this.task.line,
              this.task.tableCell?.cellIndex,
            );
            if (freshTask) {
              currentTask = freshTask;
            }
          }
          void this.callbacks.onPriorityChange(currentTask, option.priority);
        }
        this.hide();
      });

      this.focusableItems.push(btn);
    }
  }

  private buildDeadlineRow(): void {
    if (!this.containerEl || !this.task) return;

    const row = this.createMenuRow('Deadline', 'target', () => {
      // Show date picker for deadline
      if (this.task) {
        this.showDatePicker('deadline');
      }
      // Hide the context menu - the date picker will be shown at the same position
      this.hide();
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  // ─── Helpers ───────────────────────────────────────────────────

  private createMenuRow(
    label: string,
    iconName: string,
    onClick: () => void,
  ): HTMLElement {
    const container = this.activeMenuContainer;
    if (!container) {
      throw new Error('Container element not initialized');
    }

    const row = container.createDiv({
      cls: 'menu-item todoseq-context-menu-row',
      attr: {
        tabindex: '-1',
      },
    });

    const iconEl = row.createSpan({
      cls: 'menu-item-icon todoseq-context-menu-row-icon',
    });
    setIcon(iconEl, iconName);

    const labelEl = row.createSpan({
      cls: 'menu-item-title todoseq-context-menu-row-label',
    });
    labelEl.setText(label);

    row.addEventListener('click', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      onClick();
    });

    row.addEventListener('keydown', (evt) => {
      if (evt.key === 'Enter' || evt.key === ' ') {
        evt.preventDefault();
        evt.stopPropagation();
        onClick();
      }
    });

    return row;
  }

  private addSeparator(): void {
    const container = this.activeMenuContainer;
    if (!container) return;
    container.createDiv({
      cls: 'menu-separator',
      attr: { role: 'separator' },
    });
  }

  // ─── Submenu levels ────────────────────────────────────────────

  private get activeMenuContainer(): HTMLElement | null {
    return this.menuStack[this.menuStack.length - 1] ?? this.containerEl;
  }

  private createSubmenuRow(
    label: string,
    iconName: string,
    build: () => void,
  ): HTMLElement {
    let row: HTMLElement | null = null;
    const created = this.createMenuRow(label, iconName, () => {
      if (row) this.toggleSubmenu(row, build);
    });
    row = created;
    created.addClass('todoseq-context-menu-submenu-parent');
    created.setAttribute('aria-haspopup', 'menu');
    created.setAttribute('aria-expanded', 'false');
    const chevron = created.createSpan({
      cls: 'todoseq-context-menu-row-chevron',
    });
    setIcon(chevron, 'chevron-right');
    created.addEventListener('mouseenter', () => {
      if (!this.submenuEl || this.submenuParentRow !== created) {
        this.openSubmenu(created, build, false);
      }
    });
    return created;
  }

  private toggleSubmenu(parent: HTMLElement, build: () => void): void {
    if (this.submenuEl && this.submenuParentRow === parent) {
      this.closeSubmenu(true);
    } else {
      this.openSubmenu(parent, build, true);
    }
  }

  private openSubmenu(
    parent: HTMLElement,
    build: () => void,
    focusFirst: boolean,
  ): void {
    if (!this.containerEl) return;
    if (this.submenuEl && this.submenuParentRow === parent) {
      if (focusFirst) this.focusFirstChild();
      return;
    }
    this.closeSubmenu(false);

    const last = this.levelFocusedIndex.length - 1;
    if (last >= 0) this.levelFocusedIndex[last] = this.focusedIndex;

    const submenu = this.containerEl.createDiv({
      cls: 'menu todoseq-context-menu-submenu',
      attr: { role: 'menu', 'aria-label': parent.textContent ?? 'Submenu' },
    });
    const inline = isPhoneDevice();
    if (inline) {
      submenu.addClass('is-inline');
      parent.insertAdjacentElement('afterend', submenu);
    }

    this.submenuEl = submenu;
    this.submenuParentRow = parent;
    parent.setAttribute('aria-expanded', 'true');
    this.menuStack.push(submenu);
    this.levelFocusables.push([]);
    this.levelFocusedIndex.push(-1);
    this.focusableItems = this.levelFocusables[this.levelFocusables.length - 1];
    this.focusedIndex = -1;

    build();

    if (!inline) this.positionSubmenu(parent, submenu);
    if (focusFirst) this.focusFirstChild();
  }

  private positionSubmenu(parent: HTMLElement, submenu: HTMLElement): void {
    if (!this.containerEl) return;
    const win = ownerWindowOf(this.containerEl);
    const containerRect = this.containerEl.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    const margin = 8;

    submenu.addClass('is-measuring');
    submenu.setCssProps({
      maxHeight: `${Math.max(120, win.innerHeight - margin * 2)}px`,
    });

    const rect = submenu.getBoundingClientRect();
    let left = parentRect.right - containerRect.left;
    let top = parentRect.top - containerRect.top;

    if (parentRect.right + rect.width > win.innerWidth - margin) {
      left = parentRect.left - containerRect.left - rect.width;
    }
    if (left + containerRect.left < margin) {
      left = margin - containerRect.left;
    }
    if (top + rect.height > win.innerHeight - margin) {
      top = parentRect.bottom - containerRect.top - rect.height;
    }
    if (top + containerRect.top < margin) {
      top = margin - containerRect.top;
    }

    submenu.setCssProps({
      left: `${left}px`,
      top: `${top}px`,
    });
    submenu.removeClass('is-measuring');
  }

  private closeSubmenu(returnFocus: boolean): void {
    const submenu = this.submenuEl;
    const parent = this.submenuParentRow;
    if (!submenu || !parent) return;

    submenu.remove();
    this.submenuEl = null;
    this.submenuParentRow = null;
    parent.setAttribute('aria-expanded', 'false');
    this.menuStack.pop();
    this.levelFocusables.pop();
    this.levelFocusedIndex.pop();

    const last = this.levelFocusables.length - 1;
    this.focusableItems = this.levelFocusables[last] ?? this.focusableItems;
    this.focusedIndex = this.levelFocusedIndex[last] ?? -1;

    if (returnFocus) {
      if (this.focusedIndex < 0) {
        const index = this.focusableItems.indexOf(parent);
        this.focusedIndex = index >= 0 ? index : 0;
      }
      const item = this.focusableItems[this.focusedIndex];
      item?.addClass('is-focused');
      item?.focus();
    }
  }

  private focusFirstChild(): void {
    if (this.focusableItems.length === 0) return;
    this.focusedIndex = 0;
    const item = this.focusableItems[0];
    item.addClass('is-focused');
    item.focus();
  }

  private getScheduledDateOptions(): ScheduledDateOption[] {
    return [
      {
        icon: 'sun',
        label: 'Today',
        getDate: () => DateUtils.getDateOnly(new Date()),
      },
      {
        icon: 'sunrise',
        label: 'Tomorrow',
        getDate: () => {
          const d = DateUtils.getDateOnly(new Date());
          d.setDate(d.getDate() + 1);
          return d;
        },
      },
      {
        icon: 'calendar-arrow-up',
        label: 'Next week',
        getDate: () => this.getNextWeekStart(),
      },
      {
        icon: 'sofa',
        label: 'Next weekend',
        getDate: () => this.getNextWeekend(),
      },
      {
        icon: 'circle-off',
        label: 'No date',
        getDate: () => null,
      },
      {
        icon: 'calendar',
        label: 'Pick date...',
        getDate: () => null, // Return null, but the isDatePicker flag will handle the special case
        isDatePicker: true,
      },
    ];
  }

  /**
   * Show the date picker dialog
   */
  private showDatePicker(mode: DatePickerMode = 'scheduled'): void {
    if (!this.containerEl) return;

    const hostDoc = ownerDocumentOf(this.containerEl);

    // Get position of the context menu to overlay the date picker
    const rect = this.containerEl.getBoundingClientRect();
    const position = {
      x: rect.left,
      y: rect.top,
    };

    // Store task reference before hiding the menu (hide() sets this.task = null)
    const task = this.task;
    this.hide();

    // Get the current task from state manager to ensure we have the latest data
    // The stored task reference might be stale if the task was updated previously
    let currentTask = task;
    if (task && this.taskStateManager) {
      const freshTask = this.taskStateManager.findTaskByPathAndLine(
        task.path,
        task.line,
        task.tableCell?.cellIndex,
      );
      if (freshTask) {
        currentTask = freshTask;
      }
    }

    // Get the existing date based on mode
    const initialDate = currentTask
      ? mode === 'deadline'
        ? currentTask.deadlineDate
        : currentTask.scheduledDate
      : null;
    const initialRepeat = currentTask
      ? mode === 'deadline'
        ? (currentTask.deadlineDateRepeat ?? null)
        : (currentTask.scheduledDateRepeat ?? null)
      : null;
    const initialWarningPeriod: WarningPeriodInfo | null = currentTask
      ? mode === 'deadline'
        ? (currentTask.deadlineWarningPeriod ?? null)
        : (currentTask.scheduledWarningPeriod ?? null)
      : null;

    this.datePicker = new DatePicker(
      {
        onDateSelected: (date, repeat, mode, warningPeriod) => {
          if (currentTask) {
            if (mode === 'deadline') {
              void this.callbacks.onDeadlineDateChange(
                currentTask,
                date,
                repeat ?? null,
                warningPeriod ?? null,
              );
            } else {
              void this.callbacks.onScheduledDateChange(
                currentTask,
                date,
                repeat ?? null,
                warningPeriod ?? null,
              );
            }
          }
        },
      },
      {
        weekStartsOn: this.config.weekStartsOn,
      },
    );
    this.datePicker
      .show(
        position,
        mode,
        initialDate,
        initialRepeat,
        initialWarningPeriod,
        hostDoc,
      )
      .catch((error) => {
        new Notice('Failed to show date picker');
        console.error('Error showing date picker:', error);
      });
  }

  private getPriorityOptions(): PriorityOption[] {
    return [
      {
        icon: 'flag',
        label: 'Priority A (high)',
        priority: 'high',
        colorClass: 'todoseq-priority-high',
      },
      {
        icon: 'flag',
        label: 'Priority B (medium)',
        priority: 'med',
        colorClass: 'todoseq-priority-med',
      },
      {
        icon: 'flag',
        label: 'Priority C (low)',
        priority: 'low',
        colorClass: 'todoseq-priority-low',
      },
      {
        icon: 'flag-off',
        label: 'No priority',
        priority: null,
        colorClass: 'todoseq-priority-none',
      },
    ];
  }

  private getScheduledTooltip(option: ScheduledDateOption): string {
    if (option.label === 'No date' || option.label === 'Pick date...') {
      return option.label;
    }
    const date = option.getDate();
    if (!date) return option.label;
    return `${option.label} — ${DateUtils.formatDateForDisplay(date)}`;
  }

  /**
   * Get the start of next week based on weekStartsOn setting.
   */
  private getNextWeekStart(): Date {
    const today = DateUtils.getDateOnly(new Date());
    const currentDay = today.getDay(); // 0=Sun, 1=Mon, ...
    const targetDay = this.config.weekStartsOn === 'Monday' ? 1 : 0;

    let daysUntilTarget = targetDay - currentDay;
    if (daysUntilTarget <= 0) {
      daysUntilTarget += 7;
    }

    const result = new Date(today);
    result.setDate(result.getDate() + daysUntilTarget);
    return result;
  }

  /**
   * Get next Saturday.
   */
  private getNextWeekend(): Date {
    const today = DateUtils.getDateOnly(new Date());
    const currentDay = today.getDay(); // 0=Sun, 1=Mon, ...6=Sat
    let daysUntilSaturday = 6 - currentDay;
    if (daysUntilSaturday <= 0) {
      daysUntilSaturday += 7;
    }

    const result = new Date(today);
    result.setDate(result.getDate() + daysUntilSaturday);
    return result;
  }
}
