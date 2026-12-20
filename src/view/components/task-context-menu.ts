import { setIcon, App, Notice, setTooltip } from 'obsidian';
import { Task, WarningPeriodInfo } from '../../types/task';
import { DateRepeatInfo } from '../../types/task';
import { DateUtils } from '../../utils/date-utils';
import { isDailyNotesPluginEnabled } from '../../utils/daily-note-utils';
import { isPhoneDevice } from '../../utils/mobile-utils';
import { ownerDocumentOf } from '../../utils/element-context';
import { DatePicker, DatePickerMode } from './date-picker-menu';
import { TaskStateManager } from '../../services/task-state-manager';
import { BaseDialog } from './base-dialog';
import type { TaskWriter } from '../../services/task-writer';
import type { TaskDependencyManager } from '../../services/task-dependency-manager';
import type { TaskUpdateCoordinator } from '../../services/task-update-coordinator';
import {
  parseDependencyReference,
  parseDependencyValue,
} from '../../utils/task-properties';

/**
 * Callback types for context menu actions
 */
export type TaskContextMenuCallbacks = {
  onGoToTask: (task: Task) => void | Promise<void>;
  onCopyTask: (task: Task) => void | Promise<void>;
  onCopyTaskToToday: (task: Task) => void | Promise<void>;
  onMoveTaskToToday: (task: Task) => void | Promise<void>;
  onMigrateTaskToToday: (task: Task) => void | Promise<void>;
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

    // Go to task
    this.buildGoToTaskRow();

    // Separator
    this.addSeparator();

    // Priority section
    this.buildPrioritySection();

    // Separator
    this.addSeparator();

    // Scheduled date section
    this.buildScheduledSection();

    // Separator
    this.addSeparator();

    // Deadline row
    this.buildDeadlineRow();

    // Separator
    this.addSeparator();

    // Copy task
    this.buildCopyTaskRow();

    // Dependencies and completion escape hatch
    await this.buildDependencySection();

    // Copy to today (only if daily notes plugin is enabled)
    await this.buildCopyToTodayRow();

    // Move to today (only if daily notes plugin is enabled)
    await this.buildMoveToTodayRow();

    // Migrate to today (only if daily notes plugin is enabled AND feature is enabled)
    await this.buildMigrateToTodayRow();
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
    this.addSeparator();

    if (writer) {
      this.focusableItems.push(
        this.createMenuRow('Copy ID', 'fingerprint', () => {
          void this.copyTaskId(writer, task);
        }),
      );

      const anchorSupported =
        !task.isTableTask &&
        !task.path.toLowerCase().endsWith('.org') &&
        task.sourceFormat !== 'org' &&
        task.sourceFormat !== 'code-comment';
      this.focusableItems.push(
        this.createMenuRow(
          anchorSupported ? 'Copy anchor' : 'Copy anchor (Markdown only)',
          'link',
          () => {
            if (anchorSupported) void this.copyTaskAnchor(writer, task);
            else
              new Notice('Block anchors are available for Markdown tasks only');
          },
        ),
      );
      const blockerReference = await this.readClipboardDependency(task);
      if (blockerReference) {
        this.focusableItems.push(
          this.createMenuRow('Add copied link as blocker', 'git-branch', () => {
            void this.addBlockerFromClipboard(task, blockerReference);
          }),
        );
      }
    }

    if (canCompleteAnyway) {
      this.focusableItems.push(
        this.createMenuRow('Complete anyway', 'unlock', () => {
          void this.callbacks.onCompleteAnyway?.(task);
          this.hide();
        }),
      );
    }
  }

  private async copyTaskId(writer: TaskWriter, task: Task): Promise<void> {
    const result = await writer.ensureTaskId(task);
    if (result.status !== 'success' || !result.identity) {
      new Notice(result.reason ?? 'Failed to create a task ID');
      return;
    }
    try {
      await navigator.clipboard.writeText(result.identity);
      new Notice('Task ID copied');
    } catch {
      new Notice('Task ID saved, but copying to the clipboard failed');
    }
    this.hide();
  }

  private async copyTaskAnchor(writer: TaskWriter, task: Task): Promise<void> {
    const result = await writer.ensureBlockAnchor(task);
    if (result.status !== 'success' || !result.link) {
      new Notice(result.reason ?? 'Failed to create a block anchor');
      return;
    }
    try {
      await navigator.clipboard.writeText(result.link);
      new Notice('Task anchor link copied');
    } catch {
      new Notice('Anchor saved, but copying to the clipboard failed');
    }
    this.hide();
  }

  /**
   * Read the clipboard and return the one dependency reference it holds,
   * or null when it does not hold exactly one ID or file-qualified block link
   * that resolves to exactly one collected task.
   */
  private async readClipboardDependency(task: Task): Promise<string | null> {
    let text: string;
    try {
      text = (await navigator.clipboard.readText()).trim();
    } catch {
      return null;
    }
    if (!text) return null;
    const parsed = parseDependencyValue(text, 'markdown');
    if (parsed.references.length !== 1 || parsed.issues.length > 0) {
      return null;
    }
    const reference = parsed.references[0];
    const dependency = parseDependencyReference(reference, 'markdown');
    if (dependency.kind !== 'id' && dependency.kind !== 'markdown-anchor') {
      return null;
    }
    return this.resolveDependencyTargets(reference, task).length === 1
      ? reference
      : null;
  }

  /**
   * The collected tasks a dependency reference names: an ID match, or a
   * file-qualified block link resolved through Obsidian's link cache.
   */
  private resolveDependencyTargets(reference: string, task: Task): Task[] {
    const tasks = this.taskStateManager?.getTasks() ?? [];
    const dependency = parseDependencyReference(reference, 'markdown');
    if (dependency.kind === 'id') {
      return tasks.filter((candidate) => candidate.id === dependency.id);
    }
    if (dependency.kind === 'markdown-anchor') {
      const destination = this.app.metadataCache.getFirstLinkpathDest(
        dependency.path,
        task.path,
      );
      return tasks.filter(
        (candidate) =>
          candidate.path === destination?.path &&
          candidate.embedReference === `^${dependency.anchor}`,
      );
    }
    return [];
  }

  private async addBlockerFromClipboard(
    task: Task,
    reference: string,
  ): Promise<void> {
    const coordinator = this.config.taskUpdateCoordinator;
    if (!coordinator) {
      new Notice('Dependency updates are not ready yet');
      return;
    }
    if (this.resolveDependencyTargets(reference, task).length !== 1) {
      new Notice('Dependency does not resolve to exactly one task');
      return;
    }
    const result = await coordinator.updateTaskDependency(task, 'add', [
      reference,
    ]);
    if (result.status !== 'applied') {
      new Notice(
        result.status === 'failed' && result.reason
          ? result.reason
          : 'Failed to add the blocker',
      );
      return;
    }
    new Notice('Blocker added');
    this.hide();
  }

  private async buildCopyToTodayRow(): Promise<void> {
    if (!this.containerEl || !this.task) return;

    // Only show if daily notes plugin is enabled
    if (!(await isDailyNotesPluginEnabled(this.app))) {
      return;
    }

    const row = this.createMenuRow('Copy to today', 'clipboard-paste', () => {
      if (this.task) {
        void this.callbacks.onCopyTaskToToday(this.task);
      }
      this.hide();
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private async buildMoveToTodayRow(): Promise<void> {
    if (!this.containerEl || !this.task) return;

    // Only show if daily notes plugin is enabled
    if (!(await isDailyNotesPluginEnabled(this.app))) {
      return;
    }

    const row = this.createMenuRow('Move to today', 'arrow-right', () => {
      if (this.task) {
        void this.callbacks.onMoveTaskToToday(this.task);
      }
      this.hide();
    });
    row.setAttribute('role', 'menuitem');
    this.focusableItems.push(row);
  }

  private async buildMigrateToTodayRow(): Promise<void> {
    if (!this.containerEl || !this.task) return;

    // Only show if daily notes plugin is enabled AND migrate state keyword is set
    if (!(await isDailyNotesPluginEnabled(this.app))) {
      return;
    }

    // Check if migrate state keyword is configured
    if (!this.config.migrateToTodayState) {
      return;
    }

    const row = this.createMenuRow('Migrate to today', 'arrow-up-right', () => {
      if (this.task) {
        void this.callbacks.onMigrateTaskToToday(this.task);
      }
      this.hide();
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
    if (!this.containerEl) {
      throw new Error('Container element not initialized');
    }

    const row = this.containerEl.createDiv({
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
    if (!this.containerEl) return;
    this.containerEl.createDiv({
      cls: 'menu-separator',
    });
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
