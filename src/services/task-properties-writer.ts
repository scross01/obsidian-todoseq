import { App, Editor, TFile } from 'obsidian';
import type TodoTracker from '../main';
import { Task, TaskPropertyKey } from '../types/task';
import { KeywordManager } from '../utils/keyword-manager';
import { CHECKBOX_DETECTION_REGEX } from '../utils/patterns';
import {
  getDateLineIndent,
  getIndentLength,
  getOwnedQuotedDateLineContent,
  getTaskIndent,
  isTaskLine,
  supportsTaskMetadata,
} from '../utils/task-line-utils';
import { classifyTaskMetadataLine } from '../utils/task-sub-bullets';
import {
  extractTaskProperties,
  isPropertiesDrawerStart,
  readTaskPropertiesDrawer,
  type ParsedTaskProperties,
  type TaskPropertiesDrawer,
} from '../utils/task-properties';
import type {
  TaskPropertyUpdate,
  TaskPropertyWriteResult,
} from './task-writer';

/**
 * Primitives TaskWriter passes in so this module never imports it at
 * runtime: live-editor access, verified-row checks and block-anchor
 * maintenance stay owned by the writer.
 */
export interface TaskPropertiesWriterDeps {
  getTransferEditor: (file: TFile) => Editor | null;
  readFileText: (file: TFile) => Promise<string>;
  lineMatchesTask: (line: string | undefined, task: Task) => boolean;
  blockAnchorOf: (lines: string[], task: Task) => string | null;
  relocateBlockAnchor: (
    lines: string[],
    taskLine: number,
    taskIndent: string,
    anchor: string | null,
  ) => void;
}

/**
 * Properties-drawer task writes: discover the task-owned drawer, parse it
 * within bounds, compute the insertion index and apply key mutations as one
 * serialized write. Owned and delegated to by TaskWriter, which remains the
 * public write entry point.
 */
export class TaskPropertiesWriter {
  constructor(
    private plugin: TodoTracker,
    private keywordManager: KeywordManager,
    private deps: TaskPropertiesWriterDeps,
  ) {}

  private get app(): App {
    return this.plugin.app;
  }

  updateKeywordManager(keywordManager: KeywordManager): void {
    this.keywordManager = keywordManager;
  }

  propertyFormat(task: Task): 'markdown' | 'org' {
    return task.sourceFormat === 'org' ? 'org' : 'markdown';
  }

  findPropertiesDrawer(
    lines: string[],
    task: Task,
  ): TaskPropertiesDrawer | null {
    const format = this.propertyFormat(task);
    const max = Math.min(lines.length, task.line + 60);
    for (let i = task.line + 1; i < max; i++) {
      const line = lines[i];
      if (isPropertiesDrawerStart(line, format)) {
        return readTaskPropertiesDrawer(lines, i, format, {
          allowAnyIndent: true,
        });
      }
      if (line.trim() === '') continue;
      if (format === 'org' && /^\*/.test(line)) break;
      if (format === 'org') {
        if (
          /^\s*(?:>\s*)*(SCHEDULED|DEADLINE|CLOSED|STARTED|DESCRIPTION):/.test(
            line,
          )
        ) {
          continue;
        }
      } else if (
        this.isMarkdownPlanningMetadataLine(line, getTaskIndent(task))
      ) {
        continue;
      }
      break;
    }
    return null;
  }

  isMarkdownPlanningMetadataLine(line: string, taskIndent: string): boolean {
    const dateLine = /^(SCHEDULED|DEADLINE|CLOSED|STARTED):/;
    if (line.startsWith('>')) {
      const content = getOwnedQuotedDateLineContent(line, taskIndent);
      if (content !== null && dateLine.test(content)) return true;
    } else {
      const trimmed = line.trimStart();
      if (dateLine.test(trimmed)) {
        const lineIndent = line.slice(0, line.length - trimmed.length);
        const isHeadingIndent = /^#{1,6}\s+$/.test(taskIndent);
        const taskIndentLength = isHeadingIndent
          ? 0
          : getIndentLength(taskIndent);
        return getIndentLength(lineIndent) >= taskIndentLength;
      }
    }

    // getDescriptionText strips every leading quote marker and ignores
    // indentation, so both an indented `> DESCRIPTION:` and an unindented
    // description under an indented task still belong to the block.
    const quotePrefix = line.startsWith('>')
      ? (line.match(/^(>\s*)+/)?.[0] ?? '')
      : '';
    return line
      .slice(quotePrefix.length)
      .trimStart()
      .startsWith('DESCRIPTION:');
  }

  findOwnedPropertiesDrawer(
    lines: string[],
    task: Task,
  ): TaskPropertiesDrawer | null {
    const format = this.propertyFormat(task);
    const taskIndent = format === 'markdown' ? getTaskIndent(task) : undefined;
    for (let i = task.line + 1; i < lines.length; i++) {
      const line = lines[i];
      if (isPropertiesDrawerStart(line, format, taskIndent)) {
        return readTaskPropertiesDrawer(lines, i, format, {
          taskIndent,
          isBoundary: (boundary) =>
            isTaskLine(boundary, this.keywordManager) ||
            /^#{1,6}\s+/.test(boundary) ||
            CHECKBOX_DETECTION_REGEX.test(boundary),
        });
      }
      if (line.trim() === '') continue;
      if (format === 'org' && /^\*/.test(line)) break;
      // Org has no DESCRIPTION line. The Org parser treats any non-planning
      // line as body text, and a drawer after body text is not attached as
      // entry properties, so it must not supply (or block) the identity here.
      // Mirror its classification: a first SCHEDULED/DEADLINE timestamp keeps
      // the line planning even inside a note, while CLOSED/STARTED only count
      // at the start of a line.
      const orgPlanning =
        /(?:^|\s)(?:SCHEDULED|DEADLINE):\s*(?:<[^>]+>|\[[^\]]+\])/.test(line) ||
        /^\s*(?:CLOSED|STARTED):/.test(line);
      const planningMetadata =
        format === 'org'
          ? orgPlanning
          : this.isMarkdownPlanningMetadataLine(line, taskIndent ?? '');
      if (planningMetadata) continue;
      break;
    }
    return null;
  }

  drawerLinePrefix(lines: string[], drawer: TaskPropertiesDrawer): string {
    const start = lines[drawer.startLine] ?? '';
    const end = start.length - start.trimStart().length;
    return start.slice(0, end);
  }

  drawerPropertyLine(prefix: string, update: TaskPropertyUpdate): string {
    return update.value === null || update.value === ''
      ? `${prefix}:${update.key}:`
      : `${prefix}:${update.key}: ${update.value}`;
  }

  applyDrawerUpdates(
    lines: string[],
    task: Task,
    updates: readonly TaskPropertyUpdate[],
  ): string[] {
    const anchor = this.deps.blockAnchorOf(lines, task);
    const drawer = this.findPropertiesDrawer(lines, task);

    if (!drawer) {
      const values = updates.filter(
        (update) => update.value !== null && update.value !== '',
      );
      if (values.length === 0) return lines;
      const prefix = getDateLineIndent(task);
      const index = this.calcDrawerInsertIndex(lines, task);
      const block = [
        `${prefix}:PROPERTIES:`,
        ...values.map((update) => this.drawerPropertyLine(prefix, update)),
        `${prefix}:END:`,
      ];
      const out = [...lines];
      out.splice(index, 0, ...block);
      this.deps.relocateBlockAnchor(
        out,
        task.line,
        getTaskIndent(task),
        anchor,
      );
      return out;
    }

    const remove = new Set<number>();
    const replace = new Map<number, string>();
    const inserts: string[] = [];
    const prefix = this.drawerLinePrefix(lines, drawer);

    for (const update of updates) {
      const entries = drawer.entries.filter(
        (entry) => entry.canonicalKey === update.key,
      );
      if (entries.length === 0) {
        if (update.value !== null && update.value !== '') {
          const line = this.drawerPropertyLine(prefix, update);
          if (!inserts.includes(line)) inserts.push(line);
        }
        continue;
      }

      if (update.value === null || update.value === '') {
        for (const entry of entries) remove.add(entry.line);
      } else {
        const first = entries[0];
        const original = lines[first.line] ?? '';
        replace.set(
          first.line,
          `${original.slice(0, first.valueStart)}${update.value}`,
        );
        for (const entry of entries.slice(1)) remove.add(entry.line);
      }
    }

    const removedEntries = drawer.entries.filter((entry) =>
      remove.has(entry.line),
    ).length;
    const remainingEntries =
      drawer.entries.length - removedEntries + inserts.length;
    if (remainingEntries === 0) {
      const out = [
        ...lines.slice(0, drawer.startLine),
        ...lines.slice(drawer.endLine + 1),
      ];
      this.deps.relocateBlockAnchor(
        out,
        task.line,
        getTaskIndent(task),
        anchor,
      );
      return out;
    }

    const out: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (i === drawer.endLine) out.push(...inserts);
      if (remove.has(i)) continue;
      out.push(replace.get(i) ?? lines[i]);
    }
    if (drawer.endLine >= lines.length) out.push(...inserts);
    this.deps.relocateBlockAnchor(out, task.line, getTaskIndent(task), anchor);
    return out;
  }

  calcDrawerInsertIndex(lines: string[], task: Task): number {
    let lastDate = task.line;
    let description = -1;
    const taskIndent = task.indent;
    for (let i = task.line + 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.trim() === '') break;
      if (this.propertyFormat(task) === 'org' && /^\*/.test(line)) break;
      const trimmed = line.trimStart();
      if (/^(SCHEDULED|DEADLINE|CLOSED|STARTED):/.test(trimmed)) {
        lastDate = i;
        continue;
      }
      if (trimmed.startsWith('DESCRIPTION:')) {
        description = i;
        continue;
      }
      const metadataKind = classifyTaskMetadataLine(line, taskIndent);
      if (metadataKind === 'description') {
        description = i;
        continue;
      }
      if (metadataKind !== null) {
        lastDate = i;
        continue;
      }
      break;
    }
    return lastDate > task.line
      ? lastDate + 1
      : description >= 0
        ? description
        : task.line + 1;
  }

  parsedProperties(lines: string[], task: Task): ParsedTaskProperties | null {
    const drawer = this.findPropertiesDrawer(lines, task);
    return drawer
      ? extractTaskProperties(drawer, this.propertyFormat(task))
      : null;
  }

  applyPropertySnapshot(task: Task, parsed: ParsedTaskProperties | null): Task {
    const updated: Task = { ...task };
    delete updated.properties;
    delete updated.id;
    delete updated.blockedBy;
    delete updated.archivedBlockers;
    delete updated.ordered;
    delete updated.noblocking;
    delete updated.propertyIssues;
    if (parsed?.properties) updated.properties = parsed.properties;
    if (parsed?.id !== undefined) updated.id = parsed.id;
    if (parsed?.blockedBy !== undefined) updated.blockedBy = parsed.blockedBy;
    if (parsed?.archivedBlockers !== undefined) {
      updated.archivedBlockers = parsed.archivedBlockers;
    }
    if (parsed?.ordered !== undefined) updated.ordered = parsed.ordered;
    if (parsed?.noblocking !== undefined)
      updated.noblocking = parsed.noblocking;
    if (parsed?.propertyIssues?.length) {
      updated.propertyIssues = parsed.propertyIssues;
    }
    return updated;
  }

  async writeDrawerMutation(
    task: Task,
    mutate: (lines: string[]) => string[],
  ): Promise<TaskPropertyWriteResult> {
    if (!supportsTaskMetadata(task) || task.isTableTask) {
      return {
        status: 'unsupported',
        task: null,
        lineDelta: 0,
        reason: 'Task properties are not supported for this task source.',
      };
    }

    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) {
      return {
        status: 'failed',
        task: null,
        lineDelta: 0,
        reason: 'The task file could not be found.',
      };
    }

    const editor = this.deps.getTransferEditor(file);
    let before: string[] = [];
    let after: string[] = [];
    let changed = false;

    if (editor) {
      before = Array.from({ length: editor.lineCount() }, (_, i) =>
        editor.getLine(i),
      );
      if (!this.deps.lineMatchesTask(before[task.line], task)) {
        return { status: 'failed', task: null, lineDelta: 0 };
      }
      after = mutate(before);
      changed = after.join('\n') !== before.join('\n');
      if (changed) {
        const last = editor.lineCount() - 1;
        editor.replaceRange(
          after.join('\n'),
          { line: 0, ch: 0 },
          {
            line: last,
            ch: (editor.getLine(last) ?? '').length,
          },
        );
      }
    } else {
      await this.app.vault.process(file, (data) => {
        before = data.split('\n');
        if (!this.deps.lineMatchesTask(before[task.line], task)) return data;
        after = mutate(before);
        changed = after.join('\n') !== data;
        return changed ? after.join('\n') : data;
      });
    }

    if (!changed) {
      return {
        status: 'success',
        task: this.applyPropertySnapshot(
          task,
          this.parsedProperties(before, task),
        ),
        lineDelta: 0,
      };
    }

    return {
      status: 'success',
      task: this.applyPropertySnapshot(
        task,
        this.parsedProperties(after, task),
      ),
      lineDelta: after.length - before.length,
    };
  }

  async updateOrInsertPropertiesDrawer(
    task: Task,
    entries: readonly TaskPropertyUpdate[],
  ): Promise<TaskPropertyWriteResult> {
    return this.writeDrawerMutation(task, (lines) =>
      this.applyDrawerUpdates(lines, task, entries),
    );
  }

  async removePropertiesDrawer(
    task: Task,
    keys?: readonly TaskPropertyKey[],
  ): Promise<TaskPropertyWriteResult> {
    if (!keys) {
      const file = this.app.vault.getAbstractFileByPath(task.path);
      if (!(file instanceof TFile)) {
        return { status: 'failed', task: null, lineDelta: 0 };
      }
      const lines = await this.deps
        .readFileText(file)
        .then((text) => text.split('\n'));
      const drawer = this.findPropertiesDrawer(lines, task);
      if (!drawer) {
        return { status: 'success', task, lineDelta: 0 };
      }
      return this.writeDrawerMutation(task, (sourceLines) => [
        ...sourceLines.slice(0, drawer.startLine),
        ...sourceLines.slice(drawer.endLine + 1),
      ]);
    }
    return this.writeDrawerMutation(task, (lines) =>
      this.applyDrawerUpdates(
        lines,
        task,
        keys.map((key) => ({ key, value: null })),
      ),
    );
  }
}
