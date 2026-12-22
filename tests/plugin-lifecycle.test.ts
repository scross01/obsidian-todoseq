import { PluginLifecycleManager } from '../src/plugin-lifecycle';
import { PropertySearchEngine } from '../src/services/property-search-engine';
import { TaskWriter } from '../src/services/task-writer';
import { TodoseqCodeBlockProcessor } from '../src/view/embedded-task-list/code-block-processor';
import { createBaseSettings } from './helpers/test-helper';
import { MarkdownView } from 'obsidian';

// Mock obsidian
jest.mock('obsidian', () => ({
  Editor: jest.fn(),
  MarkdownView: jest.fn().mockImplementation(function () {
    this.file = null;
    this.editor = null;
  }),
  Platform: { isMobile: false },
  PluginSettingTab: jest.fn(),
  Setting: jest.fn().mockImplementation(function () {
    this.setName = jest.fn().mockReturnThis();
    this.setDesc = jest.fn().mockReturnThis();
    this.setHeading = jest.fn().mockReturnThis();
    this.addToggle = jest.fn().mockReturnThis();
    this.addText = jest.fn().mockReturnThis();
    this.addTextArea = jest.fn().mockReturnThis();
    this.addDropdown = jest.fn().mockReturnThis();
  }),
  Notice: jest.fn(),
  TFile: jest.fn(),
  WorkspaceLeaf: jest.fn(),
}));

jest.mock('../src/main', () => ({
  TASK_VIEW_ICON: 'list-todo',
  default: class MockTodoTracker {
    settings = createBaseSettings();
    app = {
      workspace: {
        onLayoutReady: jest.fn(),
        getLeavesOfType: jest.fn().mockReturnValue([]),
        on: jest.fn().mockReturnValue('mock-ref'),
      },
      vault: {
        getMarkdownFiles: jest.fn().mockReturnValue([]),
      },
    };
    keywordManager = {};
    taskStateManager = {
      getTasks: jest.fn().mockReturnValue([]),
      getCommittedTasks: jest.fn().mockReturnValue([]),
      getRevision: jest.fn().mockReturnValue(0),
      getCommittedRevision: jest.fn().mockReturnValue(0),
      subscribe: jest.fn().mockReturnValue(jest.fn()),
    };
    vaultScanner = null;
    propertySearchEngine = null;
    eventCoordinator = null;
    taskUpdateCoordinator = null;
    embeddedTaskListProcessor = null;
    taskEditor = null;
    editorKeywordMenu = null;
    statusBarManager = null;
    readerViewFormatter = null;
    taskFormatters = new Map();
    uiManager = {
      setupTaskFormatting: jest.fn(),
      setupTaskKeywordContextMenu: jest.fn(),
      showTasks: jest.fn().mockResolvedValue(undefined),
      refreshOpenTaskListViews: jest.fn().mockResolvedValue(undefined),
      cleanup: jest.fn(),
    };
    getTasks = jest.fn().mockReturnValue([]);
    loadSettings = jest.fn().mockResolvedValue(undefined);
    saveSettings = jest.fn().mockResolvedValue(undefined);
    recreateParser = jest.fn().mockResolvedValue(undefined);
    scanVault = jest.fn().mockResolvedValue(undefined);
    refreshVisibleEditorDecorations = jest.fn();
    refreshReaderViewFormatter = jest.fn();
    refreshAllTaskListViews = jest.fn();
    updateTaskListViewSettings = jest.fn();
    updateTaskUpdateCoordinatorSettings = jest.fn();
    replaceKeywordManager = jest.fn();
    register = jest.fn();
    registerEditorExtension = jest.fn();
    registerView = jest.fn();
    registerEvent = jest.fn().mockReturnValue({ unload: jest.fn() });
    addCommand = jest.fn();
    addSettingTab = jest.fn();
    addRibbonIcon = jest.fn();
    registerMarkdownCodeBlockProcessor = jest.fn();
  },
}));

jest.mock('../src/services/vault-scanner', () => ({
  VaultScanner: jest.fn().mockImplementation(function () {
    this.scanVault = jest.fn().mockResolvedValue(undefined);
    this.destroy = jest.fn();
    this.on = jest.fn();
    this.getKeywordManager = jest.fn().mockReturnValue({});
    this.getParser = jest.fn().mockReturnValue(null);
    this.setInitializationComplete = jest.fn();
  }),
}));

jest.mock('../src/services/task-writer', () => ({
  TaskWriter: jest.fn().mockImplementation(function () {
    this.updateTaskState = jest.fn().mockResolvedValue(undefined);
  }),
}));

jest.mock('../src/view/editor-extensions/editor-keyword-menu', () => ({
  EditorKeywordMenu: jest.fn().mockImplementation(function () {
    this.updateSettings = jest.fn();
  }),
}));

jest.mock('../src/view/editor-extensions/status-bar', () => ({
  StatusBarManager: jest.fn().mockImplementation(function () {
    this.setupStatusBarItem = jest.fn();
    this.updateTaskCount = jest.fn();
    this.cleanup = jest.fn();
  }),
}));

jest.mock('../src/view/task-list/task-list-view', () => ({
  TaskListView: jest.fn().mockImplementation(function () {
    this.updateTasks = jest.fn();
    this.refreshVisibleList = jest.fn().mockResolvedValue(undefined);
  }),
  TaskListViewMode: jest.fn(),
}));

jest.mock('../src/settings/settings', () => ({
  TodoTrackerSettingTab: jest.fn().mockImplementation(function () {
    this.display = jest.fn();
  }),
}));

jest.mock('../src/parser/task-parser', () => ({
  TaskParser: {
    create: jest.fn().mockReturnValue({}),
    validateKeywords: jest.fn(),
  },
}));

jest.mock('../src/parser/org-mode-task-parser', () => ({
  OrgModeTaskParser: {
    create: jest.fn().mockReturnValue({}),
  },
}));

jest.mock('../src/parser/parser-registry', () => ({
  ParserRegistry: jest.fn().mockImplementation(function () {
    this.register = jest.fn();
  }),
}));

jest.mock('../src/view/markdown-renderers/reader-formatting', () => ({
  ReaderViewFormatter: jest.fn().mockImplementation(function () {
    this.registerPostProcessor = jest.fn();
    this.cleanup = jest.fn();
  }),
}));

jest.mock('../src/services/property-search-engine', () => {
  const PropertySearchEngine = jest.fn().mockImplementation(function () {
    this.destroy = jest.fn();
    this.rebuildAll = jest.fn().mockResolvedValue(undefined);
  });
  return { PropertySearchEngine };
});

jest.mock('../src/services/event-coordinator', () => ({
  EventCoordinator: jest.fn().mockImplementation(function () {
    this.initialize = jest.fn();
    this.destroy = jest.fn().mockResolvedValue(undefined);
    this.onFileChange = jest.fn();
  }),
}));

jest.mock('../src/services/task-update-coordinator', () => ({
  TaskUpdateCoordinator: jest.fn().mockImplementation(function () {
    this.updateTaskByPath = jest.fn().mockResolvedValue(undefined);
    this.destroy = jest.fn();
  }),
}));

jest.mock('../src/view/embedded-task-list/code-block-processor', () => ({
  TodoseqCodeBlockProcessor: jest.fn().mockImplementation(function () {
    this.registerProcessor = jest.fn();
    this.cleanup = jest.fn();
    this.refreshAllEmbeddedTaskLists = jest.fn();
    this.updateSettings = jest.fn();
  }),
}));

jest.mock('../src/utils/task-urgency', () => ({
  parseUrgencyCoefficients: jest.fn().mockResolvedValue({}),
}));

describe('PluginLifecycleManager', () => {
  let lifecycleManager: PluginLifecycleManager;
  let pluginMock: Record<string, unknown>;
  let originalAddEventListener: typeof window.addEventListener;
  let originalRemoveEventListener: typeof window.removeEventListener;

  beforeAll(() => {
    originalAddEventListener = window.addEventListener;
    originalRemoveEventListener = window.removeEventListener;
    Object.assign(window, {
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    });
  });

  afterAll(() => {
    Object.assign(window, {
      addEventListener: originalAddEventListener,
      removeEventListener: originalRemoveEventListener,
    });
  });

  beforeEach(() => {
    pluginMock = {
      settings: createBaseSettings(),
      app: {
        workspace: {
          onLayoutReady: jest.fn((callback) => callback()),
          getLeavesOfType: jest.fn().mockReturnValue([]),
          on: jest.fn().mockReturnValue('mock-ref'),
        },
        vault: {
          getMarkdownFiles: jest.fn().mockReturnValue([]),
        },
      },
      keywordManager: {},
      taskStateManager: {
        getTasks: jest.fn().mockReturnValue([]),
        getCommittedTasks: jest.fn().mockReturnValue([]),
        getRevision: jest.fn().mockReturnValue(0),
        getCommittedRevision: jest.fn().mockReturnValue(0),
        subscribe: jest.fn().mockReturnValue(jest.fn()),
        findTaskByPathAndLine: jest.fn().mockReturnValue(undefined),
      },
      vaultScanner: null,
      propertySearchEngine: null,
      eventCoordinator: null,
      taskUpdateCoordinator: null,
      embeddedTaskListProcessor: null,
      taskEditor: null,
      editorKeywordMenu: null,
      statusBarManager: null,
      readerViewFormatter: null,
      taskFormatters: new Map(),
      uiManager: {
        setupTaskFormatting: jest.fn(),
        setupTaskKeywordContextMenu: jest.fn(),
        showTasks: jest.fn().mockResolvedValue(undefined),
        refreshOpenTaskListViews: jest.fn().mockResolvedValue(undefined),
        cleanup: jest.fn(),
      },
      getTasks: jest.fn().mockReturnValue([]),
      loadSettings: jest.fn().mockResolvedValue(undefined),
      saveSettings: jest.fn().mockResolvedValue(undefined),
      recreateParser: jest.fn().mockResolvedValue(undefined),
      scanVault: jest.fn().mockResolvedValue(undefined),
      refreshVisibleEditorDecorations: jest.fn(),
      refreshReaderViewFormatter: jest.fn(),
      refreshAllTaskListViews: jest.fn(),
      updateTaskListViewSettings: jest.fn(),
      updateTaskUpdateCoordinatorSettings: jest.fn(),
      replaceKeywordManager: jest.fn(),
      register: jest.fn(),
      registerEditorExtension: jest.fn(),
      registerView: jest.fn(),
      registerEvent: jest.fn().mockReturnValue({ unload: jest.fn() }),
      addCommand: jest.fn(),
      addSettingTab: jest.fn(),
      addRibbonIcon: jest.fn(),
      registerMarkdownCodeBlockProcessor: jest.fn(),
    };

    lifecycleManager = new PluginLifecycleManager(pluginMock as any);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('constructor', () => {
    it('should create lifecycle manager with plugin reference', () => {
      expect(lifecycleManager).toBeDefined();
    });
  });

  describe('onload', () => {
    it('should load settings on load', async () => {
      await lifecycleManager.onload();
      expect(pluginMock.loadSettings).toHaveBeenCalled();
    });

    it('should create vault scanner', async () => {
      await lifecycleManager.onload();
      expect(pluginMock.vaultScanner).not.toBeNull();
    });

    it('should initialize event coordinator', async () => {
      await lifecycleManager.onload();
      expect(pluginMock.eventCoordinator).not.toBeNull();
    });

    it('should initialize task update coordinator', async () => {
      await lifecycleManager.onload();
      expect(pluginMock.taskUpdateCoordinator).not.toBeNull();
    });

    it('creates the task writer before the embedded task list processor', async () => {
      await lifecycleManager.onload();

      // The embedded task list's context menu captures the writer when it is
      // constructed, so the writer must exist first or Copy ID / Copy anchor
      // are missing until the next settings change.
      const writerOrder = (TaskWriter as unknown as jest.Mock).mock
        .invocationCallOrder[0];
      const processorOrder = (TodoseqCodeBlockProcessor as unknown as jest.Mock)
        .mock.invocationCallOrder[0];
      expect(writerOrder).toBeLessThan(processorOrder);
    });

    it('schedules a dependency refresh when the task state publishes', async () => {
      await lifecycleManager.onload();
      const schedule = jest.spyOn(
        lifecycleManager as unknown as {
          scheduleDependencySurfaceRefresh: () => void;
        },
        'scheduleDependencySurfaceRefresh',
      );
      schedule.mockImplementation(() => undefined);

      try {
        const subscribe = pluginMock.taskStateManager as {
          subscribe: jest.Mock;
        };
        subscribe.subscribe.mock.calls.forEach((call) => {
          (call[0] as () => void)();
        });

        expect(schedule).toHaveBeenCalledTimes(1);
      } finally {
        schedule.mockRestore();
      }
    });

    it('pumps the dependency snapshot before refreshing surfaces', () => {
      const manager = { getSnapshot: jest.fn() };
      pluginMock.taskDependencyManager = manager;
      const refreshEditor = pluginMock.refreshVisibleEditorDecorations as {
        mockClear: () => void;
        mock: {
          calls: unknown[][];
          invocationCallOrder: number[];
        };
      };
      refreshEditor.mockClear();
      const pendingTimers: Array<{ callback: () => void; delay?: number }> = [];
      const setTimeoutSpy = jest
        .spyOn(window, 'setTimeout')
        .mockImplementation(((
          ...args: Parameters<typeof window.setTimeout>
        ) => {
          const [callback, delay] = args;
          if (typeof callback === 'function') {
            pendingTimers.push({ callback, delay });
          }
          return pendingTimers.length;
        }) as typeof window.setTimeout);

      try {
        (
          lifecycleManager as unknown as {
            scheduleDependencySurfaceRefresh: () => void;
          }
        ).scheduleDependencySurfaceRefresh();
        const refresh = pendingTimers.find((timer) => timer.delay === 25);
        expect(refresh).toBeDefined();
        refresh!.callback();
      } finally {
        setTimeoutSpy.mockRestore();
      }

      expect(manager.getSnapshot).toHaveBeenCalledTimes(1);
      expect(refreshEditor.mock.calls).toHaveLength(1);
      expect(manager.getSnapshot.mock.invocationCallOrder[0]).toBeLessThan(
        refreshEditor.mock.invocationCallOrder[0],
      );
    });

    it('restores readiness and refreshes surfaces after a scan error', async () => {
      await lifecycleManager.onload();
      const scanner = pluginMock.vaultScanner as { on: jest.Mock };
      const errorHandler = scanner.on.mock.calls.find(
        ([event]) => event === 'scan-error',
      )?.[1] as ((error: Error) => void) | undefined;
      expect(errorHandler).toBeDefined();

      const manager = pluginMock.taskDependencyManager as {
        setValidationReady: (ready: boolean) => void;
      };
      const setReady = jest.spyOn(manager, 'setValidationReady');
      const schedule = jest.spyOn(
        lifecycleManager,
        'scheduleDependencySurfaceRefresh',
      );
      schedule.mockImplementation(() => undefined);

      try {
        errorHandler!(new Error('scan failed'));
        expect(setReady).toHaveBeenCalledWith(true);
        expect(schedule).toHaveBeenCalledTimes(1);
      } finally {
        setReady.mockRestore();
        schedule.mockRestore();
      }
    });

    it('should initialize embedded task list processor', async () => {
      await lifecycleManager.onload();
      expect(pluginMock.embeddedTaskListProcessor).not.toBeNull();
    });

    it('should register view type', async () => {
      await lifecycleManager.onload();
      expect(pluginMock.registerView).toHaveBeenCalled();
    });

    it('should add commands', async () => {
      await lifecycleManager.onload();
      expect(pluginMock.addCommand).toHaveBeenCalled();
      const calls = (pluginMock.addCommand as jest.Mock).mock.calls;
      // Should have multiple commands
      expect(calls.length).toBeGreaterThan(5);
    });

    it('registers 1.16.2 search aliases for every command', async () => {
      await lifecycleManager.onload();
      const calls = (pluginMock.addCommand as jest.Mock).mock.calls;
      const aliasesById = new Map<string, string[] | undefined>(
        calls.map((call) => {
          const command = call[0] as { id: string; aliases?: string[] };
          return [command.id, command.aliases];
        }),
      );

      const expected: Record<string, string[]> = {
        'show-task-list': ['tasks', 'todo'],
        'show-task-issues': ['issues', 'problems'],
        'show-task-list-in-new-tab': ['tasks', 'todo'],
        'rescan-vault': ['reindex', 'refresh'],
        'retry-task-reference-repair': ['links', 'repair'],
        'toggle-task-state': ['done', 'checkbox'],
        'complete-blocked-task': ['force', 'done'],
        'cycle-task-state': ['next', 'state'],
        'add-scheduled-date': ['schedule'],
        'add-deadline-date': ['due'],
        'add-description': ['details'],
        'set-priority-high': ['priority', 'high'],
        'set-priority-medium': ['priority', 'medium'],
        'set-priority-low': ['priority', 'low'],
        'copy-task-to-today': ['duplicate', 'today'],
        'move-task-to-today': ['today'],
        'migrate-task-to-today': ['migrate', 'today'],
        'open-context-menu': ['menu', 'actions'],
        'open-scheduled-date-picker': ['schedule', 'calendar'],
        'open-deadline-date-picker': ['due', 'calendar'],
        'archive-completed-tasks': ['cleanup', 'archive'],
        'archive-undo-last-run': ['restore', 'unarchive'],
        'copy-task-id': ['copy id'],
        'copy-task-anchor': ['copy link'],
        'add-copied-link-as-blocker': ['blocker', 'paste link'],
      };

      for (const [id, aliases] of Object.entries(expected)) {
        expect(aliasesById.get(id)).toEqual(aliases);
      }

      expect(aliasesById.size).toBe(Object.keys(expected).length);
      for (const aliases of aliasesById.values()) {
        expect(aliases).toBeDefined();
        expect(aliases).toEqual(aliases!.map((alias) => alias.toLowerCase()));
      }
    });

    it('names the blocked-completion override Complete anyway (plan 138)', async () => {
      await lifecycleManager.onload();
      const calls = (pluginMock.addCommand as jest.Mock).mock.calls;
      const override = calls.find(
        (call) => (call[0] as { id: string }).id === 'complete-blocked-task',
      );
      expect(override).toBeDefined();
      // One name everywhere; the id is unchanged so existing hotkeys work.
      expect((override![0] as { name: string }).name).toBe(
        'Complete anyway (blocked task)',
      );
    });

    it('registers the identity commands and disables them without a task', async () => {
      await lifecycleManager.onload();
      const calls = (pluginMock.addCommand as jest.Mock).mock.calls;
      const expected: Record<string, string> = {
        'copy-task-id': 'Copy task ID',
        'copy-task-anchor': 'Copy task anchor',
        'add-copied-link-as-blocker': 'Add copied link as blocker',
      };

      for (const [id, name] of Object.entries(expected)) {
        const command = calls.find(
          (call) => (call[0] as { id: string }).id === id,
        )?.[0] as {
          name: string;
          editorCheckCallback: (
            checking: boolean,
            editor: { getCursor: () => { line: number } },
            ctx: unknown,
          ) => boolean;
        };
        expect(command).toBeDefined();
        expect(command.name).toBe(name);

        const view = new (MarkdownView as unknown as new () => object)();
        expect(
          command.editorCheckCallback(
            false,
            { getCursor: () => ({ line: 0 }) },
            view,
          ),
        ).toBe(false);
      }
    });

    it('keeps the coordinator requirement for the blocker identity command', async () => {
      await lifecycleManager.onload();
      const calls = (pluginMock.addCommand as jest.Mock).mock.calls;
      const command = calls.find(
        (call) =>
          (call[0] as { id: string }).id === 'add-copied-link-as-blocker',
      )?.[0] as {
        editorCheckCallback: (
          checking: boolean,
          editor: { getCursor: () => { line: number } },
          ctx: unknown,
        ) => boolean;
      };

      (
        pluginMock.taskStateManager as {
          findTaskByPathAndLine: jest.Mock;
        }
      ).findTaskByPathAndLine.mockReturnValue({ path: 'note.md', line: 0 });
      (pluginMock as { taskEditor: unknown }).taskEditor = {};

      const editor = { getCursor: () => ({ line: 0 }) };
      const view = new (MarkdownView as unknown as new () => object)();

      // Without the coordinator the command must not run...
      (pluginMock as { taskUpdateCoordinator: unknown }).taskUpdateCoordinator =
        null;
      expect(command.editorCheckCallback(true, editor, view)).toBe(false);

      // ...and it must run once the coordinator exists.
      (pluginMock as { taskUpdateCoordinator: unknown }).taskUpdateCoordinator =
        {};
      expect(command.editorCheckCallback(true, editor, view)).toBe(true);
    });

    it('should add settings tab', async () => {
      await lifecycleManager.onload();
      expect(pluginMock.addSettingTab).toHaveBeenCalled();
    });

    it('should set up UI manager formatting', async () => {
      await lifecycleManager.onload();
      expect(
        (pluginMock.uiManager as any).setupTaskFormatting,
      ).toHaveBeenCalled();
    });

    it('should set up context menu', async () => {
      await lifecycleManager.onload();
      expect(
        (pluginMock.uiManager as any).setupTaskKeywordContextMenu,
      ).toHaveBeenCalled();
    });
  });

  describe('archive reference retry', () => {
    it('retries only the failed dependent and clears the queue', async () => {
      const updateTaskDependency = jest
        .fn()
        .mockResolvedValueOnce({ status: 'failed', reason: 'locked' })
        .mockResolvedValueOnce({ status: 'applied' });
      const plugin = (lifecycleManager as unknown as { plugin: any }).plugin;
      plugin.taskDependencyManager = {
        getIncomingActiveReferences: jest.fn().mockReturnValue([]),
      };
      plugin.taskUpdateCoordinator = { updateTaskDependency };
      const dependent = { path: 'dependent.md', line: 0 };

      const first = await (
        lifecycleManager as unknown as {
          migrateArchivedDependents: (
            task: unknown,
            incoming: unknown,
          ) => Promise<{ failures: unknown[] }>;
        }
      ).migrateArchivedDependents({} as never, [
        { dependent, references: ['blocker'] },
      ]);
      expect(first.failures).toHaveLength(1);

      await lifecycleManager.retryArchiveReferenceRepairs();
      expect(updateTaskDependency).toHaveBeenNthCalledWith(
        2,
        dependent,
        'archive',
        ['blocker'],
      );
      expect(updateTaskDependency).toHaveBeenCalledTimes(2);
    });
  });

  describe('onunload', () => {
    it('should detach all task list leaves', async () => {
      const leafMock = { detach: jest.fn() };
      (pluginMock.app as any).workspace.getLeavesOfType = jest
        .fn()
        .mockReturnValue([leafMock]);

      await lifecycleManager.onunload();

      expect(leafMock.detach).toHaveBeenCalled();
    });

    it('should cleanup embedded task list processor', async () => {
      const embeddedProcessorMock = { cleanup: jest.fn() };
      pluginMock.embeddedTaskListProcessor = embeddedProcessorMock;

      await lifecycleManager.onunload();

      expect(embeddedProcessorMock.cleanup).toHaveBeenCalled();
    });

    it('should destroy event coordinator', async () => {
      await lifecycleManager.onload();
      const eventCoordinatorMock = {
        destroy: jest.fn().mockResolvedValue(undefined),
      };
      // Replace the lifecycle manager's internal eventCoordinator reference
      (lifecycleManager as any).eventCoordinator = eventCoordinatorMock;

      await lifecycleManager.onunload();

      expect(eventCoordinatorMock.destroy).toHaveBeenCalled();
    });

    it('destroys and clears the task update coordinator before async teardown', async () => {
      const coordinatorMock = { destroy: jest.fn() };
      (pluginMock as any).taskUpdateCoordinator = coordinatorMock;
      let resolveDestroy: () => void = () => undefined;
      const eventCoordinatorMock = {
        destroy: jest.fn(
          () =>
            new Promise<void>((resolve) => {
              resolveDestroy = resolve;
            }),
        ),
      };
      (lifecycleManager as any).eventCoordinator = eventCoordinatorMock;

      const unload = lifecycleManager.onunload();

      expect(coordinatorMock.destroy).toHaveBeenCalledTimes(1);
      expect((pluginMock as any).taskUpdateCoordinator).toBeNull();

      resolveDestroy();
      await unload;
    });

    it('destroys the coordinator only once across repeated unloads', async () => {
      const coordinatorMock = { destroy: jest.fn() };
      (pluginMock as any).taskUpdateCoordinator = coordinatorMock;

      await lifecycleManager.onunload();
      await lifecycleManager.onunload();

      expect(coordinatorMock.destroy).toHaveBeenCalledTimes(1);
    });

    it('should destroy vault scanner', async () => {
      const vaultScannerMock = { destroy: jest.fn() };
      pluginMock.vaultScanner = vaultScannerMock;

      await lifecycleManager.onunload();

      expect(vaultScannerMock.destroy).toHaveBeenCalled();
    });

    it('should destroy property search engine', async () => {
      // Simulate the plugin having a propertySearchEngine instance on unload
      const destroyMock = jest.fn();
      const previous = pluginMock.propertySearchEngine;
      pluginMock.propertySearchEngine = { destroy: destroyMock };

      await lifecycleManager.onunload();

      expect(destroyMock).toHaveBeenCalled();

      pluginMock.propertySearchEngine = previous;
    });

    it('should cleanup UI manager', async () => {
      await lifecycleManager.onunload();
      expect((pluginMock.uiManager as any).cleanup).toHaveBeenCalled();
    });

    it('should cleanup status bar manager', async () => {
      const statusBarMock = { cleanup: jest.fn() };
      pluginMock.statusBarManager = statusBarMock;

      await lifecycleManager.onunload();

      expect(statusBarMock.cleanup).toHaveBeenCalled();
    });

    it('should cleanup reader view formatter', async () => {
      const readerFormatterMock = { cleanup: jest.fn() };
      pluginMock.readerViewFormatter = readerFormatterMock;

      await lifecycleManager.onunload();

      expect(readerFormatterMock.cleanup).toHaveBeenCalled();
    });

    it('should clear task formatters', async () => {
      const clearSpy = jest.spyOn(
        pluginMock.taskFormatters as Map<string, unknown>,
        'clear',
      );
      await lifecycleManager.onunload();
      expect(clearSpy).toHaveBeenCalled();
    });
  });
});
