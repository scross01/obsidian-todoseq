/**
 * Focused tests for the table-cell writer extracted from TaskWriter.
 * The TaskWriter delegates are exercised through the real instance so the
 * extraction wiring is covered too.
 */

import { TaskWriter } from '../src/services/task-writer';
import { Task } from '../src/types/task';
import { TFile } from 'obsidian';
import {
  createBaseSettings,
  createBaseTask,
  createTestKeywordManager,
} from './helpers/test-helper';

class MockTFile extends TFile {
  path = 'test.md';
  stat: Record<string, unknown> = {};
  basename = 'test';
  extension = 'md';
  name = 'test.md';
}

interface TableHarness {
  writer: TaskWriter;
  processRow: () => string;
  setRow: (row: string) => void;
}

function createTableHarness(): TableHarness {
  let fileText = '';
  const file = new MockTFile();
  const mockApp = {
    vault: {
      getAbstractFileByPath: jest.fn(() => file),
      process: jest.fn(
        async (_file: TFile, fn: (data: string) => string): Promise<string> => {
          fileText = fn(fileText);
          return fileText;
        },
      ),
    },
    workspace: { getActiveViewOfType: jest.fn(() => null) },
  };
  const keywordManager = createTestKeywordManager(createBaseSettings());
  const writer = new TaskWriter(
    { app: mockApp, settings: createBaseSettings() } as never,
    keywordManager,
  );
  return {
    writer,
    processRow: () => fileText,
    setRow: (row: string) => {
      fileText = row;
    },
  };
}

function tableTask(overrides: Partial<Task> = {}): Task {
  return createBaseTask({
    path: 'test.md',
    line: 0,
    isTableTask: true,
    tableCell: { cellIndex: 0 },
    rawText: 'TODO task',
    text: 'task',
    ...overrides,
  });
}

describe('TaskTableWriter', () => {
  let harness: TableHarness;

  beforeEach(() => {
    harness = createTableHarness();
  });

  it('updates the task cell while leaving sibling cells and row structure byte-identical', async () => {
    harness.setRow('| TODO task | sibling |');
    const task = tableTask();

    const updated = await harness.writer.updateTaskState(task, 'DONE');

    expect(updated.state).toBe('DONE');
    expect(updated.completed).toBe(true);
    expect(harness.processRow()).toBe('| DONE task | sibling |');
  });

  it('appends a SCHEDULED date inside the task cell only', async () => {
    harness.setRow('| TODO task | sibling |');
    const task = tableTask();

    const updated = await (
      harness.writer as unknown as {
        applyTableCellDateUpdate: (
          t: Task,
          d: Date,
          type: 'SCHEDULED' | 'DEADLINE',
        ) => Promise<Task>;
      }
    ).applyTableCellDateUpdate(task, new Date(2026, 0, 15), 'SCHEDULED');

    expect(updated.scheduledDate).toEqual(new Date(2026, 0, 15));
    const row = harness.processRow();
    expect(row).toMatch(
      /^\| TODO task<br>SCHEDULED: <2026-01-15[^>]*> \| sibling \|$/,
    );
  });

  it('removes a date from a table cell without touching sibling cells', async () => {
    harness.setRow('| TODO task<br>SCHEDULED: <2026-01-15 Thu> | sibling |');
    const task = tableTask({
      rawText: 'TODO task<br>SCHEDULED: <2026-01-15 Thu>',
      scheduledDate: new Date(2026, 0, 15),
    });

    const updated = await (
      harness.writer as unknown as {
        removeTableCellDate: (
          t: Task,
          type: 'SCHEDULED' | 'DEADLINE' | 'CLOSED',
        ) => Promise<Task>;
      }
    ).removeTableCellDate(task, 'SCHEDULED');

    expect(updated.scheduledDate).toBeNull();
    expect(harness.processRow()).toBe('| TODO task | sibling |');
  });

  it('applies a recurrence rollover to keyword and inline date in one cell write', async () => {
    harness.setRow('| TODO task<br>SCHEDULED: <2026-01-15 Thu> | sibling |');
    const task = tableTask({
      rawText: 'TODO task',
      scheduledDate: new Date(2026, 0, 15),
    });

    const updated = await (
      harness.writer as unknown as {
        applyTableCellRecurrenceUpdate: (
          t: Task,
          options: {
            newScheduledDate?: Date | null;
            newState?: string;
          },
          startedReset: { shouldResetStarted: boolean },
        ) => Promise<Task>;
      }
    ).applyTableCellRecurrenceUpdate(
      task,
      { newScheduledDate: new Date(2026, 1, 1), newState: 'DONE' },
      { shouldResetStarted: false },
    );

    expect(updated.state).toBe('DONE');
    expect(updated.scheduledDate).toEqual(new Date(2026, 1, 1));
    const row = harness.processRow();
    expect(row).toContain('DONE task');
    expect(row).toContain('SCHEDULED: <2026-02-01');
    expect(row).toContain('| sibling |');
  });

  it('pins the current behavior for a task cell containing an escaped pipe', async () => {
    // Documented limitation (I01): the escaped pipe stays inside the first
    // cell, and the sibling cell is still addressed by its parsed index.
    harness.setRow('| TODO a \\| b | sibling |');
    const task = tableTask({ rawText: 'TODO a \\| b', text: 'a \\| b' });

    await harness.writer.updateTaskState(task, 'DONE');

    expect(harness.processRow()).toBe('| DONE a \\| b | sibling |');
  });
});
