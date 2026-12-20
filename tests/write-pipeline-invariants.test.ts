/**
 * Executable form of the write-pipeline invariants documented in
 * ARCHITECTURE.md under "Write-pipeline invariants".
 *
 * Each test drives the real TaskUpdateCoordinator / VaultScanner /
 * TaskStateManager with a controllable writer and asserts the state the
 * pipeline would have persisted, not just mock call counts.
 *
 * @jest-environment jsdom
 */

import { TaskUpdateCoordinator } from '../src/services/task-update-coordinator';
import { TaskStateManager } from '../src/services/task-state-manager';
import { VaultScanner } from '../src/services/vault-scanner';
import { TaskParser } from '../src/parser/task-parser';
import { ParserRegistry } from '../src/parser/parser-registry';
import { Task } from '../src/types/task';
import { App, TFile } from 'obsidian';
import {
  createBaseSettings,
  createBaseTask,
  createTestKeywordManager,
} from './helpers/test-helper';

// Mock window.activeDocument for Obsidian API compatibility
(window as never as { activeDocument: Document }).activeDocument = document;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockFile(path: string): TFile {
  return Object.assign(new TFile(), {
    path,
    name: path,
    basename: path.replace(/\.md$/, ''),
    extension: 'md',
    stat: {},
  });
}

/** Let chained queue promises and their continuations run. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

interface WriteCall {
  task: Task;
  state: string;
  deferred: Deferred<Task>;
}

describe('write-pipeline invariants', () => {
  let taskStateManager: TaskStateManager;
  let keywordManager: ReturnType<typeof createTestKeywordManager>;
  let scanner: VaultScanner;
  let coordinator: TaskUpdateCoordinator;
  let content: Map<string, string>;
  let files: TFile[];
  let mockApp: jest.Mocked<App>;
  let writes: WriteCall[];

  beforeEach(() => {
    const settings = createBaseSettings();
    keywordManager = createTestKeywordManager(settings);
    taskStateManager = new TaskStateManager(keywordManager);
    content = new Map();
    files = [];
    writes = [];

    const file = createMockFile('file.md');
    files.push(file);
    content.set('file.md', 'TODO task');

    mockApp = {
      vault: {
        getFiles: jest.fn(() => files),
        cachedRead: jest.fn(async (f: TFile) => content.get(f.path) ?? ''),
        read: jest.fn(async (f: TFile) => content.get(f.path) ?? ''),
        getAbstractFileByPath: jest.fn(
          (path: string) => files.find((f) => f.path === path) ?? null,
        ),
        getConfig: jest.fn(() => undefined),
      },
      workspace: {
        getActiveViewOfType: jest.fn(),
      },
      plugins: { getPlugin: jest.fn() },
    } as unknown as jest.Mocked<App>;

    const mockPlugin = {
      app: mockApp,
      settings,
      taskStateManager,
      keywordManager,
      isUserInitiatedUpdate: false,
      refreshVisibleEditorDecorations: jest.fn(),
      embeddedTaskListProcessor: {
        refreshAllEmbeddedTaskLists: jest.fn(),
      },
      taskEditor: {
        updateTaskState: jest.fn((task: Task, newState: string) => {
          const d = deferred<Task>();
          writes.push({ task, state: newState, deferred: d });
          return d.promise;
        }),
        updateTaskScheduledDate: jest.fn(),
        updateTaskDeadlineDate: jest.fn(),
        updateTaskPriority: jest.fn(),
        updateTaskRecurrence: jest.fn(),
        removeTaskScheduledDate: jest.fn(),
        removeTaskDeadlineDate: jest.fn(),
        removeTaskPriority: jest.fn(),
      },
      vaultScanner: null as unknown as VaultScanner,
    };

    const parserRegistry = new ParserRegistry();
    parserRegistry.register(
      TaskParser.create(keywordManager, mockApp, undefined, {
        includeCalloutBlocks: settings.includeCalloutBlocks,
        includeCodeBlocks: settings.includeCodeBlocks,
        includeCommentBlocks: settings.includeCommentBlocks,
        languageCommentSupport: settings.languageCommentSupport,
      }),
    );

    scanner = new VaultScanner(
      mockPlugin as never,
      settings,
      taskStateManager,
      undefined,
      keywordManager,
      parserRegistry,
    );
    mockPlugin.vaultScanner = scanner;

    coordinator = new TaskUpdateCoordinator(
      mockPlugin as never,
      taskStateManager,
      keywordManager,
    );
  });

  afterEach(() => {
    coordinator.destroy();
    scanner.destroy();
  });

  it('1. serializes two writes to the same file', async () => {
    const first = createBaseTask({
      path: 'file.md',
      line: 0,
      rawText: 'TODO one',
      text: 'one',
    });
    const second = createBaseTask({
      path: 'file.md',
      line: 1,
      rawText: 'TODO two',
      text: 'two',
    });
    taskStateManager.addTask(first);
    taskStateManager.addTask(second);

    const p1 = coordinator.updateTaskState(first, 'DONE', 'task-list');
    const p2 = coordinator.updateTaskState(second, 'DONE', 'task-list');
    await settle();

    // The second writer call cannot start while the first is unresolved.
    expect(writes).toHaveLength(1);
    expect(writes[0].task.line).toBe(0);

    writes[0].deferred.resolve({
      ...writes[0].task,
      state: 'DONE',
      completed: true,
      rawText: 'DONE one',
    });
    await p1;
    await settle();

    expect(writes).toHaveLength(2);
    expect(writes[1].task.line).toBe(1);
    writes[1].deferred.resolve({
      ...writes[1].task,
      state: 'DONE',
      completed: true,
      rawText: 'DONE two',
    });
    await p2;
  });

  it('2. recovers a failed write from file truth and still applies the next request', async () => {
    const task = createBaseTask({
      path: 'file.md',
      line: 0,
      rawText: 'TODO task',
      text: 'task',
    });
    taskStateManager.addTask(task);

    const p1 = coordinator.updateTaskState(task, 'DONE', 'task-list');
    await settle();
    expect(writes).toHaveLength(1);

    // This failure happens while the plugin's own skip marker is live for the
    // file; recovery must still read and publish the persisted row.
    writes[0].deferred.reject(new Error('disk full'));
    await expect(p1).resolves.toEqual({ status: 'failed' });

    expect(taskStateManager.getTasks()[0].state).toBe('TODO');
    expect(taskStateManager.getCommittedTasks()[0].state).toBe('TODO');

    const p2 = coordinator.updateTaskState(task, 'DONE', 'task-list');
    await settle();
    expect(writes).toHaveLength(2);
    writes[1].deferred.resolve({
      ...writes[1].task,
      state: 'DONE',
      completed: true,
      rawText: 'DONE task',
    });
    await p2;

    expect(taskStateManager.getTasks()[0].state).toBe('DONE');
    expect(taskStateManager.getCommittedTasks()[0].state).toBe('DONE');
  });

  it('3. keeps optimistic rows out of committed truth', () => {
    const task = createBaseTask({
      path: 'file.md',
      line: 0,
      rawText: 'TODO task',
    });
    taskStateManager.addTask(task);

    taskStateManager.optimisticUpdate(task, 'DONE');

    expect(taskStateManager.getTasks()[0].state).toBe('DONE');
    expect(taskStateManager.getCommittedTasks()[0].state).toBe('TODO');
  });

  it('5. an older failure does not overwrite a newer optimistic row', async () => {
    const task = createBaseTask({
      path: 'file.md',
      line: 0,
      rawText: 'TODO task',
      text: 'task',
    });
    taskStateManager.addTask(task);

    const p1 = coordinator.updateTaskState(task, 'DONE', 'task-list');
    await settle();
    expect(writes).toHaveLength(1);

    // Newer intent for the same file arrives before the older write fails.
    const p2 = coordinator.updateTaskState(task, 'DOING', 'task-list');
    expect(taskStateManager.getTasks()[0].state).toBe('DOING');

    writes[0].deferred.reject(new Error('disk full'));
    await expect(p1).resolves.toEqual({ status: 'failed' });

    // Persisted truth is committed for dependency checks, but the visible
    // projection stays with the newer request.
    expect(taskStateManager.getTasks()[0].state).toBe('DOING');
    expect(taskStateManager.getCommittedTasks()[0].state).toBe('TODO');

    await settle();
    expect(writes).toHaveLength(2);
    writes[1].deferred.resolve({
      ...writes[1].task,
      state: 'DOING',
      completed: false,
      rawText: 'DOING task',
    });
    await p2;

    expect(taskStateManager.getTasks()[0].state).toBe('DOING');
    expect(taskStateManager.getCommittedTasks()[0].state).toBe('DOING');
  });

  it('6. expires the incremental-scan skip marker after five seconds', async () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1_000_000);

    const file = files[0];
    scanner.addSkipIncrementalChange(file.path);

    const cachedRead = mockApp.vault.cachedRead as jest.Mock;
    cachedRead.mockClear();

    await scanner.processIncrementalChange(file);
    expect(cachedRead).not.toHaveBeenCalled();

    nowSpy.mockReturnValue(1_000_000 + 5001);
    await scanner.processIncrementalChange(file);
    expect(cachedRead).toHaveBeenCalled();

    nowSpy.mockRestore();
  });
});
