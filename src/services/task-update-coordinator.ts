/**
 * TaskUpdateCoordinator provides a centralized, unified way to handle all task updates
 * from any view (editor, reader, task list, embedded lists).
 *
 * ARCHITECTURE:
 * - Unified entry point: updateTask(context) handles all update types
 * - Convenience methods: updateTaskState, updateTaskScheduledDate, updateTaskDeadlineDate,
 *   updateTaskPriority, updateTaskRecurrence, updateTaskByPath (all delegate to updateTask)
 * - Sync phase (always completes): optimistic update, DOM manipulation, UI refresh
 * - Async phase (background): file write, conditional recurrence scheduling (for state updates with repeating dates), state finalization
 * - Per-task locking prevents race conditions from rapid updates
 * - Per-file queueing ensures serialized writes to same file
 *
 * This design ensures consistent behavior on both desktop and mobile.
 */
import { Task, DateRepeatInfo, WarningPeriodInfo } from '../types/task';
import type { DependencyReason } from '../types/task-dependency';
import { KeywordManager } from '../utils/keyword-manager';
import { getTaskKey } from '../utils/task-utils';
import {
  hasStableTaskIdentity,
  selectTaskByStableIdentity,
  taskIdentityMatches,
} from '../utils/task-identity';
import type TodoTracker from '../main';
import { TaskStateManager } from './task-state-manager';
import { TaskWriter } from './task-writer';
import { TFile, MarkdownView, Notice } from 'obsidian';
import { EditorView } from '@codemirror/view';
import { RecurrenceCoordinator } from './recurrence-coordinator';
import { TaskStateTransitionManager } from './task-state-transition-manager';
import { TaskDependencyManager } from './task-dependency-manager';
import {
  calculateTaskUrgency,
  getDefaultCoefficients,
  UrgencyContext,
  UrgencyCoefficients,
} from '../utils/task-urgency';
import type { StateTransitionSettings } from '../settings/settings-types';

/**
 * Types of task updates supported by the coordinator
 */
export type UpdateType =
  | 'state'
  | 'scheduled-date'
  | 'deadline-date'
  | 'priority'
  | 'closed-date'
  | 'recurrence'
  | 'dependency-reference';

/** Dependency-property mutation routed through the per-file write queue. */
export type DependencyReferenceAction =
  'add' | 'remove' | 'archive' | 'promote';

/**
 * Source of the update (for debugging/tracking)
 */
/**
 * Where an update originated.
 *
 * `archive-undo` is deliberately distinct from `task-list`: an archive undo
 * writes a *completed* keyword back onto a task that may well be recurring,
 * which is indistinguishable from the user re-completing it. Both the
 * rollover state substitution and recurrence scheduling are driven by "was a
 * completed keyword requested", so reusing `task-list` made undo roll the task
 * forward to its next occurrence instead of restoring the journaled line.
 */
export type UpdateSource =
  | 'editor'
  | 'reader'
  | 'task-list'
  | 'embedded'
  | 'archive-undo'
  | 'dependency';

class DependencyReferenceWriteError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'DependencyReferenceWriteError';
  }
}

/**
 * Typed result of a task update. Callers must be able to distinguish a write
 * that happened from one the blocked-completion gate refused, so a visible
 * control never keeps a state the file does not have.
 */
export type TaskUpdateOutcome =
  | { status: 'applied' }
  | { status: 'refused'; reasons: readonly DependencyReason[] }
  | { status: 'failed'; reason?: string }
  | { status: 'not-found' };

/**
 * Context object for a task update operation.
 * Contains all information needed to perform the update.
 */
export interface UpdateContext {
  /** The task to update */
  task: Task;
  /** Type of update being performed */
  type: UpdateType;
  /** Source of the update */
  source: UpdateSource;
  /** New state (for 'state' type updates) */
  newState?: string;
  /** New date (for date type updates) */
  newDate?: Date | null;
  /** New repeat info (for date type updates) */
  newRepeat?: DateRepeatInfo | null;
  /** New warning period (for date type updates) */
  newWarningPeriod?: WarningPeriodInfo | null;
  /** New priority (for 'priority' type updates) */
  newPriority?: 'high' | 'med' | 'low' | null;
  /** New scheduled date (for 'recurrence' type updates) */
  newScheduledDate?: Date | null;
  /** New deadline date (for 'recurrence' type updates) */
  newDeadlineDate?: Date | null;
  /** New scheduled repeat (for 'recurrence' type updates) */
  newScheduledRepeat?: DateRepeatInfo | null;
  /** New deadline repeat (for 'recurrence' type updates) */
  newDeadlineRepeat?: DateRepeatInfo | null;
  /** New scheduled warning period (for 'recurrence' type updates) */
  newScheduledWarningPeriod?: WarningPeriodInfo | null;
  /** New deadline warning period (for 'recurrence' type updates) */
  newDeadlineWarningPeriod?: WarningPeriodInfo | null;
  /** New state for recurrence (for 'recurrence' type updates) */
  newStateForRecurrence?: string;
  /** Dependency-property mutation for 'dependency-reference' updates. */
  dependencyAction?: DependencyReferenceAction;
  dependencyReferences?: readonly string[];
  /** Explicit user override for the blocked-completion gate. */
  forceCompletion?: boolean;
}

/**
 * Internal context used during update processing
 */
interface ProcessingContext {
  task: Task;
  type: UpdateType;
  source: UpdateSource;
  /** The state to write to the file (may differ from requested for recurring tasks) */
  newState: string;
  /** The original requested state - used for recurrence checking */
  originalNewState: string;
  newDate?: Date | null;
  newRepeat?: DateRepeatInfo | null;
  newWarningPeriod?: WarningPeriodInfo | null;
  newPriority?: 'high' | 'med' | 'low' | null;
  /** New scheduled date (for 'recurrence' type updates) */
  newScheduledDate?: Date | null;
  /** New deadline date (for 'recurrence' type updates) */
  newDeadlineDate?: Date | null;
  /** New scheduled repeat (for 'recurrence' type updates) */
  newScheduledRepeat?: DateRepeatInfo | null;
  /** New deadline repeat (for 'recurrence' type updates) */
  newDeadlineRepeat?: DateRepeatInfo | null;
  /** New scheduled warning period (for 'recurrence' type updates) */
  newScheduledWarningPeriod?: WarningPeriodInfo | null;
  /** New deadline warning period (for 'recurrence' type updates) */
  newDeadlineWarningPeriod?: WarningPeriodInfo | null;
  /** New state for recurrence (for 'recurrence' type updates) */
  newStateForRecurrence?: string;
  /** Dependency-property mutation for 'dependency-reference' updates. */
  dependencyAction?: DependencyReferenceAction;
  dependencyReferences?: readonly string[];
  /** Explicit user override for the blocked-completion gate. */
  forceCompletion?: boolean;
  filePath: string;
  fileLine: number;
  /**
   * Source-state fields captured BEFORE the sync phase's optimistic update.
   * performSyncPhase replaces the stored task (state/completed flipped to the
   * target) for instant UI feedback; the async file write must still classify
   * the transition from the PRE-transition values (e.g. to distinguish fresh
   * completion from completed → completed for CLOSED stamping). Captured for
   * state and recurrence updates, where the sync phase rewrites state.
   */
  originalSourceState?: {
    state: string;
    completed: boolean;
    closedDate: Date | null;
  };
  /** Generation captured when this request was made, before it queues. */
  fileRequestGeneration?: number;
}

/**
 * Internal wrapper for tracking pending task updates with timestamps.
 */
interface PendingUpdate {
  /** The promise for the update operation */
  promise: Promise<TaskUpdateOutcome>;
  /** Timestamp when the update was queued */
  timestamp: number;
}

/**
 * Internal wrapper for tracking pending file update queues with timestamps.
 */
interface PendingFileQueue {
  /** The promise for the file update queue */
  promise: Promise<unknown>;
  /** Timestamp when the queue was created */
  timestamp: number;
}

/**
 * Re-resolved queued target: a task when identified, null when a parsed live
 * file verified that it is absent, and undefined when verification was
 * unavailable. Only the last case may fall back to an already-resolved row.
 */
type QueuedSourceResolution = Task | null | undefined;

/**
 * Per-line fence map: true when the line is a fence delimiter or sits between
 * a matching pair of ``` / ~~~ fences. Used so keywordless rebase never lands
 * inside a code block.
 */
function linesInsideFencedCode(lines: readonly string[]): boolean[] {
  const inside = new Array<boolean>(lines.length);
  let open = false;
  let marker = '';
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^\s*(`{3,}|~{3,})/);
    if (match) {
      const fence = match[1];
      inside[i] = true;
      if (!open) {
        open = true;
        marker = fence[0];
      } else if (fence[0] === marker) {
        open = false;
        marker = '';
      }
      continue;
    }
    inside[i] = open;
  }
  return inside;
}

export class TaskUpdateCoordinator {
  private recurrenceCoordinator: RecurrenceCoordinator;
  private urgencyCoefficients: UrgencyCoefficients = getDefaultCoefficients();
  private transitionSettings?: StateTransitionSettings;
  public stateTransitionManager: TaskStateTransitionManager;

  /** Per-task locking: prevents race conditions from rapid updates to same task */
  private pendingTaskUpdates = new Map<string, PendingUpdate>();

  /** Per-file queueing: ensures serialized writes to same file */
  private fileUpdateQueues = new Map<string, PendingFileQueue>();

  /** Latest requested write per file, used to gate recovery publication. */
  private fileWriteGenerations = new Map<string, number>();

  /** Persisted per-file tasks after a failed write, used to rebase later edits. */
  private recoveredFileTasks = new Map<string, Task[]>();

  /** Cleanup interval for removing stale map entries */
  private cleanupInterval: number | null = null;

  /** Interval between cleanup runs (5 seconds) */
  private readonly CLEANUP_INTERVAL_MS = 5000;

  /** Timeout after which an entry is considered stale (30 seconds) */
  private readonly STALE_ENTRY_TIMEOUT_MS = 30000;

  constructor(
    private plugin: TodoTracker,
    private taskStateManager: TaskStateManager,
    private keywordManager: KeywordManager,
    private taskDependencyManager: TaskDependencyManager | null = null,
  ) {
    this.recurrenceCoordinator = new RecurrenceCoordinator(
      this.plugin,
      this.taskStateManager,
      this.keywordManager,
    );

    // Initialize cached state transition manager
    this.transitionSettings = this.plugin.settings?.stateTransitions;
    this.stateTransitionManager = new TaskStateTransitionManager(
      this.keywordManager,
      this.transitionSettings,
    );

    // Set the TaskUpdateCoordinator reference to avoid circular dependency
    this.recurrenceCoordinator.setTaskUpdateCoordinator(this);

    // Start periodic cleanup of stale map entries
    this.startCleanup();
  }

  /**
   * Update the urgency coefficients (called when settings change).
   */
  setUrgencyCoefficients(coefficients: UrgencyCoefficients): void {
    this.urgencyCoefficients = coefficients;
  }

  /**
   * Update the keyword manager (called when settings change).
   */
  setTaskDependencyManager(
    dependencyManager: TaskDependencyManager | null,
  ): void {
    this.taskDependencyManager = dependencyManager;
  }

  setKeywordManager(keywordManager: KeywordManager): void {
    this.keywordManager = keywordManager;
    this.recurrenceCoordinator.setKeywordManager(keywordManager);
    // Recreate state transition manager with new keyword manager but same transition settings
    this.stateTransitionManager = new TaskStateTransitionManager(
      keywordManager,
      this.transitionSettings,
    );
  }

  /**
   * Update the state transition manager (called when settings change).
   */
  setStateTransitionSettings(
    transitionSettings?: StateTransitionSettings,
  ): void {
    this.transitionSettings = transitionSettings;
    this.stateTransitionManager = new TaskStateTransitionManager(
      this.keywordManager,
      transitionSettings,
    );
  }

  /**
   * Get the state transition manager.
   * Returns the shared instance if available, otherwise creates a fallback.
   * This supports test environments where the coordinator may be partially initialized.
   */
  getStateTransitionManager(
    keywordManager: KeywordManager,
    transitionSettings?: StateTransitionSettings,
  ): TaskStateTransitionManager {
    if (this.stateTransitionManager) {
      return this.stateTransitionManager;
    }
    // Fallback for environments where the coordinator hasn't initialized the manager
    return new TaskStateTransitionManager(keywordManager, transitionSettings);
  }

  /** Reserve the next write generation for a file at request time. */
  private nextFileGeneration(filePath: string): number {
    const generation = (this.fileWriteGenerations.get(filePath) ?? 0) + 1;
    this.fileWriteGenerations.set(filePath, generation);
    return generation;
  }

  /**
   * UNIFIED ENTRY POINT: Update a task with any combination of changes.
   *
   * This is the SINGLE entry point for all task updates from any view.
   *
   * @param context - Update context containing task and change details
   * @returns Promise resolving when async phase is complete (for testing)
   */
  async updateTask(context: UpdateContext): Promise<TaskUpdateOutcome> {
    const refusal = this.refuseBlockedCompletion(context);
    if (refusal) return refusal;
    const procContext = this.buildProcessingContext(context);
    procContext.fileRequestGeneration = this.nextFileGeneration(
      procContext.filePath,
    );
    this.performSyncPhase(procContext);
    return this.queueAsyncPhase(procContext);
  }

  /**
   * Resolve one persisted row without trusting an optimistic projection.
   * The exact line/cell wins when its identity agrees; otherwise identity and
   * content relocation must be unique. Ambiguity is not a guess.
   */
  private selectVerifiedTask(
    candidates: readonly Task[],
    task: Task,
  ): Task | null {
    const scoped = candidates.filter(
      (candidate) =>
        candidate.path === task.path &&
        (candidate.tableCell?.cellIndex ?? null) ===
          (task.tableCell?.cellIndex ?? null),
    );

    const atLine = scoped.filter((candidate) => candidate.line === task.line);
    if (atLine.length === 1 && taskIdentityMatches(atLine[0], task)) {
      return atLine[0];
    }

    const byIdentity = selectTaskByStableIdentity(scoped, task);
    if (byIdentity) return byIdentity;

    if (hasStableTaskIdentity(task)) return null;

    const byContent = scoped.filter((candidate) =>
      taskIdentityMatches(candidate, task),
    );
    return byContent.length === 1 ? byContent[0] : null;
  }

  /**
   * Resolve the persisted row that a request targets. Optimistic projections
   * change completed/rawText, so identity is matched by id, table cell and
   * stable task text rather than trusting the projected source state.
   */
  private resolveCommittedTask(task: Task): Task | null {
    return this.selectVerifiedTask(
      this.taskStateManager.getCommittedTasks(),
      task,
    );
  }

  /** Read the parser's view of the live note, preferring an active editor. */
  private async liveFileTasks(path: string): Promise<Task[] | null> {
    const scanner = this.plugin.vaultScanner;
    const parser = scanner?.getParserForPath
      ? scanner.getParserForPath(path)
      : scanner?.getParser?.();
    const file = this.plugin.app.vault.getAbstractFileByPath?.(path);
    if (!parser || !(file instanceof TFile)) return null;

    try {
      const markdownView =
        this.plugin.app.workspace.getActiveViewOfType?.(MarkdownView);
      const content =
        markdownView?.file?.path === path && markdownView.editor
          ? markdownView.editor.getValue()
          : await this.plugin.app.vault.read(file);
      return parser.parseFile(content, path, file);
    } catch (error) {
      console.debug(
        '[TaskUpdateCoordinator] Could not verify the live task row:',
        error,
      );
      return null;
    }
  }

  /**
   * Re-resolve a queued completion or recurrence against the request's
   * identity after earlier writes. Recovery, committed state and live content
   * are all checked with the same verified-row rules; a position alone is not
   * identity.
   */
  private async resolveQueuedSourceTask(
    context: ProcessingContext,
    identity: Task,
  ): Promise<QueuedSourceResolution> {
    const recovered = this.recoveredFileTasks.get(context.filePath);
    if (recovered) {
      const match = this.selectVerifiedTask(recovered, identity);
      if (match) return match;
      // Recovery only reparses tasks. A keywordless line that is still the
      // request's raw source may still be verified against the note itself.
      if (this.isKeywordlessIdentity(identity)) {
        return this.resolveKeywordlessIdentity(identity);
      }
      // Recovery is persisted truth. If it cannot identify the request, a
      // position alone must not substitute whatever now occupies the line.
      return null;
    }

    if (context.source !== 'editor') {
      const committed = this.selectVerifiedTask(
        this.taskStateManager.getCommittedTasks(),
        identity,
      );
      if (committed) return committed;
    }

    const live = await this.liveFileTasks(identity.path);
    if (!live) return context.source === 'editor' ? identity : undefined;
    const match = this.selectVerifiedTask(live, identity);
    if (match) return match;
    // Keywordless lines never parse as tasks, so a cycle that introduces the
    // first keyword must verify its synthetic identity against the raw line.
    if (this.isKeywordlessIdentity(identity)) {
      return this.resolveKeywordlessIdentity(identity);
    }
    return null;
  }

  /** Synthetic first-keyword targets: no stable id/anchor and no keyword yet. */
  private isKeywordlessIdentity(identity: Task): boolean {
    return identity.state === '' && !hasStableTaskIdentity(identity);
  }

  /**
   * Verify a keywordless request by matching its raw source line. Returns the
   * identity (rebased if the line moved uniquely) or null when the note no
   * longer contains that exact line outside a fenced code block.
   */
  private async resolveKeywordlessIdentity(
    identity: Task,
  ): Promise<Task | null> {
    const file = this.plugin.app.vault.getAbstractFileByPath?.(identity.path);
    if (!(file instanceof TFile)) return null;

    let content: string;
    const markdownView =
      this.plugin.app.workspace.getActiveViewOfType?.(MarkdownView);
    if (markdownView?.file?.path === identity.path && markdownView.editor) {
      content = markdownView.editor.getValue();
    } else {
      try {
        content = await this.plugin.app.vault.read(file);
      } catch (error) {
        console.debug(
          '[TaskUpdateCoordinator] Could not verify keywordless line:',
          error,
        );
        return null;
      }
    }

    const lines = content.split('\n');
    const inFence = linesInsideFencedCode(lines);
    if (
      identity.line >= 0 &&
      identity.line < lines.length &&
      !inFence[identity.line] &&
      lines[identity.line] === identity.rawText
    ) {
      return identity;
    }

    // Unique rebase only: never substitute a same-string line that lives in a
    // fenced code block — parsed-task verification cannot hit that either.
    const matches: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (!inFence[i] && lines[i] === identity.rawText) matches.push(i);
    }
    if (matches.length === 1) {
      return { ...identity, line: matches[0] };
    }
    return null;
  }

  /**
   * The queued recurrence payload describes one occurrence. If the live row's
   * date or repeater changed while it waited, rolling it would overwrite the
   * user's edit or restore an obsolete repeater.
   */
  private recurrencePlanningInputMatches(
    context: ProcessingContext,
    sourceTask: Task,
  ): boolean {
    if (context.type !== 'recurrence') return true;
    if (
      context.newScheduledDate !== undefined &&
      (!this.sameDate(sourceTask.scheduledDate, context.task.scheduledDate) ||
        !this.sameRepeat(
          sourceTask.scheduledDateRepeat,
          context.task.scheduledDateRepeat,
        ) ||
        !this.sameWarningPeriod(
          sourceTask.scheduledWarningPeriod,
          context.task.scheduledWarningPeriod,
        ))
    ) {
      return false;
    }
    if (
      context.newDeadlineDate !== undefined &&
      (!this.sameDate(sourceTask.deadlineDate, context.task.deadlineDate) ||
        !this.sameRepeat(
          sourceTask.deadlineDateRepeat,
          context.task.deadlineDateRepeat,
        ) ||
        !this.sameWarningPeriod(
          sourceTask.deadlineWarningPeriod,
          context.task.deadlineWarningPeriod,
        ))
    ) {
      return false;
    }
    return true;
  }

  private sameDate(a: Date | null, b: Date | null): boolean {
    if (a === null || b === null) return a === b;
    return a.getTime() === b.getTime();
  }

  private sameRepeat(
    a: DateRepeatInfo | null,
    b: DateRepeatInfo | null,
  ): boolean {
    if (a === null || b === null) return a === b;
    return a.type === b.type && a.unit === b.unit && a.value === b.value;
  }

  private sameWarningPeriod(
    a: WarningPeriodInfo | null,
    b: WarningPeriodInfo | null,
  ): boolean {
    if (a === null || b === null) return a === b;
    return (
      a.value === b.value &&
      a.unit === b.unit &&
      a.isFirstOnly === b.isFirstOnly
    );
  }

  /** True when this request would move an incomplete task to completion. */
  private isCompletionRequest(context: UpdateContext): boolean {
    const sourceTask = this.resolveCommittedTask(context.task) ?? context.task;
    return (
      context.type === 'state' &&
      !!context.newState &&
      context.source !== 'archive-undo' &&
      !sourceTask.completed &&
      this.keywordManager.isCompleted(context.newState)
    );
  }

  /**
   * Refuse before any generation, journal or optimistic mutation when the
   * current authoritative dependency snapshot blocks completion.
   */
  private refuseBlockedCompletion(
    context: UpdateContext,
  ): Extract<TaskUpdateOutcome, { status: 'refused' }> | null {
    if (
      !this.isCompletionRequest(context) ||
      context.forceCompletion ||
      context.source === 'archive-undo' ||
      this.plugin.settings?.enforceBlockedTasks === false ||
      !this.taskDependencyManager
    ) {
      return null;
    }

    const sourceTask = this.resolveCommittedTask(context.task) ?? context.task;
    const key = getTaskKey(sourceTask);
    if (!this.taskDependencyManager.isBlocked(key)) return null;

    const reasons = this.taskDependencyManager.getBlockingReasons(key);
    this.announceRefusal(reasons);
    console.debug(
      `[TaskUpdateCoordinator] Refused completion for ${key}: ${reasons
        .map((reason) => reason.message)
        .join(' ')}`,
    );
    return { status: 'refused', reasons };
  }

  /** Shared refusal notice so the entry check and the pre-write recheck agree. */
  private announceRefusal(reasons: readonly DependencyReason[]): void {
    const detail = reasons.length
      ? reasons.map((reason) => reason.message).join(' ')
      : 'Resolve its BLOCKER references first.';
    new Notice(
      `Can't complete this task yet. ${detail} To override, use Complete anyway in the task menu or the command palette.`,
      8000,
    );
  }

  /**
   * Completion requests that must still be blocked before persistence. The
   * optimistic update marks the task complete in the state manager, so this
   * asks for its blocking reasons rather than the derived blocked set.
   */
  private recheckBlockedCompletion(
    context: ProcessingContext,
    task: Task,
  ): Extract<TaskUpdateOutcome, { status: 'refused' }> | null {
    if (
      context.type !== 'state' ||
      !context.originalNewState ||
      context.forceCompletion ||
      context.source === 'archive-undo' ||
      task.completed ||
      this.plugin.settings?.enforceBlockedTasks === false ||
      !this.taskDependencyManager ||
      !this.keywordManager.isCompleted(context.originalNewState)
    ) {
      return null;
    }

    const reasons = this.taskDependencyManager.getBlockingReasons(
      getTaskKey(task),
    );
    if (reasons.length === 0) return null;
    return { status: 'refused', reasons };
  }

  /** Restore persisted truth after a refusal that followed the sync phase. */
  private async recoverPersistedTasks(
    context: ProcessingContext,
    generation: number,
    fallbackTask?: Task,
  ): Promise<void> {
    const vault = this.plugin.app.vault as {
      getAbstractFileByPath?: (path: string) => unknown;
    };
    const file = vault.getAbstractFileByPath?.(context.filePath);
    const scanner = this.plugin.vaultScanner;
    if (scanner?.reconcileFileAfterFailedWrite) {
      const recovered = await scanner.reconcileFileAfterFailedWrite(
        context.filePath,
        file instanceof TFile ? file : null,
        () => this.fileWriteGenerations.get(context.filePath) === generation,
      );
      if (recovered) {
        this.recoveredFileTasks.set(context.filePath, recovered);
      }
    } else if (file instanceof TFile) {
      await scanner?.processIncrementalChange(file);
    } else if (fallbackTask) {
      const existing = this.taskStateManager.findTaskByPathAndLine(
        fallbackTask.path,
        fallbackTask.line,
        fallbackTask.tableCell?.cellIndex,
      );
      if (existing) {
        this.taskStateManager.updateTaskByPathAndLine(
          fallbackTask.path,
          fallbackTask.line,
          {
            rawText: fallbackTask.rawText,
            state: fallbackTask.state,
            completed: fallbackTask.completed,
            closedDate: fallbackTask.closedDate,
          },
          fallbackTask.tableCell?.cellIndex,
        );
        this.taskStateManager.notifySubscribers();
      }
    }
  }

  /**
   * Convenience method for updating task state.
   */
  async updateTaskState(
    task: Task,
    newState: string,
    source: UpdateSource = 'editor',
  ): Promise<TaskUpdateOutcome> {
    return this.updateTask({
      task,
      type: 'state',
      source,
      newState,
    });
  }

  /**
   * Convenience method for updating scheduled date.
   */
  async updateTaskScheduledDate(
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<TaskUpdateOutcome> {
    return this.updateTask({
      task,
      type: 'scheduled-date',
      source: 'task-list',
      newDate: date,
      newRepeat: repeat,
      newWarningPeriod: warningPeriod,
    });
  }

  /**
   * Convenience method for updating deadline date.
   */
  async updateTaskDeadlineDate(
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<TaskUpdateOutcome> {
    return this.updateTask({
      task,
      type: 'deadline-date',
      source: 'task-list',
      newDate: date,
      newRepeat: repeat,
      newWarningPeriod: warningPeriod,
    });
  }

  /**
   * Convenience method for updating task priority.
   */
  async updateTaskPriority(
    task: Task,
    newPriority: 'high' | 'med' | 'low' | null,
    source: UpdateSource = 'task-list',
  ): Promise<TaskUpdateOutcome> {
    return this.updateTask({
      task,
      type: 'priority',
      source,
      newPriority,
    });
  }

  /**
   * Convenience method for updating task recurrence.
   * Updates scheduled date, deadline date, and state for recurring tasks.
   */
  async updateTaskRecurrence(
    task: Task,
    options: {
      newScheduledDate?: Date | null;
      newDeadlineDate?: Date | null;
      newScheduledRepeat?: DateRepeatInfo | null;
      newDeadlineRepeat?: DateRepeatInfo | null;
      newScheduledWarningPeriod?: WarningPeriodInfo | null;
      newDeadlineWarningPeriod?: WarningPeriodInfo | null;
      newStateForRecurrence?: string;
    },
  ): Promise<TaskUpdateOutcome> {
    return this.updateTask({
      task,
      type: 'recurrence',
      source: 'task-list',
      ...options,
    });
  }

  /**
   * Mutate dependency properties through the same per-file queue as state and
   * date writes. The writer remains the only low-level content writer.
   */
  async updateTaskDependency(
    task: Task,
    action: DependencyReferenceAction,
    references: readonly string[],
    source: UpdateSource = 'dependency',
  ): Promise<TaskUpdateOutcome> {
    return this.updateTask({
      task,
      type: 'dependency-reference',
      source,
      dependencyAction: action,
      dependencyReferences: references,
    });
  }

  /**
   * Convenience method: Update task state by path and line.
   * If the task is not found (e.g., it is archived and therefore not
   * collected), re-parse it from the file so the change can still be written.
   */
  async updateTaskByPath(
    taskPath: string,
    taskLine: number,
    newState: string,
    source: UpdateSource = 'editor',
    cellIndex?: number,
  ): Promise<TaskUpdateOutcome> {
    let task = this.taskStateManager.findTaskByPathAndLine(
      taskPath,
      taskLine,
      cellIndex,
    );

    // Archived tasks are not collected, so a task already in an archived
    // state is absent here even though it exists in the file. Re-add it for
    // every target state: an archived → archived change (e.g. ARCHIVED → OLD)
    // still has to be written.
    if (!task) {
      task = await this.reAddTaskFromFile(taskPath, taskLine, cellIndex);
    }

    if (!task) {
      console.debug(
        `[TaskUpdateCoordinator] Task not found at path=${taskPath}, line=${taskLine}`,
      );
      return { status: 'not-found' };
    }

    return this.updateTask({
      task,
      type: 'state',
      source,
      newState,
    });
  }

  /**
   * Re-parse a task from a file and add it to the state manager.
   * Used when the task is absent from the manager (e.g. it was archived) so a
   * state change can still be applied.
   */
  private async reAddTaskFromFile(
    taskPath: string,
    taskLine: number,
    cellIndex?: number,
  ): Promise<Task | null> {
    const parser = this.plugin.vaultScanner?.getParser();
    if (!parser) {
      return null;
    }

    try {
      const file = this.plugin.app.vault.getAbstractFileByPath(taskPath);
      if (!(file instanceof TFile)) {
        return null;
      }

      const content = await this.plugin.app.vault.read(file);
      const lines = content.split('\n');

      if (taskLine < 0 || taskLine >= lines.length) {
        return null;
      }

      const line = lines[taskLine];
      const parsedTask = parser.parseLine(line, taskLine, taskPath);

      if (parsedTask) {
        const existingTask = this.taskStateManager.findTaskByPathAndLine(
          taskPath,
          taskLine,
          cellIndex,
        );
        if (!existingTask) {
          this.taskStateManager.addTask(parsedTask);
        }
        return parsedTask;
      }
    } catch (error) {
      console.debug(`[TaskUpdateCoordinator] Failed to re-parse task:`, error);
    }

    return null;
  }

  /**
   * Build processing context with all required fields populated
   */
  private buildProcessingContext(context: UpdateContext): ProcessingContext {
    let newState = context.newState ?? '';
    // Preserve the original requested state for recurrence checking
    const originalNewState = context.newState ?? '';
    const sourceTask = this.resolveCommittedTask(context.task) ?? context.task;

    if (
      context.type === 'state' &&
      context.newState &&
      // Restoring an archived line is not a completion. Skipping the rollover
      // is what makes the undo reproduce the journaled state verbatim rather
      // than the task's successor.
      context.source !== 'archive-undo'
    ) {
      const isOriginalStateCompleted = this.keywordManager.isCompleted(
        context.newState,
      );
      const hasRepeatingDates =
        (context.task.scheduledDateRepeat != null &&
          context.task.scheduledDate != null) ||
        (context.task.deadlineDateRepeat != null &&
          context.task.deadlineDate != null);

      // For recurring tasks being marked complete, calculate the next inactive state
      // but preserve originalNewState to track that user completed the task
      if (isOriginalStateCompleted && hasRepeatingDates) {
        // Use cached state transition manager instead of creating new instance
        newState = this.stateTransitionManager.getNextState(context.newState);
      }
    }

    return {
      task: context.task,
      type: context.type,
      source: context.source,
      newState,
      originalNewState,
      forceCompletion: context.forceCompletion,
      // Capture BEFORE performSyncPhase's optimisticUpdate replaces the
      // stored task — the file write still needs the pre-transition values.
      originalSourceState:
        context.type === 'state' || context.type === 'recurrence'
          ? {
              state: sourceTask.state,
              completed: sourceTask.completed,
              closedDate: sourceTask.closedDate,
            }
          : undefined,
      newDate: context.newDate,
      newRepeat: context.newRepeat,
      newWarningPeriod: context.newWarningPeriod,
      newPriority: context.newPriority,
      newScheduledDate: context.newScheduledDate,
      newDeadlineDate: context.newDeadlineDate,
      newScheduledRepeat: context.newScheduledRepeat,
      newDeadlineRepeat: context.newDeadlineRepeat,
      newScheduledWarningPeriod: context.newScheduledWarningPeriod,
      newDeadlineWarningPeriod: context.newDeadlineWarningPeriod,
      newStateForRecurrence: context.newStateForRecurrence,
      dependencyAction: context.dependencyAction,
      dependencyReferences: context.dependencyReferences,
      filePath: context.task.path,
      fileLine: context.task.line,
    };
  }

  /**
   * SYNC PHASE: Execute immediately, always completes.
   */
  private performSyncPhase(context: ProcessingContext): void {
    const newState =
      context.type === 'state'
        ? context.newState
        : (context.newStateForRecurrence ?? '');

    if (
      context.type === 'state' ||
      (context.type === 'recurrence' && context.newStateForRecurrence)
    ) {
      // optimisticUpdate re-adds the task when it is absent from the manager
      // (archived→non-archived undo: the task was removed on archive because
      // archived tasks are not collected). For archived targets it is a plain
      // update; removeTaskFromStateManager below then drops it again.
      this.taskStateManager.optimisticUpdate(context.task, newState);

      if (this.keywordManager.isArchived(newState)) {
        // The archived row is hidden immediately, but dependency truth waits
        // for the write to succeed.
        this.removeTaskFromStateManager(context.task, false);
      }
    }

    if (context.type === 'state') {
      this.performDirectEmbedDOMUpdate(context.task, context.newState);
    }

    this.refreshVisibleEditorDecorations();
  }

  /**
   * ASYNC PHASE: Queue for background execution.
   */
  private async queueAsyncPhase(
    context: ProcessingContext,
  ): Promise<TaskUpdateOutcome> {
    const taskKey = getTaskKey(context.task);
    const existingUpdate = this.pendingTaskUpdates.get(taskKey);

    const asyncWork = async (): Promise<TaskUpdateOutcome> => {
      if (existingUpdate) {
        try {
          await existingUpdate.promise;
        } catch (priorError) {
          // Swallow previous rejection: the new update must still run
          // even when the previous update threw, otherwise rapid edits to
          // the same task would silently drop the next update. Logged at
          // debug level for diagnosability without surfacing as error.
          console.debug(
            '[TaskUpdateCoordinator] Prior task-update rejected; continuing with queued update.',
            priorError,
          );
        }
      }
      return this.performAsyncPhase(context);
    };

    const promise = asyncWork();
    this.pendingTaskUpdates.set(taskKey, {
      promise,
      timestamp: Date.now(),
    });

    try {
      return await promise;
    } finally {
      this.pendingTaskUpdates.delete(taskKey);
    }
  }

  /**
   * Resolve the stored task from the state manager, with content-based fallback.
   * Used for non-editor sources where the line number may have shifted.
   */
  private resolveStoredTask(context: ProcessingContext): Task | null {
    const recovered = this.recoveredFileTasks.get(context.filePath);
    if (recovered) {
      const match = this.selectVerifiedTask(recovered, context.task);
      if (match) return match;
      // Recovery is persisted truth. If it cannot identify the request, a
      // position alone must not substitute whatever now occupies the line.
      return null;
    }

    const cellIndex = context.task.tableCell?.cellIndex;
    let storedTask = this.taskStateManager.findTaskByPathAndLine(
      context.filePath,
      context.fileLine,
      cellIndex,
    );

    if (!storedTask || storedTask.rawText !== context.task.rawText) {
      const validatedTask = this.taskStateManager.findTaskByContent(
        context.filePath,
        context.task,
      );
      if (validatedTask) {
        storedTask = validatedTask;
      }
    }

    return storedTask || context.task;
  }

  /**
   * ASYNC PHASE: Perform file write, recurrence, and state finalization.
   */
  private async performAsyncPhase(
    context: ProcessingContext,
  ): Promise<TaskUpdateOutcome> {
    const existingQueue = this.fileUpdateQueues.get(context.filePath);
    const generation =
      context.fileRequestGeneration ??
      this.nextFileGeneration(context.filePath);

    const doAsyncWork = async (): Promise<TaskUpdateOutcome> => {
      const taskEditor = this.plugin.taskEditor;
      if (!taskEditor) {
        throw new Error('TaskEditor is not initialized');
      }

      // When source is 'editor', use the editor-parsed task directly
      // The stored vault-scanned task may be stale (e.g. still has slash command text)
      // and must not be substituted — the editor always has the latest content
      let currentTask =
        context.source === 'editor'
          ? context.task
          : this.resolveStoredTask(context);
      if (!currentTask) {
        await this.recoverPersistedTasks(context, generation);
        return {
          status: 'failed',
          reason: 'Could not verify the task row before writing.',
        };
      }

      // The sync phase's optimisticUpdate already replaced the stored task
      // with target-state values (state/completed flipped for instant UI
      // feedback). A completion must resolve one verified row after queued
      // writes; otherwise a stale closure would authorize the wrong target.
      const completionRequest =
        context.type === 'state' &&
        !!context.originalNewState &&
        context.source !== 'archive-undo' &&
        this.keywordManager.isCompleted(context.originalNewState);
      const recurrenceRequest = context.type === 'recurrence';
      const queuedTargetRequest =
        context.source !== 'archive-undo' &&
        (context.type === 'state' ||
          context.type === 'scheduled-date' ||
          context.type === 'deadline-date' ||
          context.type === 'priority');

      if (completionRequest || recurrenceRequest || queuedTargetRequest) {
        // Identity comes from the original request, never from a row that a
        // previous write or recovery left at the captured position. A
        // non-completion request may fall back to the already-resolved row
        // only when that row still matches the request's identity.
        const resolved = await this.resolveQueuedSourceTask(
          context,
          context.task,
        );
        let sourceTask = resolved ?? null;
        if (
          !sourceTask &&
          resolved === undefined &&
          !completionRequest &&
          !recurrenceRequest &&
          taskIdentityMatches(currentTask, context.task)
        ) {
          sourceTask = currentTask;
        }
        if (!sourceTask) {
          await this.recoverPersistedTasks(context, generation);
          return {
            status: 'failed',
            reason: 'Could not verify the task row before writing.',
          };
        }
        currentTask = {
          ...currentTask,
          line: sourceTask.line,
          tableCell: sourceTask.tableCell,
          id: sourceTask.id,
          embedReference: sourceTask.embedReference,
          text: sourceTask.text,
          rawText: sourceTask.rawText,
          state: sourceTask.state,
          completed: sourceTask.completed,
          closedDate: sourceTask.closedDate,
        };
        if (
          recurrenceRequest &&
          !this.recurrencePlanningInputMatches(context, sourceTask)
        ) {
          await this.recoverPersistedTasks(context, generation, currentTask);
          return {
            status: 'failed',
            reason: 'Recurrence input changed before writing.',
          };
        }
      } else if (context.originalSourceState) {
        // The file write must classify non-completion transitions from the
        // PRE-transition values captured before the optimistic rewrite.
        currentTask = {
          ...currentTask,
          state: context.originalSourceState.state,
          completed: context.originalSourceState.completed,
          closedDate: context.originalSourceState.closedDate,
        };
      }

      const refusal = this.recheckBlockedCompletion(context, currentTask);
      if (refusal) {
        // The request was unblocked when it was made, so the sync phase has
        // already flipped the visible state. Restore persisted truth and let
        // the caller's control roll back without a note write.
        await this.recoverPersistedTasks(context, generation, currentTask);
        this.announceRefusal(refusal.reasons);
        return refusal;
      }

      let updatedTask: Task;
      try {
        this.plugin.vaultScanner?.addSkipIncrementalChange(context.filePath);
        updatedTask = await this.performFileWrite(
          taskEditor,
          currentTask,
          context,
        );
      } catch (error) {
        console.error(
          `[TODOseq] File write failed for ${context.type} at line ${context.fileLine}:`,
          error,
        );
        // Recover persisted truth even though the failed write's skip marker
        // is still live. Publish only when no newer request owns the file.
        await this.recoverPersistedTasks(context, generation);
        return error instanceof DependencyReferenceWriteError
          ? { status: 'failed', reason: error.message }
          : { status: 'failed' };
      }

      const lineDelta = (updatedTask as Task & { lineDelta?: number })
        .lineDelta;
      if (lineDelta !== undefined && lineDelta !== 0) {
        this.taskStateManager.adjustLineIndices(
          currentTask.path,
          currentTask.line + 1,
          lineDelta,
        );
      }

      this.recoveredFileTasks.delete(context.filePath);
      const publishUi =
        this.fileWriteGenerations.get(context.filePath) === generation;
      this.finalizeTaskState(updatedTask, context, publishUi);

      if (context.type === 'state') {
        // Recurrence is tied to this successful transition, not to whether a
        // newer request has already taken over UI publication for the file.
        this.handleRecurrence(updatedTask, context);

        // Update editor checkbox visual state after markdown has been updated
        // Only for editor updates to prevent Obsidian's re-render from overriding checkbox state
        if (publishUi && context.source === 'editor') {
          this.performDirectEditorCheckboxUpdate(updatedTask, context.newState);
        }
      }
      return { status: 'applied' };
    };

    // Run doAsyncWork regardless of whether the previous file update
    // fulfilled or rejected. Using .then(doAsyncWork, doAsyncWork) ensures
    // a transient error in one update (e.g., finalizeTaskState throwing)
    // cannot silently drop the very next queued update for this file.
    const queuePromise = existingQueue
      ? existingQueue.promise.then(doAsyncWork, (priorError: unknown) => {
          // Mirror the per-task queue: log the swallowed rejection at
          // debug level for diagnosability while still running the new work.
          console.debug(
            '[TaskUpdateCoordinator] Prior file-update rejected; continuing with queued update.',
            priorError,
          );
          return doAsyncWork();
        })
      : doAsyncWork();

    this.fileUpdateQueues.set(context.filePath, {
      promise: queuePromise,
      timestamp: Date.now(),
    });

    try {
      return await queuePromise;
    } finally {
      if (
        this.fileUpdateQueues.get(context.filePath)?.promise === queuePromise
      ) {
        this.fileUpdateQueues.delete(context.filePath);
      }
      if (this.fileWriteGenerations.get(context.filePath) === generation) {
        this.fileWriteGenerations.delete(context.filePath);
      }
      this.plugin.vaultScanner?.completeFileWrite?.(context.filePath);
    }
  }

  /**
   * Perform the appropriate file write based on update type
   */
  private async performFileWrite(
    taskEditor: TaskWriter,
    task: Task,
    context: ProcessingContext,
  ): Promise<Task> {
    switch (context.type) {
      case 'state':
        return taskEditor.updateTaskState(task, context.newState);

      case 'scheduled-date':
        if (!context.newDate) {
          return taskEditor.removeTaskScheduledDate(task);
        }
        return taskEditor.updateTaskScheduledDate(
          task,
          context.newDate,
          context.newRepeat,
          context.newWarningPeriod,
        );

      case 'deadline-date':
        if (!context.newDate) {
          return taskEditor.removeTaskDeadlineDate(task);
        }
        return taskEditor.updateTaskDeadlineDate(
          task,
          context.newDate,
          context.newRepeat,
          context.newWarningPeriod,
        );

      case 'priority':
        if (context.newPriority === null || context.newPriority === undefined) {
          return taskEditor.removeTaskPriority(task);
        }
        return taskEditor.updateTaskPriority(task, context.newPriority);

      case 'closed-date':
        return task;

      case 'dependency-reference': {
        const action = context.dependencyAction;
        const references = context.dependencyReferences ?? [];
        if (!action || references.length === 0) {
          throw new DependencyReferenceWriteError(
            'A dependency action and reference are required.',
          );
        }
        const result =
          action === 'add' || action === 'remove'
            ? await taskEditor.setTaskDependency(
                task,
                references[0],
                action === 'add',
              )
            : await taskEditor.migrateBlockerHistory(
                task,
                action === 'archive' ? 'to-history' : 'to-active',
                references,
              );
        if (result.status !== 'success' || !result.task) {
          throw new DependencyReferenceWriteError(
            result.reason ?? `Dependency ${action} failed.`,
          );
        }
        return result.task;
      }

      case 'recurrence': {
        // Use atomic update to apply all recurrence changes in a single
        // vault.process call. This creates one undo entry instead of 2-3
        // separate ones, preventing partial-undo bugs where dates are
        // advanced but state is reverted (or vice versa).
        return taskEditor.applyRecurrenceUpdate(task, {
          newScheduledDate: context.newScheduledDate,
          newDeadlineDate: context.newDeadlineDate,
          newScheduledRepeat: context.newScheduledRepeat,
          newDeadlineRepeat: context.newDeadlineRepeat,
          newScheduledWarningPeriod: this.resolveRecurrenceWarningPeriod(
            context.newScheduledWarningPeriod,
            task.scheduledWarningPeriod,
          ),
          newDeadlineWarningPeriod: this.resolveRecurrenceWarningPeriod(
            context.newDeadlineWarningPeriod,
            task.deadlineWarningPeriod,
          ),
          newState: context.newStateForRecurrence,
          expectedRecurrence: {
            scheduledDate:
              context.newScheduledDate !== undefined
                ? context.task.scheduledDate
                : undefined,
            scheduledDateRepeat:
              context.newScheduledDate !== undefined
                ? context.task.scheduledDateRepeat
                : undefined,
            scheduledWarningPeriod:
              context.newScheduledDate !== undefined
                ? context.task.scheduledWarningPeriod
                : undefined,
            deadlineDate:
              context.newDeadlineDate !== undefined
                ? context.task.deadlineDate
                : undefined,
            deadlineDateRepeat:
              context.newDeadlineDate !== undefined
                ? context.task.deadlineDateRepeat
                : undefined,
            deadlineWarningPeriod:
              context.newDeadlineDate !== undefined
                ? context.task.deadlineWarningPeriod
                : undefined,
          },
        });
      }

      default: {
        const _exhaustiveCheck: never = context.type;
        throw new Error(`Unknown update type: ${String(_exhaustiveCheck)}`);
      }
    }
  }

  /**
   * Finalize task state in the state manager
   */
  private finalizeTaskState(
    updatedTask: Task,
    context: ProcessingContext,
    publishUi = true,
  ): void {
    const isStateUpdate =
      context.type === 'state' || context.type === 'recurrence';
    const newState =
      context.type === 'state' ? context.newState : updatedTask.state;

    if (isStateUpdate && this.keywordManager.isArchived(newState)) {
      if (publishUi) {
        this.removeTaskFromStateManager(updatedTask);
      } else {
        this.removeCommittedTask(updatedTask);
      }
      return;
    }

    const urgency = this.calculateUrgencyForTask(updatedTask);
    const cellIndex = updatedTask.tableCell?.cellIndex;

    // updateTaskByPathAndLine is a lookup-and-patch: it silently does nothing
    // when the task is absent. An undo from an archived state re-adds the task
    // in the sync phase, but finalize must be able to re-add too (e.g. the
    // async phase resolved a different line via rawText). Push when missing.
    const finalizeUpdate = (updates: Partial<Task>): void => {
      if (!publishUi) {
        this.taskStateManager.commitTaskByPathAndLine(
          updatedTask.path,
          updatedTask.line,
          updates,
          cellIndex,
          updatedTask,
        );
        return;
      }
      const existing = this.taskStateManager.findTaskByPathAndLine(
        updatedTask.path,
        updatedTask.line,
        cellIndex,
      );
      if (existing) {
        this.taskStateManager.updateTaskByPathAndLine(
          updatedTask.path,
          updatedTask.line,
          updates,
          cellIndex,
        );
      } else {
        this.taskStateManager.addTask({ ...updatedTask, ...updates, urgency });
      }
    };

    switch (context.type) {
      case 'state':
        finalizeUpdate({
          rawText: updatedTask.rawText,
          state: updatedTask.state,
          completed: updatedTask.completed,
          scheduledDate: updatedTask.scheduledDate,
          deadlineDate: updatedTask.deadlineDate,
          scheduledDateRepeat: updatedTask.scheduledDateRepeat,
          deadlineDateRepeat: updatedTask.deadlineDateRepeat,
          scheduledWarningPeriod: updatedTask.scheduledWarningPeriod,
          deadlineWarningPeriod: updatedTask.deadlineWarningPeriod,
          closedDate: updatedTask.closedDate,
          startedDate: updatedTask.startedDate,
          urgency,
        });
        break;

      case 'scheduled-date':
        finalizeUpdate({
          rawText: updatedTask.rawText,
          scheduledDate: updatedTask.scheduledDate,
          scheduledDateRepeat: updatedTask.scheduledDateRepeat,
          scheduledWarningPeriod: updatedTask.scheduledWarningPeriod,
          urgency,
        });
        break;

      case 'deadline-date':
        finalizeUpdate({
          rawText: updatedTask.rawText,
          deadlineDate: updatedTask.deadlineDate,
          deadlineDateRepeat: updatedTask.deadlineDateRepeat,
          deadlineWarningPeriod: updatedTask.deadlineWarningPeriod,
          urgency,
        });
        break;

      case 'priority':
        finalizeUpdate({
          rawText: updatedTask.rawText,
          text: updatedTask.text,
          state: updatedTask.state,
          completed: updatedTask.completed,
          priority: updatedTask.priority,
          urgency,
        });
        break;

      case 'recurrence':
        finalizeUpdate({
          rawText: updatedTask.rawText,
          state: updatedTask.state,
          completed: updatedTask.completed,
          // The rollover ends the occurrence: follow the writer's file truth
          // (null when inactive-rolled, fresh date when active-rolled) so the
          // next start's insert guard re-arms.
          startedDate: updatedTask.startedDate,
          scheduledDate: updatedTask.scheduledDate,
          deadlineDate: updatedTask.deadlineDate,
          scheduledDateRepeat: updatedTask.scheduledDateRepeat,
          deadlineDateRepeat: updatedTask.deadlineDateRepeat,
          scheduledWarningPeriod: updatedTask.scheduledWarningPeriod,
          deadlineWarningPeriod: updatedTask.deadlineWarningPeriod,
          urgency,
        });
        break;

      case 'dependency-reference':
        // Property-only writes must preserve keyword, dates and recurrence.
        finalizeUpdate({
          rawText: updatedTask.rawText,
          id: updatedTask.id,
          properties: updatedTask.properties,
          blockedBy: updatedTask.blockedBy,
          archivedBlockers: updatedTask.archivedBlockers,
          propertyIssues: updatedTask.propertyIssues,
          urgency,
        });
        break;
    }

    this.taskStateManager.notifySubscribers();
  }

  /**
   * Calculate urgency for a task using current urgency coefficients.
   */
  private calculateUrgencyForTask(task: Task): number | null {
    if (task.completed) {
      return null;
    }

    const urgencyContext: UrgencyContext = {
      activeKeywordsSet: this.keywordManager.getActiveSet(),
      waitingKeywordsSet: this.keywordManager.getWaitingSet(),
    };

    return calculateTaskUrgency(task, this.urgencyCoefficients, urgencyContext);
  }

  /**
   * Handle recurrence scheduling for completed recurring tasks.
   * Receives the post-file-write task (inactive state written, not completed state).
   * Uses originalNewState to detect user's completion intent.
   */
  private handleRecurrence(
    updatedTask: Task,
    context: ProcessingContext,
  ): void {
    // Use originalNewState to check if user requested completion
    // This is the state they clicked (e.g., DONE), not what was written (e.g., TODO)
    const isOriginalCompleted = this.keywordManager.isCompleted(
      context.originalNewState,
    );

    const taskHasRepeatingDates =
      (updatedTask.scheduledDateRepeat != null &&
        updatedTask.scheduledDate != null) ||
      (updatedTask.deadlineDateRepeat != null &&
        updatedTask.deadlineDate != null);

    if (isOriginalCompleted && taskHasRepeatingDates) {
      // Undoing an archive must not mint a new occurrence: the task was
      // already complete when it was archived, so there is no new completion
      // to roll forward.
      if (context.source === 'archive-undo') return;
      this.recurrenceCoordinator.scheduleRecurrence(updatedTask, 50);
    }
  }

  /**
   * Perform direct DOM manipulation on embeds.
   */
  private performDirectEmbedDOMUpdate(task: Task, newState: string): void {
    const fileName = task.path.split('/').pop()?.replace('.md', '');
    if (!fileName) return;

    const embeds = window.activeDocument.querySelectorAll('.internal-embed');

    embeds.forEach((embed) => {
      const src = embed.getAttribute('src');
      if (!src || !src.includes(fileName)) return;

      if (task.embedReference) {
        const blockRef = task.embedReference.replace('^', '');
        if (!src.includes(blockRef)) return;
      }

      const keywordEl = embed.querySelector('[data-task-keyword]');
      if (!keywordEl) return;

      const oldState = keywordEl.getAttribute('data-task-keyword');
      if (!oldState || oldState === newState) return;

      keywordEl.textContent = newState;
      keywordEl.setAttribute('data-task-keyword', newState);
      keywordEl.setAttribute('aria-label', `Task keyword: ${newState}`);
      keywordEl.setAttribute('title', `Task keyword: ${newState}`);

      const wasCompleted = KeywordManager.isCompletedKeyword(
        oldState,
        this.plugin.settings,
      );
      const isNowCompleted = KeywordManager.isCompletedKeyword(
        newState,
        this.plugin.settings,
      );

      if (wasCompleted && !isNowCompleted) {
        const completedContainer = keywordEl.closest(
          '.todoseq-completed-task-text',
        );
        if (completedContainer && completedContainer.parentNode) {
          const parent = completedContainer.parentNode;
          parent.insertBefore(keywordEl, completedContainer.firstChild);
          while (completedContainer.firstChild) {
            parent.insertBefore(completedContainer.firstChild, keywordEl);
          }
          completedContainer.remove();
        }
      }
    });
  }

  /**
   * Perform direct DOM manipulation on editor checkboxes.
   * Updates the checkbox visual state after markdown has been updated.
   */
  private performDirectEditorCheckboxUpdate(
    task: Task,
    newState: string,
  ): void {
    const isCompleted = KeywordManager.isCompletedKeyword(
      newState,
      this.plugin.settings,
    );

    // Get the checkbox state character for the new state
    const newCheckboxState = KeywordManager.getCheckboxState(
      newState,
      this.plugin.settings,
    );

    const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);

    if (!view || !view.file || view.file.path !== task.path) {
      return;
    }

    const editorView = (view.editor as { cm?: EditorView })?.cm;
    if (!editorView) {
      return;
    }

    // Use requestAnimationFrame to wait for Obsidian's re-render to complete
    window.requestAnimationFrame(() => {
      try {
        // Find the line element by line number
        const linePos = editorView.state.doc.line(task.line + 1); // Convert to 1-indexed
        const domAtPos = editorView.domAtPos(linePos.from);

        if (!domAtPos) {
          return;
        }

        // Find the closest line element
        let lineElement: HTMLElement | null = domAtPos.node as HTMLElement;
        while (lineElement && !lineElement.classList.contains('cm-line')) {
          lineElement = lineElement.parentElement;
        }

        if (!lineElement) {
          return;
        }

        // Find the checkbox in this line
        const checkbox = lineElement.querySelector(
          '.task-list-item-checkbox',
        ) as HTMLInputElement;

        if (checkbox) {
          // Only update if the checkbox doesn't already match the expected state
          // This prevents double refresh when Obsidian has already set the correct state
          const currentCheckboxState = checkbox.getAttribute('data-task');
          const currentStateMatches =
            currentCheckboxState === newCheckboxState &&
            checkbox.checked === isCompleted;

          if (!currentStateMatches) {
            // Update checkbox to match the new state
            checkbox.checked = isCompleted;
            // Update data-task attribute to match the new checkbox state (Obsidian's checkbox metadata)
            checkbox.setAttribute('data-task', newCheckboxState);
          }
        }
      } catch {
        // Silently fail if we can't find or update the checkbox
        // This is a visual enhancement, not critical functionality
      }
    });
  }

  /**
   * Refresh visible editor decorations.
   */
  private refreshVisibleEditorDecorations(): void {
    if (this.plugin.refreshVisibleEditorDecorations) {
      this.plugin.refreshVisibleEditorDecorations();
    }
  }

  /**
   * Remove a task from the state manager and notify subscribers.
   * Used when a task transitions to an archived state.
   */
  private removeTaskFromStateManager(task: Task, commit = true): void {
    this.taskStateManager.removeTasks(
      (t) =>
        t.path === task.path &&
        t.line === task.line &&
        (task.tableCell?.cellIndex === undefined
          ? true
          : t.tableCell?.cellIndex === task.tableCell.cellIndex),
      commit,
    );
  }

  /** Advance only dependency truth after a superseded archived write. */
  private removeCommittedTask(task: Task): void {
    this.taskStateManager.removeCommittedTasks(
      (t) =>
        t.path === task.path &&
        t.line === task.line &&
        (task.tableCell?.cellIndex === undefined
          ? true
          : t.tableCell?.cellIndex === task.tableCell.cellIndex),
    );
  }

  /**
   * Start the periodic cleanup interval.
   * Removes stale entries from pendingTaskUpdates and fileUpdateQueues maps.
   */
  private startCleanup(): void {
    this.cleanupInterval = window.setInterval(() => {
      this.cleanupStaleEntries();
    }, this.CLEANUP_INTERVAL_MS);
  }

  /**
   * Clean up stale entries from the pending maps.
   * Removes entries that have been pending longer than STALE_ENTRY_TIMEOUT_MS.
   */
  private cleanupStaleEntries(): void {
    const now = Date.now();
    const staleTaskKeys: string[] = [];
    const staleFilePaths: string[] = [];

    // Check pendingTaskUpdates for stale entries
    for (const [key, update] of this.pendingTaskUpdates.entries()) {
      if (now - update.timestamp > this.STALE_ENTRY_TIMEOUT_MS) {
        staleTaskKeys.push(key);
      }
    }

    // Check fileUpdateQueues for stale entries
    for (const [path, queue] of this.fileUpdateQueues.entries()) {
      if (now - queue.timestamp > this.STALE_ENTRY_TIMEOUT_MS) {
        staleFilePaths.push(path);
      }
    }

    // Remove stale entries
    for (const key of staleTaskKeys) {
      this.pendingTaskUpdates.delete(key);
    }

    for (const path of staleFilePaths) {
      this.fileUpdateQueues.delete(path);
    }
  }

  /**
   * Resolve the warning period for recurrence updates.
   * undefined = keep existing (no change requested)
   * null + existing is firstOnly = strip (first-only removed after first occurrence)
   * null + existing is regular = keep (regular periods persist across recurrences)
   * value = use the provided value
   */
  private resolveRecurrenceWarningPeriod(
    newWp: WarningPeriodInfo | null | undefined,
    existingWp: WarningPeriodInfo | null,
  ): WarningPeriodInfo | null {
    if (newWp === undefined) return existingWp;
    // null + regular (non-firstOnly) = keep existing (regular periods persist)
    if (newWp === null && existingWp && !existingWp.isFirstOnly)
      return existingWp;
    return newWp;
  }

  /**
   * Clean up resources.
   */
  destroy(): void {
    // Stop cleanup interval
    if (this.cleanupInterval) {
      window.clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    // Clear maps to prevent memory leaks
    this.pendingTaskUpdates.clear();
    this.fileUpdateQueues.clear();
    this.fileWriteGenerations.clear();
    this.recoveredFileTasks.clear();

    // Clean up recurrence coordinator to clear pending timeouts
    this.recurrenceCoordinator.destroy();
  }
}

/**
 * Get the TaskStateTransitionManager from a coordinator, or create a fallback instance.
 * This centralizes the logic for accessing the manager in environments where the
 * coordinator may not be fully initialized (e.g., unit tests or minimal mocks).
 *
 * @param coordinator - The TaskUpdateCoordinator instance (may be undefined or mock)
 * @param keywordManager - The KeywordManager to use for fallback creation
 * @param transitionSettings - Optional transition settings for fallback creation
 * @returns The shared state transition manager or a new fallback instance
 */
type CoordinatorRef =
  | {
      stateTransitionManager?: TaskStateTransitionManager;
    }
  | null
  | undefined;
export function getStateTransitionManager(
  coordinator: CoordinatorRef,
  keywordManager: KeywordManager,
  transitionSettings?: StateTransitionSettings,
): TaskStateTransitionManager {
  if (coordinator?.stateTransitionManager) {
    return coordinator.stateTransitionManager;
  }
  // Fallback for test environments or incomplete initialization
  return new TaskStateTransitionManager(keywordManager, transitionSettings);
}
