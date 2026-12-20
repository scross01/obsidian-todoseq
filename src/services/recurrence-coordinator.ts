/**
 * RecurrenceCoordinator provides centralized coordination for recurrence updates.
 *
 * This class schedules delayed recurrence updates for completed recurring tasks,
 * preventing duplicate updates via timeout cancellation. It also owns the
 * recurrence date math (calculating next scheduled/deadline dates + warning
 * period carry-over on repeats).
 */

import { Task, WarningPeriodInfo } from '../types/task';
import { getTaskKey } from '../utils/task-utils';
import {
  hasStableTaskIdentity,
  selectTaskByStableIdentity,
  taskIdentityMatches,
} from '../utils/task-identity';
import { TaskStateManager } from './task-state-manager';
import { TaskUpdateCoordinator } from './task-update-coordinator';
import { App, TFile } from 'obsidian';
import type TodoTracker from '../main';
import { KeywordManager } from '../utils/keyword-manager';
import { calculateNextRepeatDate } from '../utils/date-repeater';
import {
  findDateLineWithParser,
  getTaskIndent,
  parseTableCells,
} from '../utils/task-line-utils';

/**
 * Result of a recurrence date calculation (pure math, no I/O).
 * Returned by `calculateNextDates`.
 */
export interface RecurrenceDateCalculationResult {
  /** Whether any changes were made */
  updated: boolean;
  /** The new scheduled date (if updated) */
  newScheduledDate?: Date;
  /** The new deadline date (if updated) */
  newDeadlineDate?: Date;
  /** The effective warning period for the new scheduled date */
  newScheduledWarningPeriod?: WarningPeriodInfo | null;
  /** The effective warning period for the new deadline date */
  newDeadlineWarningPeriod?: WarningPeriodInfo | null;
}

/**
 * Minimal parser shape needed for date line detection inside recurrence updates.
 * Structural type — any object satisfying this shape (e.g. the vault scanner's
 * main task parser) is accepted without an explicit import of a heavy interface.
 */
export interface RecurrenceDateLineParser {
  getDateLineType: (
    line: string,
    indent: string,
  ) => 'scheduled' | 'deadline' | 'closed' | null;
  /** Full-note parse used to prove which live row the recurrence targets. */
  parseFile?: (content: string, path: string, file?: TFile) => Task[];
}

/**
 * Result of a recurrence update operation (orchestration result).
 * Returned by `performRecurrenceUpdate`.
 */
export interface RecurrenceUpdateResult {
  /** Whether the update was successful */
  success: boolean;
  /** Error message if the update failed */
  error?: string;
}

/**
 * Configuration options for RecurrenceCoordinator.
 */
export interface RecurrenceCoordinatorOptions {
  /** Default delay for recurrence updates in milliseconds (default: 50) */
  defaultDelayMs?: number;
}

/**
 * RecurrenceCoordinator manages all recurrence-related operations.
 *
 * This class:
 * - Schedules delayed recurrence updates for completed recurring tasks
 * - Prevents duplicate recurrence updates via timeout cancellation
 * - Calculates next scheduled/deadline dates and carries warning periods
 *   forward across repeats (preserving `-Nd`, stripping first-only `--Nd`)
 * - Provides a single entry point for recurrence operations
 *
 * Usage:
 * ```typescript
 * const coordinator = new RecurrenceCoordinator(plugin, taskStateManager);
 *
 * // Schedule a recurrence update for a completed task
 * coordinator.scheduleRecurrence(task, 50);
 * ```
 */
export class RecurrenceCoordinator {
  private recurrenceTimeouts: Map<string, number> = new Map();
  private readonly defaultDelayMs: number;
  private taskUpdateCoordinator: TaskUpdateCoordinator | null = null;

  constructor(
    private plugin: TodoTracker,
    private taskStateManager: TaskStateManager,
    private keywordManager: KeywordManager,
    options: RecurrenceCoordinatorOptions = {},
  ) {
    this.defaultDelayMs = options.defaultDelayMs ?? 50;
  }

  /**
   * Set the TaskUpdateCoordinator reference.
   * This is called after construction to avoid circular dependency.
   */
  setTaskUpdateCoordinator(coordinator: TaskUpdateCoordinator): void {
    this.taskUpdateCoordinator = coordinator;
  }

  /**
   * Update the keyword manager (called when settings change).
   */
  setKeywordManager(keywordManager: KeywordManager): void {
    this.keywordManager = keywordManager;
  }

  private get app(): App {
    return this.plugin.app;
  }

  private async getFileContent(path: string): Promise<string> {
    // Prefer the live editor buffer; reading disk inside the 50 ms
    // recurrence window would overwrite the user's unsaved edits.
    const workspace = this.app.workspace;
    if (workspace) {
      for (const leaf of workspace.getLeavesOfType('markdown')) {
        const view = leaf?.view as unknown as
          | {
              file?: { path?: string };
              getMode: () => string;
              editor?: { getValue: () => string };
            }
          | null
          | undefined;
        if (!view || view.file?.path !== path) continue;
        if (view.getMode() !== 'source') continue;
        const buffer = view.editor?.getValue?.();
        if (typeof buffer === 'string') return buffer;
      }
    }

    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) return this.app.vault.read(file);
    throw new Error(`File not found: ${path}`);
  }

  /**
   * Schedule a recurrence update for a task.
   *
   * @param task - The task to schedule recurrence for
   * @param delayMs - Delay in milliseconds
   */
  scheduleRecurrence(task: Task, delayMs: number = this.defaultDelayMs): void {
    const key = getTaskKey(task);

    // Cancel any existing timeout for this task
    this.cancelRecurrence(task);

    // Schedule the update
    const timeout = window.setTimeout(() => {
      this.recurrenceTimeouts.delete(key);
      void this.performRecurrenceUpdate(task);
    }, delayMs);

    this.recurrenceTimeouts.set(key, timeout);
  }

  /**
   * Cancel a pending recurrence update for a task.
   *
   * @param task - The task to cancel recurrence for
   */
  cancelRecurrence(task: Task): void {
    const key = getTaskKey(task);
    const timeout = this.recurrenceTimeouts.get(key);

    if (timeout) {
      window.clearTimeout(timeout);
      this.recurrenceTimeouts.delete(key);
    }
  }

  /**
   * Calculate the next recurrence dates for a task (pure math, no I/O).
   *
   * @param task - The task to calculate recurrence for
   * @param fileContent - The full file content as lines
   * @param parser - The task parser for date line detection
   * @returns RecurrenceDateCalculationResult with updated flag and new dates
   */
  calculateNextDates(
    task: Task,
    fileContent: string[],
    parser: RecurrenceDateLineParser,
  ): RecurrenceDateCalculationResult {
    const lines = [...fileContent]; // Create a copy to avoid mutating input
    const taskIndent = getTaskIndent(task);

    const now = new Date();
    let newScheduledDate: Date | null = null;
    let newDeadlineDate: Date | null = null;

    // Table-cell tasks keep their dates INLINE (<br>SCHEDULED: <date>
    // inside the row) — there are no date lines below the task, and
    // scanning below the row would risk matching the NEXT task's date
    // lines. The row itself is the only source of truth for cells.
    const isCellTask = task.isTableTask && task.tableCell != null;
    // Anchor inline-segment parsing to THIS task's cell: a row can carry
    // several task cells, each with its own <br>SCHEDULED / <br>DEADLINE
    // segments, so the first match in the row may be a sibling's.
    const inlineCellSource = isCellTask
      ? (parseTableCells(lines[task.line] ?? '')[
          task.tableCell?.cellIndex ?? -1
        ]?.content ?? '')
      : '';

    // Find SCHEDULED and DEADLINE line indices using the shared utility
    // (line tasks only — cells resolve their dates from the row above)
    const scheduledLineIndex =
      !isCellTask && task.scheduledDateRepeat != null
        ? findDateLineWithParser(
            lines,
            task.line + 1,
            'SCHEDULED',
            taskIndent,
            parser,
            this.keywordManager,
          )
        : -1;
    const deadlineLineIndex =
      !isCellTask && task.deadlineDateRepeat != null
        ? findDateLineWithParser(
            lines,
            task.line + 1,
            'DEADLINE',
            taskIndent,
            parser,
            this.keywordManager,
          )
        : -1;

    // Parse and calculate next dates for SCHEDULED (date line, or inline
    // cell segment)
    if (task.scheduledDateRepeat != null) {
      const date =
        scheduledLineIndex >= 0
          ? this.parseDateFromLine(lines[scheduledLineIndex])
          : isCellTask
            ? this.parseInlineCellDate(inlineCellSource, 'SCHEDULED')
            : null;
      if (date) {
        newScheduledDate = calculateNextRepeatDate(
          date,
          task.scheduledDateRepeat,
          now,
        );
      }
    }

    // Parse and calculate next dates for DEADLINE (date line, or inline
    // cell segment)
    if (task.deadlineDateRepeat != null) {
      const date =
        deadlineLineIndex >= 0
          ? this.parseDateFromLine(lines[deadlineLineIndex])
          : isCellTask
            ? this.parseInlineCellDate(inlineCellSource, 'DEADLINE')
            : null;
      if (date) {
        newDeadlineDate = calculateNextRepeatDate(
          date,
          task.deadlineDateRepeat,
          now,
        );
      }
    }

    // If no dates need updating, return early
    if (!newScheduledDate && !newDeadlineDate) {
      return { updated: false };
    }

    // Determine warning periods for next occurrence:
    // -Nd (non-firstOnly) is preserved across repeats
    // --Nd (isFirstOnly) is stripped after first occurrence → null triggers stripping in coordinator
    return {
      updated: true,
      newScheduledDate: newScheduledDate ?? undefined,
      newDeadlineDate: newDeadlineDate ?? undefined,
      newScheduledWarningPeriod: newScheduledDate
        ? task.scheduledWarningPeriod?.isFirstOnly
          ? null
          : task.scheduledWarningPeriod
        : undefined,
      newDeadlineWarningPeriod: newDeadlineDate
        ? task.deadlineWarningPeriod?.isFirstOnly
          ? null
          : task.deadlineWarningPeriod
        : undefined,
    };
  }

  /** A completed recurring row may differ only by its checkbox state. */
  private lineMatchesCapturedTask(line: string, task: Task): boolean {
    if (line === task.rawText) return true;
    const normalizeCheckbox = (value: string): string =>
      value.replace(/\[[ xX]\]/g, '[ ]');
    return normalizeCheckbox(line) === normalizeCheckbox(task.rawText);
  }

  /** Select one live row, requiring uniqueness when identity is absent. */
  private selectCurrentTask(
    candidates: readonly Task[],
    task: Task,
  ): Task | null {
    const atLine = candidates.filter(
      (candidate) => candidate.line === task.line,
    );
    if (
      atLine.length === 1 &&
      taskIdentityMatches(atLine[0], task) &&
      (hasStableTaskIdentity(task) ||
        candidates.filter((candidate) => candidate.text === task.text)
          .length === 1)
    ) {
      return atLine[0];
    }

    const byIdentity = selectTaskByStableIdentity(candidates, task);
    if (byIdentity) return byIdentity;

    if (hasStableTaskIdentity(task)) return null;

    const byText = candidates.filter((candidate) =>
      taskIdentityMatches(candidate, task),
    );
    return byText.length === 1 ? byText[0] : null;
  }

  /**
   * Resolve the live row. A parser without full-note parsing is a compatibility
   * fixture only; production parsers always provide parseFile.
   */
  private resolveCurrentTask(
    task: Task,
    content: string,
    parser: RecurrenceDateLineParser,
  ): Task | null {
    const scope = (candidate: Task): boolean =>
      candidate.path === task.path &&
      (candidate.tableCell?.cellIndex ?? null) ===
        (task.tableCell?.cellIndex ?? null);

    const file = this.app.vault.getAbstractFileByPath(task.path);
    const parsed =
      file instanceof TFile
        ? parser.parseFile?.(content, task.path, file)
        : parser.parseFile?.(content, task.path);
    if (parsed) {
      return this.selectCurrentTask(parsed.filter(scope), task);
    }

    const stored = this.selectCurrentTask(
      (this.taskStateManager.getTasks() ?? []).filter(scope),
      task,
    );
    if (stored) return stored;

    if (hasStableTaskIdentity(task)) return null;
    const capturedLine = content.split('\n')[task.line] ?? '';
    return this.lineMatchesCapturedTask(capturedLine, task) ? task : null;
  }

  /**
   * Perform recurrence update: advance dates and reset to inactive state.
   *
   * @param task - The task to update
   * @returns Promise resolving to the update result
   */
  async performRecurrenceUpdate(task: Task): Promise<RecurrenceUpdateResult> {
    const defaultInactive = this.keywordManager.getDefaultInactive();

    // Check if task has repeating dates that need updating
    const hasScheduledRepeat = task.scheduledDateRepeat != null;
    const hasDeadlineRepeat = task.deadlineDateRepeat != null;

    if (!hasScheduledRepeat && !hasDeadlineRepeat) {
      return {
        success: false,
        error: 'Task has no repeat dates',
      };
    }

    try {
      // Read the file for recurrence date calculation
      // Use getFileContent to read from vault for latest content
      const content = await this.getFileContent(task.path);
      const lines = content.split('\n');

      // Get parser from vault scanner
      const vaultScanner = (
        this.app as unknown as {
          plugins: {
            getPlugin: (id: string) => {
              vaultScanner?: {
                getParser: () => RecurrenceDateLineParser | null;
                getParserForPath?: (
                  path: string,
                ) => RecurrenceDateLineParser | null;
              } | null;
            } | null;
          };
        }
      ).plugins.getPlugin('todoseq');
      const scanner = vaultScanner?.vaultScanner;
      const parser = scanner?.getParserForPath
        ? scanner.getParserForPath(task.path)
        : scanner?.getParser();

      if (!parser) {
        return {
          success: false,
          error: 'Parser not available for recurrence update',
        };
      }

      if (!parser.parseFile && task.line >= lines.length) {
        return {
          success: false,
          error: 'Task line out of bounds',
        };
      }

      // Rapid cycling inside the 50 ms recurrence window can stale the closure
      // snapshot, and a queued same-file edit can move the row. Resolve by
      // identity or content before writing, keeping the trigger's date fields.
      const storedTask = this.resolveCurrentTask(task, content, parser);
      let taskForUpdate: Task = task;
      if (
        storedTask &&
        (storedTask.line !== task.line || storedTask.rawText !== task.rawText)
      ) {
        // Trigger's date/repeat fields anchor the recurrence math; stored-task
        // content (rawText, state, tags, etc.) overlays on top so the
        // write-back reflects what the file actually shows now.
        taskForUpdate = {
          ...storedTask,
          scheduledDate: task.scheduledDate,
          scheduledDateRepeat: task.scheduledDateRepeat,
          scheduledWarningPeriod: task.scheduledWarningPeriod,
          deadlineDate: task.deadlineDate,
          deadlineDateRepeat: task.deadlineDateRepeat,
          deadlineWarningPeriod: task.deadlineWarningPeriod,
          closedDate: task.closedDate,
          startedDate: task.startedDate,
          dailyNoteDate: task.dailyNoteDate,
          // Defend against a parser defect leaving text undefined.
          text: storedTask.text ?? task.text,
        };
      }

      if (taskForUpdate.line >= lines.length) {
        return {
          success: false,
          error: 'Task line out of bounds',
        };
      }

      if (!storedTask) {
        // Never write at a captured line when the live note cannot prove the
        // target. Failing here is safer than advancing a sibling.
        return {
          success: false,
          error: 'Task moved before recurrence update',
        };
      }

      // Calculate next recurrence dates (pure math)
      const dateResult = this.calculateNextDates(taskForUpdate, lines, parser);

      if (!dateResult.updated) {
        return {
          success: false,
          error: 'No dates needed updating',
        };
      }

      // Use TaskUpdateCoordinator to update the task
      // This ensures all updates go through the unified flow
      // Warning periods are determined here (preserves -Nd, strips --Nd)
      if (!this.taskUpdateCoordinator) {
        throw new Error(
          'RecurrenceCoordinator used before setTaskUpdateCoordinator()',
        );
      }
      const outcome = await this.taskUpdateCoordinator.updateTaskRecurrence(
        taskForUpdate,
        {
          // undefined means "this date is unchanged" and null means "delete";
          // the writer relies on that distinction, so never coerce one to the
          // other when forwarding the calculation result.
          newScheduledDate: dateResult.newScheduledDate,
          newDeadlineDate: dateResult.newDeadlineDate,
          newScheduledRepeat: taskForUpdate.scheduledDateRepeat,
          newDeadlineRepeat: taskForUpdate.deadlineDateRepeat,
          newScheduledWarningPeriod: dateResult.newScheduledWarningPeriod,
          newDeadlineWarningPeriod: dateResult.newDeadlineWarningPeriod,
          newStateForRecurrence: defaultInactive,
        },
      );

      if (outcome.status !== 'applied') {
        return {
          success: false,
          error:
            outcome.status === 'failed'
              ? (outcome.reason ?? 'Recurrence update failed')
              : outcome.status === 'refused'
                ? 'Recurrence update was refused'
                : 'Task not found for recurrence update',
        };
      }

      return {
        success: true,
      };
    } catch (error) {
      console.error(
        '[RecurrenceCoordinator] Failed to perform recurrence update:',
        error,
      );
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Parse a date from an inline table-cell date segment, e.g.
   * "…<br>SCHEDULED: <2026-10-15 Thu .+1d>…". Returns null when the
   * content carries no such segment.
   *
   * @param line - The cell content (or line text) to search
   * @param dateType - Which inline segment to extract
   * @returns The parsed date or null if the segment is absent
   */
  private parseInlineCellDate(
    line: string,
    dateType: 'SCHEDULED' | 'DEADLINE',
  ): Date | null {
    const match = line.match(
      new RegExp(`<br\\s*/?>\\s*${dateType}:\\s*<([^>]+)>`, 'i'),
    );
    if (!match) return null;
    return this.parseDateFromLine(`<${match[1]}>`);
  }

  /**
   * Parse a date from a date line.
   * Extracts the date from angle brackets in the line.
   *
   * @param line - The date line (e.g., "SCHEDULED: <2026-03-10>")
   * @returns The parsed date or null if not found
   */
  private parseDateFromLine(line: string): Date | null {
    // Match dates like <2026-03-10>, <2026-03-10 Tue>, <2026-03-10 11:30>, <2026-03-10 Tue 11:30>
    const dateMatch = line.match(
      /<(\d{4}-\d{2}-\d{2})(?: [A-Za-z]{3})?(?: (\d{1,2}:\d{2}))?/,
    );
    if (!dateMatch) {
      return null;
    }

    const [, dateStr, timeStr] = dateMatch;
    const [year, month, day] = dateStr.split('-').map(Number);

    if (timeStr) {
      const [hours, minutes] = timeStr.split(':').map(Number);
      return new Date(year, month - 1, day, hours, minutes);
    }

    return new Date(year, month - 1, day);
  }

  /**
   * Clean up all pending recurrence updates.
   */
  destroy(): void {
    for (const timeout of this.recurrenceTimeouts.values()) {
      window.clearTimeout(timeout);
    }
    this.recurrenceTimeouts.clear();
  }
}
