/** @jest-environment jsdom */

import { TFile } from 'obsidian';

(window as any).activeDocument = document;

import { TaskUpdateCoordinator } from '../src/services/task-update-coordinator';
import { TaskStateManager } from '../src/services/task-state-manager';
import { TaskParser } from '../src/parser/task-parser';
import {
  createBaseSettings,
  createTestKeywordManager,
} from './helpers/test-helper';
import { detectListMarker } from '../src/utils/patterns';
import { Task } from '../src/types/task';

function createKeywordlessTask(
  line: number,
  rawText: string,
  path: string,
): Task {
  const markerInfo = detectListMarker(rawText);
  return {
    path,
    line,
    rawText,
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
}

function createHarness(initialContent: string) {
  const settings = createBaseSettings();
  const keywordManager = createTestKeywordManager(settings);
  const stateManager = new TaskStateManager(keywordManager);
  const parser = TaskParser.create(keywordManager, null);
  const taskEditor = {
    updateTaskState: jest.fn(
      async (task: Task, newState: string): Promise<Task> => ({
        ...task,
        state: newState,
        completed: keywordManager.isCompleted(newState),
        rawText: `${task.listMarker || ''}${newState ? `${newState} ` : ''}${task.text}`,
      }),
    ),
  };
  const file = new TFile();
  file.path = 'notes/cycle.md';
  let content = initialContent;
  // Populated on the first failed write so the next attempt exercises the
  // recovery branch (recoveredFileTasks) rather than the live-parse path.
  let recoveredAfterFailure: Task[] | null = null;
  const vaultScanner = {
    addSkipIncrementalChange: jest.fn(),
    completeFileWrite: jest.fn(),
    processIncrementalChange: jest.fn(),
    getParser: () => parser,
    getParserForPath: () => parser,
    reconcileFileAfterFailedWrite: jest.fn(async () => {
      const result = recoveredAfterFailure ?? [];
      recoveredAfterFailure = null;
      return result;
    }),
  };
  const app = {
    vault: {
      getAbstractFileByPath: jest.fn(() => file),
      read: jest.fn(async () => content),
      process: jest.fn(async (_f: unknown, fn: (c: string) => string) => {
        content = fn(content);
        return content;
      }),
    },
    workspace: { getActiveViewOfType: jest.fn(() => null) },
  };
  const plugin = {
    app,
    settings,
    taskEditor,
    taskStateManager: stateManager,
    vaultScanner,
    embeddedTaskListProcessor: { refreshAllEmbeddedTaskLists: jest.fn() },
    refreshVisibleEditorDecorations: jest.fn(),
  };
  const coordinator = new TaskUpdateCoordinator(
    plugin as never,
    stateManager,
    keywordManager,
    {} as never,
  );
  return {
    coordinator,
    stateManager,
    taskEditor,
    vaultScanner,
    getContent: () => content,
    setContent: (next: string) => {
      content = next;
    },
    /** Arrange the recovery map that a failed write will publish. */
    setRecoveredAfterFailure: (tasks: Task[] | null) => {
      recoveredAfterFailure = tasks;
    },
  };
}

describe('TaskUpdateCoordinator cycle onto keywordless lines', () => {
  it('writes TODO onto a plain list line that is not yet a task', async () => {
    const harness = createHarness('- plain item\n');
    const task = createKeywordlessTask(0, '- plain item', 'notes/cycle.md');

    const outcome = await harness.coordinator.updateTaskState(
      task,
      'TODO',
      'editor',
    );

    expect(outcome).toEqual({ status: 'applied' });
    expect(harness.taskEditor.updateTaskState).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'notes/cycle.md',
        line: 0,
        state: '',
        rawText: '- plain item',
        text: 'plain item',
      }),
      'TODO',
    );
  });

  it('writes TODO after a prior cycle removed the keyword', async () => {
    // Simulates DONE → no keyword already applied; the line is keywordless and
    // is no longer a parsed task, so the next cycle must still be writable.
    const harness = createHarness('- [ ] completed then cleared\n');
    const task = createKeywordlessTask(
      0,
      '- [ ] completed then cleared',
      'notes/cycle.md',
    );

    const outcome = await harness.coordinator.updateTaskState(
      task,
      'TODO',
      'editor',
    );

    expect(outcome).toEqual({ status: 'applied' });
    expect(harness.taskEditor.updateTaskState).toHaveBeenCalledWith(
      expect.objectContaining({
        state: '',
        rawText: '- [ ] completed then cleared',
      }),
      'TODO',
    );
  });

  it('still refuses when the keywordless line no longer matches', async () => {
    const harness = createHarness('- edited away\n');
    const task = createKeywordlessTask(0, '- original text', 'notes/cycle.md');

    const outcome = await harness.coordinator.updateTaskState(
      task,
      'TODO',
      'editor',
    );

    expect(outcome).toMatchObject({ status: 'failed' });
    expect(harness.taskEditor.updateTaskState).not.toHaveBeenCalled();
  });

  it('still refuses when the line number now holds different content', async () => {
    const harness = createHarness('- something else entirely\n');
    const task = createKeywordlessTask(0, '- plain item', 'notes/cycle.md');

    const outcome = await harness.coordinator.updateTaskState(
      task,
      'TODO',
      'editor',
    );

    expect(outcome).toMatchObject({ status: 'failed' });
    expect(harness.taskEditor.updateTaskState).not.toHaveBeenCalled();
  });

  it('retries a restored keywordless line through the recovery branch', async () => {
    // First attempt carries a stale rawText → verification fails and recovery
    // publishes an empty task list (keywordless lines are not tasks). The
    // retry must then verify against the raw note, not position-substitute.
    const harness = createHarness('- plain item\n');
    harness.setRecoveredAfterFailure([]);

    const stale = createKeywordlessTask(0, '- stale text', 'notes/cycle.md');
    const first = await harness.coordinator.updateTaskState(
      stale,
      'TODO',
      'editor',
    );
    expect(first).toMatchObject({ status: 'failed' });
    expect(harness.taskEditor.updateTaskState).not.toHaveBeenCalled();
    expect(
      harness.vaultScanner.reconcileFileAfterFailedWrite,
    ).toHaveBeenCalled();

    // Recovery map is now populated; the restored identity must still apply.
    const restored = createKeywordlessTask(0, '- plain item', 'notes/cycle.md');
    const second = await harness.coordinator.updateTaskState(
      restored,
      'TODO',
      'editor',
    );

    expect(second).toEqual({ status: 'applied' });
    expect(harness.taskEditor.updateTaskState).toHaveBeenCalledWith(
      expect.objectContaining({ rawText: '- plain item', state: '' }),
      'TODO',
    );
  });

  it('refuses a stale keywordless line when its raw text appears twice', async () => {
    const harness = createHarness('- plain item\nmiddle\n- plain item\n');
    // Position no longer holds the raw text; the rebase scan finds two
    // candidates and must not pick one.
    const task = createKeywordlessTask(1, '- plain item', 'notes/cycle.md');

    const outcome = await harness.coordinator.updateTaskState(
      task,
      'TODO',
      'editor',
    );

    expect(outcome).toMatchObject({ status: 'failed' });
    expect(harness.taskEditor.updateTaskState).not.toHaveBeenCalled();
  });

  it('does not rebase a deleted keywordless line onto a fenced code copy', async () => {
    const harness = createHarness(
      ['intro', '```', '- plain item', '```', 'outro'].join('\n'),
    );
    // Original prose line is gone; only a fenced duplicate remains.
    const task = createKeywordlessTask(0, '- plain item', 'notes/cycle.md');

    const outcome = await harness.coordinator.updateTaskState(
      task,
      'TODO',
      'editor',
    );

    expect(outcome).toMatchObject({ status: 'failed' });
    expect(harness.taskEditor.updateTaskState).not.toHaveBeenCalled();
  });

  it('rebases a moved keywordless line when the unique match is outside fences', async () => {
    const harness = createHarness(
      ['intro', '```', '- fenced copy', '```', '- plain item'].join('\n'),
    );
    // Stale line 0; unique real match is line 4 (outside the fence).
    const task = createKeywordlessTask(0, '- plain item', 'notes/cycle.md');

    const outcome = await harness.coordinator.updateTaskState(
      task,
      'TODO',
      'editor',
    );

    expect(outcome).toEqual({ status: 'applied' });
    expect(harness.taskEditor.updateTaskState).toHaveBeenCalledWith(
      expect.objectContaining({ line: 4, rawText: '- plain item' }),
      'TODO',
    );
  });
});
