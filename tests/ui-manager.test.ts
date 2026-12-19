/**
 * @jest-environment jsdom
 *
 * Tests focusing on pure algorithmic logic: double-click detection timing,
 * leaf priority ordering, click handler delegation, cleanup, and edge cases.
 * Setup/formatting/rendering tests that mock everything are covered by
 * integration tests (smoke, editor-interactions, task-list-view).
 */

import { UIManager } from '../src/ui-manager';
import { getStateTransitionManager } from '../src/services/task-update-coordinator';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';

// Mock obsidian - kept minimal, only what the kept tests need
jest.mock('obsidian', () => ({
  MarkdownView: jest.fn().mockImplementation(function () {
    this.file = null;
    this.editor = { cm: null };
    this.containerEl = activeDocument.createElement('div');
  }),
  WorkspaceLeaf: jest.fn(),
  TFile: jest.fn().mockImplementation(function (path: string) {
    this.path = path;
  }),
  Notice: jest.fn(),
  Platform: { isMobile: false },
}));

jest.mock('@codemirror/view', () => ({
  EditorView: jest.fn().mockImplementation(function () {
    this.dom = activeDocument.createElement('div');
    this.state = { doc: { lineAt: jest.fn().mockReturnValue({ number: 1 }) } };
  }),
}));

jest.mock('../src/view/editor-extensions/task-formatting', () => ({
  taskKeywordPlugin: jest.fn().mockReturnValue([]),
}));

jest.mock('../src/view/editor-extensions/date-autocomplete', () => ({
  dateAutocompleteExtension: jest.fn().mockReturnValue([]),
}));

jest.mock('../src/view/editor-extensions/property-drawer-fold', () => ({
  propertyDrawerFoldExtension: jest.fn().mockReturnValue([]),
}));

jest.mock('../src/view/task-list/task-list-view', () => {
  const TaskListView = jest.fn().mockImplementation(function () {
    this.getViewType = jest.fn().mockReturnValue('todoseq-view');
    this.updateTasks = jest.fn();
    this.refreshVisibleList = jest.fn().mockResolvedValue(undefined);
  }) as any;
  TaskListView.viewType = 'todoseq-view';
  return { TaskListView, TaskListViewMode: jest.fn() };
});

jest.mock('../src/services/task-update-coordinator', () => ({
  getStateTransitionManager: jest.fn().mockReturnValue({
    getNextState: jest.fn().mockReturnValue('DOING'),
    getNextCompletedOrArchivedState: jest.fn().mockReturnValue('DONE'),
    isCompletedState: jest.fn().mockReturnValue(false),
  }),
}));

beforeAll(() => {
  installObsidianDomMocks();
});

describe('UIManager', () => {
  let uiManager: UIManager;
  let pluginMock: Record<string, unknown>;

  beforeEach(() => {
    const workspaceMock = {
      getLeavesOfType: jest.fn().mockReturnValue([]),
      getLeaf: jest.fn().mockReturnValue({
        setViewState: jest.fn().mockResolvedValue(undefined),
        view: null,
      }),
      getActiveViewOfType: jest.fn().mockReturnValue(null),
      revealLeaf: jest.fn().mockResolvedValue(undefined),
      rightSplit: { collapse: jest.fn() },
      on: jest.fn().mockReturnValue({ off: jest.fn() }),
    };

    const vaultMock = {
      getAbstractFileByPath: jest.fn().mockReturnValue(null),
    };

    const appMock = {
      workspace: workspaceMock,
      vault: vaultMock,
    };

    const taskFormatters = new Map();

    const editorControllerMock = {
      handleToggleTaskStateAtCursor: jest.fn().mockReturnValue(true),
      handleCycleTaskStateAtCursor: jest.fn().mockReturnValue(true),
      handleUpdateTaskStateAtLine: jest.fn(),
      parseTaskFromLine: jest.fn(),
    };

    const taskStateManagerMock = {
      findTaskByPathAndLine: jest.fn().mockReturnValue(null),
      updateParentSubtaskCountsForCheckbox: jest.fn(),
    };

    pluginMock = {
      app: appMock,
      settings: {
        formatTaskKeywords: true,
      },
      taskFormatters: taskFormatters,
      registerEditorExtension: jest.fn().mockReturnValue([]),
      registerEvent: jest.fn().mockReturnValue({
        unload: jest.fn(),
      }),
      editorController: editorControllerMock,
      taskStateManager: taskStateManagerMock,
      taskUpdateCoordinator: {
        updateTaskByPath: jest.fn().mockResolvedValue(undefined),
      },
      taskEditor: null,
      getTasks: jest.fn().mockReturnValue([]),
      refreshAllTaskListViews: jest.fn(),
      vaultScanner: { getParser: jest.fn().mockReturnValue(null) },
      editorKeywordMenu: {
        openStateMenuAtMouseEvent: jest.fn(),
      },
    };

    uiManager = new UIManager(pluginMock as any);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // Construction
  // ---------------------------------------------------------------------------
  describe('constructor', () => {
    it('should create ui manager with plugin reference', () => {
      expect(uiManager).toBeDefined();
    });
  });

  // ---------------------------------------------------------------------------
  // DOM helpers (pure utility)
  // ---------------------------------------------------------------------------
  describe('getLineForElement', () => {
    it('should return null when no editor view found', () => {
      const element = activeDocument.createElement('div');
      const result = uiManager.getLineForElement(element);
      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // getTableRowLineFromDocument (Live Preview rendered table cells)
  // ---------------------------------------------------------------------------
  function makeDoc(lines: string[]) {
    return {
      lines: lines.length,
      line: jest.fn((i: number) => ({ text: lines[i - 1] })),
    };
  }

  function makeCell(children: Array<string | 'BR'>): {
    wrapper: HTMLElement;
    keyword: HTMLElement;
  } {
    const wrapper = activeDocument.createElement('div');
    wrapper.className = 'table-cell-wrapper';
    const keyword = activeDocument.createElement('span');
    keyword.className = 'todoseq-keyword-formatted';
    keyword.textContent = children[0] as string;
    keyword.setAttribute('data-task-keyword', children[0] as string);
    wrapper.appendChild(keyword);
    for (const child of children.slice(1)) {
      if (child === 'BR') {
        wrapper.appendChild(activeDocument.createElement('br'));
      } else {
        wrapper.appendChild(activeDocument.createTextNode(child));
      }
    }
    return { wrapper, keyword };
  }

  function makeTableRow(cells: { wrapper: HTMLElement }[]): HTMLElement {
    const tr = activeDocument.createElement('tr');
    for (const cell of cells) {
      const td = activeDocument.createElement('td');
      td.appendChild(cell.wrapper);
      tr.appendChild(td);
    }
    return tr;
  }

  describe('getTableRowLineFromDocument', () => {
    it('resolves the source line of a rendered table cell', () => {
      const doc = makeDoc([
        '# heading',
        '',
        '| Task | Status | Priority |',
        '|------|--------|----------|',
        '| TODO Table task one | | |',
      ]);
      const editorView = { state: { doc } } as any;
      const { wrapper, keyword } = makeCell(['TODO', ' Table task one']);
      makeTableRow([{ wrapper }]);
      const result = (uiManager as any).getTableRowLineFromDocument(
        editorView,
        keyword,
      );
      expect(result).toBe(5);
    });

    it('finds the keyword in the correct cell index', () => {
      const doc = makeDoc([
        '| TODO Table task one | | |',
        '| DONE Other task | | |',
      ]);
      const editorView = { state: { doc } } as any;
      // Keyword "TODO" is in cell 0 of line 1
      const { wrapper, keyword } = makeCell(['TODO', ' Table task one']);
      makeTableRow([{ wrapper }]);
      const result = (uiManager as any).getTableRowLineFromDocument(
        editorView,
        keyword,
      );
      expect(result).toBe(1);
    });

    it('returns null when the keyword is not in the right cell', () => {
      const doc = makeDoc(['| TODO Table task one | | |']);
      const editorView = { state: { doc } } as any;
      // Keyword "DONE" is not in any cell of this line
      const { wrapper, keyword } = makeCell(['DONE', ' missing']);
      makeTableRow([{ wrapper }]);
      const result = (uiManager as any).getTableRowLineFromDocument(
        editorView,
        keyword,
      );
      expect(result).toBeNull();
    });

    it('returns null when no table row matches', () => {
      const doc = makeDoc(['| TODO Table task one | | |']);
      const editorView = { state: { doc } } as any;
      const { keyword } = makeCell(['UNKNOWN', ' text']);
      makeTableRow([{ wrapper: keyword.parentElement! }]);
      const result = (uiManager as any).getTableRowLineFromDocument(
        editorView,
        keyword,
      );
      expect(result).toBeNull();
    });
  });

  describe('getLineForElement (table cells)', () => {
    it('resolves rendered table cell keywords from the document, not posAtDOM', () => {
      const doc = makeDoc([
        '# heading',
        '',
        '| Task | Status | Priority |',
        '|------|--------|----------|',
        '| TODO Table task one | | |',
      ]);
      const editorView = {
        state: { doc },
        posAtDOM: jest.fn().mockReturnValue(2),
      };
      jest
        .spyOn(uiManager as any, 'getEditorViewFromElement')
        .mockReturnValue(editorView);
      const { wrapper, keyword } = makeCell(['TODO', ' Table task one']);
      makeTableRow([{ wrapper }]);

      const result = uiManager.getLineForElement(keyword);
      expect(result).toBe(5);
      // Live Preview table elements must not be resolved via posAtDOM — it
      // maps to the start of the rendered block (header line), not the row.
      expect(editorView.posAtDOM).not.toHaveBeenCalled();
    });
  });

  describe('getEditorViewFromElement', () => {
    it('should return null when no editor container found', () => {
      const element = activeDocument.createElement('span');
      const result = uiManager.getEditorViewFromElement(element);
      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // Editor decoration registration
  // ---------------------------------------------------------------------------
  describe('setupEditorDecorations', () => {
    it('registers the property drawer fold extension', () => {
      uiManager.setupEditorDecorations();

      const foldModule = jest.requireMock(
        '../src/view/editor-extensions/property-drawer-fold',
      ) as { propertyDrawerFoldExtension: jest.Mock };
      const registerEditorExtension =
        pluginMock.registerEditorExtension as jest.Mock;
      const registered = registerEditorExtension.mock
        .calls[0]?.[0] as unknown[];
      const foldExtension =
        foldModule.propertyDrawerFoldExtension.mock.results[0]?.value;

      expect(foldModule.propertyDrawerFoldExtension).toHaveBeenCalledTimes(1);
      expect(registered).toHaveLength(3);
      expect(registered).toContain(foldExtension);

      const extension = registerEditorExtension.mock.results[0]?.value;
      const taskFormatters = pluginMock.taskFormatters as Map<string, unknown>;
      expect(taskFormatters.get('editor-extension')).toBe(extension);
      expect(registerEditorExtension).toHaveBeenCalledTimes(1);
    });
  });

  describe('setupTaskFormatting', () => {
    it('routes through updateTaskFormatting and checkbox listener setup', () => {
      const updateSpy = jest
        .spyOn(uiManager as any, 'updateTaskFormatting')
        .mockImplementation(() => {});
      const checkboxSpy = jest
        .spyOn(uiManager as any, 'setupCheckboxEventListeners')
        .mockImplementation(() => {});

      uiManager.setupTaskFormatting();

      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(checkboxSpy).toHaveBeenCalledTimes(1);

      updateSpy.mockRestore();
      checkboxSpy.mockRestore();
    });
  });

  // ---------------------------------------------------------------------------
  // Owned setup teardown
  // ---------------------------------------------------------------------------
  describe('owned setup teardown', () => {
    it('removes a capture-phase listener recorded by setup', () => {
      const target = activeDocument.createElement('div');
      const handler = jest.fn();
      (
        uiManager as unknown as {
          registerCapturedListener: (
            target: EventTarget,
            type: string,
            handler: EventListener,
          ) => void;
        }
      ).registerCapturedListener(target, 'contextmenu', handler);

      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      expect(handler).toHaveBeenCalledTimes(1);

      uiManager.cleanup();
      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('drops delayed setup after cleanup', () => {
      jest.useFakeTimers();
      const workspace = (
        pluginMock as unknown as {
          app: {
            workspace: {
              getLeavesOfType: jest.Mock;
              on: jest.Mock;
            };
          };
        }
      ).app.workspace;
      workspace.getLeavesOfType.mockReturnValue([]);

      uiManager.setupTaskKeywordContextMenu();
      expect(workspace.getLeavesOfType).toHaveBeenCalledTimes(1);

      const fileOpen = workspace.on.mock.calls.find(
        (call: unknown[]) => call[0] === 'file-open',
      )?.[1] as ((file: unknown) => void) | undefined;
      expect(fileOpen).toBeDefined();
      const { TFile: MockTFile } = jest.requireMock('obsidian') as {
        TFile: new (path: string) => { path: string; extension: string };
      };
      const file = new MockTFile('note.md');
      file.extension = 'md';
      fileOpen?.(file);

      uiManager.cleanup();
      jest.runOnlyPendingTimers();

      expect(workspace.getLeavesOfType).toHaveBeenCalledTimes(1);
      jest.useRealTimers();
    });
  });

  // ---------------------------------------------------------------------------
  // Cleanup (lifecycle)
  // ---------------------------------------------------------------------------
  describe('cleanup', () => {
    it('should remove all event listeners', () => {
      const target = activeDocument.createElement('div');
      const handler = jest.fn();
      target.addEventListener('click', handler);

      (uiManager as any).registeredEventListeners = [
        { target, type: 'click', handler },
      ];

      uiManager.cleanup();

      expect(() => uiManager.cleanup()).not.toThrow();
    });

    it('should clear pending timeouts', () => {
      (uiManager as any).pendingClickTimeout = window.setTimeout(
        () => {},
        1000,
      );
      uiManager.cleanup();
      expect(() => uiManager.cleanup()).not.toThrow();
    });
  });

  // ---------------------------------------------------------------------------
  // Leaf priority ordering (pure algorithmic logic)
  // ---------------------------------------------------------------------------
  describe('findTaskLeafInPriorityOrder', () => {
    it('should prioritize right sidebar leaf', () => {
      const rightLeaf = {
        getRoot: jest.fn().mockReturnValue({
          containerEl: (() => {
            const el = activeDocument.createElement('div');
            el.classList.add('mod-right-split');
            return el;
          })(),
        }),
      };
      const leftLeaf = {
        getRoot: jest.fn().mockReturnValue({
          containerEl: (() => {
            const el = activeDocument.createElement('div');
            el.classList.add('mod-left-split');
            return el;
          })(),
        }),
      };

      const result = (uiManager as any).findTaskLeafInPriorityOrder([
        leftLeaf,
        rightLeaf,
      ]);
      expect(result).toBe(rightLeaf);
    });

    it('should fallback to left sidebar if no right sidebar', () => {
      const leftLeaf = {
        getRoot: jest.fn().mockReturnValue({
          containerEl: (() => {
            const el = activeDocument.createElement('div');
            el.classList.add('mod-left-split');
            return el;
          })(),
        }),
      };

      const result = (uiManager as any).findTaskLeafInPriorityOrder([leftLeaf]);
      expect(result).toBe(leftLeaf);
    });

    it('should fallback to first leaf if no sidebar match', () => {
      const tabLeaf = {
        getRoot: jest.fn().mockReturnValue({
          containerEl: activeDocument.createElement('div'),
        }),
      };

      const result = (uiManager as any).findTaskLeafInPriorityOrder([tabLeaf]);
      expect(result).toBe(tabLeaf);
    });

    it('should return null for empty leaves array', () => {
      const result = (uiManager as any).findTaskLeafInPriorityOrder([]);
      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // Click state management (pure timing logic)
  // ---------------------------------------------------------------------------
  describe('cancelPendingClick', () => {
    it('should clear pending timeout and reset state', () => {
      const clearTimeoutSpy = jest.spyOn(window, 'clearTimeout');
      const removeEventListenerSpy = jest.spyOn(
        window.activeDocument,
        'removeEventListener',
      );

      const timeout = window.setTimeout(() => {}, 1000);
      (uiManager as any).pendingClickTimeout = timeout;
      (uiManager as any).mouseMoveHandler = jest.fn();
      (uiManager as any).mouseUpHandler = jest.fn();
      (uiManager as any).lastClickedElement =
        activeDocument.createElement('div');
      (uiManager as any).lastClickTime = 999;
      (uiManager as any).isMouseDownOnKeyword = true;

      (uiManager as any).cancelPendingClick();

      expect(clearTimeoutSpy).toHaveBeenCalledWith(timeout);
      expect(removeEventListenerSpy).toHaveBeenCalledWith(
        'mousemove',
        expect.any(Function),
      );
      expect(removeEventListenerSpy).toHaveBeenCalledWith(
        'mouseup',
        expect.any(Function),
      );
      expect((uiManager as any).pendingClickTimeout).toBeNull();
      expect((uiManager as any).mouseMoveHandler).toBeNull();
      expect((uiManager as any).mouseUpHandler).toBeNull();
      expect((uiManager as any).lastClickedElement).toBeNull();
      expect((uiManager as any).lastClickTime).toBe(0);
      expect((uiManager as any).isMouseDownOnKeyword).toBe(false);
    });

    it('should handle case with no pending state', () => {
      (uiManager as any).pendingClickTimeout = null;
      (uiManager as any).mouseMoveHandler = null;
      (uiManager as any).mouseUpHandler = null;

      expect(() => (uiManager as any).cancelPendingClick()).not.toThrow();
    });
  });

  // ---------------------------------------------------------------------------
  // Keyword click handler (delegation logic)
  // ---------------------------------------------------------------------------
  describe('handleTaskKeywordClick', () => {
    it('should call handleUpdateTaskStateAtLine with correct args', async () => {
      const keywordElement = activeDocument.createElement('span');
      keywordElement.setAttribute('data-task-keyword', 'TODO');

      const view = { editor: {} };
      const getLineSpy = jest
        .spyOn(uiManager as any, 'getLineForElement')
        .mockReturnValue(5);

      await (uiManager as any).handleTaskKeywordClick(keywordElement, view);

      expect(getLineSpy).toHaveBeenCalledWith(keywordElement);
      expect(
        (pluginMock.editorController as any).handleUpdateTaskStateAtLine,
      ).toHaveBeenCalledWith(false, 4, view.editor, view);
    });

    it('should do nothing when keyword element has no data-task-keyword', async () => {
      const keywordElement = activeDocument.createElement('span');
      const view = { editor: {} };

      await (uiManager as any).handleTaskKeywordClick(keywordElement, view);

      expect(
        (pluginMock.editorController as any).handleUpdateTaskStateAtLine,
      ).not.toHaveBeenCalled();
    });

    it('should do nothing when getLineForElement returns null', async () => {
      const keywordElement = activeDocument.createElement('span');
      keywordElement.setAttribute('data-task-keyword', 'TODO');
      const view = { editor: {} };

      jest.spyOn(uiManager as any, 'getLineForElement').mockReturnValue(null);

      await (uiManager as any).handleTaskKeywordClick(keywordElement, view);

      expect(
        (pluginMock.editorController as any).handleUpdateTaskStateAtLine,
      ).not.toHaveBeenCalled();
    });

    it('should call preventDefault and stopPropagation when event is provided', async () => {
      const keywordElement = activeDocument.createElement('span');
      keywordElement.setAttribute('data-task-keyword', 'TODO');

      const view = { editor: {} };
      const event = new MouseEvent('click', { bubbles: true });
      const preventDefaultSpy = jest.spyOn(event, 'preventDefault');
      const stopPropagationSpy = jest.spyOn(event, 'stopPropagation');

      jest.spyOn(uiManager as any, 'getLineForElement').mockReturnValue(3);

      await (uiManager as any).handleTaskKeywordClick(
        keywordElement,
        view,
        event,
      );

      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(stopPropagationSpy).toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // Checkbox toggle handler — defensive checkbox restoration
  // ---------------------------------------------------------------------------
  describe('handleCheckboxToggle', () => {
    let checkbox: HTMLInputElement;
    let lineElement: HTMLElement;
    let keywordSpan: HTMLElement;
    let stubEvent: MouseEvent;

    // Build a fake checkbox whose `checked` property is read-time controlled:
    // the first read returns the original (pre-toggle) value, every other
    // read returns the post-toggle value. This mimics the bug scenario where
    // the browser (or Obsidian/CodeMirror) toggles the checkbox visually
    // before/during our handler. Setter calls are recorded so we can assert
    // whether restoreCheckboxIfChanged() actually undoes a stale toggle.
    const installSimulatedCheckbox = () => {
      const setterCalls: boolean[] = [];
      let readCount = 0;
      Object.defineProperty(checkbox, 'checked', {
        configurable: true,
        get() {
          readCount++;
          // First read happens at handler entry (pre-toggle = unchecked).
          // Subsequent reads simulate the DOM being post-toggle (checked).
          return readCount === 1 ? false : true;
        },
        set(v: boolean) {
          setterCalls.push(v);
        },
      });
      return setterCalls;
    };

    beforeEach(() => {
      lineElement = activeDocument.createElement('div');
      lineElement.classList.add('cm-line');

      keywordSpan = activeDocument.createElement('span');
      keywordSpan.classList.add('todoseq-keyword-formatted');
      lineElement.appendChild(keywordSpan);

      checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = false;
      lineElement.appendChild(checkbox);

      stubEvent = new MouseEvent('click', { bubbles: true, cancelable: true });

      // Reset the coordinator spy so existing mock call counts don't leak.
      (
        pluginMock.taskUpdateCoordinator as { updateTaskByPath: jest.Mock }
      ).updateTaskByPath.mockClear();
    });

    it('restores checkbox state on !lineElement early return when DOM was toggled externally', async () => {
      // A detached checkbox has no nearest .cm-line ancestor → triggers the
      // !lineElement early-return path (which runs BEFORE preventDefault).
      const detached = activeDocument.createElement('input');
      detached.type = 'checkbox';

      const setterCalls: boolean[] = [];
      let readCount = 0;
      Object.defineProperty(detached, 'checked', {
        configurable: true,
        get() {
          readCount++;
          return readCount === 1 ? false : true;
        },
        set(v: boolean) {
          setterCalls.push(v);
        },
      });

      await (uiManager as any).handleCheckboxToggle(detached, stubEvent);

      // Restore is called with originalChecked (false) to undo the simulated toggle.
      expect(setterCalls).toEqual([false]);
      expect(
        (pluginMock.taskUpdateCoordinator as any).updateTaskByPath,
      ).not.toHaveBeenCalled();
    });

    it('restores checkbox state on !currentKeyword early return when DOM was toggled externally', async () => {
      // keyword span exists but has no data-task-keyword attribute.
      const setterCalls = installSimulatedCheckbox();

      await (uiManager as any).handleCheckboxToggle(checkbox, stubEvent);

      expect(setterCalls).toEqual([false]);
      expect(
        (pluginMock.taskUpdateCoordinator as any).updateTaskByPath,
      ).not.toHaveBeenCalled();
    });

    it('restores checkbox state on state-matches no-op early return when DOM was toggled externally', async () => {
      keywordSpan.setAttribute('data-task-keyword', 'DONE');

      // Force the early return 2 condition to fire:
      //   newKeyword  === freshState        (getNextState returns 'DONE' which equals freshState)
      //   checkbox.checked === isCompletedState(freshState)  (both true in this run)
      (getStateTransitionManager as jest.Mock).mockReturnValueOnce({
        getNextState: jest.fn().mockReturnValue('DONE'),
        getNextCompletedOrArchivedState: jest.fn().mockReturnValue('DONE'),
        isCompletedState: jest.fn().mockReturnValue(true),
      });

      const setterCalls = installSimulatedCheckbox();

      await (uiManager as any).handleCheckboxToggle(checkbox, stubEvent);

      expect(setterCalls).toEqual([false]);
      expect(
        (pluginMock.taskUpdateCoordinator as any).updateTaskByPath,
      ).not.toHaveBeenCalled();
    });

    it('does not programmatically restore the checkbox on the normal update path', async () => {
      // Normal flow: newKeyword='DONE' (default mock) ≠ freshState='TODO',
      // so neither early return fires and the coordinator update is queued.
      keywordSpan.setAttribute('data-task-keyword', 'TODO');

      // Route the line lookup and active view mock so the bottom-of-function
      // update path is reachable (default mocks return null otherwise).
      jest.spyOn(uiManager as any, 'getLineForElement').mockReturnValue(5);
      (
        pluginMock.app.workspace.getActiveViewOfType as jest.Mock
      ).mockReturnValue({
        editor: {
          getLine: jest.fn().mockReturnValue('- [ ] TODO task'),
        },
        file: { path: 'test.md' },
      });

      const setterCalls = installSimulatedCheckbox();

      await (uiManager as any).handleCheckboxToggle(checkbox, stubEvent);

      // The normal path will trigger a re-render that re-syncs the DOM,
      // so we deliberately leave the simulated external toggle alone here.
      expect(setterCalls).toEqual([]);
      expect(
        (pluginMock.taskUpdateCoordinator as any).updateTaskByPath,
      ).toHaveBeenCalledWith('test.md', 4, 'DONE', 'editor', undefined);
    });

    it('does not restore the checkbox on the no-keywordSpan subtask path (Obsidian owns the toggle)', async () => {
      // Remove the keyword span so the handler enters the subtask branch,
      // which intentionally lets Obsidian's native checkbox toggle stand.
      keywordSpan.remove();

      const setterCalls = installSimulatedCheckbox();

      await (uiManager as any).handleCheckboxToggle(checkbox, stubEvent);

      expect(setterCalls).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  // Double-click detection (pure timing logic — needs fake timers)
  // ---------------------------------------------------------------------------
  describe('handleTaskKeywordClickWithDoubleClickDetection', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    it('should process single click after 300ms timeout', () => {
      let fakeTime = 1000;
      jest.spyOn(Date, 'now').mockImplementation(() => fakeTime);

      const keywordElement = activeDocument.createElement('span');
      keywordElement.setAttribute('data-task-keyword', 'TODO');
      const view = { editor: {} };
      const event = new MouseEvent('click');

      const handleTaskKeywordClickSpy = jest
        .spyOn(uiManager as any, 'handleTaskKeywordClick')
        .mockResolvedValue(undefined);

      (uiManager as any).handleTaskKeywordClickWithDoubleClickDetection(
        keywordElement,
        view,
        event,
      );

      // Not called yet - waiting for timeout
      expect(handleTaskKeywordClickSpy).not.toHaveBeenCalled();

      // Advance timers past the 300ms threshold
      jest.advanceTimersByTime(300);

      expect(handleTaskKeywordClickSpy).toHaveBeenCalledWith(
        keywordElement,
        view,
        event,
      );
    });

    it('should suppress double-click within 300ms', () => {
      let fakeTime = 1000;
      jest.spyOn(Date, 'now').mockImplementation(() => fakeTime);

      const keywordElement = activeDocument.createElement('span');
      keywordElement.setAttribute('data-task-keyword', 'TODO');
      const view = { editor: {} };

      const handleTaskKeywordClickSpy = jest
        .spyOn(uiManager as any, 'handleTaskKeywordClick')
        .mockResolvedValue(undefined);

      // First click at time 1000
      (uiManager as any).handleTaskKeywordClickWithDoubleClickDetection(
        keywordElement,
        view,
        new MouseEvent('click'),
      );

      // Second click at time 1150 (within 300ms)
      fakeTime = 1150;
      (uiManager as any).handleTaskKeywordClickWithDoubleClickDetection(
        keywordElement,
        view,
        new MouseEvent('click'),
      );

      // Advance timers past the 300ms threshold
      jest.advanceTimersByTime(300);

      // handleTaskKeywordClick should NOT have been called
      expect(handleTaskKeywordClickSpy).not.toHaveBeenCalled();
    });

    it('should cancel click when mouse leaves element during click', () => {
      let fakeTime = 1000;
      jest.spyOn(Date, 'now').mockImplementation(() => fakeTime);

      const keywordElement = activeDocument.createElement('span');
      keywordElement.setAttribute('data-task-keyword', 'TODO');
      const view = { editor: {} };
      const event = new MouseEvent('click');

      const handleTaskKeywordClickSpy = jest
        .spyOn(uiManager as any, 'handleTaskKeywordClick')
        .mockResolvedValue(undefined);

      (uiManager as any).handleTaskKeywordClickWithDoubleClickDetection(
        keywordElement,
        view,
        event,
      );

      // Simulate mouse moving outside the keyword element while button is down
      const moveEvent = new MouseEvent('mousemove', { buttons: 1 });
      Object.defineProperty(moveEvent, 'relatedTarget', {
        value: activeDocument.createElement('div'),
      });
      window.activeDocument.dispatchEvent(moveEvent);

      // Also simulate mouseup outside the keyword element
      const upEvent = new MouseEvent('mouseup');
      Object.defineProperty(upEvent, 'target', {
        value: activeDocument.body,
      });
      window.activeDocument.dispatchEvent(upEvent);

      // Advance timers past the 300ms threshold
      jest.advanceTimersByTime(300);

      // Should NOT have been called because click was cancelled
      expect(handleTaskKeywordClickSpy).not.toHaveBeenCalled();
    });

    it('should clean up mouse event listeners after timeout', () => {
      const removeEventListenerSpy = jest.spyOn(
        window.activeDocument,
        'removeEventListener',
      );

      const keywordElement = activeDocument.createElement('span');
      keywordElement.setAttribute('data-task-keyword', 'TODO');
      const view = { editor: {} };
      const event = new MouseEvent('click');

      jest
        .spyOn(uiManager as any, 'handleTaskKeywordClick')
        .mockResolvedValue(undefined);

      (uiManager as any).handleTaskKeywordClickWithDoubleClickDetection(
        keywordElement,
        view,
        event,
      );

      jest.advanceTimersByTime(300);

      expect(removeEventListenerSpy).toHaveBeenCalledWith(
        'mousemove',
        expect.any(Function),
      );
      expect(removeEventListenerSpy).toHaveBeenCalledWith(
        'mouseup',
        expect.any(Function),
      );
    });
  });
});
