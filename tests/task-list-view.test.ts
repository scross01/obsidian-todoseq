/**
 * @jest-environment jsdom
 */

import {
  TaskListView,
  TaskListViewMode,
  SortMethod,
} from '../src/view/task-list/task-list-view';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';
import {
  createBaseTask,
  createBaseSettings,
  createDate,
} from './helpers/test-helper';
import { Task } from '../src/types/task';
import { createSavedSearch } from '../src/services/saved-search-manager';
import { Search } from '../src/search/search';
import type { DependencyIssue } from '../src/types/task-dependency';
import { Notice, Platform } from 'obsidian';

// Mock obsidian
jest.mock('obsidian', () => ({
  ItemView: class MockItemView {
    contentEl: HTMLElement;
    app = { workspace: {}, vault: {} };
    constructor() {
      this.contentEl = activeDocument.createElement('div');
      // Add Obsidian's getAttr/setAttr methods
      (this.contentEl as any).getAttr = function (name: string) {
        return this.getAttribute(name);
      };
      (this.contentEl as any).setAttr = function (
        name: string,
        value: string | boolean | number,
      ) {
        if (value === true) {
          this.setAttribute(name, '');
        } else if (value === false || value === null || value === undefined) {
          this.removeAttribute(name);
        } else {
          this.setAttribute(name, String(value));
        }
      };
    }
  },
  WorkspaceLeaf: jest.fn(),
  TFile: jest.fn(),
  Platform: { isMobile: false, isMacOS: false },
  MarkdownView: jest.fn(),
  setIcon: jest.fn(),
  setTooltip: jest.fn(),
  Notice: jest.fn(),
  Menu: jest.fn().mockImplementation(() => ({
    addItem: jest.fn().mockReturnThis(),
    showAtPosition: jest.fn(),
  })),
  ConfirmationModal: jest.fn().mockImplementation(() => {
    const instance: any = {
      setTitle: jest.fn().mockReturnThis(),
      setContent: jest.fn().mockReturnThis(),
      addButton: jest.fn(function (this: any, cb: (btn: any) => void) {
        const btn: any = {
          setButtonText: jest.fn().mockReturnThis(),
          setDestructive: jest.fn().mockReturnThis(),
          onClick: jest.fn(function (this: any, handler: () => void) {
            this._clickHandler = handler;
            return this;
          }),
        };
        cb(btn);
        this._lastButton = btn;
        return this;
      }),
      addCancelButton: jest.fn().mockReturnThis(),
      open: jest.fn(),
    };
    return instance;
  }),
}));

// Mock dependencies
jest.mock('../src/view/components/state-menu-builder', () => ({
  StateMenuBuilder: jest.fn().mockImplementation(() => ({
    buildStateMenu: jest.fn().mockReturnValue({ showAtPosition: jest.fn() }),
  })),
}));

jest.mock('../src/view/components/task-context-menu', () => ({
  TaskContextMenu: jest.fn().mockImplementation(() => ({
    showAtMouseEvent: jest.fn(),
    cleanup: jest.fn(),
    updateConfig: jest.fn(),
  })),
}));

jest.mock('../src/view/task-list/task-item-renderer', () => ({
  TaskItemRenderer: jest.fn().mockImplementation(() => ({
    buildText: jest.fn().mockReturnValue(activeDocument.createElement('span')),
    buildTaskListItem: jest.fn().mockImplementation((task: Task) => {
      const li = activeDocument.createElement('li');
      li.setAttribute('data-path', task.path);
      li.setAttribute('data-line', String(task.line));
      li.classList.add('todoseq-task-item');
      li.textContent = task.text;
      return li;
    }),
    updateTaskElementContent: jest
      .fn()
      .mockImplementation((task: Task, element: HTMLElement) => {
        element.textContent = task.text;
        element.setAttribute('data-raw-text', task.rawText);
      }),
    renderTaskTextWithLinks: jest.fn(),
  })),
}));

jest.mock('../src/view/task-list/task-drag-drop', () => ({
  TaskDragDropHandler: jest.fn().mockImplementation(() => ({
    initialize: jest.fn(),
    destroy: jest.fn(),
  })),
}));

jest.mock('../src/view/task-list/task-list-filter', () => ({
  TaskListFilter: jest.fn().mockImplementation(() => ({
    transformForView: jest
      .fn()
      .mockImplementation((tasks: Task[]) => tasks.slice()),
    filterTasksByViewMode: jest
      .fn()
      .mockImplementation((tasks: Task[]) => tasks.slice()),
    countHiddenByFilters: jest
      .fn()
      .mockReturnValue({ future: 0, completed: 0 }),
  })),
}));

jest.mock('../src/services/task-update-coordinator', () => ({
  getStateTransitionManager: jest.fn().mockReturnValue({
    getNextState: jest.fn().mockReturnValue('DOING'),
    isCompletedState: jest.fn().mockReturnValue(false),
  }),
}));

jest.mock('../src/utils/daily-note-utils', () => ({
  getTodayDailyNote: jest.fn().mockResolvedValue(null),
  isTaskOnTodayDailyNote: jest.fn().mockReturnValue(false),
}));

jest.mock('../src/utils/task-sub-bullets', () => ({
  getTaskRemovalRange: jest.fn().mockReturnValue({ start: 0, end: 0 }),
  modifyLinesForMigration: jest.fn().mockReturnValue([]),
  readTaskBlockFromVault: jest.fn().mockResolvedValue(['TODO Test task']),
}));

jest.mock('../src/search/search', () => ({
  Search: {
    evaluate: jest.fn().mockResolvedValue(true),
    getError: jest.fn().mockReturnValue(null),
  },
}));

jest.mock('../src/main', () => ({
  TASK_VIEW_ICON: 'list-todo',
  default: class MockTodoTracker {
    settings = createBaseSettings();
    app = { workspace: {}, vault: {} };
    taskUpdateCoordinator = {};
    keywordManager = {};
    taskStateManager = { getTasks: jest.fn().mockReturnValue([]) };
  },
}));

beforeAll(() => {
  installObsidianDomMocks();
});

describe('TaskListView', () => {
  let view: TaskListView;
  let taskStateManagerMock: Record<string, unknown>;
  let pluginMock: Record<string, unknown>;

  beforeEach(() => {
    const tasks = [
      createBaseTask({
        path: 'test1.md',
        line: 0,
        text: 'Task 1',
        state: 'TODO',
        completed: false,
      }),
      createBaseTask({
        path: 'test2.md',
        line: 1,
        text: 'Task 2',
        state: 'DONE',
        completed: true,
      }),
    ];

    taskStateManagerMock = {
      getTasks: jest.fn().mockReturnValue(tasks),
      subscribe: jest.fn().mockReturnValue(jest.fn()),
      findTaskByPathAndLine: jest.fn().mockReturnValue(tasks[0]),
      getKeywordManager: jest.fn().mockReturnValue({}),
    };

    pluginMock = {
      settings: createBaseSettings(),
      saveSettings: jest.fn().mockResolvedValue(undefined),
      app: {
        workspace: {
          getLeavesOfType: jest.fn().mockReturnValue([]),
        },
        vault: {
          getAbstractFileByPath: jest.fn().mockReturnValue(null),
        },
      },
      taskUpdateCoordinator: {
        updateTaskState: jest.fn().mockResolvedValue(undefined),
        updateTaskPriority: jest.fn().mockResolvedValue(undefined),
        updateTaskScheduledDate: jest.fn().mockResolvedValue(undefined),
        updateTaskDeadlineDate: jest.fn().mockResolvedValue(undefined),
      },
      keywordManager: {},
      taskStateManager: taskStateManagerMock,
      propertySearchEngine: null,
    };

    const leafMock = {};

    view = new TaskListView(
      leafMock as any,
      taskStateManagerMock as any,
      'showAll' as TaskListViewMode,
      pluginMock as any,
      {} as any,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getViewType', () => {
    it('should return the correct view type', () => {
      expect(view.getViewType()).toBe('todoseq-view');
    });
  });

  describe('resetUiStateToDefaults', () => {
    function ensureContentEl(): HTMLElement {
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      return view['contentEl'];
    }

    it('clears query, view-mode, sort, and match-case overrides and refreshes', async () => {
      ensureContentEl();
      view.setViewMode('hideCompleted');
      view.setSortMethod('sortByPriority');
      view['isCaseSensitive'] = true;
      const refreshSpy = jest
        .spyOn(
          view as unknown as { refreshVisibleList: jest.Mock },
          'refreshVisibleList',
        )
        .mockResolvedValue(undefined);

      await view.resetUiStateToDefaults();

      // Defaults come from plugin settings via the accessors' fallback chain.
      expect(view['getViewMode']()).toBe(
        (pluginMock.settings as { taskListViewMode: string }).taskListViewMode,
      );
      expect(view['getSortMethod']()).toBe(
        (pluginMock.settings as { defaultSortMethod: string })
          .defaultSortMethod,
      );
      expect(view['isCaseSensitive']).toBe(false);
      expect(view['contentEl']?.getAttr('data-search')).toBe('');
      expect(refreshSpy).toHaveBeenCalledWith(true);
    });

    it('syncs the toolbar dropdowns and match-case button when present', async () => {
      const contentEl = ensureContentEl();
      // Mock-DOM selects need options for value assignment to stick.
      const makeOption = (value: string) => {
        const option = activeDocument.createElement('option');
        option.value = value;
        return option;
      };
      const completedDropdown = activeDocument.createElement('select');
      completedDropdown.id = 'completed-tasks-dropdown';
      for (const v of ['showAll', 'sortCompletedLast', 'hideCompleted']) {
        completedDropdown.appendChild(makeOption(v));
      }
      completedDropdown.value = 'hideCompleted';
      contentEl.appendChild(completedDropdown);
      const sortInfo = activeDocument.createElement('div');
      sortInfo.className = 'search-results-info';
      contentEl.appendChild(sortInfo);
      const sortDropdown = activeDocument.createElement('select');
      sortDropdown.setAttribute('aria-label', 'Sort tasks by');
      for (const v of [
        'default',
        'sortByScheduled',
        'sortByDeadline',
        'sortByClosedDate',
        'sortByStarted',
        'sortByPriority',
        'sortByUrgency',
        'sortByKeyword',
      ]) {
        sortDropdown.appendChild(makeOption(v));
      }
      sortDropdown.value = 'sortByUrgency';
      sortInfo.appendChild(sortDropdown);
      const matchCaseBtn = activeDocument.createElement('div');
      matchCaseBtn.className = 'input-right-decorator';
      matchCaseBtn.setAttribute('aria-label', 'Match case');
      matchCaseBtn.addClass('is-active');
      contentEl.appendChild(matchCaseBtn);
      jest
        .spyOn(
          view as unknown as { refreshVisibleList: jest.Mock },
          'refreshVisibleList',
        )
        .mockResolvedValue(undefined);

      await view.resetUiStateToDefaults();

      expect(completedDropdown.value).toBe(
        (pluginMock.settings as { taskListViewMode: string }).taskListViewMode,
      );
      expect(sortDropdown.value).toBe(
        (pluginMock.settings as { defaultSortMethod: string })
          .defaultSortMethod,
      );
      expect(matchCaseBtn.hasClass('is-active')).toBe(false);
    });
  });

  describe('getDisplayText', () => {
    it('should return Todoseq as display text', () => {
      expect(view.getDisplayText()).toBe('TODOseq');
    });
  });

  describe('getIcon', () => {
    it('should return the task view icon', () => {
      expect(view.getIcon()).toBe('list-todo');
    });
  });

  describe('updateTasks', () => {
    it('should update tasks reference', () => {
      const newTasks = [createBaseTask({ text: 'New task' })];
      view.updateTasks(newTasks);
      expect(view.tasks).toBe(newTasks);
    });
  });

  describe('view mode accessors', () => {
    it('should set and get view mode', () => {
      // Ensure contentEl exists
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      view.setViewMode('hideCompleted');
      expect(view['getViewMode']()).toBe('hideCompleted');
    });

    it('should migrate old mode names', () => {
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      view['contentEl'].setAttribute('data-view-mode', 'default');
      expect(view['getViewMode']()).toBe('showAll');
    });

    it('should default to showAll for invalid mode', () => {
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      view['contentEl'].setAttribute('data-view-mode', 'invalid');
      expect(view['getViewMode']()).toBe('showAll');
    });
  });

  describe('sort method accessors', () => {
    it('should set and get sort method', () => {
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      view.setSortMethod('sortByPriority');
      expect(view['getSortMethod']()).toBe('sortByPriority');
    });

    it('should fallback to default sort method', () => {
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      view['defaultSortMethod'] = 'sortByDeadline' as SortMethod;
      expect(view['getSortMethod']()).toBe('sortByDeadline');
    });
  });

  describe('search query', () => {
    it('should set and get search query', () => {
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      view['setSearchQuery']('test query');
      expect(view['getSearchQuery']()).toBe('test query');
    });

    it('should default to empty string', () => {
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      expect(view['getSearchQuery']()).toBe('');
    });
  });

  describe('empty state', () => {
    beforeEach(() => {
      // Without this the refresh takes the isInitialLoad path and renders
      // "Loading tasks..." instead of the empty-state copy.
      (pluginMock as Record<string, unknown>).vaultScanner = {
        shouldShowScanningMessage: jest.fn().mockReturnValue(false),
        hasCompletedInitialScan: jest.fn().mockReturnValue(true),
      };
      (pluginMock as Record<string, unknown>).settings = createBaseSettings({
        futureTaskSorting: 'hideFuture',
      });
    });

    afterEach(() => {
      delete (pluginMock as Record<string, unknown>).vaultScanner;
    });

    it('blames the future-dating filter when it is hiding the tasks', async () => {
      const threeMonthsOut = createDate(
        new Date().getFullYear(),
        new Date().getMonth() + 3,
        new Date().getDate(),
      );
      const futureTasks = [
        createBaseTask({
          path: 'a.md',
          line: 0,
          scheduledDate: threeMonthsOut,
        }),
        createBaseTask({
          path: 'b.md',
          line: 0,
          scheduledDate: threeMonthsOut,
        }),
      ];
      view.updateTasks(futureTasks);

      const filter = view['taskListFilter'];
      jest.spyOn(filter, 'transformForView').mockReturnValue([]);
      jest
        .spyOn(filter, 'countHiddenByFilters')
        .mockReturnValue({ future: 2, completed: 0 });

      await view.refreshVisibleList();

      const title = view.contentEl.querySelector('.todoseq-empty-state-title');
      const subtitle = view.contentEl.querySelector(
        '.todoseq-empty-state-subtitle',
      );
      expect(title?.textContent).toBe('All tasks are future-dated');
      expect(subtitle?.textContent).toBe(
        '2 future-dated tasks. Set "Future dated tasks" to Show to see them.',
      );
    });

    it('counts the tasks the view mode and future filter are hiding', async () => {
      const futureTasks = [
        createBaseTask({ path: 'a.md', line: 0, scheduledDate: new Date() }),
      ];
      view.updateTasks(futureTasks);

      const filter = view['taskListFilter'];
      const transformSpy = jest
        .spyOn(filter, 'transformForView')
        .mockReturnValue([]);
      const countSpy = jest
        .spyOn(filter, 'countHiddenByFilters')
        .mockReturnValue({ future: 1, completed: 0 });

      await view.refreshVisibleList();

      // The refresh threads ONE classifications map through the transform
      // and the hidden-count pass (single classification pass per refresh).
      const sharedClassifications = transformSpy.mock.calls[0][3];
      expect(sharedClassifications).toBeInstanceOf(Map);
      expect(countSpy).toHaveBeenCalledTimes(1);
      expect(countSpy).toHaveBeenCalledWith(
        futureTasks,
        'showAll',
        sharedClassifications,
      );
    });
  });

  describe('refreshVisibleList in-place DOM reconcile', () => {
    /**
     * setUpListContainer mirrors onOpen's structure (toolbar-less): the
     * refresh looks for the task list inside `taskListContainer`.
     */
    function setUpListContainer(): HTMLElement {
      if (!view['contentEl']) {
        view['contentEl'] = activeDocument.createElement('div');
      }
      const container = view['contentEl'];
      // isConnected assertions need the tree rooted in the document.
      if (!container.isConnected) {
        activeDocument.body.appendChild(container);
      }
      if (!view['taskListContainer']) {
        const listContainer = activeDocument.createElement('div');
        listContainer.className = 'todoseq-task-list-container';
        container.appendChild(listContainer);
        view['taskListContainer'] = listContainer;
      }
      return view['taskListContainer'];
    }

    function taskRows(list: Element): HTMLElement[] {
      return Array.from(
        list.querySelectorAll('li.todoseq-task-item'),
      ) as HTMLElement[];
    }

    it('preserves the list element identity across refreshes', async () => {
      const listContainer = setUpListContainer();
      view.updateTasks(taskStateManagerMock.getTasks() as Task[]);
      await view.refreshVisibleList();
      const listBefore = listContainer.querySelector('ul.todoseq-task-list');
      expect(listBefore).not.toBeNull();

      await view.refreshVisibleList();

      const listAfter = listContainer.querySelector('ul.todoseq-task-list');
      // The cloneNode/replaceChild double-buffer swap created a NEW list
      // element on every refresh, forcing a full relayout; the in-place
      // reconcile keeps the same list element in the DOM.
      expect(listAfter).toBe(listBefore);
    });

    it('keeps the same row nodes for unchanged tasks', async () => {
      setUpListContainer();
      view.updateTasks(taskStateManagerMock.getTasks() as Task[]);
      await view.refreshVisibleList();
      const list = view['taskListContainer'].querySelector(
        'ul.todoseq-task-list',
      );
      const rowsBefore = taskRows(list);
      expect(rowsBefore).toHaveLength(2);

      await view.refreshVisibleList();

      const rowsAfter = taskRows(list);
      expect(rowsAfter[0]).toBe(rowsBefore[0]);
      expect(rowsAfter[1]).toBe(rowsBefore[1]);
    });

    it('detaches rows of tasks that left the view', async () => {
      const listContainer = setUpListContainer();
      const original = (taskStateManagerMock.getTasks as jest.Mock)() as Task[];
      view.updateTasks(original);
      await view.refreshVisibleList();
      const list = listContainer.querySelector('ul.todoseq-task-list');
      expect(list).not.toBeNull();
      const rowsBefore = taskRows(list);
      expect(rowsBefore).toHaveLength(2);

      // Task 2 disappears from the state manager.
      view.updateTasks(original.slice(0, 1));
      await view.refreshVisibleList();

      expect(taskRows(list)).toHaveLength(1);
      expect(rowsBefore[0].isConnected).toBe(true);
      expect(rowsBefore[1].isConnected).toBe(false);
    });

    it('reflects reordered tasks while keeping both nodes', async () => {
      const listContainer = setUpListContainer();
      const original = (taskStateManagerMock.getTasks as jest.Mock)() as Task[];
      view.updateTasks(original);
      await view.refreshVisibleList();
      const list = listContainer.querySelector('ul.todoseq-task-list');
      const rowsBefore = taskRows(list);

      view.updateTasks([...original].reverse());
      await view.refreshVisibleList();

      const rowsAfter = taskRows(list);
      expect(rowsAfter[0]).toBe(rowsBefore[1]);
      expect(rowsAfter[1]).toBe(rowsBefore[0]);
      expect(rowsAfter[0].getAttribute('data-path')).toBe('test2.md');
      expect(rowsAfter[1].getAttribute('data-path')).toBe('test1.md');
    });
  });

  describe('announceTaskStateChange', () => {
    it('should update aria live region', () => {
      const region = activeDocument.createElement('div');
      view['ariaLiveRegion'] = region;

      const task = createBaseTask({ text: 'Test task', state: 'DOING' });
      view['announceTaskStateChange'](task, 'TODO');

      expect(region.textContent).toContain('Test task');
      expect(region.textContent).toContain('TODO');
      expect(region.textContent).toContain('DOING');
    });

    it('should not throw when aria live region is null', () => {
      view['ariaLiveRegion'] = null;
      const task = createBaseTask({ text: 'Test task', state: 'DOING' });
      expect(() => view['announceTaskStateChange'](task, 'TODO')).not.toThrow();
    });
  });

  describe('handleSearchHistoryDebounce', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should start debounce timer when both dropdowns closed', () => {
      const captureSpy = jest
        .spyOn(view['searchSuggestions'] as any, 'captureSearchToHistory')
        .mockImplementation(() => {});
      const setTimeoutSpy = jest.spyOn(window, 'setTimeout');

      view['searchSuggestions']['searchHistoryDebounceTimer'] = null;
      view['searchSuggestions']['suggestionDropdown'] = null;
      view['searchSuggestions']['optionsDropdown'] = null;

      view['searchSuggestions']['handleSearchHistoryDebounce']('test query');

      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 3000);

      jest.advanceTimersByTime(3000);

      expect(captureSpy).toHaveBeenCalledWith('test query');

      setTimeoutSpy.mockRestore();
      captureSpy.mockRestore();
    });

    it('should not start timer when suggestion dropdown is visible', () => {
      const setTimeoutSpy = jest.spyOn(window, 'setTimeout');
      view['searchSuggestions']['suggestionDropdown'] = {
        isVisible: jest.fn().mockReturnValue(true),
      } as any;
      view['searchSuggestions']['optionsDropdown'] = {
        isVisible: jest.fn().mockReturnValue(false),
      } as any;
      view['searchSuggestions']['searchHistoryDebounceTimer'] = null;

      view['searchSuggestions']['handleSearchHistoryDebounce']('test query');

      expect(setTimeoutSpy).not.toHaveBeenCalled();
      setTimeoutSpy.mockRestore();
    });

    it('should not start timer when options dropdown is visible', () => {
      const setTimeoutSpy = jest.spyOn(window, 'setTimeout');
      view['searchSuggestions']['suggestionDropdown'] = {
        isVisible: jest.fn().mockReturnValue(false),
      } as any;
      view['searchSuggestions']['optionsDropdown'] = {
        isVisible: jest.fn().mockReturnValue(true),
      } as any;
      view['searchSuggestions']['searchHistoryDebounceTimer'] = null;

      view['searchSuggestions']['handleSearchHistoryDebounce']('test query');

      expect(setTimeoutSpy).not.toHaveBeenCalled();
      setTimeoutSpy.mockRestore();
    });

    it('should clear existing timer before starting new one', () => {
      const clearTimeoutSpy = jest.spyOn(window, 'clearTimeout');
      view['searchSuggestions']['searchHistoryDebounceTimer'] =
        123 as unknown as number;
      view['searchSuggestions']['suggestionDropdown'] = null;
      view['searchSuggestions']['optionsDropdown'] = null;

      view['searchSuggestions']['handleSearchHistoryDebounce']('new query');

      expect(clearTimeoutSpy).toHaveBeenCalledWith(123);
      clearTimeoutSpy.mockRestore();
    });

    it('should still set timer for whitespace-only query', () => {
      const setTimeoutSpy = jest.spyOn(window, 'setTimeout');

      view['searchSuggestions']['searchHistoryDebounceTimer'] = null;
      view['searchSuggestions']['suggestionDropdown'] = null;
      view['searchSuggestions']['optionsDropdown'] = null;

      view['searchSuggestions']['handleSearchHistoryDebounce']('  ');

      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 3000);

      setTimeoutSpy.mockRestore();
    });

    it('should capture only the last query when called rapidly', () => {
      const captureSpy = jest
        .spyOn(view['searchSuggestions'] as any, 'captureSearchToHistory')
        .mockImplementation(() => {});

      view['searchSuggestions']['searchHistoryDebounceTimer'] = null;
      view['searchSuggestions']['suggestionDropdown'] = null;
      view['searchSuggestions']['optionsDropdown'] = null;

      view['searchSuggestions']['handleSearchHistoryDebounce']('first query');
      view['searchSuggestions']['handleSearchHistoryDebounce']('second query');
      view['searchSuggestions']['handleSearchHistoryDebounce']('final query');

      expect(captureSpy).not.toHaveBeenCalled();

      jest.advanceTimersByTime(3000);

      expect(captureSpy).toHaveBeenCalledTimes(1);
      expect(captureSpy).toHaveBeenCalledWith('final query');

      captureSpy.mockRestore();
    });
  });

  describe('handleDropdownVisibilityChange', () => {
    it('should clear debounce timer when any dropdown visible', () => {
      const clearTimeoutSpy = jest.spyOn(window, 'clearTimeout');
      view['searchSuggestions']['searchHistoryDebounceTimer'] =
        456 as unknown as number;
      view['searchSuggestions']['suggestionDropdown'] = {
        isVisible: jest.fn().mockReturnValue(true),
      } as any;
      view['searchSuggestions']['optionsDropdown'] = {
        isVisible: jest.fn().mockReturnValue(false),
      } as any;

      view['searchSuggestions']['handleDropdownVisibilityChange'](true);

      expect(clearTimeoutSpy).toHaveBeenCalledWith(456);
      expect(
        view['searchSuggestions']['searchHistoryDebounceTimer'],
      ).toBeNull();
      clearTimeoutSpy.mockRestore();
    });

    it('should restart debounce timer when both dropdowns close', () => {
      jest.useFakeTimers();
      const handleDebounceSpy = jest
        .spyOn(view['searchSuggestions'] as any, 'handleSearchHistoryDebounce')
        .mockImplementation(() => {});

      view['searchSuggestions']['searchHistoryDebounceTimer'] = null;
      view['searchSuggestions']['suggestionDropdown'] = {
        isVisible: jest.fn().mockReturnValue(false),
      } as any;
      view['searchSuggestions']['optionsDropdown'] = {
        isVisible: jest.fn().mockReturnValue(false),
      } as any;
      view['getSearchQuery'] = jest.fn().mockReturnValue('active query');

      view['searchSuggestions']['handleDropdownVisibilityChange'](false);

      expect(handleDebounceSpy).toHaveBeenCalledWith('active query');

      handleDebounceSpy.mockRestore();
      jest.useRealTimers();
    });

    it('should not restart debounce when query is empty', () => {
      const handleDebounceSpy = jest
        .spyOn(view['searchSuggestions'] as any, 'handleSearchHistoryDebounce')
        .mockImplementation(() => {});

      view['searchSuggestions']['suggestionDropdown'] = {
        isVisible: jest.fn().mockReturnValue(false),
      } as any;
      view['searchSuggestions']['optionsDropdown'] = {
        isVisible: jest.fn().mockReturnValue(false),
      } as any;
      view['getSearchQuery'] = jest.fn().mockReturnValue('');

      view['searchSuggestions']['handleDropdownVisibilityChange'](false);

      expect(handleDebounceSpy).not.toHaveBeenCalled();
      handleDebounceSpy.mockRestore();
    });
  });

  describe('captureSearchToHistory', () => {
    it('should delegate to optionsDropdown.addToHistory', () => {
      const addToHistory = jest.fn();
      view['searchSuggestions']['optionsDropdown'] = { addToHistory } as any;

      view['searchSuggestions']['captureSearchToHistory']('search term');

      expect(addToHistory).toHaveBeenCalledWith('search term', false);
    });

    it('should not throw when optionsDropdown is null', () => {
      view['searchSuggestions']['optionsDropdown'] = null;
      expect(() =>
        view['searchSuggestions']['captureSearchToHistory']('search term'),
      ).not.toThrow();
    });
  });

  describe('updateContextMenuConfig', () => {
    it('should update context menu with new settings', () => {
      const updateConfig = jest.fn();
      view['taskContextMenu'] = { updateConfig } as any;
      view['plugin'] = {
        settings: {
          weekStartsOn: 'Monday',
          migrateToTodayState: 'MIGRATED',
        },
      } as any;

      view.updateContextMenuConfig();

      expect(updateConfig).toHaveBeenCalledWith({
        weekStartsOn: 'Monday',
        migrateToTodayState: 'MIGRATED',
      });
    });

    it('keeps the coordinator when settings rebuild the config', () => {
      const updateConfig = jest.fn();
      const coordinator = { updateTaskDependency: jest.fn() };
      view['taskContextMenu'] = { updateConfig } as any;
      view['plugin'] = {
        settings: {
          weekStartsOn: 'Monday',
          migrateToTodayState: 'MIGRATED',
          enforceBlockedTasks: true,
        },
        taskEditor: {},
        taskDependencyManager: {},
        taskUpdateCoordinator: coordinator,
      } as any;

      view.updateContextMenuConfig();

      expect(updateConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          taskUpdateCoordinator: coordinator,
          taskWriter: {},
          dependencyManager: {},
        }),
      );
    });

    it('should not throw when taskContextMenu is null', () => {
      view['taskContextMenu'] = null;
      expect(() => view.updateContextMenuConfig()).not.toThrow();
    });
  });

  describe('task issues surface', () => {
    function issue(overrides: Partial<DependencyIssue> = {}): DependencyIssue {
      return {
        code: 'missing-reference',
        fingerprint: 'issue',
        message: 'Dependency missing.',
        sourceKey: 'test1.md:0',
        ...overrides,
      };
    }

    function managerWith(
      issues: DependencyIssue[],
      options: { validationReady?: boolean; ready?: boolean } = {},
    ): Record<string, unknown> {
      return {
        getIssues: jest.fn(() => issues),
        isValidationReady: jest.fn(() => options.validationReady ?? true),
        getSnapshot: jest.fn(() => ({ ready: options.ready ?? true })),
      };
    }

    function mountSurface(manager: Record<string, unknown>): void {
      pluginMock.taskDependencyManager = manager;
      if (!view.contentEl.isConnected) {
        activeDocument.body.appendChild(view.contentEl);
      }
      view.contentEl.empty();
      view['buildToolbar'](view.contentEl);
      view['refreshIssuesSurface'](view.contentEl);
    }

    afterEach(() => {
      view.contentEl.remove();
    });

    function getIndicator(): HTMLElement {
      return view.contentEl.querySelector<HTMLElement>(
        '.todoseq-issues-indicator',
      )!;
    }

    function getPanel(): HTMLElement {
      return view.contentEl.querySelector<HTMLElement>(
        '.todoseq-issues-panel',
      )!;
    }

    it('shows a quiet count and opens a source-linked panel', () => {
      const property = issue({
        kind: 'property',
        fingerprint: 'property',
        message: 'ID is declared twice.',
      });
      const dependency = issue({
        fingerprint: 'dependency',
        message: 'Dependency missing.',
        sourceKey: 'test1.md:0',
      });
      mountSurface(managerWith([property, dependency]));

      const indicator = getIndicator();
      expect(indicator.hasClass('todoseq-hidden')).toBe(false);
      expect(indicator.textContent).toContain('Issues');
      expect(
        indicator.querySelector('.todoseq-issues-count')?.textContent,
      ).toBe('2');
      expect(indicator.getAttribute('aria-label')).toBe('Show 2 issues');

      indicator.click();

      const panel = getPanel();
      expect(panel.hasClass('todoseq-hidden')).toBe(false);
      expect(panel.querySelector('.todoseq-issues-title')?.textContent).toBe(
        'Task issues',
      );
      expect(panel.querySelector('.todoseq-issues-close')).not.toBeNull();

      const rows = Array.from(
        panel.querySelectorAll<HTMLElement>('.todoseq-issue-row'),
      );
      expect(rows).toHaveLength(2);
      // Rows lead with the task they are about (plan 138).
      expect(rows[0].querySelector('.todoseq-issue-task')?.textContent).toBe(
        'Task 1',
      );
      expect(rows[0].textContent).toContain('Property problem');
      expect(rows[0].textContent).toContain('ID is declared twice.');
      expect(rows[1].textContent).toContain('Dependency problem');
      // The aria-label leads with the task text; the location is the note
      // name only — the full path:line moved to the tooltip.
      const rowLabel = rows[0].getAttribute('aria-label') ?? '';
      expect(rowLabel.startsWith('Task 1')).toBe(true);
      expect(rowLabel).toContain('ID is declared twice.');
      expect(rowLabel).toContain('Open test1');
      expect(rowLabel).not.toContain('test1.md');

      const close = panel.querySelector<HTMLElement>('.todoseq-issues-close')!;
      close.click();
      expect(panel.hasClass('todoseq-hidden')).toBe(true);
      expect(document.activeElement).toBe(indicator);
      expect(Notice).not.toHaveBeenCalled();
    });

    it('shows the note name in the row and the full path:line in the tooltip (plan 138)', () => {
      const dependency = issue({
        fingerprint: 'dependency-plan-138',
        message: 'Dependency missing.',
        sourceKey: 'test2.md:1',
      });
      mountSurface(managerWith([dependency]));
      getIndicator().click();

      const row = getPanel().querySelector<HTMLElement>('.todoseq-issue-row')!;
      // Order: task text, then kind + note, then the message.
      const order = Array.from(row.children).map((child) =>
        child.className.toLowerCase(),
      );
      expect(order[0]).toContain('todoseq-issue-task');
      expect(order[1]).toContain('todoseq-issue-meta');
      expect(order[2]).toContain('todoseq-issue-message');

      const source = row.querySelector<HTMLElement>('.todoseq-issue-source')!;
      expect(source.textContent).toBe('test2');
      expect(source.getAttribute('title')).toBe('test2.md:2');
    });

    it('shows an explanatory empty state and keeps the indicator hidden', async () => {
      mountSurface(managerWith([]));
      expect(getIndicator().hasClass('todoseq-hidden')).toBe(true);

      await view.showTaskIssues();

      expect(getPanel().textContent).toContain('No task issues.');
      expect(getPanel().textContent).toContain('Invalid properties');
      expect(Notice).not.toHaveBeenCalled();
    });

    it('shows the checking state while validation is not ready', async () => {
      mountSurface(managerWith([], { validationReady: false }));

      await view.showTaskIssues();

      expect(getPanel().textContent).toContain('Checking task diagnostics…');
    });

    it('restores focus when an open panel is refreshed', async () => {
      mountSurface(managerWith([issue()]));
      getIndicator().click();
      const close = getPanel().querySelector<HTMLElement>(
        '.todoseq-issues-close',
      )!;
      close.focus();

      view['refreshIssuesSurface'](view.contentEl);

      expect(document.activeElement).toBe(getPanel());
    });
  });

  describe('toolbar interaction (plan 161)', () => {
    beforeEach(() => {
      pluginMock.taskDependencyManager = {
        getIssues: jest.fn(() => []),
        isValidationReady: jest.fn(() => true),
        getSnapshot: jest.fn(() => ({ ready: true })),
      };
      if (!view.contentEl.isConnected) {
        activeDocument.body.appendChild(view.contentEl);
      }
      view.contentEl.empty();
      view['buildToolbar'](view.contentEl);
      jest
        .spyOn(
          view as unknown as { refreshVisibleList: jest.Mock },
          'refreshVisibleList',
        )
        .mockResolvedValue(undefined);
    });

    afterEach(() => {
      view.contentEl.remove();
    });

    it('persists the sort method when the sort dropdown changes', () => {
      const select = view.contentEl.querySelector<HTMLSelectElement>(
        '.search-results-info select[aria-label="Sort tasks by"]',
      );
      expect(select).not.toBeNull();

      select!.value = 'sortByPriority';
      select!.dispatchEvent(new Event('change', { bubbles: true }));

      expect(view.contentEl.getAttribute('data-sort-method')).toBe(
        'sortByPriority',
      );
    });

    it('persists the view mode when the completed-tasks dropdown changes', () => {
      const dropdown = view.contentEl.querySelector<HTMLSelectElement>(
        '#completed-tasks-dropdown',
      );
      expect(dropdown).not.toBeNull();

      dropdown!.value = 'hideCompleted';
      dropdown!.dispatchEvent(new Event('change', { bubbles: true }));

      expect(view.contentEl.getAttribute('data-view-mode')).toBe(
        'hideCompleted',
      );
    });

    describe('mobile search key', () => {
      let originalIsMobile: boolean;

      const searchInput = (): HTMLInputElement =>
        view.contentEl.querySelector<HTMLInputElement>(
          'input[aria-label="Search tasks"]',
        )!;

      beforeEach(() => {
        originalIsMobile = Platform.isMobile;
        (Platform as { isMobile: boolean }).isMobile = true;
        jest
          .spyOn(view['searchSuggestions'], 'captureSearchToHistory')
          .mockImplementation(() => {});
      });

      afterEach(() => {
        (Platform as { isMobile: boolean }).isMobile = originalIsMobile;
      });

      it('dismisses the keyboard on Enter to confirm the search', () => {
        const input = searchInput();
        input.focus();

        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        );

        expect(activeDocument.activeElement).not.toBe(input);
      });

      it('keeps focus when Enter is selecting from a dropdown', () => {
        view['searchSuggestions']['suggestionDropdown'] = {
          isVisible: () => true,
        } as any;
        const input = searchInput();
        input.focus();

        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        );

        expect(activeDocument.activeElement).toBe(input);
        view['searchSuggestions']['suggestionDropdown'] = null;
      });

      it('dismisses the keyboard on the Android search event', () => {
        const input = searchInput();
        input.value = 'groceries';
        input.focus();

        input.dispatchEvent(new Event('search'));

        expect(activeDocument.activeElement).not.toBe(input);
      });
    });
  });

  describe('onClose', () => {
    it('should clean up all listeners and timers', async () => {
      const removeEventListenerSpy = jest.spyOn(window, 'removeEventListener');

      const handler = jest.fn();
      const unsubscribeMock = jest.fn();
      view['_searchKeyHandler'] = handler;
      view['searchSuggestions']['searchHistoryDebounceTimer'] =
        100 as unknown as number;
      view['toolbar']['searchRefreshDebounceTimer'] = 200 as unknown as number;
      view['taskRefreshTimeout'] = 300 as unknown as number;
      view['unsubscribeFromStateManager'] = unsubscribeMock;
      view['resizeObserver'] = { disconnect: jest.fn() } as any;
      view['renderer']['sentinelObserver'] = { disconnect: jest.fn() } as any;
      view['scrollEventListener'] = jest.fn();
      view['renderer']['lazyLoadScrollHandler'] = jest.fn();
      view['taskListContainer'] = activeDocument.createElement('div');
      view['renderer']['taskElementCache'] = { clear: jest.fn() } as any;
      view['renderer']['renderQueue'] = { clear: jest.fn() } as any;
      view['searchSuggestions']['optionsDropdown'] = {
        cleanup: jest.fn(),
      } as any;
      view['searchSuggestions']['suggestionDropdown'] = {
        cleanup: jest.fn(),
      } as any;
      view['taskContextMenu'] = { cleanup: jest.fn() } as any;
      view['taskDragDropHandler'] = { destroy: jest.fn() } as any;

      await view.onClose();

      expect(removeEventListenerSpy).toHaveBeenCalledWith('keydown', handler);
      expect(view['_searchKeyHandler']).toBeUndefined();
      expect(unsubscribeMock).toHaveBeenCalled();
      expect(view['searchSuggestions']['optionsDropdown']).toBeNull();
      expect(view['searchSuggestions']['suggestionDropdown']).toBeNull();
      expect(view['taskDragDropHandler']).toBeNull();

      removeEventListenerSpy.mockRestore();
    });

    it('should handle null cleanup gracefully', async () => {
      view['_searchKeyHandler'] = undefined;
      view['searchSuggestions']['searchHistoryDebounceTimer'] = null;
      view['toolbar']['searchRefreshDebounceTimer'] = null;
      view['taskRefreshTimeout'] = null;
      view['unsubscribeFromStateManager'] = null;
      view['resizeObserver'] = null;
      view['renderer']['sentinelObserver'] = null;
      view['scrollEventListener'] = null;
      view['renderer']['lazyLoadScrollHandler'] = null;
      view['taskListContainer'] = null;
      view['searchSuggestions']['optionsDropdown'] = null;
      view['searchSuggestions']['suggestionDropdown'] = null;
      view['taskContextMenu'] = null;
      view['taskDragDropHandler'] = null;
      view['renderer']['taskElementCache'] = { clear: jest.fn() } as any;
      view['renderer']['renderQueue'] = { clear: jest.fn() } as any;

      await expect(view.onClose()).resolves.not.toThrow();
    });
  });

  describe('updateTasks', () => {
    it('should update suggestion and options dropdown task references', () => {
      const updateTasks1 = jest.fn();
      const updateTasks2 = jest.fn();
      view['searchSuggestions']['optionsDropdown'] = {
        updateTasks: updateTasks1,
      } as any;
      view['searchSuggestions']['suggestionDropdown'] = {
        updateTasks: updateTasks2,
      } as any;

      const newTasks = [createBaseTask({ text: 'Updated task' })];
      view.updateTasks(newTasks);

      expect(view.tasks).toBe(newTasks);
      expect(updateTasks1).toHaveBeenCalledWith(newTasks);
      expect(updateTasks2).toHaveBeenCalledWith(newTasks);
    });

    it('should handle null dropdowns gracefully', () => {
      view['searchSuggestions']['optionsDropdown'] = null;
      view['searchSuggestions']['suggestionDropdown'] = null;

      const newTasks = [createBaseTask({ text: 'Updated task' })];
      expect(() => view.updateTasks(newTasks)).not.toThrow();
      expect(view.tasks).toBe(newTasks);
    });
  });

  describe('openTaskLocationForRenderer', () => {
    it('should delegate to openTaskLocation', () => {
      const openTaskLocationSpy = jest
        .spyOn(view as any, 'openTaskLocation')
        .mockResolvedValue(undefined);

      const task = createBaseTask({ text: 'Test task' });
      view['openTaskLocationForRenderer'](task);

      expect(openTaskLocationSpy).toHaveBeenCalled();
      const callArgs = openTaskLocationSpy.mock.calls[0];
      expect(callArgs[1]).toBe(task);
      expect(callArgs[0]).toBeInstanceOf(MouseEvent);

      openTaskLocationSpy.mockRestore();
    });
  });

  // ---------------------------------------------------------------------
  // Regression: handlers must read taskUpdateCoordinator from the field
  // captured in the constructor, NOT from window.todoSeqPlugin. This is
  // the contract enforced by the constructor-injection refactor.
  // ---------------------------------------------------------------------
  describe('taskUpdateCoordinator injection (no window globals)', () => {
    let originalWindowPlugin: unknown;

    // Build the fake "tasks" that the state manager will resolve to, so we
    // can assert the call args without leaking through private members.
    const innerTasks = [
      createBaseTask({
        path: 'inner-1.md',
        line: 0,
        text: 'Inner 1',
        state: 'TODO',
      }),
      createBaseTask({
        path: 'inner-2.md',
        line: 1,
        text: 'Inner 2',
        state: 'DOING',
      }),
    ];

    beforeEach(() => {
      // Force the state manager to return innerTasks[0] for any lookup
      taskStateManagerMock.findTaskByPathAndLine = jest
        .fn()
        .mockReturnValue(innerTasks[0]);

      // updateSettings() reads plugin.vaultScanner.getKeywordManager() —
      // add a stub so the test that exercises updateSettings does not throw.
      // Other tests in this describe don't call updateSettings, but having
      // the stub doesn't affect them.
      (pluginMock as Record<string, unknown>).vaultScanner = {
        getKeywordManager: jest.fn().mockReturnValue({
          getSettings: jest.fn().mockReturnValue({}),
          getAllKeywords: jest.fn().mockReturnValue([]),
          getCheckboxState: jest.fn().mockReturnValue(' '),
          isActive: jest.fn().mockReturnValue(false),
          isCompleted: jest.fn().mockReturnValue(false),
          isArchived: jest.fn().mockReturnValue(false),
          getActiveSet: jest.fn().mockReturnValue(new Set()),
          getWaitingSet: jest.fn().mockReturnValue(new Set()),
        }),
      };

      // Plant a poisoned window.todoSeqPlugin. Any code path that still
      // reads the global would invoke the mock fns below, which we then
      // assert were never called.
      originalWindowPlugin = (window as unknown as Record<string, unknown>)
        .todoSeqPlugin;
      (window as unknown as Record<string, unknown>).todoSeqPlugin = {
        taskUpdateCoordinator: {
          updateTaskPriority: jest.fn().mockResolvedValue(undefined),
          updateTaskScheduledDate: jest.fn().mockResolvedValue(undefined),
          updateTaskDeadlineDate: jest.fn().mockResolvedValue(undefined),
          updateTaskState: jest.fn().mockResolvedValue(undefined),
          updateTask: jest.fn().mockResolvedValue(undefined),
        },
      };
    });

    afterEach(() => {
      delete (pluginMock as Record<string, unknown>).vaultScanner;
      if (originalWindowPlugin === undefined) {
        delete (window as unknown as Record<string, unknown>).todoSeqPlugin;
      } else {
        (window as unknown as Record<string, unknown>).todoSeqPlugin =
          originalWindowPlugin;
      }
    });

    it('captures plugin.taskUpdateCoordinator into a field in the constructor', () => {
      expect(view['taskUpdateCoordinator']).toBe(
        pluginMock.taskUpdateCoordinator,
      );
    });

    it('re-syncs the field from the plugin inside updateSettings', () => {
      const replacement = {
        updateTaskPriority: jest.fn().mockResolvedValue(undefined),
        updateTaskScheduledDate: jest.fn().mockResolvedValue(undefined),
        updateTaskDeadlineDate: jest.fn().mockResolvedValue(undefined),
        updateTaskState: jest.fn().mockResolvedValue(undefined),
      };
      pluginMock.taskUpdateCoordinator = replacement;
      view.updateSettings();

      expect(view['taskUpdateCoordinator']).toBe(replacement);
    });

    describe('handleContextMenuPriorityChange', () => {
      it('delegates to the captured field (not the window global)', async () => {
        const task = createBaseTask({ path: 'inner-1.md', line: 0 });
        await view['handleContextMenuPriorityChange'](task, 'high');

        expect(
          pluginMock.taskUpdateCoordinator.updateTaskPriority,
        ).toHaveBeenCalledTimes(1);
        const args = (
          pluginMock.taskUpdateCoordinator.updateTaskPriority as jest.Mock
        ).mock.calls[0];
        expect(args[0]).toBe(innerTasks[0]); // resolved by TaskStateManager
        expect(args[1]).toBe('high');

        const windowCoord = (
          window as unknown as {
            todoSeqPlugin: {
              taskUpdateCoordinator: { updateTaskPriority: jest.Mock };
            };
          }
        ).todoSeqPlugin.taskUpdateCoordinator;
        expect(windowCoord.updateTaskPriority).not.toHaveBeenCalled();
      });

      it('logs and returns when the coordinator field is null', async () => {
        const errSpy = jest
          .spyOn(console, 'error')
          .mockImplementation(() => undefined);
        view['taskUpdateCoordinator'] = null;

        const task = createBaseTask({ path: 'inner-1.md', line: 0 });
        await view['handleContextMenuPriorityChange'](task, 'high');

        expect(errSpy).toHaveBeenCalled();
        const allMessages = errSpy.mock.calls
          .map((c) => c.join(' '))
          .join('\n');
        expect(allMessages).toMatch(/TaskUpdateCoordinator/);
        expect(
          pluginMock.taskUpdateCoordinator.updateTaskPriority,
        ).not.toHaveBeenCalled();
        errSpy.mockRestore();
      });

      it('logs and returns when the task cannot be resolved in the state manager', async () => {
        const errSpy = jest
          .spyOn(console, 'error')
          .mockImplementation(() => undefined);
        taskStateManagerMock.findTaskByPathAndLine = jest
          .fn()
          .mockReturnValue(null);

        const task = createBaseTask({ path: 'missing.md', line: 5 });
        await view['handleContextMenuPriorityChange'](task, 'low');

        expect(errSpy).toHaveBeenCalled();
        const allMessages = errSpy.mock.calls
          .map((c) => c.join(' '))
          .join('\n');
        expect(allMessages).toMatch(/Task not found/);
        expect(
          pluginMock.taskUpdateCoordinator.updateTaskPriority,
        ).not.toHaveBeenCalled();
        errSpy.mockRestore();
      });

      it('logs failures from the coordinator without leaking window access', async () => {
        const errSpy = jest
          .spyOn(console, 'error')
          .mockImplementation(() => undefined);
        (
          pluginMock.taskUpdateCoordinator.updateTaskPriority as jest.Mock
        ).mockRejectedValueOnce(new Error('boom'));

        const task = createBaseTask({ path: 'inner-1.md', line: 0 });
        await view['handleContextMenuPriorityChange'](task, 'med');

        expect(errSpy).toHaveBeenCalled();
        const allMessages = errSpy.mock.calls
          .map((c) => c.join(' '))
          .join('\n');
        expect(allMessages).toMatch(/Failed to update task priority/);
        errSpy.mockRestore();
      });
    });

    describe('handleContextMenuScheduledDateChange', () => {
      it('delegates to the captured field (not the window global)', async () => {
        const task = createBaseTask({ path: 'inner-1.md', line: 0 });
        const date = new Date(2026, 0, 1);

        await view['handleContextMenuScheduledDateChange'](
          task,
          date,
          null,
          null,
        );

        expect(
          pluginMock.taskUpdateCoordinator.updateTaskScheduledDate,
        ).toHaveBeenCalledTimes(1);
        expect(
          pluginMock.taskUpdateCoordinator.updateTaskScheduledDate,
        ).toHaveBeenCalledWith(innerTasks[0], date, null, null);

        const windowCoord = (
          window as unknown as {
            todoSeqPlugin: {
              taskUpdateCoordinator: { updateTaskScheduledDate: jest.Mock };
            };
          }
        ).todoSeqPlugin.taskUpdateCoordinator;
        expect(windowCoord.updateTaskScheduledDate).not.toHaveBeenCalled();
      });
    });

    describe('handleContextMenuDeadlineDateChange', () => {
      it('delegates to the captured field (not the window global)', async () => {
        const task = createBaseTask({ path: 'inner-1.md', line: 0 });
        const date = new Date(2026, 0, 15);

        await view['handleContextMenuDeadlineDateChange'](
          task,
          date,
          null,
          null,
        );

        expect(
          pluginMock.taskUpdateCoordinator.updateTaskDeadlineDate,
        ).toHaveBeenCalledTimes(1);
        expect(
          pluginMock.taskUpdateCoordinator.updateTaskDeadlineDate,
        ).toHaveBeenCalledWith(innerTasks[0], date, null, null);

        const windowCoord = (
          window as unknown as {
            todoSeqPlugin: {
              taskUpdateCoordinator: { updateTaskDeadlineDate: jest.Mock };
            };
          }
        ).todoSeqPlugin.taskUpdateCoordinator;
        expect(windowCoord.updateTaskDeadlineDate).not.toHaveBeenCalled();
      });
    });

    describe('updateTaskState', () => {
      it('delegates to the captured field (not the window global)', async () => {
        const task = createBaseTask({ path: 'inner-1.md', line: 0 });
        await view['updateTaskState'](task, 'DOING');

        expect(
          pluginMock.taskUpdateCoordinator.updateTaskState,
        ).toHaveBeenCalledTimes(1);
        expect(
          pluginMock.taskUpdateCoordinator.updateTaskState,
        ).toHaveBeenCalledWith(task, 'DOING', 'task-list');

        const windowCoord = (
          window as unknown as {
            todoSeqPlugin: {
              taskUpdateCoordinator: { updateTaskState: jest.Mock };
            };
          }
        ).todoSeqPlugin.taskUpdateCoordinator;
        expect(windowCoord.updateTaskState).not.toHaveBeenCalled();
      });

      it('logs and returns when the coordinator field is null', async () => {
        const errSpy = jest
          .spyOn(console, 'error')
          .mockImplementation(() => undefined);
        view['taskUpdateCoordinator'] = null;

        const task = createBaseTask({ path: 'inner-1.md', line: 0 });
        await view['updateTaskState'](task, 'DOING');

        expect(errSpy).toHaveBeenCalled();
        const allMessages = errSpy.mock.calls
          .map((c) => c.join(' '))
          .join('\n');
        expect(allMessages).toMatch(/TaskUpdateCoordinator/);
        expect(
          pluginMock.taskUpdateCoordinator.updateTaskState,
        ).not.toHaveBeenCalled();
        errSpy.mockRestore();
      });
    });
  });

  describe('saved search delete', () => {
    it('confirmed delete removes the search', () => {
      const search = createSavedSearch('Agenda', 'state:active');
      pluginMock.settings.savedSearches = [search];

      (view as any).deleteSavedSearch(search);

      const { ConfirmationModal } = jest.requireMock('obsidian') as {
        ConfirmationModal: jest.Mock;
      };
      expect(ConfirmationModal).toHaveBeenCalled();
      const modal = ConfirmationModal.mock.results.at(-1)!.value;
      expect(modal.setTitle).toHaveBeenCalledWith('Delete saved search');
      expect(modal.setContent).toHaveBeenCalledWith(
        'Are you sure you want to delete the saved search "Agenda"?',
      );
      expect(modal.open).toHaveBeenCalled();

      modal._lastButton._clickHandler(new MouseEvent('click'));

      expect(
        pluginMock.settings.savedSearches.find((s) => s.id === search.id),
      ).toBeUndefined();
      expect(pluginMock.saveSettings).toHaveBeenCalled();
      const { Notice } = jest.requireMock('obsidian') as {
        Notice: jest.Mock;
      };
      expect(Notice).toHaveBeenCalledWith('Saved search "Agenda" deleted');
    });

    it('cancel (no confirm) does nothing', () => {
      const search = createSavedSearch('Agenda', 'state:active');
      pluginMock.settings.savedSearches = [search];

      (view as any).deleteSavedSearch(search);

      const { ConfirmationModal } = jest.requireMock('obsidian') as {
        ConfirmationModal: jest.Mock;
      };
      expect(ConfirmationModal).toHaveBeenCalled();

      expect(
        pluginMock.settings.savedSearches.find((s) => s.id === search.id),
      ).toBeDefined();
      expect(pluginMock.saveSettings).not.toHaveBeenCalled();
    });

    it('edit-dialog confirmed delete closes dialog and removes search', () => {
      const search = createSavedSearch('Agenda', 'state:active');
      pluginMock.settings.savedSearches = [search];

      (view as any).openEditSavedSearchDialog(search);

      const deleteBtn = document.querySelector(
        '.todoseq-saved-search-btn-delete',
      );
      expect(deleteBtn).not.toBeNull();
      deleteBtn!.click();

      const { ConfirmationModal } = jest.requireMock('obsidian') as {
        ConfirmationModal: jest.Mock;
      };
      expect(ConfirmationModal).toHaveBeenCalled();

      const modal = ConfirmationModal.mock.results.at(-1)!.value;
      modal._lastButton._clickHandler(new MouseEvent('click'));

      expect(document.querySelector('.todoseq-saved-search-modal')).toBeNull();
      expect(
        pluginMock.settings.savedSearches.find((s) => s.id === search.id),
      ).toBeUndefined();
      expect(pluginMock.saveSettings).toHaveBeenCalled();
    });

    it('edit-dialog cancel keeps both the dialog and the search', () => {
      const search = createSavedSearch('Agenda', 'state:active');
      pluginMock.settings.savedSearches = [search];

      (view as any).openEditSavedSearchDialog(search);

      const deleteBtn = document.querySelector(
        '.todoseq-saved-search-btn-delete',
      );
      expect(deleteBtn).not.toBeNull();
      deleteBtn!.click();

      const { ConfirmationModal } = jest.requireMock('obsidian') as {
        ConfirmationModal: jest.Mock;
      };
      expect(ConfirmationModal).toHaveBeenCalled();

      expect(
        document.querySelector('.todoseq-saved-search-modal'),
      ).not.toBeNull();
      expect(
        pluginMock.settings.savedSearches.find((s) => s.id === search.id),
      ).toBeDefined();
      expect(pluginMock.saveSettings).not.toHaveBeenCalled();
    });
  });

  describe('main-tab state refresh', () => {
    /** Root fake whose containerEl carries `mod-root` only for main-area roots. */
    const mainRoot = {
      containerEl: {
        classList: {
          contains: (cls: string) => cls === 'mod-root',
        },
      },
    };
    const sidebarRoot = {
      containerEl: {
        classList: { contains: () => false },
      },
    };

    function withWorkspace(root: unknown): { on: jest.Mock } {
      const on = jest.fn();
      (view as unknown as { app: unknown }).app = {
        workspace: { on },
        vault: {},
      };
      (view as unknown as { leaf: unknown }).leaf = { getRoot: () => root };
      return { on };
    }

    it('adds main-tab treatment when a sidebar leaf is moved into the main area', () => {
      withWorkspace(mainRoot);
      view['mainTab']['isInMainTab'] = false;
      view['contentEl']?.removeClass('todoseq-is-main-tab');

      view['refreshMainTabState']();

      expect(view['mainTab']['isInMainTab']).toBe(true);
      expect(view['contentEl']?.hasClass('todoseq-is-main-tab')).toBe(true);
    });

    it('drops main-tab treatment when the leaf is moved back to a sidebar', () => {
      withWorkspace(sidebarRoot);
      view['mainTab']['isInMainTab'] = true;
      view['contentEl']?.addClass('todoseq-is-main-tab');
      view['mainTab']['backgroundContextMenuHandler'] = () => {};

      view['refreshMainTabState']();

      expect(view['mainTab']['isInMainTab']).toBe(false);
      expect(view['contentEl']?.hasClass('todoseq-is-main-tab')).toBe(false);
      // The context-menu listener stays registered so the view keeps working
      // if the leaf is moved back to the main area again.
      expect(view['mainTab']['backgroundContextMenuHandler']).not.toBeNull();
    });

    it('is a no-op for a view that never left the sidebar', () => {
      const { on } = withWorkspace(sidebarRoot);
      view['mainTab']['isInMainTab'] = false;
      view['contentEl']?.removeClass('todoseq-is-main-tab');

      view['refreshMainTabState']();

      expect(view['mainTab']['isInMainTab']).toBe(false);
      expect(view['contentEl']?.hasClass('todoseq-is-main-tab')).toBe(false);
      expect(on).not.toHaveBeenCalled();
    });

    it('registers layout listeners the first time the view reaches a main tab', () => {
      const { on } = withWorkspace(mainRoot);
      view['mainTab']['isInMainTab'] = false;
      view['mainTab']['layoutChangeObserver'] = null;
      view['mainTab']['activeLeafObserver'] = null;

      view['refreshMainTabState']();

      // One layout-change subscription plus one active-leaf-change
      // subscription carry the ongoing state sync.
      expect(on).toHaveBeenCalledTimes(2);
    });

    it('treats a missing root as sidebar (fail-safe, no main-tab classes)', () => {
      (view as unknown as { app: unknown }).app = {
        workspace: { on: jest.fn() },
        vault: {},
      };
      (view as unknown as { leaf: unknown }).leaf = {
        getRoot: () => {
          throw new Error('no root');
        },
      };
      view['mainTab']['isInMainTab'] = true;
      view['contentEl']?.addClass('todoseq-is-main-tab');

      view['refreshMainTabState']();

      expect(view['mainTab']['isInMainTab']).toBe(false);
      expect(view['contentEl']?.hasClass('todoseq-is-main-tab')).toBe(false);
    });
  });

  describe('background context menu listener registration', () => {
    // The dedup guard ran after the field had already been reassigned to the
    // new handler, so it removed the handler it was about to add and left the
    // previous one attached. Every re-registration therefore stacked another
    // listener, and a right-click on the background opened one context menu per
    // past visit to the tab.
    it('does not stack handlers across repeated registration', () => {
      const contentEl = activeDocument.createElement('div');
      view['contentEl'] = contentEl;
      const remove = jest.spyOn(contentEl, 'removeEventListener');

      view['setupBackgroundContextMenu']();
      const first = view['mainTab']['backgroundContextMenuHandler'];

      view['setupBackgroundContextMenu']();
      const second = view['mainTab']['backgroundContextMenuHandler'];

      expect(second).not.toBe(first);
      // The handler from the first registration must be the one removed.
      expect(remove).toHaveBeenCalledWith('contextmenu', first);
    });

    it('leaves exactly one handler attached after three registrations', () => {
      const contentEl = activeDocument.createElement('div');
      view['contentEl'] = contentEl;
      const registered: EventListener[] = [];
      const realAdd = contentEl.addEventListener.bind(contentEl);
      const realRemove = contentEl.removeEventListener.bind(contentEl);
      jest
        .spyOn(contentEl, 'addEventListener')
        .mockImplementation((type: string, fn: EventListener) => {
          registered.push(fn);
          realAdd(type, fn);
        });
      jest
        .spyOn(contentEl, 'removeEventListener')
        .mockImplementation((type: string, fn: EventListener) => {
          const i = registered.indexOf(fn);
          if (i >= 0) registered.splice(i, 1);
          realRemove(type, fn);
        });

      view['setupBackgroundContextMenu']();
      view['setupBackgroundContextMenu']();
      view['setupBackgroundContextMenu']();

      expect(registered).toEqual([
        view['mainTab']['backgroundContextMenuHandler'],
      ]);
    });
  });
});

describe('task list lazy rows and search completion', () => {
  interface SearchModuleMock {
    filterTasks?: jest.Mock;
    evaluate: jest.Mock;
    getError: jest.Mock;
  }

  interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (reason: unknown) => void;
  }

  const searchMock = Search as unknown as SearchModuleMock;

  function tick(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  function makeTasks(count: number): Task[] {
    return Array.from({ length: count }, (_, index) =>
      createBaseTask({
        path: `note${index}.md`,
        line: 0,
        text: `Task ${index}`,
        rawText: `TODO Task ${index}`,
      }),
    );
  }

  function createViewInstance(tasks: Task[]): TaskListView {
    const taskStateManager = {
      getTasks: () => tasks,
      subscribe: jest.fn().mockReturnValue(jest.fn()),
      findTaskByPathAndLine: jest.fn(),
      getKeywordManager: jest.fn().mockReturnValue({}),
    };
    const plugin = {
      settings: createBaseSettings(),
      saveSettings: jest.fn().mockResolvedValue(undefined),
      app: {
        workspace: { getLeavesOfType: jest.fn().mockReturnValue([]) },
        vault: { getAbstractFileByPath: jest.fn().mockReturnValue(null) },
      },
      taskUpdateCoordinator: {
        updateTaskState: jest.fn().mockResolvedValue(undefined),
      },
      keywordManager: {},
      taskStateManager,
      propertySearchEngine: null,
    };
    const view = new TaskListView(
      {} as never,
      taskStateManager as never,
      'showAll' as TaskListViewMode,
      plugin as never,
      {} as never,
    );
    view.updateTasks(tasks);
    return view;
  }

  function mount(view: TaskListView): {
    listContainer: HTMLElement;
    countEl: HTMLElement;
  } {
    const container = view['contentEl'];
    activeDocument.body.appendChild(container);
    const listContainer = activeDocument.createElement('div');
    listContainer.className = 'todoseq-task-list-container';
    container.appendChild(listContainer);
    view['taskListContainer'] = listContainer;
    const countEl = activeDocument.createElement('div');
    countEl.className = 'search-results-result-count';
    container.appendChild(countEl);
    return { listContainer, countEl };
  }

  function taskRows(listContainer: HTMLElement): HTMLElement[] {
    return Array.from(
      listContainer.querySelectorAll('li.todoseq-task-item'),
    ) as HTMLElement[];
  }

  afterEach(() => {
    delete searchMock.filterTasks;
    jest.clearAllMocks();
  });

  it('patches a cached row beyond the first batch before showing it again', async () => {
    const tasks = makeTasks(60);
    const view = createViewInstance(tasks);
    const { listContainer } = mount(view);

    await view.refreshVisibleList();
    await view['loadMoreTasks']();
    expect(taskRows(listContainer)).toHaveLength(60);

    // The edited task is beyond the first batch: its cached element was
    // detached by this refresh but is reused when the user scrolls again.
    const edited = tasks.map((task, index) =>
      index === 55
        ? createBaseTask({
            path: task.path,
            line: 0,
            text: 'Edited task 55',
            rawText: 'TODO Edited task 55',
          })
        : task,
    );
    view.updateTasks(edited);
    await view.refreshVisibleList();
    await view['loadMoreTasks']();

    const row = listContainer.querySelector('li[data-path="note55.md"]');
    expect(row?.textContent).toBe('Edited task 55');
    expect(row?.getAttribute('data-raw-text')).toBe('TODO Edited task 55');
  });

  it('resets pagination on a zero-result query so an old scroll load appends nothing', async () => {
    const tasks = makeTasks(60);
    const view = createViewInstance(tasks);
    const { listContainer } = mount(view);
    await view.refreshVisibleList();

    searchMock.filterTasks = jest.fn().mockResolvedValue([]);
    view['setSearchQuery']('nothing-matches');
    await view.refreshVisibleList();
    expect(taskRows(listContainer)).toHaveLength(0);

    // A scroll callback captured before the empty query must not append the
    // previous query's second batch under the empty-state message.
    await view['loadMoreTasks']();

    expect(taskRows(listContainer)).toHaveLength(0);
    expect(
      listContainer.querySelectorAll('ul.todoseq-task-list li'),
    ).toHaveLength(0);
  });

  it('keeps the newest rows, count and error when an older search settles late', async () => {
    const tasks = makeTasks(60);
    const view = createViewInstance(tasks);
    const { listContainer, countEl } = mount(view);
    await view.refreshVisibleList();

    const older = deferred<Task[]>();
    const newer = deferred<Task[]>();
    searchMock.filterTasks = jest
      .fn()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);

    view['setSearchQuery']('older');
    const olderRefresh = view.refreshVisibleList();
    await tick();
    view['setSearchQuery']('newer');
    const newerRefresh = view.refreshVisibleList();
    await tick();

    newer.resolve(tasks.slice(0, 2));
    await newerRefresh;
    older.resolve([]);
    await olderRefresh;

    expect(taskRows(listContainer)).toHaveLength(2);
    expect(taskRows(listContainer)[0].textContent).toBe('Task 0');
    expect(countEl.textContent).toBe('2 of 60 tasks');
    expect(
      view['contentEl'].querySelector('.search-error-container'),
    ).toBeNull();
  });

  it('does not let an older rejected search replace a newer result', async () => {
    const tasks = makeTasks(60);
    const view = createViewInstance(tasks);
    const { listContainer, countEl } = mount(view);
    await view.refreshVisibleList();

    const older = deferred<Task[]>();
    const newer = deferred<Task[]>();
    searchMock.filterTasks = jest
      .fn()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);

    view['setSearchQuery']('older');
    const olderRefresh = view.refreshVisibleList();
    await tick();
    view['setSearchQuery']('newer');
    const newerRefresh = view.refreshVisibleList();
    await tick();

    newer.resolve(tasks.slice(0, 3));
    await newerRefresh;
    older.reject(new Error('bad query'));
    await olderRefresh;

    expect(taskRows(listContainer)).toHaveLength(3);
    expect(countEl.textContent).toBe('3 of 60 tasks');
    expect(
      view['contentEl'].querySelector('.search-error-container'),
    ).toBeNull();
  });

  it('mutates nothing when a search settles after the view closed', async () => {
    const tasks = makeTasks(2);
    const view = createViewInstance(tasks);
    const { listContainer, countEl } = mount(view);
    await view.refreshVisibleList();
    expect(taskRows(listContainer)).toHaveLength(2);

    const pending = deferred<Task[]>();
    searchMock.filterTasks = jest.fn().mockReturnValue(pending.promise);
    view['setSearchQuery']('slow query');
    const refresh = view.refreshVisibleList();
    await tick();

    await view.onClose();
    pending.resolve([]);
    await refresh;

    expect(taskRows(listContainer)).toHaveLength(2);
    expect(countEl.textContent).toBe('2 of 2 tasks');
    expect(view['contentEl'].querySelector('.todoseq-empty-state')).toBeNull();
  });

  it('fallback search ignores trailing block anchors in task text', async () => {
    const anchored = createBaseTask({
      path: 'notes/test.ts',
      line: 0,
      rawText: '// TODO #3dprinting reinstall [[Klipper]] ^todoseq-d7cea537',
      text: '#3dprinting reinstall [[Klipper]] ^todoseq-d7cea537',
    });
    const plain = createBaseTask({
      path: 'notes/other.md',
      line: 0,
      rawText: 'TODO plain task',
      text: 'plain task',
    });
    const view = createViewInstance([anchored, plain]);
    const { listContainer } = mount(view);
    await view.refreshVisibleList();

    searchMock.filterTasks = jest
      .fn()
      .mockRejectedValue(new Error('bad query'));
    view['setSearchQuery']('todoseq');
    await view.refreshVisibleList();

    expect(taskRows(listContainer)).toHaveLength(0);
  });

  it('does not show a closed view a late search failure', async () => {
    const tasks = makeTasks(2);
    const view = createViewInstance(tasks);
    const { countEl } = mount(view);
    await view.refreshVisibleList();

    const pending = deferred<Task[]>();
    searchMock.filterTasks = jest.fn().mockReturnValue(pending.promise);
    view['setSearchQuery']('slow query');
    const refresh = view.refreshVisibleList();
    await tick();

    await view.onClose();
    pending.reject(new Error('bad query'));
    await refresh;

    expect(
      view['contentEl'].querySelector('.search-error-container'),
    ).toBeNull();
    expect(countEl.textContent).toBe('2 of 2 tasks');
  });
});
