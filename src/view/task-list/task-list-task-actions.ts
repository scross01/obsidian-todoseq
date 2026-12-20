import { Notice, TFile } from 'obsidian';
import type TodoTracker from '../../main';
import type { Task, DateRepeatInfo, WarningPeriodInfo } from '../../types/task';
import type { TaskTransferResult } from '../../services/task-writer';
import type { TaskStateTransitionManager } from '../../services/task-state-transition-manager';
import type { TaskStateManager } from '../../services/task-state-manager';
import type {
  TaskUpdateCoordinator,
  TaskUpdateOutcome,
} from '../../services/task-update-coordinator';
import { showReferenceRepairNotice } from '../components/reference-repair-notice';
import { TaskContextMenu } from '../components/task-context-menu';
import {
  getTodayDailyNote,
  isTaskOnTodayDailyNote,
} from '../../utils/daily-note-utils';
import { readTaskBlockFromVault } from '../../utils/task-sub-bullets';

export interface TaskListTaskActionsDeps {
  getPlugin(): TodoTracker;
  getCoordinator(): TaskUpdateCoordinator | null;
  getStateManager(): TaskStateTransitionManager;
  getTaskStateManager(): TaskStateManager;
}

/**
 * Task mutations triggered from the Task List view: context-menu callbacks,
 * state cycling and copy/move/migrate-to-today transfers.
 */
export class TaskListTaskActions {
  constructor(private readonly deps: TaskListTaskActionsDeps) {}

  getContextMenuSharedCallbacks() {
    return {
      onPriorityChange: (task: Task, priority: 'high' | 'med' | 'low' | null) =>
        this.handlePriorityChange(task, priority),
      onScheduledDateChange: (
        task: Task,
        date: Date | null,
        repeat?: DateRepeatInfo | null,
        warningPeriod?: WarningPeriodInfo | null,
      ) =>
        this.handleScheduledDateChange(
          task,
          date,
          repeat ?? null,
          warningPeriod ?? null,
        ),
      onDeadlineDateChange: (
        task: Task,
        date: Date | null,
        repeat?: DateRepeatInfo | null,
        warningPeriod?: WarningPeriodInfo | null,
      ) =>
        this.handleDeadlineDateChange(
          task,
          date,
          repeat ?? null,
          warningPeriod ?? null,
        ),
      onCompleteAnyway: (task: Task) => {
        const taskStateManager = this.deps.getTaskStateManager();
        const current =
          taskStateManager.findTaskByPathAndLine(
            task.path,
            task.line,
            task.tableCell?.cellIndex,
          ) ?? task;
        const target = this.deps
          .getStateManager()
          .getNextCompletedOrArchivedState(current.state);
        return this.deps.getCoordinator()?.updateTask({
          task: current,
          type: 'state',
          source: 'task-list',
          newState: target,
          forceCompletion: true,
        });
      },
    };
  }

  /**
   * Handle priority change from context menu.
   * Uses TaskUpdateCoordinator for optimistic UI updates.
   */
  async handlePriorityChange(
    task: Task,
    priority: 'high' | 'med' | 'low' | null,
  ): Promise<void> {
    const coordinator = this.deps.getCoordinator();
    if (!coordinator) {
      console.error('TODOseq: TaskUpdateCoordinator not available');
      return;
    }

    try {
      // Get the current task from state manager to ensure we have the latest data
      // The task parameter might be stale if the task was updated previously
      const currentTask = this.deps
        .getTaskStateManager()
        .findTaskByPathAndLine(task.path, task.line, task.tableCell?.cellIndex);
      if (!currentTask) {
        console.error('TODOseq: Task not found in state manager');
        return;
      }

      // Use the centralized coordinator for the update
      // This handles optimistic updates, file writes, and embed refreshes
      await coordinator.updateTaskPriority(currentTask, priority);
    } catch (error) {
      console.error('TODOseq: Failed to update task priority:', error);
    }
  }

  /**
   * Handle scheduled date change from context menu.
   * Uses TaskUpdateCoordinator for optimistic UI updates.
   */
  async handleScheduledDateChange(
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<void> {
    const coordinator = this.deps.getCoordinator();
    if (!coordinator) {
      console.error('TODOseq: TaskUpdateCoordinator not available');
      return;
    }

    try {
      // Get the current task from state manager to ensure we have the latest data
      // The task parameter might be stale if the task was updated previously
      const currentTask = this.deps
        .getTaskStateManager()
        .findTaskByPathAndLine(task.path, task.line, task.tableCell?.cellIndex);
      if (!currentTask) {
        console.error('TODOseq: Task not found in state manager');
        return;
      }

      // Use the centralized coordinator for the update
      // This handles optimistic updates, file writes, and embed refreshes
      await coordinator.updateTaskScheduledDate(
        currentTask,
        date,
        repeat,
        warningPeriod,
      );
    } catch (error) {
      console.error('TODOseq: Failed to update scheduled date:', error);
    }
  }

  /**
   * Handle deadline date change from context menu.
   * Uses TaskUpdateCoordinator for optimistic UI updates.
   */
  async handleDeadlineDateChange(
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<void> {
    const coordinator = this.deps.getCoordinator();
    if (!coordinator) {
      console.error('TODOseq: TaskUpdateCoordinator not available');
      return;
    }

    try {
      // Get the current task from state manager to ensure we have the latest data
      // The task parameter might be stale if the task was updated previously
      const currentTask = this.deps
        .getTaskStateManager()
        .findTaskByPathAndLine(task.path, task.line, task.tableCell?.cellIndex);
      if (!currentTask) {
        console.error('TODOseq: Task not found in state manager');
        return;
      }

      // Use the centralized coordinator for the update
      // This handles optimistic updates, file writes, and embed refreshes
      await coordinator.updateTaskDeadlineDate(
        currentTask,
        date,
        repeat,
        warningPeriod,
      );
    } catch (error) {
      console.error('TODOseq: Failed to update deadline date:', error);
    }
  }

  // Cycle state via NEXT_STATE - delegates to taskUpdateCoordinator
  async updateTaskState(
    task: Task,
    nextState: string,
  ): Promise<TaskUpdateOutcome | void> {
    const coordinator = this.deps.getCoordinator();
    if (!coordinator) {
      console.error('TODOseq: TaskUpdateCoordinator not available');
      return;
    }

    try {
      // Use unified updateTaskState method - handles fresh lookup, optimistic update,
      // file write, recurrence, line adjustment, and UI refresh. The outcome is
      // returned so the row's checkbox can restore itself after a refusal.
      return await coordinator.updateTaskState(task, nextState, 'task-list');
    } catch (error) {
      // Full refresh will be triggered by subscribe callback
      console.error('TODOseq: Failed to update task state:', error);
    }
  }

  /**
   * Copy task to clipboard in Org mode format (no indentation, bullets, or checkbox)
   * Format: TODO [#B] task text\nSCHEDULED <2026-03-07 Sat>\nDEADLINE <2026-03-07 Sat>
   */
  async copyTaskToClipboard(task: Task): Promise<void> {
    const allLines = await readTaskBlockFromVault(
      this.deps.getPlugin().app,
      task,
    );
    const textToCopy = allLines.join('\n');
    navigator.clipboard.writeText(textToCopy).then(
      () => {
        new Notice('Task copied to clipboard');
      },
      () => {
        new Notice('Failed to copy task');
      },
    );
  }

  /**
   * Copy, move or migrate a task into today's daily note through TaskWriter.
   */
  async transferTaskToToday(
    task: Task,
    action: 'copy' | 'move' | 'migrate',
  ): Promise<void> {
    const plugin = this.deps.getPlugin();
    const todayNote = await getTodayDailyNote(plugin.app);
    if (!todayNote) {
      new Notice('Failed to get or create today daily note');
      return;
    }
    if (isTaskOnTodayDailyNote(task, todayNote)) {
      new Notice('Task is already on today daily note');
      return;
    }
    const writer = plugin.taskEditor;
    if (!writer) {
      new Notice('Failed to write task');
      return;
    }
    const result = await writer.transferTask(task, todayNote, action);
    this.notifyTransfer(
      result,
      action === 'copy'
        ? 'Task copied to today daily note'
        : action === 'move'
          ? 'Task moved to today daily note'
          : 'Task migrated to today daily note',
    );
  }

  private notifyTransfer(
    result: TaskTransferResult,
    successMessage: string,
    overrides: { alreadyThere?: string; destinationFailed?: string } = {},
  ): void {
    switch (result.status) {
      case 'success':
        new Notice(successMessage);
        break;
      case 'already-there':
        new Notice(
          overrides.alreadyThere ?? 'Task is already on today daily note',
        );
        break;
      case 'stale-source':
        new Notice('Task has changed since the panel was refreshed');
        break;
      case 'destination-failed':
        new Notice(
          overrides.destinationFailed ?? 'Failed to write to today daily note',
        );
        break;
      case 'partial':
        new Notice('Task copied, but the original could not be updated');
        break;
      case 'partial-references': {
        const failed =
          result.referenceRepairs?.reduce(
            (total, report) => total + report.failed.length,
            0,
          ) ?? 0;
        showReferenceRepairNotice(
          this.deps.getPlugin().taskEditor,
          failed,
          result.unreadablePaths,
          result.referenceDiscoveryFailed,
        );
        break;
      }
    }
  }

  async copyTaskToToday(task: Task): Promise<void> {
    await this.transferTaskToToday(task, 'copy');
  }

  async moveTaskToToday(task: Task): Promise<void> {
    await this.transferTaskToToday(task, 'move');
  }

  async migrateTaskToToday(task: Task): Promise<void> {
    await this.transferTaskToToday(task, 'migrate');
  }

  /** Copy, move or migrate a task to any chosen note. */
  private async transferTaskToPage(
    task: Task,
    target: TFile,
    action: 'copy' | 'move' | 'migrate',
  ): Promise<void> {
    const writer = this.deps.getPlugin().taskEditor;
    if (!writer) {
      new Notice('Failed to write task');
      return;
    }
    const result = await writer.transferTask(task, target, action);
    const name = target.basename || target.path;
    const verb =
      action === 'copy'
        ? 'copied'
        : action === 'migrate'
          ? 'migrated'
          : 'moved';
    this.notifyTransfer(result, `Task ${verb} to ${name}`, {
      alreadyThere: 'Task is already in this note',
      destinationFailed: `Failed to write to ${name}`,
    });
  }

  async copyTaskToPage(task: Task, target: TFile): Promise<void> {
    await this.transferTaskToPage(task, target, 'copy');
  }

  async moveTaskToPage(task: Task, target: TFile): Promise<void> {
    await this.transferTaskToPage(task, target, 'move');
  }

  async migrateTaskToPage(task: Task, target: TFile): Promise<void> {
    await this.transferTaskToPage(task, target, 'migrate');
  }
}

export interface TaskContextMenuBuilderDeps {
  getPlugin(): TodoTracker;
  getTasks(): Task[];
  getTaskStateManager(): TaskStateManager;
  openTask(task: Task): void;
}

/** Build the Task List context menu wired to the view's task actions. */
export function createTaskListContextMenu(
  actions: TaskListTaskActions,
  deps: TaskContextMenuBuilderDeps,
): TaskContextMenu {
  const plugin = deps.getPlugin();
  const findFresh = (task: Task): Task | undefined =>
    deps.getTasks().find((t) => t.path === task.path && t.line === task.line);
  return new TaskContextMenu(
    {
      onGoToTask: (task) => deps.openTask(task),
      onCopyTask: (task) => {
        // Look up the fresh task from the current tasks array to get the latest state
        const freshTask = findFresh(task);
        if (freshTask) {
          void actions.copyTaskToClipboard(freshTask);
        }
      },
      onCopyTaskToToday: async (task) => {
        // Look up the fresh task from the current tasks array to get the latest state
        const freshTask = findFresh(task);
        if (freshTask) {
          await actions.copyTaskToToday(freshTask);
        }
      },
      onMoveTaskToToday: async (task) => {
        // Look up the fresh task from the current tasks array to get the latest state
        const freshTask = findFresh(task);
        if (freshTask) {
          await actions.moveTaskToToday(freshTask);
        }
      },
      onMigrateTaskToToday: async (task) => {
        // Look up the fresh task from the current tasks array to get the latest state
        const freshTask = findFresh(task);
        if (freshTask) {
          await actions.migrateTaskToToday(freshTask);
        }
      },
      onMoveTaskToPage: async (task, file) => {
        const freshTask = findFresh(task);
        if (freshTask) {
          await actions.moveTaskToPage(freshTask, file);
        }
      },
      onCopyTaskToPage: async (task, file) => {
        const freshTask = findFresh(task);
        if (freshTask) {
          await actions.copyTaskToPage(freshTask, file);
        }
      },
      onMigrateTaskToPage: async (task, file) => {
        const freshTask = findFresh(task);
        if (freshTask) {
          await actions.migrateTaskToPage(freshTask, file);
        }
      },
      ...actions.getContextMenuSharedCallbacks(),
    },
    {
      weekStartsOn: plugin.settings.weekStartsOn,
      migrateToTodayState: plugin.settings.migrateToTodayState,
      enforceBlockedTasks: plugin.settings.enforceBlockedTasks,
      taskWriter: plugin.taskEditor,
      dependencyManager: plugin.taskDependencyManager,
      taskUpdateCoordinator: plugin.taskUpdateCoordinator,
    },
    plugin.app,
    deps.getTaskStateManager(),
  );
}
