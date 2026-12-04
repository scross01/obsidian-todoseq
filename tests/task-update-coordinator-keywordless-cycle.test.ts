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
  const vaultScanner = {
    addSkipIncrementalChange: jest.fn(),
    completeFileWrite: jest.fn(),
    processIncrementalChange: jest.fn(),
    getParser: () => parser,
    getParserForPath: () => parser,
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
});
