import { Editor, EditorPosition, MarkdownView, Notice } from 'obsidian';
import { EditorView } from '@codemirror/view';
import { Task, WarningPeriodInfo } from '../types/task';
import type TodoTracker from '../main';
import { detectListMarker } from '../utils/patterns';
import { KeywordManager } from '../utils/keyword-manager';
import { readTaskBlockFromLines } from '../utils/task-sub-bullets';
import {
  getStateTransitionManager,
  type TaskUpdateOutcome,
} from './task-update-coordinator';
import type { TaskTransferResult } from './task-writer';
import {
  getTodayDailyNote,
  isDailyNotesPluginEnabledSync,
  isTaskOnTodayDailyNote,
} from '../utils/daily-note-utils';
import {
  findDateLine,
  findDescriptionLineInSource,
  parseDescriptionLineInfo,
  getTaskIndent,
  getOwnedDateLineType,
  getDateLineIndent,
  parseTableCells,
  isTableRow,
} from '../utils/task-line-utils';
import { splitTrailingBlockAnchor } from '../utils/block-anchor';
import {
  findTaskBlockAnchor,
  relocateBlockAnchorInEditor,
} from '../utils/task-block-anchor';
import { TaskContextMenu } from '../view/components/task-context-menu';
import { showReferenceRepairNotice } from '../view/components/reference-repair-notice';
import {
  DatePicker,
  DatePickerMode,
} from '../view/components/date-picker-menu';
import { DateRepeatInfo } from '../types/task';

/**
 * EditorController handles operations related to modifying tasks in the editor
 * acting as an Editor Command Controller it parses the line under the cursor,
 * determines intent (toggle, cycle, priority), and delegates to the services.
 * It bridges the gap between the Editor UI and the Service Layer
 */
export class EditorController {
  constructor(
    private plugin: TodoTracker,
    private keywordManager: KeywordManager,
  ) {}

  /** Report a typed failure from a table-cell editor action once. */
  private reportTableUpdateFailure(
    outcome: TaskUpdateOutcome,
    fallback: string,
  ): void {
    if (outcome.status === 'failed') {
      new Notice(outcome.reason ?? fallback);
    } else if (outcome.status === 'not-found') {
      new Notice(fallback);
    }
  }

  /**
   * Parse a task from a line of text
   * @param line - The line of text containing the task
   * @param lineNumber - The line number in the file
   * @param filePath - The path to the file
   * @returns Parsed Task object or null if not a valid task
   */
  parseTaskFromLine(
    line: string,
    lineNumber: number,
    filePath: string,
  ): Task | null {
    // Always parse fresh from the editor line to avoid stale text/state
    // The vault-scanned task may be outdated while the user is typing
    if (!this.plugin.getVaultScanner()) {
      return null;
    }

    const parser = this.plugin.getVaultScanner()?.getParser();
    if (!parser) {
      return null;
    }

    const parsedTask = parser.parseLineAsTask(line, lineNumber, filePath);
    if (!parsedTask) {
      return null;
    }

    // Merge in date info from the state manager (scheduled/deadline/closed)
    // These come from separate lines below the task, so they're not affected
    // by what the user is typing on the task line itself
    if (this.plugin.taskStateManager) {
      // For table tasks, match by cell index to avoid merging wrong cell's dates
      const existingTask =
        parsedTask.isTableTask && parsedTask.tableCell
          ? this.plugin.taskStateManager.findTaskByPathAndLine(
              filePath,
              lineNumber,
              parsedTask.tableCell.cellIndex,
            )
          : this.plugin.taskStateManager.findTaskByPathAndLine(
              filePath,
              lineNumber,
            );
      if (existingTask) {
        return {
          ...parsedTask,
          scheduledDate: existingTask.scheduledDate,
          scheduledDateRepeat: existingTask.scheduledDateRepeat,
          deadlineDate: existingTask.deadlineDate,
          deadlineDateRepeat: existingTask.deadlineDateRepeat,
          closedDate: existingTask.closedDate,
          startedDate: existingTask.startedDate,
          scheduledWarningPeriod: existingTask.scheduledWarningPeriod,
          deadlineWarningPeriod: existingTask.deadlineWarningPeriod,
          subtaskCount: existingTask.subtaskCount,
          subtaskCompletedCount: existingTask.subtaskCompletedCount,
          isTableTask: existingTask.isTableTask,
          tableCell: existingTask.tableCell,
        };
      }
    }

    return parsedTask;
  }

  /**
   * Resolve the task line number from a cursor position.
   * If the cursor is on a date line (SCHEDULED, DEADLINE, CLOSED), walk upward
   * to find the parent task line. Otherwise, return the original line number.
   */
  private resolveTaskLineFromCursor(
    editor: Editor,
    lineNumber: number,
  ): number {
    const line = editor.getLine(lineNumber);
    const parser = this.plugin.getVaultScanner()?.getParser();

    // Already a task line
    if (parser?.testRegex.test(line)) return lineNumber;

    // Check if it's a date line
    const trimmed = line.trimStart();
    const isDateLine =
      /^(SCHEDULED|DEADLINE|CLOSED):/.test(trimmed) ||
      /^(>\s*)+(SCHEDULED|DEADLINE|CLOSED):/.test(trimmed);

    if (!isDateLine) return lineNumber;

    // Walk upward to find parent task, then confirm this date line is owned by
    // that task. A date quoted deeper than the task is body text, not one of
    // its date lines.
    for (let i = lineNumber - 1; i >= 0; i--) {
      const prev = editor.getLine(i);
      if (parser?.testRegex.test(prev)) {
        const taskIndent =
          prev.match(/^[ \t]*(?:>[ \t]*)+/)?.[0] ??
          prev.match(/^[ \t]*/)?.[0] ??
          '';
        return getOwnedDateLineType(line, taskIndent) !== null ? i : lineNumber;
      }
      // Stop at empty line
      if (prev.trim() === '') break;
    }

    return lineNumber;
  }

  /**
   * Remove any slash command text from the raw editor line
   * This handles the case where the user typed /<anything> to trigger the command palette.
   * Works directly on the raw editor line — never on parsed task text or stale vault data.
   * @param editor - The editor instance
   * @param lineNumber - The line number to clean
   * @returns The cleaned line, or null if no slash command was found
   */
  private cleanSlashCommandFromEditorLine(
    editor: Editor,
    lineNumber: number,
  ): string | null {
    const line = editor.getLine(lineNumber);
    const cursor = editor.getCursor();

    // Find the word at the cursor
    let wordStart = cursor.ch;
    while (wordStart > 0 && line[wordStart - 1] !== ' ') {
      wordStart--;
    }
    let wordEnd = cursor.ch;
    while (wordEnd < line.length && line[wordEnd] !== ' ') {
      wordEnd++;
    }

    const word = line.slice(wordStart, wordEnd);
    if (!word.startsWith('/')) {
      return null;
    }

    const before = line.slice(0, wordStart).trimEnd();
    const after = line.slice(wordEnd).trimStart();
    const cleanLine = [before, after].filter(Boolean).join(' ');

    const from: EditorPosition = { line: lineNumber, ch: 0 };
    const to: EditorPosition = { line: lineNumber, ch: line.length };
    editor.replaceRange(cleanLine, from, to);
    return cleanLine;
  }

  /**
   * Strip a trailing slash-command token (complete or partial, e.g. `/toggle`,
   * `/cycl`) that invoking Obsidian's slash menu can leave on the line. Only a
   * trailing `/<word>` is removed so ordinary prose with mid-line slashes is
   * untouched. Returns the line unchanged when there is no such token.
   */
  private stripTrailingSlashCommand(line: string): string {
    return line.replace(/\s+\/[A-Za-z][A-Za-z0-9-]*$/, '');
  }

  /**
   * Prepare an editor line for a state change: drop slash-command text at the
   * cursor and any trailing slash token, then return the live line content.
   * Must run before parse so identity.rawText matches what verification reads.
   * Cursor cleanup only applies when the cursor is on this line — after
   * date-line resolution the target may be the parent task above the cursor.
   */
  private cleanLineForStateChange(editor: Editor, lineNumber: number): string {
    const cursor = editor.getCursor();
    const atCursor =
      cursor.line === lineNumber
        ? this.cleanSlashCommandFromEditorLine(editor, lineNumber)
        : null;
    const line = atCursor ?? editor.getLine(lineNumber);
    const stripped = this.stripTrailingSlashCommand(line);
    if (stripped !== line) {
      editor.replaceRange(
        stripped,
        { line: lineNumber, ch: 0 },
        { line: lineNumber, ch: line.length },
      );
      return stripped;
    }
    return line;
  }

  /**
   * Handle the toggle or update of task state at a specific line
   * @param checking - Whether this is just a check to see if the command is available
   * @param line - The line number to toggle
   * @param editor - The editor instance
   * @param view - The markdown view
   * @param newState - Optional new state to set (if not provided, will cycle to next state)
   * @returns boolean indicating if the operation was successful
   */
  handleUpdateTaskStateAtLine(
    checking: boolean,
    lineNumber: number,
    editor: Editor,
    view: MarkdownView,
    newState?: string,
    cellIndex?: number,
  ): boolean {
    const vaultScanner = this.plugin.getVaultScanner();

    if (!vaultScanner) {
      return false;
    }

    // Resolve to parent task if cursor is on a date line
    lineNumber = this.resolveTaskLineFromCursor(editor, lineNumber);

    // Get the line from the editor
    const line = editor.getLine(lineNumber);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();

    // Table cell task detection
    if (isTableRow(line) && parser && !parser.testRegex.test(line)) {
      const cells = parseTableCells(line);
      const filePath = view.file?.path ?? '';

      const dispatchTableTask = (task: Task): void => {
        if (checking) return;

        let targetState: string = newState ?? '';
        if (!newState) {
          const stateManager = getStateTransitionManager(
            this.plugin.taskUpdateCoordinator,
            this.keywordManager,
            this.plugin.settings?.stateTransitions,
          );
          targetState = stateManager.getNextState(task.state);
        }

        const coordinator = this.plugin.taskUpdateCoordinator;
        coordinator
          ?.updateTask({
            task,
            type: 'state',
            source: 'editor',
            newState: targetState,
          })
          .then((outcome) =>
            this.reportTableUpdateFailure(outcome, 'Failed to update task'),
          )
          .catch((error) => {
            new Notice('Failed to update task');
            console.error('Error updating task:', error);
          });
      };

      if (
        cellIndex !== undefined &&
        cellIndex >= 0 &&
        cellIndex < cells.length
      ) {
        const content = cells[cellIndex]?.content;
        if (content) {
          const task = parser.parseTableTaskFromCell(
            content,
            lineNumber,
            filePath,
            cellIndex,
          );
          if (task) dispatchTableTask(task);
        }
        return true;
      }

      const cursor = editor.getCursor();
      let foundTask = false;

      // First pass: find the cell the cursor is in.
      for (let i = 0; i < cells.length; i++) {
        const { content, start, end } = cells[i];
        if (!content) continue;
        if (cursor.ch >= start && cursor.ch < end) {
          const task = parser.parseTableTaskFromCell(
            content,
            lineNumber,
            filePath,
            i,
          );
          if (task) {
            dispatchTableTask(task);
            foundTask = true;
          }
          break;
        }
      }

      // Second pass: cursor not in any cell — find first task cell on the line.
      // Handles command palette, right-click keyword, and other non-cursor-based invocations.
      if (!foundTask) {
        for (let i = 0; i < cells.length; i++) {
          const { content } = cells[i];
          if (!content) continue;
          const task = parser.parseTableTaskFromCell(
            content,
            lineNumber,
            filePath,
            i,
          );
          if (task) {
            dispatchTableTask(task);
            break;
          }
        }
      }
      return true;
    }

    if (!parser?.testRegex.test(line)) {
      // Try footnote regex specifically
      const footnoteRegex =
        /\[\^\d+\]:\s+(TODO|DOING|LATER|DONE|CANCELED|CANCELLED|WAIT|WAITING|NOW|IN-PROGRESS)\s+/;
      const footnoteResult = footnoteRegex.test(line);
      if (!footnoteResult) {
        return false;
      }
    }

    if (checking) {
      return true;
    }

    // Drop slash-command text before parse so identity.rawText matches the
    // note verification will read (Obsidian's slash menu can leave /toggle etc.)
    const cleanLine = this.cleanLineForStateChange(editor, lineNumber);
    const filePath = view.file?.path || '';

    // Parse the task from the cleaned line for the file operation
    const task = this.parseTaskFromLine(cleanLine, lineNumber, filePath);

    if (task) {
      // Determine the target state
      let targetState: string = newState ?? '';
      if (!newState) {
        // Cycle to next state
        const stateManager = getStateTransitionManager(
          this.plugin.taskUpdateCoordinator,
          this.keywordManager,
          this.plugin.settings?.stateTransitions,
        );
        targetState = stateManager.getNextState(task.state);
      }

      // Use unified updateTaskByPath method - handles fresh lookup, optimistic update,
      // file write, recurrence, line adjustment, and UI refresh
      const taskUpdateCoordinator = this.plugin.taskUpdateCoordinator;
      if (taskUpdateCoordinator) {
        taskUpdateCoordinator
          .updateTaskByPath(
            filePath,
            lineNumber,
            targetState,
            'editor',
            task.tableCell?.cellIndex,
          )
          .then((outcome) =>
            this.reportTableUpdateFailure(outcome, 'Failed to update task'),
          )
          .catch((error) => {
            new Notice('Failed to update task');
            console.error('Error updating task:', error);
          });
      } else {
        // Fallback: do optimistic update then use TaskEditor
        if (this.plugin.taskStateManager) {
          this.plugin.taskStateManager.optimisticUpdate(task, targetState);
        }
        const taskEditor = this.plugin.taskEditor;
        if (taskEditor) {
          taskEditor.updateTaskState(task, targetState).catch((error) => {
            console.error(
              `[TODOseq] Failed to update task at line ${lineNumber}:`,
              error,
            );
          });
        }
      }
    }

    return true;
  }

  /**
   * Handle the cycle task state command to update the task state at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available (true on any line that can hold a task)
   */
  handleCycleTaskStateAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    // Get the current line from the editor
    const cursor = editor.getCursor();

    // Cycle is available on any line (including keywordless list items); the
    // line handler returns false only when the vault scanner is unavailable.
    return this.handleUpdateTaskCycleStateAtLine(
      checking,
      cursor.line,
      editor,
      view,
    );
  }

  /**
   * Handle updating task state at a specific line for cycle task state
   * @param checking - Whether this is just a check to see if the command is available
   * @param lineNumber - The line number to update
   * @param editor - The editor instance
   * @param view - The markdown view
   * @param newState - Optional specific state to set
   * @returns boolean indicating if the command is available (false when the vault scanner is missing; otherwise true while checking, or after dispatching an update)
   */
  handleUpdateTaskCycleStateAtLine(
    checking: boolean,
    lineNumber: number,
    editor: Editor,
    view: MarkdownView,
    newState?: string,
  ): boolean {
    const vaultScanner = this.plugin.getVaultScanner();

    if (!vaultScanner) {
      return false;
    }

    if (checking) {
      // For cycle task state, the command should be available on any line
      return true;
    }

    // Resolve to parent task if cursor is on a date line
    lineNumber = this.resolveTaskLineFromCursor(editor, lineNumber);

    // Get the line from the editor
    let line = editor.getLine(lineNumber);

    // Table cell task detection
    if (
      isTableRow(line) &&
      vaultScanner.getParser() &&
      !vaultScanner.getParser()!.testRegex.test(line)
    ) {
      const cursor = editor.getCursor();
      const cells = parseTableCells(line);
      const parser = vaultScanner.getParser()!;
      const filePath = view.file?.path ?? '';

      const dispatchTableTask = (task: Task): void => {
        let targetState: string = newState ?? '';
        if (!newState) {
          const stateManager = getStateTransitionManager(
            this.plugin.taskUpdateCoordinator,
            this.keywordManager,
            this.plugin.settings?.stateTransitions,
          );
          targetState = stateManager.getCycleState(task.state);
        }

        const coordinator = this.plugin.taskUpdateCoordinator;
        coordinator
          ?.updateTaskState(task, targetState, 'editor')
          .then((outcome) =>
            this.reportTableUpdateFailure(outcome, 'Failed to update task'),
          )
          .catch((error) => {
            new Notice('Failed to update task');
            console.error('Error updating task:', error);
          });
      };

      let foundTask = false;

      // First pass: find the cell the cursor is in.
      for (let i = 0; i < cells.length; i++) {
        const { content, start, end } = cells[i];
        if (!content) continue;
        if (cursor.ch >= start && cursor.ch < end) {
          const task = parser.parseTableTaskFromCell(
            content,
            lineNumber,
            filePath,
            i,
          );
          if (task) {
            dispatchTableTask(task);
            foundTask = true;
          }
          break;
        }
      }

      // First pass found the task — dispatch is already queued. Return now so
      // the non-table fallback below does not also fire and rewrite the row as
      // a plain task (which would corrupt it, e.g. "TODO | TODO ... |").
      if (foundTask) {
        return true;
      }

      // Second pass: cursor not in any cell — find first task cell on the line.
      for (let i = 0; i < cells.length; i++) {
        const { content } = cells[i];
        if (!content) continue;
        const task = parser.parseTableTaskFromCell(
          content,
          lineNumber,
          filePath,
          i,
        );
        if (task) {
          dispatchTableTask(task);
          break;
        }
      }
      return true;
    }

    // Drop slash-command text before parse so identity.rawText matches the
    // note verification will read (Obsidian's slash menu can leave /cycle etc.)
    line = this.cleanLineForStateChange(editor, lineNumber);

    // Parse the task from the cleaned line (null for lines without task keywords)
    const task = this.parseTaskFromLine(
      line,
      lineNumber,
      view.file?.path || '',
    );

    // Determine the target state using cycle task state logic
    let targetState: string = newState ?? '';
    if (!newState) {
      const stateManager = getStateTransitionManager(
        this.plugin.taskUpdateCoordinator,
        this.keywordManager,
        this.plugin.settings?.stateTransitions,
      );
      targetState = task
        ? stateManager.getCycleState(task.state)
        : stateManager.getCycleState('');
    }

    // Use TaskUpdateCoordinator for unified update handling
    // Optimistic update happens synchronously, async file write follows
    // This works on both desktop and mobile
    const taskUpdateCoordinator = this.plugin.taskUpdateCoordinator;
    if (taskUpdateCoordinator) {
      if (task) {
        taskUpdateCoordinator
          .updateTaskState(task, targetState, 'editor')
          .then((outcome) =>
            this.reportTableUpdateFailure(outcome, 'Failed to update task'),
          )
          .catch((error) => {
            new Notice('Failed to update task');
            console.error(
              `[TODOseq] Failed to update task cycle state at line ${lineNumber}:`,
              error,
            );
          });
      } else {
        // For lines without existing task keywords, create a basic task and update it
        // Table rows must never be treated as plain tasks here — writing a keyword
        // prefix would corrupt the row (e.g. "TODO | TODO Table task one | | |")
        if (isTableRow(line)) {
          return true;
        }
        const markerInfo = detectListMarker(line);
        const basicTask: Task = {
          path: view.file?.path || '',
          line: lineNumber,
          rawText: line,
          indent: markerInfo.indent,
          listMarker: markerInfo.marker,
          text: markerInfo.text,
          state: '',
          completed: false,
          priority: null,
          scheduledDate: null,
          scheduledDateRepeat: null,
          deadlineDate: null,
          deadlineDateRepeat: null,
          closedDate: null,
          startedDate: null,
          scheduledWarningPeriod: null,
          deadlineWarningPeriod: null,
          urgency: null,
          isDailyNote: false,
          dailyNoteDate: null,
          subtaskCount: 0,
          subtaskCompletedCount: 0,
        };

        taskUpdateCoordinator
          .updateTaskState(basicTask, targetState, 'editor')
          .then((outcome) =>
            this.reportTableUpdateFailure(outcome, 'Failed to update task'),
          )
          .catch((error) => {
            new Notice('Failed to update task');
            console.error(
              `[TODOseq] Failed to update task cycle state at line ${lineNumber}:`,
              error,
            );
          });
      }
    }

    // Refresh editor decorations to show the updated task state
    if (this.plugin.refreshVisibleEditorDecorations) {
      this.plugin.refreshVisibleEditorDecorations();
    }

    return true;
  }

  /**
   * Handle the toggle task state command to update the task state at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available (false on non-task lines)
   */
  handleToggleTaskStateAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    // Get the current line from the editor
    const cursor = editor.getCursor();

    // Propagate availability: Toggle only applies to lines that already parse
    // as a task. Non-task lines need Cycle task state instead.
    return this.handleUpdateTaskStateAtLine(
      checking,
      cursor.line,
      editor,
      view,
    );
  }

  /**
   * Handle adding a scheduled date to the task at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  handleAddScheduledDateAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    // Get the current line from the editor
    const cursor = editor.getCursor();

    // Use the extracted method to handle the line-based logic
    return this.handleAddDateAtLine(
      checking,
      cursor.line,
      editor,
      view,
      'SCHEDULED',
    );
  }

  /**
   * Handle adding a deadline date to the task at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  handleAddDeadlineDateAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    // Get the current line from the editor
    const cursor = editor.getCursor();

    // Use the extracted method to handle the line-based logic
    return this.handleAddDateAtLine(
      checking,
      cursor.line,
      editor,
      view,
      'DEADLINE',
    );
  }

  /**
   * Handle adding a description to the task at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  handleAddDescriptionAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    const cursor = editor.getCursor();
    return this.handleAddDescriptionAtLine(checking, cursor.line, editor, view);
  }

  /**
   * Handle adding a description to the task at the specified line
   * @param checking - Whether this is just a check to see if the command is available
   * @param lineNumber - The line number to check
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the operation was successful
   */
  handleAddDescriptionAtLine(
    checking: boolean,
    lineNumber: number,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    const vaultScanner = this.plugin.getVaultScanner();
    if (!vaultScanner) return false;

    const line = editor.getLine(lineNumber);
    const parser = vaultScanner.getParser();
    if (!parser?.testRegex.test(line)) return false;

    if (checking) return true;

    const taskLineSplit = splitTrailingBlockAnchor(line);
    const taskLineAnchor = taskLineSplit.anchor;

    // Parse task to get indent
    const task = parser.parseLineAsTask(line, lineNumber, '');
    const taskIndent = task
      ? getTaskIndent(task)
      : (line.match(/^(\s*)/)?.[1] ?? '');

    // Detect an existing description before touching the task-line anchor: if
    // one exists, selecting it must leave the editor byte-for-byte unchanged.
    // The scan reads only through the task's metadata block.
    const existingIdx = findDescriptionLineInSource(
      editor,
      lineNumber + 1,
      taskIndent,
      this.keywordManager,
    );

    if (existingIdx >= 0) {
      // DESCRIPTION: already exists — move cursor to the end of its value,
      // before trailing whitespace or a block anchor. Empty values still end
      // after the DESCRIPTION: prefix.
      const descInfo = parseDescriptionLineInfo(editor.getLine(existingIdx));
      editor.setCursor({
        line: existingIdx,
        ch: descInfo?.valueEnd ?? editor.getLine(existingIdx).length,
      });
      return true;
    }

    // Inserting DESCRIPTION directly below the task line would otherwise
    // leave a task-line anchor stranded above the new metadata.
    if (taskLineAnchor) {
      editor.replaceRange(
        taskLineSplit.text,
        { line: lineNumber, ch: 0 },
        { line: lineNumber, ch: line.length },
      );
    }

    // Insert new DESCRIPTION: line after the task line
    const insertLine = lineNumber + 1;
    const descIndent = task ? getDateLineIndent(task) : taskIndent;
    const descLine = `${descIndent}DESCRIPTION: `;
    const lineBeforeInsert = editor.getLine(insertLine - 1);
    const newlineBefore = lineBeforeInsert.endsWith('\n') ? '' : '\n';
    editor.replaceRange(
      newlineBefore + descLine,
      { line: insertLine - 1, ch: editor.getLine(insertLine - 1).length },
      { line: insertLine - 1, ch: editor.getLine(insertLine - 1).length },
    );

    if (task) {
      relocateBlockAnchorInEditor(
        editor,
        task.line,
        getTaskIndent(task),
        taskLineAnchor,
      );
    }

    // Position the cursor inside the description, before any suffix the
    // relocation placed on this line.
    const inserted = editor.getLine(insertLine) ?? '';
    const anchorIndex = taskLineAnchor
      ? inserted.indexOf(`^${taskLineAnchor}`)
      : -1;
    editor.setCursor({
      line: insertLine,
      ch:
        anchorIndex >= 0
          ? anchorIndex
          : Math.min(descLine.length, inserted.length),
    });
    return true;
  }

  /**
   * Handle setting priority on the task at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @param priority - The priority to set ('high', 'med', or 'low')
   * @returns boolean indicating if the command is available
   */
  async handleSetPriorityAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
    priority: 'high' | 'med' | 'low',
  ): Promise<boolean> {
    const cursor = editor.getCursor();

    return this.handleSetPriorityAtLine(
      checking,
      cursor.line,
      editor,
      view,
      priority,
    );
  }

  /**
   * Handle setting high priority on the task at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  async handleSetPriorityHighAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): Promise<boolean> {
    return this.handleSetPriorityAtCursor(checking, editor, view, 'high');
  }

  /**
   * Handle setting medium priority on the task at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  async handleSetPriorityMediumAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): Promise<boolean> {
    return this.handleSetPriorityAtCursor(checking, editor, view, 'med');
  }

  /**
   * Handle setting low priority on the task at the current cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  async handleSetPriorityLowAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): Promise<boolean> {
    return this.handleSetPriorityAtCursor(checking, editor, view, 'low');
  }

  /**
   * Handle setting priority on the task at the specified line
   * @param checking - Whether this is just a check to see if the command is available
   * @param lineNumber - The line number to check
   * @param editor - The editor instance
   * @param view - The markdown view
   * @param priority - The priority to set ('high', 'med', or 'low')
   * @returns boolean indicating if the operation was successful
   */
  async handleSetPriorityAtLine(
    checking: boolean,
    lineNumber: number,
    editor: Editor,
    view: MarkdownView,
    priority: 'high' | 'med' | 'low',
  ): Promise<boolean> {
    const taskEditor = this.plugin.taskEditor;
    const vaultScanner = this.plugin.getVaultScanner();
    const taskUpdateCoordinator = this.plugin.taskUpdateCoordinator;

    if (!taskEditor || !vaultScanner) {
      return false;
    }

    // Resolve to parent task if cursor is on a date line
    lineNumber = this.resolveTaskLineFromCursor(editor, lineNumber);

    // Get the line from the editor
    const line = editor.getLine(lineNumber);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();
    if (!parser?.testRegex.test(line)) {
      return false;
    }

    if (checking) {
      return true;
    }

    // Remove any slash command from the raw editor line
    // The user could have typed /<anything> to trigger the command palette
    // The slash command text must be removed directly from the editor line
    // BEFORE parsing, so we never use stale parsed content
    let cleanLine = line;
    const cleanedLine = this.cleanSlashCommandFromEditorLine(
      editor,
      lineNumber,
    );
    if (cleanedLine !== null) {
      cleanLine = cleanedLine;
    }

    // Parse the task from the cleaned editor line ONLY
    // Do NOT use parseTaskFromLine() — that merges stored vault data which may be stale
    // The stored tasks will be updated on the next vault scan
    const task = parser.parseLineAsTask(
      cleanLine,
      lineNumber,
      view.file?.path || '',
    );

    if (task) {
      // Use TaskUpdateCoordinator for consistent UI updates
      if (taskUpdateCoordinator) {
        await taskUpdateCoordinator.updateTaskPriority(
          task,
          priority,
          'editor',
        );
      } else {
        // Fallback to TaskEditor if coordinator not available
        taskEditor.updateTaskPriority(task, priority).catch((error) => {
          new Notice('Failed to update task priority');
          console.error('Error updating task priority:', error);
        });
      }
    }

    return true;
  }

  /**
   * Handle adding a date to the task at the specified line
   * @param checking - Whether this is just a check to see if the command is available
   * @param lineNumber - The line number to check
   * @param editor - The editor instance
   * @param view - The markdown view
   * @param dateType - The type of date to add ('SCHEDULED' or 'DEADLINE')
   * @returns boolean indicating if the operation was successful
   */
  handleAddDateAtLine(
    checking: boolean,
    lineNumber: number,
    editor: Editor,
    view: MarkdownView,
    dateType: 'SCHEDULED' | 'DEADLINE',
  ): boolean {
    const vaultScanner = this.plugin.getVaultScanner();

    if (!vaultScanner) {
      return false;
    }

    // Get the line from the editor
    const line = editor.getLine(lineNumber);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();
    if (!parser?.testRegex.test(line)) {
      return false;
    }

    if (checking) {
      return true;
    }

    // Check if the date already exists in the following lines
    const existingDateLine = this.findExistingDateLine(
      editor,
      lineNumber,
      dateType,
    );

    if (existingDateLine !== null) {
      // Date already exists, move cursor to it and select the date content
      this.moveCursorToDateLine(editor, existingDateLine);
      return true;
    }

    // Insert the new date line
    this.insertDateLine(editor, lineNumber, dateType);
    return true;
  }

  /**
   * Find an existing date line of the specified type after the task line
   * @param editor - The editor instance
   * @param taskLineNumber - The task line number
   * @param dateType - The type of date to find ('SCHEDULED' or 'DEADLINE')
   * @returns The line number of the existing date line, or null if not found
   */
  private findExistingDateLine(
    editor: Editor,
    taskLineNumber: number,
    dateType: 'SCHEDULED' | 'DEADLINE',
  ): number | null {
    const totalLines = editor.lineCount();
    const taskLine = editor.getLine(taskLineNumber);

    // Parse the task to get its state and raw text for indent calculation
    const vaultScanner = this.plugin.getVaultScanner();
    const parser = vaultScanner?.getParser();
    const task = parser?.parseLine(taskLine, taskLineNumber, '') ?? null;
    const taskIndent = task
      ? getTaskIndent(task)
      : (taskLine.match(/^(\s*)/)?.[1] ?? '');

    // Build lines array from editor.getLine()
    const lines: string[] = [];
    for (let i = 0; i < totalLines; i++) {
      lines.push(editor.getLine(i));
    }

    const dateLineIndex = findDateLine(
      lines,
      taskLineNumber + 1,
      dateType,
      taskIndent,
      this.keywordManager,
    );

    return dateLineIndex >= 0 ? dateLineIndex : null;
  }

  /** Read the live editor buffer as lines. */
  private editorLines(editor: Editor): string[] {
    return Array.from({ length: editor.lineCount() }, (_, i) =>
      editor.getLine(i),
    );
  }

  private blockAnchorOfEditor(editor: Editor, task: Task): string | null {
    if (
      task.isTableTask ||
      task.sourceFormat === 'org' ||
      task.sourceFormat === 'code-comment'
    ) {
      return null;
    }
    return (
      findTaskBlockAnchor(
        this.editorLines(editor),
        task.line,
        getTaskIndent(task),
      )?.anchor ?? null
    );
  }

  /**
   * Insert a new date line at the appropriate position
   * @param editor - The editor instance
   * @param taskLineNumber - The task line number
   * @param dateType - The type of date to insert ('SCHEDULED' or 'DEADLINE')
   */
  private insertDateLine(
    editor: Editor,
    taskLineNumber: number,
    dateType: 'SCHEDULED' | 'DEADLINE',
  ): void {
    const currentDate = this.getCurrentDateString();

    // Start by inserting immediately after the task line
    let insertLine = taskLineNumber + 1;

    const totalLines = editor.lineCount();
    const taskLine = editor.getLine(taskLineNumber);

    // Parse the task to get its state and raw text for indent calculation
    const vaultScanner = this.plugin.getVaultScanner();
    const parser = vaultScanner?.getParser();
    const task = parser?.parseLine(taskLine, taskLineNumber, '') ?? null;
    const taskIndent = task
      ? getTaskIndent(task)
      : (taskLine.match(/^(\s*)/)?.[1] ?? '');
    const dateLineIndent = task ? getDateLineIndent(task) : taskIndent;
    const taskLineAnchor = task ? this.blockAnchorOfEditor(editor, task) : null;

    const writer = this.plugin.taskEditor;
    if (task && writer?.insertDateLineFromEditor) {
      const result = writer.insertDateLineFromEditor(
        editor,
        task,
        dateType,
        `<${currentDate}>`,
      );
      this.moveCursorToDateLine(editor, result.line);
      return;
    }

    // Create the date line with the correct indent (2 spaces more than task indent)
    const dateLine = `${dateLineIndent}${dateType}: <${currentDate}>`;

    // Build lines array from editor.getLine()
    const lines: string[] = [];
    for (let i = 0; i < totalLines; i++) {
      lines.push(editor.getLine(i));
    }

    // Check if there are existing date lines to determine insertion order
    const scheduledLineIndex = findDateLine(
      lines,
      taskLineNumber + 1,
      'SCHEDULED',
      taskIndent,
      this.keywordManager,
    );

    // Determine the correct insertion position
    if (dateType === 'SCHEDULED') {
      // Insert scheduled date immediately after task line (before any existing dates)
      insertLine = taskLineNumber + 1;
    } else if (dateType === 'DEADLINE') {
      if (scheduledLineIndex >= 0) {
        // Insert deadline after scheduled date
        insertLine = scheduledLineIndex + 1;
      } else {
        // Insert deadline immediately after task line
        insertLine = taskLineNumber + 1;
      }
    }

    // Determine if we're inserting between existing date lines
    const lineBeforeInsert = editor.getLine(insertLine - 1);
    const isInsertingBetweenDateLines =
      lineBeforeInsert.trim().startsWith('SCHEDULED:') ||
      lineBeforeInsert.trim().startsWith('DEADLINE:');

    // Check if there's a date line after the insertion point
    const lineAfterInsert = editor.getLine(insertLine);
    const isInsertingBeforeDateLine =
      lineAfterInsert.trim().startsWith('SCHEDULED:') ||
      lineAfterInsert.trim().startsWith('DEADLINE:');

    // Check if the line before insert already ends with a newline
    const lineBeforeInsertEndsWithNewline = editor
      .getLine(insertLine - 1)
      .endsWith('\n');

    // Insert the date line with appropriate newlines
    if (isInsertingBetweenDateLines) {
      // Insert newline + date line (no extra newline after when between dates)
      // Only add newline before if the previous line doesn't already end with one
      const newlineBefore = lineBeforeInsertEndsWithNewline ? '' : '\n';
      editor.replaceRange(
        newlineBefore + dateLine,
        { line: insertLine - 1, ch: editor.getLine(insertLine - 1).length },
        { line: insertLine - 1, ch: editor.getLine(insertLine - 1).length },
      );
    } else if (isInsertingBeforeDateLine) {
      // Inserting before an existing date line (e.g., adding scheduled before deadline)
      // Add newline before but no newline after (since there's already a date line after)
      const newlineBefore = lineBeforeInsertEndsWithNewline ? '' : '\n';
      editor.replaceRange(
        newlineBefore + dateLine,
        { line: insertLine - 1, ch: editor.getLine(insertLine - 1).length },
        { line: insertLine - 1, ch: editor.getLine(insertLine - 1).length },
      );
    } else {
      // Insert with newline before (no newline after - existing content follows naturally)
      editor.replaceRange(
        '\n' + dateLine,
        { line: insertLine - 1, ch: editor.getLine(insertLine - 1).length },
        { line: insertLine - 1, ch: editor.getLine(insertLine - 1).length },
      );
    }

    if (task) {
      relocateBlockAnchorInEditor(
        editor,
        task.line,
        getTaskIndent(task),
        taskLineAnchor,
      );
    }
    this.moveCursorToDateLine(editor, insertLine);
  }

  /**
   * Move cursor to the date line and select the date content
   * @param editor - The editor instance
   * @param dateLineNumber - The date line number
   */
  private moveCursorToDateLine(editor: Editor, dateLineNumber: number): void {
    const dateLine = editor.getLine(dateLineNumber);

    // Find the date content within the line (between < and >)
    const dateMatch = dateLine.match(/<([^>]+)>/);

    if (dateMatch && dateMatch.index !== undefined) {
      const dateStart = dateMatch.index + 1; // Position after <
      const dateEnd = dateStart + dateMatch[1].length; // Position before >

      // Set cursor position and selection
      editor.setCursor({ line: dateLineNumber, ch: dateStart });
      editor.setSelection(
        { line: dateLineNumber, ch: dateStart },
        { line: dateLineNumber, ch: dateEnd },
      );
    }
  }

  /**
   * Get current date as YYYY-MM-DD string
   */
  private getCurrentDateString(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Handle copying task at cursor to today's daily note
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  handleCopyTaskToTodayAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    // Check if daily notes plugin is enabled
    if (!isDailyNotesPluginEnabledSync(this.plugin.app)) {
      return false;
    }

    const vaultScanner = this.plugin.getVaultScanner();
    if (!vaultScanner) {
      return false;
    }

    // Get the cursor position
    const cursor = editor.getCursor();
    const lineNumber = cursor.line;

    // Get the line from the editor
    const line = editor.getLine(lineNumber);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();
    if (!parser?.testRegex.test(line)) {
      return false;
    }

    if (checking) {
      return true;
    }

    // Parse the task from the line
    const task = this.parseTaskFromLine(
      line,
      lineNumber,
      view.file?.path || '',
    );

    if (!task) {
      return false;
    }

    // Perform the async operation without waiting
    void (async () => {
      try {
        // Get today's daily note
        const todayNote = await getTodayDailyNote(this.plugin.app);
        if (!todayNote) {
          new Notice('Failed to get or create today daily note');
          return;
        }

        // Check if task is already on today's daily note
        if (isTaskOnTodayDailyNote(task, todayNote)) {
          new Notice('Task is already on today daily note');
          return;
        }

        // Remove any slash command text directly from the editor line
        // before reading content, so we never use stale parsed data
        this.cleanSlashCommandFromEditorLine(editor, lineNumber);

        const cleanedLine = editor.getLine(lineNumber);
        const taskToTransfer =
          this.parseTaskFromLine(
            cleanedLine,
            lineNumber,
            view.file?.path || '',
          ) ?? task;

        const writer = this.plugin.taskEditor;
        if (!writer) {
          new Notice('Failed to write task');
          return;
        }

        const result = await writer.transferTask(
          taskToTransfer,
          todayNote,
          'copy',
        );
        this.notifyEditorTransferResult(result, 'copy');
      } catch (error) {
        console.error('[TODOseq] Failed to copy task to today:', error);
        new Notice('Failed to copy task to today');
      }
    })();

    return true;
  }

  /**
   * Handle copying task at cursor to clipboard
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  handleCopyTaskAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    const vaultScanner = this.plugin.getVaultScanner();
    if (!vaultScanner) {
      return false;
    }

    // Get the cursor position
    const cursor = editor.getCursor();
    const lineNumber = cursor.line;

    // Get the line from the editor
    const line = editor.getLine(lineNumber);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();
    if (!parser?.testRegex.test(line)) {
      return false;
    }

    if (checking) {
      return true;
    }

    // Parse the task from the line
    const task = this.parseTaskFromLine(
      line,
      lineNumber,
      view.file?.path || '',
    );

    if (!task) {
      return false;
    }

    const editorContent = editor.getValue();
    const editorLines = editorContent.split('\n');
    const allLines = readTaskBlockFromLines(editorLines, task);

    const textToCopy = allLines.join('\n');
    navigator.clipboard.writeText(textToCopy).then(
      () => {
        new Notice('Task copied to clipboard');
      },
      () => {
        new Notice('Failed to copy task');
      },
    );

    return true;
  }

  /**
   * Handle moving task at cursor to today's daily note
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  handleMoveTaskToTodayAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    // Check if daily notes plugin is enabled
    if (!isDailyNotesPluginEnabledSync(this.plugin.app)) {
      return false;
    }

    const vaultScanner = this.plugin.getVaultScanner();
    if (!vaultScanner) {
      return false;
    }

    // Get the cursor position
    const cursor = editor.getCursor();
    const lineNumber = cursor.line;

    // Get the line from the editor
    const line = editor.getLine(lineNumber);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();
    if (!parser?.testRegex.test(line)) {
      return false;
    }

    if (checking) {
      return true;
    }

    // Parse the task from the line
    const task = this.parseTaskFromLine(
      line,
      lineNumber,
      view.file?.path || '',
    );

    if (!task) {
      return false;
    }

    // Perform the async operation without waiting
    void (async () => {
      try {
        // Get today's daily note
        const todayNote = await getTodayDailyNote(this.plugin.app);
        if (!todayNote) {
          new Notice('Failed to get or create today daily note');
          return;
        }

        // Check if task is already on today's daily note
        if (isTaskOnTodayDailyNote(task, todayNote)) {
          new Notice('Task is already on today daily note');
          return;
        }

        // Remove any slash command text directly from the editor line
        this.cleanSlashCommandFromEditorLine(editor, lineNumber);

        const cleanedLine = editor.getLine(lineNumber);
        const taskToTransfer =
          this.parseTaskFromLine(
            cleanedLine,
            lineNumber,
            view.file?.path || '',
          ) ?? task;

        const writer = this.plugin.taskEditor;
        if (!writer) {
          new Notice('Failed to write task');
          return;
        }

        const result = await writer.transferTask(
          taskToTransfer,
          todayNote,
          'move',
        );
        this.notifyEditorTransferResult(result, 'move');
      } catch (error) {
        console.error('[TODOseq] Failed to move task to today:', error);
        new Notice('Failed to move task to today');
      }
    })();

    return true;
  }

  /**
   * Handle migrating a task to today's daily note.
   * Copies the task to today's daily note and updates the source task
   * to the migrated state keyword.
   *
   * @param checking - If true, only check if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the command is available
   */
  handleMigrateTaskToTodayAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    // Check if daily notes plugin is enabled
    if (!isDailyNotesPluginEnabledSync(this.plugin.app)) {
      return false;
    }

    // Check if migrate state keyword is configured
    if (!this.plugin.settings.migrateToTodayState) {
      return false;
    }

    const vaultScanner = this.plugin.getVaultScanner();
    if (!vaultScanner) {
      return false;
    }

    // Get the cursor position
    const cursor = editor.getCursor();
    const lineNumber = cursor.line;

    // Get the line from the editor
    const line = editor.getLine(lineNumber);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();
    if (!parser?.testRegex.test(line)) {
      return false;
    }

    if (checking) {
      return true;
    }

    // Parse the task from the line
    const task = this.parseTaskFromLine(
      line,
      lineNumber,
      view.file?.path || '',
    );

    if (!task) {
      return false;
    }

    // Perform the async operation without waiting
    void (async () => {
      try {
        // Get today's daily note
        const todayNote = await getTodayDailyNote(this.plugin.app);
        if (!todayNote) {
          new Notice('Failed to get or create today daily note');
          return;
        }

        // Check if task is already on today's daily note
        if (isTaskOnTodayDailyNote(task, todayNote)) {
          new Notice('Task is already on today daily note');
          return;
        }

        // Remove any slash command text directly from the editor line
        this.cleanSlashCommandFromEditorLine(editor, lineNumber);

        const cleanedLine = editor.getLine(lineNumber);
        const taskToTransfer =
          this.parseTaskFromLine(
            cleanedLine,
            lineNumber,
            view.file?.path || '',
          ) ?? task;

        const writer = this.plugin.taskEditor;
        if (!writer) {
          new Notice('Failed to write task');
          return;
        }

        const result = await writer.transferTask(
          taskToTransfer,
          todayNote,
          'migrate',
        );
        this.notifyEditorTransferResult(result, 'migrate');
      } catch (error) {
        console.error('[TODOseq] Failed to migrate task to today:', error);
        new Notice('Failed to migrate task to today');
      }
    })();

    return true;
  }

  private notifyEditorTransferResult(
    result: TaskTransferResult,
    action: 'copy' | 'move' | 'migrate',
  ): void {
    const successMessage =
      action === 'copy'
        ? 'Task copied to today daily note'
        : action === 'move'
          ? 'Task moved to today daily note'
          : 'Task migrated to today daily note';
    const failureMessage =
      action === 'copy'
        ? 'Failed to copy task to today'
        : action === 'move'
          ? 'Failed to move task to today'
          : 'Failed to migrate task to today';

    switch (result.status) {
      case 'success':
        new Notice(successMessage);
        break;
      case 'already-there':
        new Notice('Task is already on today daily note');
        break;
      case 'stale-source':
        new Notice('Task has changed; please try again');
        break;
      case 'destination-failed':
        new Notice(failureMessage);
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
          this.plugin.taskEditor,
          failed,
          result.unreadablePaths,
          result.referenceDiscoveryFailed,
        );
        break;
      }
    }
  }

  /**
   * Open the task context menu at the cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the operation was successful
   */
  handleOpenContextMenuAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    const vaultScanner = this.plugin.getVaultScanner();

    if (!vaultScanner) {
      return false;
    }

    const cursor = editor.getCursor();
    const line = editor.getLine(cursor.line);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();

    if (!parser?.testRegex.test(line)) {
      // Try footnote regex specifically
      const footnoteRegex =
        /\[\^\d+\]:\s+(TODO|DOING|LATER|DONE|CANCELED|CANCELLED|WAIT|WAITING|NOW|IN-PROGRESS)\s+/;
      const footnoteResult = footnoteRegex.test(line);
      if (!footnoteResult) {
        return false;
      }
    }

    if (checking) {
      return true;
    }

    const filePath = view.file?.path || '';

    // Parse the task from the line
    const task = this.parseTaskFromLine(line, cursor.line, filePath);

    if (!task) {
      return false;
    }

    // Get cursor position in screen coordinates using CodeMirror editor
    const cmEditor = (view.editor as { cm?: EditorView })?.cm;
    if (!cmEditor) {
      return false;
    }

    const pos = editor.posToOffset({ line: cursor.line, ch: 0 });
    const coords = cmEditor.coordsAtPos(pos);

    if (!coords) {
      return false;
    }

    // Create context menu with callbacks
    const contextMenu = new TaskContextMenu(
      {
        onGoToTask: (task: Task) => {
          // Navigate to the task location (already there since we're in editor)
          // This callback is mainly for task list view
        },
        onCopyTask: (task: Task) => {
          this.handleCopyTaskAtCursor(false, editor, view);
        },
        onCopyTaskToToday: (task: Task) => {
          this.handleCopyTaskToTodayAtCursor(false, editor, view);
        },
        onMoveTaskToToday: (task: Task) => {
          this.handleMoveTaskToTodayAtCursor(false, editor, view);
        },
        onMigrateTaskToToday: (task: Task) => {
          this.handleMigrateTaskToTodayAtCursor(false, editor, view);
        },
        onPriorityChange: (
          task: Task,
          priority: 'high' | 'med' | 'low' | null,
        ) => {
          const taskUpdateCoordinator = this.plugin.taskUpdateCoordinator;
          if (taskUpdateCoordinator) {
            taskUpdateCoordinator
              .updateTask({
                task,
                type: 'priority',
                source: 'editor',
                newPriority: priority,
              })
              .catch((error) => {
                new Notice('Failed to update task priority');
                console.error('Error updating task priority:', error);
              });
          }
        },
        onScheduledDateChange: (
          task: Task,
          date: Date | null,
          repeat?: DateRepeatInfo | null,
          warningPeriod?: WarningPeriodInfo | null,
        ) => {
          const taskUpdateCoordinator = this.plugin.taskUpdateCoordinator;
          if (taskUpdateCoordinator) {
            taskUpdateCoordinator
              .updateTask({
                task,
                type: 'scheduled-date',
                source: 'editor',
                newDate: date,
                newRepeat: repeat,
                newWarningPeriod: warningPeriod,
              })
              .catch((error) => {
                new Notice('Failed to update task date');
                console.error('Error updating task date:', error);
              });
          }
        },
        onCompleteAnyway: (task: Task) => {
          const coordinator = this.plugin.taskUpdateCoordinator;
          if (!coordinator) return;
          const target =
            coordinator.stateTransitionManager.getNextCompletedOrArchivedState(
              task.state,
            );
          return coordinator.updateTask({
            task,
            type: 'state',
            source: 'editor',
            newState: target,
            forceCompletion: true,
          });
        },
        onDeadlineDateChange: (
          task: Task,
          date: Date | null,
          repeat?: DateRepeatInfo | null,
          warningPeriod?: WarningPeriodInfo | null,
        ) => {
          const taskUpdateCoordinator = this.plugin.taskUpdateCoordinator;
          if (taskUpdateCoordinator) {
            taskUpdateCoordinator
              .updateTask({
                task,
                type: 'deadline-date',
                source: 'editor',
                newDate: date,
                newRepeat: repeat,
                newWarningPeriod: warningPeriod,
              })
              .catch((error) => {
                new Notice('Failed to update task deadline');
                console.error('Error updating task deadline:', error);
              });
          }
        },
      },
      {
        weekStartsOn: this.plugin.settings.weekStartsOn,
        migrateToTodayState: this.plugin.settings.migrateToTodayState,
        enforceBlockedTasks: this.plugin.settings.enforceBlockedTasks,
        taskWriter: this.plugin.taskEditor,
        dependencyManager: this.plugin.taskDependencyManager,
        taskUpdateCoordinator: this.plugin.taskUpdateCoordinator,
      },
      this.plugin.app,
      this.plugin.taskStateManager,
    );

    // Show context menu at cursor position
    contextMenu
      .show(task, { x: coords.left, y: coords.top + 20 })
      .catch((error) => {
        new Notice('Failed to show context menu');
        console.error('Error showing context menu:', error);
      });

    return true;
  }

  /**
   * Open the date picker for scheduled date at the cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the operation was successful
   */
  handleOpenScheduledDatePickerAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    return this.handleOpenDatePickerAtCursor(
      checking,
      editor,
      view,
      'scheduled',
    );
  }

  /**
   * Open the date picker for deadline date at the cursor position
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @returns boolean indicating if the operation was successful
   */
  handleOpenDeadlineDatePickerAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
  ): boolean {
    return this.handleOpenDatePickerAtCursor(
      checking,
      editor,
      view,
      'deadline',
    );
  }

  /**
   * Open the date picker at the cursor position for the specified mode
   * @param checking - Whether this is just a check to see if the command is available
   * @param editor - The editor instance
   * @param view - The markdown view
   * @param mode - The date picker mode ('scheduled' or 'deadline')
   * @returns boolean indicating if the operation was successful
   */
  private handleOpenDatePickerAtCursor(
    checking: boolean,
    editor: Editor,
    view: MarkdownView,
    mode: DatePickerMode,
  ): boolean {
    const vaultScanner = this.plugin.getVaultScanner();

    if (!vaultScanner) {
      return false;
    }

    const cursor = editor.getCursor();
    const line = editor.getLine(cursor.line);

    // Check if this line contains a valid task using VaultScanner's parser
    const parser = vaultScanner.getParser();

    // Table cell task detection for date pickers
    if (isTableRow(line) && parser && !parser.testRegex.test(line)) {
      const cells = parseTableCells(line);

      for (let i = 0; i < cells.length; i++) {
        const { content, start, end } = cells[i];
        if (!content) continue;
        if (cursor.ch >= start && cursor.ch < end) {
          const task = parser.parseTableTaskFromCell(
            content,
            cursor.line,
            view.file?.path ?? '',
            i,
          );
          if (task) {
            if (checking) return true;
            const cmEditor = (view.editor as { cm?: EditorView })?.cm;
            if (!cmEditor) return false;
            const pos2 = editor.posToOffset({ line: cursor.line, ch: 0 });
            const coords = cmEditor.coordsAtPos(pos2);
            if (!coords) return false;
            const initialDate =
              mode === 'scheduled' ? task.scheduledDate : task.deadlineDate;
            const initialRepeat =
              mode === 'scheduled'
                ? task.scheduledDateRepeat
                : task.deadlineDateRepeat;
            const initialWarning =
              mode === 'scheduled'
                ? task.scheduledWarningPeriod
                : task.deadlineWarningPeriod;
            const datePicker = new DatePicker(
              {
                onDateSelected: (
                  date: Date | null,
                  repeat: DateRepeatInfo | null,
                  selectedMode: DatePickerMode,
                  warningPeriod?: WarningPeriodInfo | null,
                ) => {
                  const taskUpdateCoordinator =
                    this.plugin.taskUpdateCoordinator;
                  if (taskUpdateCoordinator) {
                    const updateType =
                      selectedMode === 'scheduled'
                        ? 'scheduled-date'
                        : 'deadline-date';
                    taskUpdateCoordinator
                      .updateTask({
                        task,
                        type: updateType,
                        source: 'editor',
                        newDate: date,
                        newRepeat: repeat,
                        newWarningPeriod: warningPeriod,
                      })
                      .then((outcome) =>
                        this.reportTableUpdateFailure(
                          outcome,
                          'Failed to update task date',
                        ),
                      )
                      .catch((error) => {
                        new Notice('Failed to update task date');
                        console.error('Error updating task date:', error);
                      });
                  }
                },
              },
              { weekStartsOn: this.plugin.settings.weekStartsOn },
            );
            datePicker
              .show(
                { x: coords.left, y: coords.top + 20 },
                mode,
                initialDate ?? undefined,
                initialRepeat ?? undefined,
                initialWarning ?? undefined,
              )
              .catch((error) => {
                console.error('Error showing date picker:', error);
              });
            return true;
          }
          break;
        }
      }
    }

    if (!parser?.testRegex.test(line)) {
      // Try footnote regex specifically
      const footnoteRegex =
        /\[\^\d+\]:\s+(TODO|DOING|LATER|DONE|CANCELED|CANCELLED|WAIT|WAITING|NOW|IN-PROGRESS)\s+/;
      const footnoteResult = footnoteRegex.test(line);
      if (!footnoteResult) {
        return false;
      }
    }

    if (checking) {
      return true;
    }

    const filePath = view.file?.path || '';

    // Parse the task from the line
    const task = this.parseTaskFromLine(line, cursor.line, filePath);

    if (!task) {
      return false;
    }

    // Get cursor position in screen coordinates using CodeMirror editor
    const cmEditor = (view.editor as { cm?: EditorView })?.cm;
    if (!cmEditor) {
      return false;
    }

    const pos = editor.posToOffset({ line: cursor.line, ch: 0 });
    const coords = cmEditor.coordsAtPos(pos);

    if (!coords) {
      return false;
    }

    // Get initial date based on mode
    const initialDate =
      mode === 'scheduled' ? task.scheduledDate : task.deadlineDate;
    const initialRepeat =
      mode === 'scheduled' ? task.scheduledDateRepeat : task.deadlineDateRepeat;
    const initialWarning =
      mode === 'scheduled'
        ? task.scheduledWarningPeriod
        : task.deadlineWarningPeriod;

    // Create date picker with callbacks
    const datePicker = new DatePicker(
      {
        onDateSelected: (
          date: Date | null,
          repeat: DateRepeatInfo | null,
          selectedMode: DatePickerMode,
          warningPeriod?: WarningPeriodInfo | null,
        ) => {
          const taskUpdateCoordinator = this.plugin.taskUpdateCoordinator;
          if (taskUpdateCoordinator) {
            const updateType =
              selectedMode === 'scheduled' ? 'scheduled-date' : 'deadline-date';
            taskUpdateCoordinator
              .updateTask({
                task,
                type: updateType,
                source: 'editor',
                newDate: date,
                newRepeat: repeat,
                newWarningPeriod: warningPeriod,
              })
              .catch((error) => {
                new Notice('Failed to update task date');
                console.error('Error updating task date:', error);
              });
          }
        },
      },
      {
        weekStartsOn: this.plugin.settings.weekStartsOn,
      },
    );

    // Show date picker at cursor position
    datePicker
      .show(
        { x: coords.left, y: coords.top + 20 },
        mode,
        initialDate,
        initialRepeat,
        initialWarning,
      )
      .catch((error) => {
        new Notice('Failed to show date picker');
        console.error('Error showing date picker:', error);
      });

    return true;
  }
}
