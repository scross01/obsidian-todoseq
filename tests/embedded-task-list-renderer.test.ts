/**
 * @jest-environment jsdom
 */

import { EmbeddedTaskListRenderer } from '../src/view/embedded-task-list/task-list-renderer';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';
import { createBaseSettings, createBaseTask } from './helpers/test-helper';
import { TodoseqParameters } from '../src/view/embedded-task-list/code-block-parser';
import { DateRepeatInfo, WarningPeriodInfo } from '../src/types/task';
import { Notice, TFile } from 'obsidian';

describe('EmbeddedTaskListRenderer', () => {
  let renderer: any;

  beforeAll(() => {
    installObsidianDomMocks();
  });

  beforeEach(() => {
    const mockPlugin = {
      settings: createBaseSettings(),
      app: {},
      vaultScanner: {
        shouldShowScanningMessage: jest.fn().mockReturnValue(false),
        hasCompletedInitialScan: jest.fn().mockReturnValue(false),
        getTasks: jest.fn().mockReturnValue([]),
      },
      taskStateManager: {},
      taskUpdateCoordinator: {},
      keywordManager: {
        getSettings: jest
          .fn()
          .mockReturnValue({ useExtendedCheckboxStyles: false }),
        getCheckboxState: jest.fn().mockReturnValue(' '),
        isActive: jest.fn().mockReturnValue(false),
        isCompleted: jest.fn().mockReturnValue(false),
      },
    };
    renderer = new (EmbeddedTaskListRenderer as any)(mockPlugin);
  });

  describe('hasHeaderContent', () => {
    it('returns true when search query is present', () => {
      const params: TodoseqParameters = { searchQuery: 'todo' };
      const result = renderer.hasHeaderContent(params);
      expect(result).toBe(true);
    });

    it('returns true when sort method is non-default', () => {
      const params: TodoseqParameters = { sortMethod: 'priority' };
      const result = renderer.hasHeaderContent(params);
      expect(result).toBe(true);
    });

    it('returns true when completed filter is set', () => {
      const params: TodoseqParameters = { completed: 'hide' };
      const result = renderer.hasHeaderContent(params);
      expect(result).toBe(true);
    });

    it('returns true when future filter is set', () => {
      const params: TodoseqParameters = { future: 'hide' };
      const result = renderer.hasHeaderContent(params);
      expect(result).toBe(true);
    });

    it('returns true when limit is set', () => {
      const params: TodoseqParameters = { limit: 10 };
      const result = renderer.hasHeaderContent(params);
      expect(result).toBe(true);
    });

    it('returns true for default parameters (sortMethod undefined triggers content check)', () => {
      // Note: hasHeaderContent returns true when sortMethod is undefined because
      // undefined !== 'default' evaluates to true in the source code
      const params: TodoseqParameters = {};
      const result = renderer.hasHeaderContent(params);
      expect(result).toBe(true);
    });

    it('returns false when showQuery is false', () => {
      const params: TodoseqParameters = {
        searchQuery: 'todo',
        showQuery: false,
      };
      const result = renderer.hasHeaderContent(params);
      expect(result).toBe(false);
    });

    it('returns false when only sortMethod is default', () => {
      const params: TodoseqParameters = { sortMethod: 'default' };
      const result = renderer.hasHeaderContent(params);
      expect(result).toBe(false);
    });
  });

  describe('renderError', () => {
    it('renders error message in container', () => {
      const container = document.createElement('div');
      renderer.renderError(container, 'Something went wrong');

      expect(
        container.querySelector('.todoseq-embedded-task-list-error'),
      ).toBeTruthy();
      expect(
        container.querySelector('.todoseq-embedded-task-list-error-title')
          ?.textContent,
      ).toBe('Error rendering task list');
      expect(
        container.querySelector('.todoseq-embedded-task-list-error-message')
          ?.textContent,
      ).toBe('Something went wrong');
    });
  });

  describe('renderEmptyState', () => {
    it('shows scanning message when vault is scanning', () => {
      renderer.plugin.vaultScanner.shouldShowScanningMessage = jest
        .fn()
        .mockReturnValue(true);

      const container = document.createElement('div');
      renderer.renderEmptyState(container, false);

      const title = container.querySelector('.todoseq-empty-state-title');
      expect(title?.textContent).toBe('Scanning vault...');
    });

    it('shows loading message when no tasks exist yet', () => {
      renderer.plugin.vaultScanner.shouldShowScanningMessage = jest
        .fn()
        .mockReturnValue(false);
      renderer.plugin.vaultScanner.getTasks = jest.fn().mockReturnValue([]);

      const container = document.createElement('div');
      renderer.renderEmptyState(container, false);

      const title = container.querySelector('.todoseq-empty-state-title');
      expect(title?.textContent).toBe('Loading tasks...');
    });

    it('shows the shared filter copy when the scan is complete and no query is active', () => {
      renderer.plugin.vaultScanner.shouldShowScanningMessage = jest
        .fn()
        .mockReturnValue(false);
      renderer.plugin.vaultScanner.getTasks = jest
        .fn()
        .mockReturnValue([createBaseTask()]);

      const container = document.createElement('div');
      renderer.renderEmptyState(container, false);

      const title = container.querySelector('.todoseq-empty-state-title');
      expect(title?.textContent).toBe('No matching tasks');
      const subtitle = container.querySelector('.todoseq-empty-state-subtitle');
      expect(subtitle?.textContent).toBe('No tasks match the current filter.');
    });

    it('shows the query-narrowed copy when a search is active', () => {
      renderer.plugin.vaultScanner.shouldShowScanningMessage = jest
        .fn()
        .mockReturnValue(false);
      renderer.plugin.vaultScanner.getTasks = jest
        .fn()
        .mockReturnValue([createBaseTask()]);

      const container = document.createElement('div');
      renderer.renderEmptyState(container, true);

      const subtitle = container.querySelector('.todoseq-empty-state-subtitle');
      expect(subtitle?.textContent).toBe(
        'Try clearing the search or changing view filters to see more tasks.',
      );
    });
  });

  describe('renderCollapsedFooter', () => {
    it('shows count from totalTasksCount when provided', () => {
      const container = document.createElement('div');
      renderer.renderCollapsedFooter(container, 5, 10);

      expect(container.textContent).toBe('10 matching tasks');
    });

    it('shows singular form for one task', () => {
      const container = document.createElement('div');
      renderer.renderCollapsedFooter(container, 1, 1);

      expect(container.textContent).toBe('1 matching task');
    });

    it('falls back to taskCount when totalTasksCount is undefined', () => {
      const container = document.createElement('div');
      renderer.renderCollapsedFooter(container, 3, undefined);

      expect(container.textContent).toBe('3 matching tasks');
    });
  });

  describe('renderCollapsibleTitle', () => {
    it('creates title with correct text and role', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { title: 'My Tasks' };
      const titleEl = renderer.renderCollapsibleTitle(
        container,
        params,
        true,
        5,
      );

      expect(titleEl.textContent).toContain('My Tasks');
      expect(titleEl.getAttribute('role')).toBe('button');
      expect(titleEl.getAttribute('aria-expanded')).toBe('false');
    });

    it('adds click handler when toggle callback provided', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { title: 'Tasks' };
      const toggle = jest.fn();

      const titleEl = renderer.renderCollapsibleTitle(
        container,
        params,
        false,
        3,
        toggle,
        'id-1',
      );

      titleEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(toggle).toHaveBeenCalledWith('id-1');
    });

    it('responds to Enter key for accessibility', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { title: 'Tasks' };
      const toggle = jest.fn();

      const titleEl = renderer.renderCollapsibleTitle(
        container,
        params,
        false,
        3,
        toggle,
        'id-1',
      );

      titleEl.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      expect(toggle).toHaveBeenCalledWith('id-1');
    });

    it('places the chevron after the title text (matches dashboard headers)', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { title: 'Tasks' };
      const titleEl = renderer.renderCollapsibleTitle(
        container,
        params,
        true,
        3,
      );

      expect(
        titleEl.lastElementChild?.classList.contains(
          'todoseq-collapse-toggle-icon',
        ),
      ).toBe(true);
    });

    it('does not add handlers when toggle callback missing', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { title: 'Tasks' };

      const titleEl = renderer.renderCollapsibleTitle(
        container,
        params,
        true,
        3,
      );

      // Should not throw when clicked
      expect(() =>
        titleEl.dispatchEvent(new MouseEvent('click', { bubbles: true })),
      ).not.toThrow();
    });
  });

  // show-query: false is a whole-header switch, not a query-chip switch
  // (docs/embedded-task-lists.md). hasHeaderContent implements that reading and
  // the parser refuses the one combination that could contradict it, so these
  // go through renderTaskList rather than calling the private header builder —
  // a private-only test can reach states no parsed input ever can.
  describe('show-query: false', () => {
    it('renders no header at all without a title', () => {
      const container = document.createElement('div');
      renderer.renderTaskList(container, [createBaseTask({ text: 'Task 1' })], {
        searchQuery: 'tag:urgent',
        showQuery: false,
        limit: 5,
      });

      expect(
        container.querySelector('.todoseq-embedded-task-list-header'),
      ).toBeNull();
      expect(
        container.querySelector('.todoseq-embedded-task-list'),
      ).toBeTruthy();
    });

    it('renders the title but no query chip when a title is set', () => {
      const container = document.createElement('div');
      renderer.renderTaskList(container, [createBaseTask({ text: 'Task 1' })], {
        searchQuery: 'tag:urgent',
        showQuery: false,
        title: 'Urgent',
      });

      expect(
        container.querySelector('.todoseq-embedded-task-list-search'),
      ).toBeNull();
      expect(container.textContent).toContain('Urgent');
    });

    it('shows the query chip when show-query is left at its default', () => {
      const container = document.createElement('div');
      renderer.renderTaskList(container, [createBaseTask({ text: 'Task 1' })], {
        searchQuery: 'tag:urgent',
      });

      expect(
        container.querySelector('.todoseq-embedded-task-list-search')
          ?.textContent,
      ).toBe('tag:urgent');
    });
  });

  describe('renderCollapsibleHeaderNoTitle', () => {
    it('renders search query in header', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { searchQuery: 'test' };
      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        true,
        5,
      );

      const searchSpan = header.querySelector(
        '.todoseq-embedded-task-list-search',
      );
      expect(searchSpan?.textContent).toBe('test');
    });

    it('places the chevron before the search chip (matches dashboard headers)', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { searchQuery: 'tag:project' };
      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        true,
        5,
      );

      const children = Array.from(header.children);
      expect(
        children[0]?.classList.contains('todoseq-collapse-toggle-icon'),
      ).toBe(true);
      expect(
        children[1]?.classList.contains('todoseq-embedded-task-list-search'),
      ).toBe(true);
    });

    it('renders the chevron as the only child when no chips are present', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {};
      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        true,
        5,
      );

      const children = Array.from(header.children);
      expect(children).toHaveLength(1);
      expect(
        children[0].classList.contains('todoseq-collapse-toggle-icon'),
      ).toBe(true);
    });

    it('renders sort method in header', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { sortMethod: 'priority' };
      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        true,
        5,
      );

      const sortSpan = header.querySelector('.todoseq-embedded-task-list-sort');
      expect(sortSpan?.textContent).toBe('sort: priority');
    });

    it('renders completed filter in header', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { completed: 'hide' };
      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        true,
        5,
      );

      const completedSpan = header.querySelector(
        '.todoseq-embedded-task-list-completed',
      );
      expect(completedSpan?.textContent).toBe('completed: hide');
    });

    it('adds expanded class to chevron when not collapsed', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {};
      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        false,
        5,
      );

      const chevron = header.querySelector('.todoseq-collapse-toggle-icon');
      expect(chevron?.classList.contains('is-expanded')).toBe(true);
    });

    it('does not add expanded class when collapsed', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {};
      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        true,
        5,
      );

      const chevron = header.querySelector('.todoseq-collapse-toggle-icon');
      expect(chevron?.classList.contains('is-expanded')).toBe(false);
    });

    it('calls toggleCollapse when header clicked with callback', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {};
      const toggle = jest.fn();

      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        true,
        5,
        toggle,
        'id-42',
      );

      header.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(toggle).toHaveBeenCalledWith('id-42');
    });

    it('responds to Enter key for accessibility', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {};
      const toggle = jest.fn();

      const header = renderer.renderCollapsibleHeaderNoTitle(
        container,
        params,
        true,
        5,
        toggle,
        'id-42',
      );

      header.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      expect(toggle).toHaveBeenCalledWith('id-42');
    });
  });

  describe('renderTaskList - collapsible mode', () => {
    it('renders collapsed state with title', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { collapse: true, title: 'My Tasks' };
      const toggle = jest.fn();

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        1,
        true,
        toggle,
        'id-1',
      );

      expect(
        container.querySelector('.todoseq-embedded-task-list-title'),
      ).toBeTruthy();
      expect(
        container.querySelector('.todoseq-result-count-footer'),
      ).toBeTruthy();
      expect(
        container.querySelector('.todoseq-embedded-task-list'),
      ).toBeFalsy();
    });

    it('renders expanded state with title and task list', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { collapse: true, title: 'My Tasks' };
      const toggle = jest.fn();

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        1,
        false,
        toggle,
        'id-1',
      );

      expect(
        container.querySelector('.todoseq-embedded-task-list'),
      ).toBeTruthy();
    });

    it('does not render task list when collapsed without title', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { collapse: true };
      const toggle = jest.fn();

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        1,
        true,
        toggle,
        'id-1',
      );

      expect(
        container.querySelector('.todoseq-result-count-footer'),
      ).toBeTruthy();
      expect(
        container.querySelector('.todoseq-embedded-task-list'),
      ).toBeFalsy();
    });

    it('renders empty state when no tasks in expanded mode', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { collapse: true };
      const toggle = jest.fn();

      renderer.renderTaskList(container, [], params, 0, false, toggle, 'id-1');

      expect(container.querySelector('.todoseq-empty-state')).toBeTruthy();
    });

    it('renders truncated indicator when limit exceeded', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {
        collapse: true,
        limit: 1,
      };
      const toggle = jest.fn();

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        3,
        false,
        toggle,
        'id-1',
      );

      const truncated = container.querySelector(
        '.todoseq-embedded-task-list-truncated',
      );
      expect(truncated?.textContent).toBe('2 more tasks not shown');
    });

    it('uses incremental update when container already exists', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { collapse: true };
      const toggle = jest.fn();

      // First render to create the container
      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        1,
        true,
        toggle,
        'id-1',
      );

      // Second render with same container ID should use updateCollapsibleList
      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 2' })],
        params,
        1,
        false,
        toggle,
        'id-1',
      );

      // Should still have task list since expanded
      expect(
        container.querySelector('.todoseq-embedded-task-list'),
      ).toBeTruthy();
    });

    it('toggles container classes between collapsed and expanded', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { collapse: true, title: 'Tasks' };
      const toggle = jest.fn();

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        1,
        true,
        toggle,
        'id-1',
      );

      const listContainer = container.querySelector(
        '.todoseq-embedded-task-list-container',
      ) as HTMLElement;
      expect(
        listContainer.classList.contains(
          'todoseq-embedded-task-list-collapsed',
        ),
      ).toBe(true);

      const titleEl = container.querySelector(
        '.todoseq-embedded-task-list-title',
      ) as HTMLElement;
      titleEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(toggle).toHaveBeenCalledWith('id-1');

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        1,
        false,
        toggle,
        'id-1',
      );

      expect(
        listContainer.classList.contains(
          'todoseq-embedded-task-list-collapsed',
        ),
      ).toBe(false);
      expect(
        listContainer.classList.contains('todoseq-embedded-task-list-expanded'),
      ).toBe(true);
    });

    it('toggles container classes via header without title', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {
        collapse: true,
        searchQuery: 'test',
      };
      const toggle = jest.fn();

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        1,
        true,
        toggle,
        'id-2',
      );

      const listContainer = container.querySelector(
        '.todoseq-embedded-task-list-container',
      ) as HTMLElement;
      expect(
        listContainer.classList.contains(
          'todoseq-embedded-task-list-collapsed',
        ),
      ).toBe(true);

      const header = container.querySelector(
        '.todoseq-embedded-task-list-header',
      ) as HTMLElement;
      header.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(toggle).toHaveBeenCalledWith('id-2');

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
        1,
        false,
        toggle,
        'id-2',
      );

      expect(
        listContainer.classList.contains('todoseq-embedded-task-list-expanded'),
      ).toBe(true);
      expect(
        listContainer.classList.contains(
          'todoseq-embedded-task-list-collapsed',
        ),
      ).toBe(false);
    });
  });

  describe('renderTaskList - standard mode', () => {
    it('renders title when provided', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = { title: 'Standard List' };

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
      );

      const title = container.querySelector(
        '.todoseq-embedded-task-list-title',
      );
      expect(title?.textContent).toBe('Standard List');
    });

    it('renders bordered title when no header content', () => {
      const container = document.createElement('div');
      // sortMethod must be explicitly 'default' because undefined !== 'default'
      // evaluates to true in hasHeaderContent, which would prevent the border
      const params: TodoseqParameters = {
        title: 'Standard List',
        sortMethod: 'default',
      };

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
      );

      const title = container.querySelector(
        '.todoseq-embedded-task-list-title',
      );
      expect(
        title?.classList.contains('todoseq-embedded-task-list-title-bordered'),
      ).toBe(true);
    });

    it('renders tasks in list', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {};

      renderer.renderTaskList(
        container,
        [createBaseTask({ text: 'Task 1' })],
        params,
      );

      expect(
        container.querySelector('.todoseq-embedded-task-list'),
      ).toBeTruthy();
    });

    it('renders empty state when no tasks', () => {
      const container = document.createElement('div');
      const params: TodoseqParameters = {};

      renderer.renderTaskList(container, [], params);

      expect(container.querySelector('.todoseq-empty-state')).toBeTruthy();
    });
  });

  describe('updateSettings', () => {
    it('updates context menu config', () => {
      const mockUpdateConfig = jest.fn();
      renderer.taskContextMenu = { updateConfig: mockUpdateConfig };
      renderer.plugin.settings.weekStartsOn = 'Monday';
      renderer.plugin.settings.migrateToTodayState = 'MIGRATED';

      renderer.updateSettings();

      expect(mockUpdateConfig).toHaveBeenCalledWith({
        weekStartsOn: 'Monday',
        migrateToTodayState: 'MIGRATED',
        enforceBlockedTasks: true,
        taskUpdateCoordinator: expect.anything(),
        taskWriter: undefined,
        dependencyManager: undefined,
      });
    });

    it('does not throw when taskContextMenu is null', () => {
      renderer.taskContextMenu = null;
      expect(() => renderer.updateSettings()).not.toThrow();
    });
  });

  // ---------------------------------------------------------------------
  // Regression: handlePriorityChange must call plugin.taskUpdateCoordinator
  // directly, NOT through window.todoSeqPlugin. Mirrors the pattern enforced
  // by the constructor-injection refactor in the main task list view.
  // ---------------------------------------------------------------------
  describe('handlePriorityChange (no window globals)', () => {
    let originalWindowPlugin: unknown;
    let coordinatorMock: {
      updateTaskPriority: jest.Mock;
      updateTaskScheduledDate: jest.Mock;
      updateTaskDeadlineDate: jest.Mock;
      updateTaskState: jest.Mock;
    };

    beforeEach(() => {
      coordinatorMock = {
        updateTaskPriority: jest.fn().mockResolvedValue(undefined),
        updateTaskScheduledDate: jest.fn().mockResolvedValue(undefined),
        updateTaskDeadlineDate: jest.fn().mockResolvedValue(undefined),
        updateTaskState: jest.fn().mockResolvedValue(undefined),
      };
      renderer.plugin.taskUpdateCoordinator = coordinatorMock;
      renderer.plugin.taskStateManager = {
        findTaskByPathAndLine: jest
          .fn()
          .mockReturnValue(createBaseTask({ path: 'embedded-1.md', line: 0 })),
      };

      // Plant a poisoned window.todoSeqPlugin. Any code path that still reads
      // the global would call the mocks below; we then assert those were
      // never touched.
      originalWindowPlugin = (window as unknown as Record<string, unknown>)
        .todoSeqPlugin;
      (window as unknown as Record<string, unknown>).todoSeqPlugin = {
        taskUpdateCoordinator: {
          updateTaskPriority: jest
            .fn()
            .mockRejectedValue(
              new Error('REGRESSION: window global was consulted'),
            ),
        },
      };
    });

    afterEach(() => {
      if (originalWindowPlugin === undefined) {
        delete (window as unknown as Record<string, unknown>).todoSeqPlugin;
      } else {
        (window as unknown as Record<string, unknown>).todoSeqPlugin =
          originalWindowPlugin;
      }
    });

    it('delegates to plugin.taskUpdateCoordinator, not the window global', async () => {
      const task = createBaseTask({ path: 'embedded-1.md', line: 0 });
      await renderer['handlePriorityChange'](task, 'high');

      expect(coordinatorMock.updateTaskPriority).toHaveBeenCalledTimes(1);
      const args = coordinatorMock.updateTaskPriority.mock.calls[0];
      expect(args[0]).toEqual(
        expect.objectContaining({ path: 'embedded-1.md', line: 0 }),
      );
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

    it('logs and returns when plugin.taskUpdateCoordinator is null', async () => {
      const errSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      renderer.plugin.taskUpdateCoordinator = null;

      const task = createBaseTask({ path: 'embedded-1.md', line: 0 });
      await renderer['handlePriorityChange'](task, 'low');

      expect(errSpy).toHaveBeenCalled();
      const allMessages = errSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(allMessages).toMatch(/TaskUpdateCoordinator/);
      expect(coordinatorMock.updateTaskPriority).not.toHaveBeenCalled();
      errSpy.mockRestore();
    });

    it('logs and returns when the task cannot be resolved in the state manager', async () => {
      const errSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      (
        renderer.plugin.taskStateManager as { findTaskByPathAndLine: jest.Mock }
      ).findTaskByPathAndLine = jest.fn().mockReturnValue(null);

      const task = createBaseTask({ path: 'missing.md', line: 5 });
      await renderer['handlePriorityChange'](task, 'med');

      expect(errSpy).toHaveBeenCalled();
      const allMessages = errSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(allMessages).toMatch(/Task not found/);
      expect(coordinatorMock.updateTaskPriority).not.toHaveBeenCalled();
      errSpy.mockRestore();
    });

    it('logs failures from the coordinator without consulting the window global', async () => {
      const errSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      coordinatorMock.updateTaskPriority.mockRejectedValueOnce(
        new Error('boom'),
      );

      const task = createBaseTask({ path: 'embedded-1.md', line: 0 });
      await renderer['handlePriorityChange'](task, 'med');

      expect(errSpy).toHaveBeenCalled();
      const allMessages = errSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(allMessages).toMatch(/Failed to update task priority/);
      expect(coordinatorMock.updateTaskPriority).toHaveBeenCalledTimes(1);

      const windowCoord = (
        window as unknown as {
          todoSeqPlugin: {
            taskUpdateCoordinator: { updateTaskPriority: jest.Mock };
          };
        }
      ).todoSeqPlugin.taskUpdateCoordinator;
      expect(windowCoord.updateTaskPriority).not.toHaveBeenCalled();
      errSpy.mockRestore();
    });
  });

  describe('page transfer context menu actions', () => {
    const makeTargetFile = (): TFile => {
      const file = new TFile();
      file.path = 'Projects/Target.md';
      file.basename = 'Target';
      return file;
    };

    it('wires copy, move and migrate to page callbacks', () => {
      const callbacks = (renderer as any).taskContextMenu.callbacks;
      expect(callbacks.onCopyTaskToPage).toEqual(expect.any(Function));
      expect(callbacks.onMoveTaskToPage).toEqual(expect.any(Function));
      expect(callbacks.onMigrateTaskToPage).toEqual(expect.any(Function));
    });

    it.each([
      ['onCopyTaskToPage', 'copy'],
      ['onMoveTaskToPage', 'move'],
      ['onMigrateTaskToPage', 'migrate'],
    ] as const)('%s transfers the task as %s', async (callbackName, action) => {
      const transferTask = jest.fn().mockResolvedValue({ status: 'success' });
      renderer.plugin.taskEditor = { transferTask };
      const task = createBaseTask();
      const file = makeTargetFile();

      const callbacks = (renderer as any).taskContextMenu.callbacks;
      await callbacks[callbackName](task, file);

      expect(transferTask).toHaveBeenCalledWith(task, file, action);
    });

    it('reports the destination note when the task is already there', async () => {
      const transferTask = jest
        .fn()
        .mockResolvedValue({ status: 'already-there' });
      renderer.plugin.taskEditor = { transferTask };
      const notices: Array<{ message: string }> = [];
      (Notice as any).instances = notices;
      try {
        const callbacks = (renderer as any).taskContextMenu.callbacks;
        await callbacks.onMoveTaskToPage(createBaseTask(), makeTargetFile());
        expect(notices.map((notice) => notice.message)).toContain(
          'Task is already in this note',
        );
      } finally {
        (Notice as any).instances = undefined;
      }
    });

    it('reports a failed write when no task writer is available', async () => {
      renderer.plugin.taskEditor = null;
      const notices: Array<{ message: string }> = [];
      (Notice as any).instances = notices;
      try {
        const callbacks = (renderer as any).taskContextMenu.callbacks;
        await callbacks.onCopyTaskToPage(createBaseTask(), makeTargetFile());
        expect(notices.map((notice) => notice.message)).toContain(
          'Failed to write task',
        );
      } finally {
        (Notice as any).instances = undefined;
      }
    });
  });

  describe('warning period propagation from context menu', () => {
    // Regression: TaskContextMenu.showDatePicker() invokes the on{Scheduled,Deadline}DateChange
    // callback with 4 args (task, date, repeat, warningPeriod). The embedded renderer must
    // forward all four through to TaskUpdateCoordinator so warning periods actually get written
    // to disk — both the main task list already does this and embedded should too.

    function installCoordinatorSpies(): {
      updateTaskScheduledDate: jest.Mock;
      updateTaskDeadlineDate: jest.Mock;
    } {
      const updateTaskScheduledDate = jest.fn().mockResolvedValue(undefined);
      const updateTaskDeadlineDate = jest.fn().mockResolvedValue(undefined);
      (renderer as any).plugin.taskUpdateCoordinator = {
        updateTaskScheduledDate,
        updateTaskDeadlineDate,
      };
      return { updateTaskScheduledDate, updateTaskDeadlineDate };
    }

    it('forwards warningPeriod to updateTaskScheduledDate', async () => {
      const { updateTaskScheduledDate } = installCoordinatorSpies();

      const task = createBaseTask();
      const date = new Date(2026, 5, 1);
      const repeat: DateRepeatInfo = {
        type: '+',
        unit: 'd',
        value: 1,
        raw: '+1d',
      };
      const warningPeriod: WarningPeriodInfo = {
        value: 3,
        unit: 'd',
        isFirstOnly: false,
      };

      const tmCb = (renderer as any).taskContextMenu.callbacks;
      await tmCb.onScheduledDateChange(task, date, repeat, warningPeriod);

      expect(updateTaskScheduledDate).toHaveBeenCalledTimes(1);
      expect(updateTaskScheduledDate).toHaveBeenCalledWith(
        task,
        date,
        repeat,
        warningPeriod,
      );
    });

    it('forwards warningPeriod to updateTaskDeadlineDate', async () => {
      const { updateTaskDeadlineDate } = installCoordinatorSpies();

      const task = createBaseTask();
      const date = new Date(2026, 5, 15);
      const repeat: DateRepeatInfo = null;
      const warningPeriod: WarningPeriodInfo = {
        value: 2,
        unit: 'w',
        isFirstOnly: false,
      };

      const tmCb = (renderer as any).taskContextMenu.callbacks;
      await tmCb.onDeadlineDateChange(task, date, repeat, warningPeriod);

      expect(updateTaskDeadlineDate).toHaveBeenCalledTimes(1);
      expect(updateTaskDeadlineDate).toHaveBeenCalledWith(
        task,
        date,
        repeat,
        warningPeriod,
      );
    });

    it('passes through null repeat and warningPeriod for clearing both', async () => {
      const { updateTaskScheduledDate } = installCoordinatorSpies();

      const task = createBaseTask();
      const date = new Date(2026, 5, 1);

      const tmCb = (renderer as any).taskContextMenu.callbacks;
      await tmCb.onScheduledDateChange(task, date, null, null);

      expect(updateTaskScheduledDate).toHaveBeenCalledTimes(1);
      expect(updateTaskScheduledDate).toHaveBeenCalledWith(
        task,
        date,
        null,
        null,
      );
    });

    it('passes through undefined warningPeriod when callback omits it', async () => {
      const { updateTaskDeadlineDate, updateTaskScheduledDate } =
        installCoordinatorSpies();

      const task = createBaseTask();
      const date = new Date(2026, 5, 15);

      // Simulate callback being invoked with only 3 args (legacy/jit paths)
      const tmCb = (renderer as any).taskContextMenu.callbacks;
      await tmCb.onScheduledDateChange(task, date, undefined, undefined);
      await tmCb.onDeadlineDateChange(task, date, undefined, undefined);

      expect(updateTaskScheduledDate).toHaveBeenCalledWith(
        task,
        date,
        undefined,
        undefined,
      );
      expect(updateTaskDeadlineDate).toHaveBeenCalledWith(
        task,
        date,
        undefined,
        undefined,
      );
    });
  });
});
