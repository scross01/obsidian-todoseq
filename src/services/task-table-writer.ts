import { App, MarkdownView, TFile } from 'obsidian';
import type TodoTracker from '../main';
import { Task, DateRepeatInfo, WarningPeriodInfo } from '../types/task';
import { KeywordManager } from '../utils/keyword-manager';
import { DateUtils } from '../utils/date-utils';
import { DateParser } from '../parser/date-parser';
import {
  parseTableCells,
  replaceTableCellContent,
} from '../utils/task-line-utils';

/**
 * Primitives TaskWriter passes in so this module never imports it. The shared
 * planning comparisons stay on TaskWriter; the task-line and date-line
 * generators are its static formatters.
 */
export interface TaskTableWriterDeps {
  generateTaskLine: (
    task: Task,
    newState: string,
    keepPriority: boolean,
    keywordManager: KeywordManager,
  ) => { newLine: string; completed: boolean };
  buildDateLineContent: (
    date: Date,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ) => string;
  resolveClosedDateAction: (
    task: Task,
    newState: string,
  ) => 'add' | 'remove' | 'keep';
  lineMatchesRecurrenceTarget: (
    line: string | undefined,
    task: Task,
  ) => boolean;
  sameDate: (a: Date | null, b: Date | null) => boolean;
  sameRepeat: (a: DateRepeatInfo | null, b: DateRepeatInfo | null) => boolean;
  sameWarningPeriod: (
    a: WarningPeriodInfo | null,
    b: WarningPeriodInfo | null,
  ) => boolean;
}

/**
 * Table-cell task writes: rewrite only the target cell of a Markdown table
 * row, preserving sibling cells, inline <br> metadata and the row structure.
 * Owned and delegated to by TaskWriter, which remains the public write entry
 * point.
 */
/** Recurrence rollover inputs for a table-cell task. */
export interface TableCellRecurrenceOptions {
  newScheduledDate?: Date | null;
  newDeadlineDate?: Date | null;
  newScheduledRepeat?: DateRepeatInfo | null;
  newDeadlineRepeat?: DateRepeatInfo | null;
  newScheduledWarningPeriod?: WarningPeriodInfo | null;
  newDeadlineWarningPeriod?: WarningPeriodInfo | null;
  newState?: string;
  expectedRecurrence?: {
    scheduledDate?: Date | null;
    scheduledDateRepeat?: DateRepeatInfo | null;
    scheduledWarningPeriod?: WarningPeriodInfo | null;
    deadlineDate?: Date | null;
    deadlineDateRepeat?: DateRepeatInfo | null;
    deadlineWarningPeriod?: WarningPeriodInfo | null;
  };
}

export class TaskTableWriter {
  constructor(
    private plugin: TodoTracker,
    private keywordManager: KeywordManager,
    private deps: TaskTableWriterDeps,
  ) {}

  private get app(): App {
    return this.plugin.app;
  }

  updateKeywordManager(keywordManager: KeywordManager): void {
    this.keywordManager = keywordManager;
  }

  private tableCellPlanningMatches(
    cellContent: string,
    expected:
      | {
          scheduledDate?: Date | null;
          scheduledDateRepeat?: DateRepeatInfo | null;
          scheduledWarningPeriod?: WarningPeriodInfo | null;
          deadlineDate?: Date | null;
          deadlineDateRepeat?: DateRepeatInfo | null;
          deadlineWarningPeriod?: WarningPeriodInfo | null;
        }
      | undefined,
  ): boolean {
    if (!expected) return true;
    const matches = (
      dateType: 'SCHEDULED' | 'DEADLINE',
      expectedDate: Date | null | undefined,
      expectedRepeat: DateRepeatInfo | null | undefined,
      expectedWarning: WarningPeriodInfo | null | undefined,
    ): boolean => {
      if (expectedDate === undefined) return true;
      const dateText =
        cellContent.match(
          new RegExp(
            `<br\\s*/?>\\s*${dateType}:\\s*(<[^>]+>|\\[[^\\]]+\\])`,
            'i',
          ),
        )?.[1] ?? null;
      if (!dateText) {
        return (
          expectedDate === null &&
          !expectedRepeat &&
          (expectedWarning === undefined || expectedWarning === null)
        );
      }
      const parsed = DateParser.parseDateWithRepeater(dateText);
      return (
        this.deps.sameDate(parsed.date, expectedDate) &&
        this.deps.sameRepeat(parsed.repeat, expectedRepeat ?? null) &&
        (expectedWarning === undefined ||
          this.deps.sameWarningPeriod(
            parsed.warningPeriod,
            expectedWarning ?? null,
          ))
      );
    };

    return (
      matches(
        'SCHEDULED',
        expected.scheduledDate,
        expected.scheduledDateRepeat,
        expected.scheduledWarningPeriod,
      ) &&
      matches(
        'DEADLINE',
        expected.deadlineDate,
        expected.deadlineDateRepeat,
        expected.deadlineWarningPeriod,
      )
    );
  }

  isTableCellDateUpdate(task: Task): boolean {
    return !!(task.isTableTask && task.tableCell);
  }

  async modifyTableCell(
    task: Task,
    mutate: (cellContent: string) => string,
    expected?: Task,
    changedMessage = 'Task row changed before recurrence update',
  ): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) return false;

    const mutateLine = (line: string): string | null => {
      if (expected && !this.deps.lineMatchesRecurrenceTarget(line, expected)) {
        throw new Error(changedMessage);
      }
      const cell = parseTableCells(line)[task.tableCell!.cellIndex];
      if (!cell) return null;
      return replaceTableCellContent(
        line,
        task.tableCell!.cellIndex,
        mutate(cell.content),
      );
    };

    // If the file is open in the active source-mode editor, update the buffer
    // directly via the Editor API. This mirrors applyLineUpdate's checkbox path
    // and avoids Obsidian's vault.process merge corrupting the table row.
    const md = this.app.workspace.getActiveViewOfType(MarkdownView);
    const isActive = md?.file?.path === task.path;
    const editor = md?.editor;
    const isSourceMode =
      isActive &&
      !!editor &&
      md?.getViewType() === 'markdown' &&
      !!md?.getMode &&
      md.getMode() === 'source';

    if (isSourceMode) {
      const line = editor.getLine(task.line);
      if (typeof line !== 'string') return false;
      const newLine = mutateLine(line);
      if (newLine === null) return false;
      editor.replaceRange(
        newLine,
        { line: task.line, ch: 0 },
        { line: task.line, ch: line.length },
      );
      return true;
    }

    let applied = false;
    await this.app.vault.process(file, (data) => {
      const lines = data.split('\n');
      if (task.line >= lines.length) return data;
      const newLine = mutateLine(lines[task.line]);
      if (newLine === null) return data;
      lines[task.line] = newLine;
      applied = true;
      return lines.join('\n');
    });
    return applied;
  }

  async applyTableCellUpdate(
    task: Task,
    newState: string,
    keepPriority: boolean,
  ): Promise<Task> {
    const { newLine, completed } = this.deps.generateTaskLine(
      task,
      newState,
      keepPriority,
      this.keywordManager,
    );

    // Extract just the keyword + text part (strip indent + listMarker)
    let cellContent = newLine;
    if (cellContent.startsWith(task.indent)) {
      cellContent = cellContent.slice(task.indent.length);
    }
    if (cellContent.startsWith(task.listMarker)) {
      cellContent = cellContent.slice(task.listMarker.length);
    }
    cellContent = cellContent.trim();

    // Table cells follow the same CLOSED matrix as list tasks
    // (resolveClosedDateAction). The parser DOES read CLOSED from <br>
    // segments into task.closedDate (TaskParser.parseTasksFromTableCells),
    // so preserve/remove decisions apply to cells exactly as to lines.
    const closedAction = this.deps.resolveClosedDateAction(task, newState);

    let fullCellContent = cellContent;
    const applied = await this.modifyTableCell(
      task,
      (origCell) => {
        const brIdx = origCell.indexOf('<br');
        let dateSuffix = brIdx >= 0 ? origCell.substring(brIdx) : '';

        if (closedAction === 'add') {
          const closedDateStr = DateUtils.formatClosedDate(new Date());
          // Cell CLOSED dates use the same [date] single-bracket format as
          // non-cell CLOSED lines (formatClosedDate output is already
          // bracketed — do NOT wrap again). The pattern tolerates historic
          // bracket depths ([date], [[date]], [[[date]]]) from earlier
          // writers so re-stamping migrates them in place.
          const closedPattern =
            /\s*<br\s*\/?>\s*CLOSED:\s*\[{1,3}[^\]]*\]{1,3}/i;
          const closedTag = `<br>CLOSED: ${closedDateStr}`;
          dateSuffix = closedPattern.test(dateSuffix)
            ? dateSuffix.replace(closedPattern, closedTag)
            : `${dateSuffix}${closedTag}`;
        } else if (closedAction === 'remove') {
          // Tolerate historic bracket depths: [[[date]]] (double-wrapping bug
          // output), [[date]], [date]. Matching {1,3} on both sides removes
          // the whole tag — a {1,2} matcher would orphan trailing ']'s.
          dateSuffix = dateSuffix.replace(
            /\s*<br\s*\/?>\s*CLOSED:\s*\[{1,3}[^\]]*\]{1,3}/i,
            '',
          );
        }
        // closedAction === 'keep': leave any existing CLOSED tag untouched.

        fullCellContent = `${cellContent}${dateSuffix}`;
        return fullCellContent;
      },
      task,
      'Task row changed before state update',
    );
    if (!applied) {
      throw new Error('Task row changed before state update');
    }

    const closedDate =
      closedAction === 'add'
        ? new Date()
        : closedAction === 'remove'
          ? null
          : task.closedDate;

    return {
      ...task,
      rawText: fullCellContent,
      state: newState,
      completed,
      closedDate,
    };
  }

  async applyTableCellContent(
    task: Task,
    cellContent: string,
    extraUpdates: Partial<Task>,
  ): Promise<Task> {
    const applied = await this.modifyTableCell(
      task,
      (origCell) => {
        const brIdx = origCell.indexOf('<br');
        const dateSuffix = brIdx >= 0 ? origCell.substring(brIdx) : '';
        return `${cellContent}${dateSuffix}`;
      },
      task,
      'Task row changed before priority update',
    );
    if (!applied) {
      throw new Error('Task row changed before priority update');
    }

    return { ...task, rawText: cellContent, ...extraUpdates };
  }

  async applyTableCellDateUpdate(
    task: Task,
    newDate: Date,
    dateType: 'SCHEDULED' | 'DEADLINE',
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<Task & { lineDelta?: number }> {
    const dateStr = this.deps.buildDateLineContent(
      newDate,
      repeat,
      warningPeriod,
    );

    const applied = await this.modifyTableCell(
      task,
      (cell) => {
        const dateTag = `${dateType}: ${dateStr}`;
        const existing = new RegExp(
          `<br\\s*/?>\\s*${dateType}:\\s*<[^>]+>`,
          'i',
        );
        return existing.test(cell)
          ? cell.replace(existing, `<br>${dateTag}`)
          : `${cell}<br>${dateTag}`;
      },
      task,
      'Task row changed before date update',
    );
    if (!applied) {
      throw new Error('Task row changed before date update');
    }

    const result: Task & { lineDelta?: number } = {
      ...task,
      ...(dateType === 'SCHEDULED'
        ? {
            scheduledDate: newDate,
            scheduledDateRepeat: repeat ?? null,
            scheduledWarningPeriod: warningPeriod ?? null,
          }
        : {
            deadlineDate: newDate,
            deadlineDateRepeat: repeat ?? null,
            deadlineWarningPeriod: warningPeriod ?? null,
          }),
    };
    return result;
  }

  async removeTableCellDate(
    task: Task,
    dateType: 'SCHEDULED' | 'DEADLINE' | 'CLOSED',
  ): Promise<Task & { lineDelta?: number }> {
    const applied = await this.modifyTableCell(
      task,
      (cell) => {
        if (dateType === 'CLOSED') {
          // Tolerate historic bracket depths: [date], [[date]], [[[date]]]
          // (the triple form is output of an earlier double-wrapping bug).
          const datePattern = new RegExp(
            `\\s*<br\\s*/?>\\s*${dateType}:\\s*\\[{1,3}[^\\]]*\\]{1,3}`,
            'i',
          );
          return cell.replace(datePattern, '');
        }
        // SCHEDULED and DEADLINE use <date> format
        const datePattern = new RegExp(
          `\\s*<br\\s*/?>\\s*${dateType}:\\s*<[^>]+>`,
          'i',
        );
        return cell.replace(datePattern, '');
      },
      task,
      'Task row changed before date update',
    );
    if (!applied) {
      throw new Error('Task row changed before date update');
    }

    const result: Task & { lineDelta?: number } = {
      ...task,
      ...(dateType === 'SCHEDULED'
        ? { scheduledDate: null }
        : dateType === 'DEADLINE'
          ? { deadlineDate: null }
          : { closedDate: null }),
    };
    return result;
  }

  async applyTableCellRecurrenceUpdate(
    task: Task,
    options: TableCellRecurrenceOptions,
    startedReset: { shouldResetStarted: boolean },
  ): Promise<Task & { lineDelta?: number }> {
    let newCellContent = task.rawText;

    const applied = await this.modifyTableCell(
      task,
      (origCell) => {
        if (
          !this.tableCellPlanningMatches(origCell, options.expectedRecurrence)
        ) {
          throw new Error('Task row changed before recurrence update');
        }
        const brIdx = origCell.indexOf('<br');
        let textPart = (
          brIdx >= 0 ? origCell.substring(0, brIdx) : origCell
        ).trim();
        let dateSuffix = brIdx >= 0 ? origCell.substring(brIdx) : '';

        // Swap the keyword (mirrors applyTableCellUpdate: strip indent +
        // list marker so only keyword + priority + text land in the cell)
        if (options.newState !== undefined) {
          const generated = this.deps.generateTaskLine(
            task,
            options.newState,
            true,
            this.keywordManager,
          );
          let cellLine = generated.newLine;
          if (cellLine.startsWith(task.indent)) {
            cellLine = cellLine.slice(task.indent.length);
          }
          if (cellLine.startsWith(task.listMarker)) {
            cellLine = cellLine.slice(task.listMarker.length);
          }
          textPart = cellLine.trim();
        }

        // Advance or remove an inline date segment in place; append only
        // when the rollover adds a date the cell doesn't carry yet.
        const replaceInlineDate = (
          dateType: 'SCHEDULED' | 'DEADLINE',
          dateStr: string | null,
        ): void => {
          const existing = new RegExp(
            `\\s*<br\\s*/?>\\s*${dateType}:\\s*<[^>]+>`,
            'i',
          );
          if (dateStr === null) {
            dateSuffix = dateSuffix.replace(existing, '');
            return;
          }
          const tag = `<br>${dateType}: ${dateStr}`;
          dateSuffix = existing.test(dateSuffix)
            ? dateSuffix.replace(existing, tag)
            : `${dateSuffix}${tag}`;
        };

        if (options.newScheduledDate !== undefined) {
          replaceInlineDate(
            'SCHEDULED',
            options.newScheduledDate === null
              ? null
              : this.deps.buildDateLineContent(
                  options.newScheduledDate,
                  options.newScheduledRepeat ?? task.scheduledDateRepeat,
                  options.newScheduledWarningPeriod !== undefined
                    ? options.newScheduledWarningPeriod
                    : task.scheduledWarningPeriod,
                ),
          );
        }

        if (options.newDeadlineDate !== undefined) {
          replaceInlineDate(
            'DEADLINE',
            options.newDeadlineDate === null
              ? null
              : this.deps.buildDateLineContent(
                  options.newDeadlineDate,
                  options.newDeadlineRepeat ?? task.deadlineDateRepeat,
                  options.newDeadlineWarningPeriod !== undefined
                    ? options.newDeadlineWarningPeriod
                    : task.deadlineWarningPeriod,
                ),
          );
        }

        newCellContent = `${textPart}${dateSuffix}`;
        return newCellContent;
      },
      task,
    );
    if (!applied) {
      throw new Error('Task row changed before recurrence update');
    }

    const completed =
      options.newState !== undefined
        ? this.keywordManager.isCompleted(options.newState)
        : task.completed;

    return {
      ...task,
      rawText: newCellContent,
      state: options.newState ?? task.state,
      completed,
      // Cells never stamp STARTED at rollover (documented limitation): with
      // tracking on, the rolled occurrence starts unstamped; with tracking
      // off the parsed value is kept (any hand-written segment also stays
      // untouched in the file by the mutation above).
      startedDate: startedReset.shouldResetStarted ? null : task.startedDate,
      scheduledDate:
        options.newScheduledDate !== undefined
          ? options.newScheduledDate
          : task.scheduledDate,
      scheduledDateRepeat:
        options.newScheduledRepeat !== undefined
          ? options.newScheduledRepeat
          : task.scheduledDateRepeat,
      scheduledWarningPeriod:
        options.newScheduledWarningPeriod !== undefined
          ? options.newScheduledWarningPeriod
          : task.scheduledWarningPeriod,
      deadlineDate:
        options.newDeadlineDate !== undefined
          ? options.newDeadlineDate
          : task.deadlineDate,
      deadlineDateRepeat:
        options.newDeadlineRepeat !== undefined
          ? options.newDeadlineRepeat
          : task.deadlineDateRepeat,
      deadlineWarningPeriod:
        options.newDeadlineWarningPeriod !== undefined
          ? options.newDeadlineWarningPeriod
          : task.deadlineWarningPeriod,
      lineDelta: 0,
    };
  }
}
