/**
 * Focused tests for the properties-drawer writer extracted from TaskWriter.
 * Writes run through the real TaskWriter delegates against an in-memory file.
 */

import { TaskWriter } from '../src/services/task-writer';
import type { TaskPropertiesWriter } from '../src/services/task-properties-writer';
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

interface DrawerHarness {
  // The drawer mutations are private TaskWriter delegates; type them through
  // the extracted writer's public surface so the tests stay type-checkable.
  writer: Pick<
    TaskPropertiesWriter,
    'updateOrInsertPropertiesDrawer' | 'removePropertiesDrawer'
  >;
  read: () => string;
  write: (text: string) => void;
}

function createDrawerHarness(initial: string): DrawerHarness {
  let fileText = initial;
  const file = new MockTFile();
  const mockApp = {
    vault: {
      getAbstractFileByPath: jest.fn(() => file),
      read: jest.fn(async () => fileText),
      process: jest.fn(
        async (_file: TFile, fn: (data: string) => string): Promise<string> => {
          fileText = fn(fileText);
          return fileText;
        },
      ),
    },
    workspace: { getActiveViewOfType: jest.fn(() => null) },
  };
  const writer = new TaskWriter(
    { app: mockApp, settings: createBaseSettings() } as never,
    createTestKeywordManager(createBaseSettings()),
  );
  return {
    writer: writer as unknown as DrawerHarness['writer'],
    read: () => fileText,
    write: (text: string) => {
      fileText = text;
    },
  };
}

const task = () =>
  createBaseTask({
    path: 'test.md',
    line: 0,
    rawText: 'TODO task',
    text: 'task',
  });

describe('TaskPropertiesWriter', () => {
  it('inserts a drawer when the task has none', async () => {
    const harness = createDrawerHarness('TODO task\n');

    const result = await harness.writer.updateOrInsertPropertiesDrawer(task(), [
      { key: 'BLOCKER', value: 'abc123' },
    ]);

    expect(result.status).toBe('success');
    expect(harness.read()).toBe(
      'TODO task\n:PROPERTIES:\n:BLOCKER: abc123\n:END:\n',
    );
  });

  it('updates an existing key in place and preserves unknown properties', async () => {
    const harness = createDrawerHarness(
      'TODO task\n:PROPERTIES:\n:BLOCKER: old-id\n:CUSTOM: keep me\n:END:\n',
    );

    await harness.writer.updateOrInsertPropertiesDrawer(task(), [
      { key: 'BLOCKER', value: 'new-id' },
    ]);

    expect(harness.read()).toBe(
      'TODO task\n:PROPERTIES:\n:BLOCKER: new-id\n:CUSTOM: keep me\n:END:\n',
    );
  });

  it('removes one key and keeps the rest of the drawer', async () => {
    const harness = createDrawerHarness(
      'TODO task\n:PROPERTIES:\n:BLOCKER: old-id\n:CUSTOM: keep me\n:END:\n',
    );

    await harness.writer.removePropertiesDrawer(task(), ['BLOCKER']);

    expect(harness.read()).toBe(
      'TODO task\n:PROPERTIES:\n:CUSTOM: keep me\n:END:\n',
    );
  });

  it('removes the whole drawer when its last key is removed', async () => {
    const harness = createDrawerHarness(
      'TODO task\n:PROPERTIES:\n:BLOCKER: old-id\n:END:\n',
    );

    await harness.writer.removePropertiesDrawer(task(), ['BLOCKER']);

    expect(harness.read()).toBe('TODO task\n');
  });

  it('preserves the source span of an untouched drawer on a no-op update', async () => {
    const initial =
      'TODO task\n:PROPERTIES:\n:BLOCKER: same-id\n:CUSTOM: keep me\n:END:\n';
    const harness = createDrawerHarness(initial);

    await harness.writer.updateOrInsertPropertiesDrawer(task(), [
      { key: 'BLOCKER', value: 'same-id' },
    ]);

    expect(harness.read()).toBe(initial);
  });

  it('updates a key inside an unclosed drawer in place instead of adding a new one', async () => {
    const harness = createDrawerHarness(
      'TODO task\n:PROPERTIES:\n:BLOCKER: old-id\n',
    );

    await harness.writer.updateOrInsertPropertiesDrawer(task(), [
      { key: 'BLOCKER', value: 'new-id' },
    ]);

    // Current behavior: the bounded reader keeps an unclosed drawer as the
    // task's drawer (to EOF), so the existing key is rewritten in place and
    // no second drawer is inserted.
    expect(harness.read()).toBe('TODO task\n:PROPERTIES:\n:BLOCKER: new-id\n');
  });
});
