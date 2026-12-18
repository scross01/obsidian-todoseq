import {
  ItemView,
  WorkspaceLeaf,
  TFile,
  Platform,
  MarkdownView,
  setIcon,
  Notice,
  Menu,
  ConfirmationModal,
  EventRef,
  setTooltip,
} from 'obsidian';
import { TASK_VIEW_ICON } from '../../main';
import { Task, DateRepeatInfo, WarningPeriodInfo } from '../../types/task';
import { TaskTransferResult } from '../../services/task-writer';
import { showReferenceRepairNotice } from '../components/reference-repair-notice';
import { TaskClassification } from '../../utils/task-sort';
import { Search } from '../../search/search';
import {
  SearchOptionsDropdown,
  SavedSearchCallbacks,
} from '../components/search-options-dropdown';
import { SearchSuggestionDropdown } from '../components/search-suggestion-dropdown';
import { SavedSearchDialog } from '../components/saved-search-dialog';
import { SavedSearch } from '../../settings/settings-types';
import {
  createSavedSearch,
  addSavedSearch,
  updateSavedSearch,
  deleteSavedSearch as removeSavedSearch,
  findSavedSearchByQuery,
} from '../../services/saved-search-manager';
import { StateMenuBuilder } from '../components/state-menu-builder';
import { TaskContextMenu } from '../components/task-context-menu';
import TodoTracker from '../../main';
import { KeywordManager } from '../../utils/keyword-manager';
import { ownerDocumentOf } from '../../utils/element-context';
import { splitTrailingBlockAnchor } from '../../utils/block-anchor';
import { getTaskKey } from '../../utils/task-utils';
import { VaultScanner } from '../../services/vault-scanner';
import type { TaskStateTransitionManager } from '../../services/task-state-transition-manager';
import {
  getStateTransitionManager,
  TaskUpdateCoordinator,
  type TaskUpdateOutcome,
} from '../../services/task-update-coordinator';
import { TaskStateManager } from '../../services/task-state-manager';
import { TaskElementCache } from './task-element-cache';
import { ChunkedRenderQueue } from './chunked-render-queue';
import { reconcileRowsInPlace } from './dom-reconcile';
import { TaskItemRenderer } from './task-item-renderer';
import { TaskDragDropHandler } from './task-drag-drop';
import {
  TaskListFilter,
  TaskListViewMode,
  SortMethod,
} from './task-list-filter';
import { buildEmptyStateCopy } from './empty-state-copy';
import { renderEmptyStateView } from '../components/empty-state-view';
import {
  getTodayDailyNote,
  isTaskOnTodayDailyNote,
} from '../../utils/daily-note-utils';
import { readTaskBlockFromVault } from '../../utils/task-sub-bullets';
import type { DependencyIssue } from '../../types/task-dependency';
import {
  getIssueKindLabel,
  getIssueRowLabel,
  getIssueSourceLabel,
  isActionableTaskIssue,
  summarizeTaskIssues,
} from '../components/task-issues';

const INITIAL_LOAD_COUNT = 50;
const LOAD_BATCH_SIZE = 30;

export type { TaskListViewMode, SortMethod } from './task-list-filter';

export class TaskListView extends ItemView {
  static viewType = 'todoseq-view';

  tasks: Task[];
  private defaultViewMode: TaskListViewMode;
  private defaultSortMethod: SortMethod;
  private searchInputEl: HTMLInputElement | null = null;
  private saveSearchBtn: HTMLElement | null = null;
  private _searchKeyHandler: ((e: KeyboardEvent) => void) | undefined;
  private isCaseSensitive = false;
  private searchError: string | null = null;
  private optionsDropdown: SearchOptionsDropdown | null = null;
  private suggestionDropdown: SearchSuggestionDropdown | null = null;
  private taskListContainer: HTMLElement | null = null;
  private issuesIndicatorEl: HTMLElement | null = null;
  private issuesPanelEl: HTMLElement | null = null;
  private issuesPanelOpen = false;
  private readonly issuesPanelId = `todoseq-issues-panel-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  private ariaLiveRegion: HTMLElement | null = null;
  private unsubscribeFromStateManager: (() => void) | null = null;
  private cachedVisibleTasks: Task[] = [];
  private wasPanelVisible = false;
  private resizeObserver: ResizeObserver | null = null;

  // Scroll position tracking for preserving scroll across refreshes
  private savedScrollPosition = 0;
  private scrollEventListener: (() => void) | null = null;

  // Lazy loading scroll handler (separate from scroll position tracking)
  private lazyLoadScrollHandler: (() => void) | null = null;

  // Chunked rendering for performance with large task lists
  private taskElementCache = new TaskElementCache();
  private renderQueue: ChunkedRenderQueue;

  // Menu builder for state management
  private menuBuilder: StateMenuBuilder;

  // Task context menu (right-click on task items)
  private taskContextMenu: TaskContextMenu;

  // Task item renderer for single task DOM elements
  private taskItemRenderer: TaskItemRenderer;

  // Drag-and-drop handler for task items
  private taskDragDropHandler: TaskDragDropHandler | null = null;

  // Search history debounce mechanism
  private searchHistoryDebounceTimer: number | null = null;
  private readonly SEARCH_HISTORY_DEBOUNCE_MS = 3000; // 3 seconds idle timeout
  private searchRefreshDebounceTimer: number | null = null;
  private readonly SEARCH_REFRESH_DEBOUNCE_MS = 250; // 250ms debounce for search refresh

  // Task state refresh debounce timer (class property for cleanup)
  private taskRefreshTimeout: number | null = null;
  private readonly TASK_REFRESH_DEBOUNCE_MS = 150;

  // Settings save debounce timer (class property for cleanup)
  private settingsDebounceTimer: number | null = null;
  private readonly SETTINGS_DEBOUNCE_MS = 150;

  // Task list filter for filtering and sorting
  private taskListFilter: TaskListFilter;

  // Readable line length tracking for main tab rendering
  private isInMainTab = false;
  private layoutChangeObserver: EventRef | null = null;
  private activeLeafObserver: EventRef | null = null;
  private backgroundContextMenuHandler: ((e: MouseEvent) => void) | null = null;
  private historySelectHandler: ((e: Event) => void) | null = null;

  // Add generation counter for refreshVisibleList
  private refreshGeneration = 0;

  /** True from onClose until a later onOpen; blocks all late async commits. */
  private isDisposed = false;

  // Reference to the plugin for checking user-initiated updates
  private plugin: TodoTracker;

  // Keyword and state management
  private keywordManager: KeywordManager;
  private stateManager: TaskStateTransitionManager;
  private taskStateManager: TaskStateManager;
  // Captured from plugin in constructor; refresh in updateSettings()
  private taskUpdateCoordinator: TaskUpdateCoordinator | null;

  // Lazy loading state
  private loadedTaskCount = 0;
  private totalTaskCount = 0;
  private isAllTasksLoaded = false;
  private sentinelElement: HTMLElement | null = null;
  private sentinelObserver: IntersectionObserver | null = null;
  private isLoadingMore = false;

  constructor(
    leaf: WorkspaceLeaf,
    taskStateManager: TaskStateManager,
    defaultViewMode: TaskListViewMode,
    plugin: TodoTracker,
    keywordManager: KeywordManager,
  ) {
    super(leaf);
    this.taskStateManager = taskStateManager;
    this.tasks = taskStateManager.getTasks();
    this.defaultViewMode = defaultViewMode;
    this.defaultSortMethod = plugin.settings.defaultSortMethod;
    this.keywordManager = keywordManager;
    // Capture the coordinator from the plugin (set by PluginLifecycleManager).
    // Mirrors how this.taskStateManager is passed explicitly via the constructor.
    this.taskUpdateCoordinator = plugin.taskUpdateCoordinator;
    this.stateManager = getStateTransitionManager(
      plugin.taskUpdateCoordinator,
      keywordManager,
      plugin.settings?.stateTransitions,
    );
    this.menuBuilder = new StateMenuBuilder(plugin);
    // Create context menu for task items (right-click actions)
    this.taskContextMenu = new TaskContextMenu(
      {
        onGoToTask: (task) => this.openTaskLocationForRenderer(task),
        onCopyTask: (task) => {
          // Look up the fresh task from the current tasks array to get the latest state
          const freshTask = this.tasks.find(
            (t) => t.path === task.path && t.line === task.line,
          );
          if (freshTask) {
            void this.copyTaskToClipboard(freshTask);
          }
        },
        onCopyTaskToToday: async (task) => {
          // Look up the fresh task from the current tasks array to get the latest state
          const freshTask = this.tasks.find(
            (t) => t.path === task.path && t.line === task.line,
          );
          if (freshTask) {
            await this.copyTaskToToday(freshTask);
          }
        },
        onMoveTaskToToday: async (task) => {
          // Look up the fresh task from the current tasks array to get the latest state
          const freshTask = this.tasks.find(
            (t) => t.path === task.path && t.line === task.line,
          );
          if (freshTask) {
            await this.moveTaskToToday(freshTask);
          }
        },
        onMigrateTaskToToday: async (task) => {
          // Look up the fresh task from the current tasks array to get the latest state
          const freshTask = this.tasks.find(
            (t) => t.path === task.path && t.line === task.line,
          );
          if (freshTask) {
            await this.migrateTaskToToday(freshTask);
          }
        },
        ...this.getContextMenuSharedCallbacks(),
      },
      {
        weekStartsOn: plugin.settings.weekStartsOn,
        migrateToTodayState: plugin.settings.migrateToTodayState,
        enforceBlockedTasks: plugin.settings.enforceBlockedTasks,
        taskWriter: plugin.taskEditor,
        dependencyManager: plugin.taskDependencyManager,
        taskUpdateCoordinator: plugin.taskUpdateCoordinator,
      },
      plugin.app,
      this.taskStateManager,
    );

    this.taskItemRenderer = new TaskItemRenderer(
      () => this.keywordManager,
      () => this.stateManager,
      () => this.menuBuilder,
      (task, newState) => this.updateTaskState(task, newState),
      (task) => this.openTaskLocationForRenderer(task),
      (task, evt, host) =>
        this.taskContextMenu.showAtMouseEvent(task, evt, host),
      () => this.plugin?.taskStateManager ?? null,
      () => this.plugin?.taskDependencyManager ?? null,
    );
    this.taskListFilter = new TaskListFilter(plugin, this.keywordManager);
    this.renderQueue = new ChunkedRenderQueue();
    this.plugin = plugin;

    // Subscribe to task changes from the centralized state manager
    // Uses interrupt pattern: new update cancels pending work and processes immediately
    this.unsubscribeFromStateManager = taskStateManager.subscribe(
      async (tasks) => {
        // Cancel any pending debounced refresh - process immediately (interrupt pattern)
        if (this.taskRefreshTimeout) {
          window.clearTimeout(this.taskRefreshTimeout);
          this.taskRefreshTimeout = null;
        }

        // Update the tasks reference
        this.updateTasks(tasks);

        // Only refresh if the view is already open (has contentEl)
        if (this.contentEl && this.taskListContainer) {
          // Check if panel is visible (has dimensions)
          const rect = this.contentEl.getBoundingClientRect();
          const isPanelVisible = rect.width > 0 && rect.height > 0;

          if (!isPanelVisible) {
            return;
          }

          // Full rebuild with scroll preservation
          await this.refreshVisibleList(false);
        }
      },
    );
  }

  // Calculate how many tasks are scrolled off the top (scroll anchor)
  private calculateScrollAnchor(): number {
    if (!this.taskListContainer || !this.cachedVisibleTasks) {
      return 0;
    }

    const list = this.taskListContainer.querySelector('ul.todoseq-task-list');
    if (!list) return 0;

    const firstVisible = list.querySelector('li.todoseq-task-item');
    if (!firstVisible) return 0;

    const firstPath = firstVisible.getAttribute('data-path');
    const firstLine = firstVisible.getAttribute('data-line');

    if (!firstPath || !firstLine) return 0;

    // Find its index in cachedVisibleTasks
    const idx = this.cachedVisibleTasks.findIndex(
      (t) => t.path === firstPath && t.line === parseInt(firstLine, 10),
    );

    return idx >= 0 ? idx : 0;
  }

  // Restore scroll position by keeping same number of tasks scrolled off top
  private restoreScrollByTaskCount(anchor: number): void {
    if (!this.taskListContainer || !this.cachedVisibleTasks) {
      return;
    }

    const list = this.taskListContainer.querySelector('ul.todoseq-task-list');
    if (!list) return;

    // Get the task at the anchor position
    const targetTask = this.cachedVisibleTasks[anchor];
    if (!targetTask) {
      this.taskListContainer.scrollTop = 0;
      return;
    }

    // Find the DOM element for that task
    const selector = `li.todoseq-task-item[data-path="${CSS.escape(targetTask.path)}"][data-line="${targetTask.line}"]`;
    const targetElement = list.querySelector(selector) as HTMLElement;

    if (!targetElement) {
      this.taskListContainer.scrollTop = 0;
      return;
    }

    // Scroll so that element is at the top
    const containerTop = this.taskListContainer.scrollTop;
    const elementTop =
      targetElement.offsetTop - this.taskListContainer.offsetTop;
    const scrollDelta = elementTop - containerTop;

    this.taskListContainer.scrollTop += scrollDelta;
  }

  /** View-mode accessors persisted on the root element to avoid cross-class coupling */
  private getViewMode(): TaskListViewMode {
    const attr = this.contentEl.getAttr('data-view-mode');
    if (typeof attr === 'string') {
      // Migrate old mode names to new ones
      if (attr === 'default') return 'showAll';
      if (attr === 'sortCompletedLast') return 'sortCompletedLast';
      if (attr === 'hideCompleted') return 'hideCompleted';
      // Handle new mode names
      if (
        attr === 'showAll' ||
        attr === 'sortCompletedLast' ||
        attr === 'hideCompleted'
      )
        return attr;
    }
    // Fallback to current plugin setting from constructor if attribute not set
    // Handle migration from old mode names
    const defaultMode = this.defaultViewMode as string; // Treat as string for migration
    if (defaultMode === 'default') return 'showAll';
    if (defaultMode === 'sortCompletedLast') return 'sortCompletedLast';
    if (defaultMode === 'hideCompleted') return 'hideCompleted';
    if (
      defaultMode === 'showAll' ||
      defaultMode === 'sortCompletedLast' ||
      defaultMode === 'hideCompleted'
    ) {
      return defaultMode;
    }
    // Final safety fallback
    return 'showAll';
  }
  setViewMode(mode: TaskListViewMode) {
    this.contentEl.setAttr('data-view-mode', mode);
  }

  private getSortMethod(): SortMethod {
    const attr = this.contentEl.getAttr('data-sort-method');
    if (typeof attr === 'string') {
      if (
        attr === 'default' ||
        attr === 'sortByScheduled' ||
        attr === 'sortByDeadline' ||
        attr === 'sortByClosedDate' ||
        attr === 'sortByStarted' ||
        attr === 'sortByPriority' ||
        attr === 'sortByUrgency' ||
        attr === 'sortByKeyword'
      )
        return attr;
    }
    // Fallback to current plugin setting from constructor if attribute not set
    if (
      this.defaultSortMethod === 'default' ||
      this.defaultSortMethod === 'sortByScheduled' ||
      this.defaultSortMethod === 'sortByDeadline' ||
      this.defaultSortMethod === 'sortByClosedDate' ||
      this.defaultSortMethod === 'sortByStarted' ||
      this.defaultSortMethod === 'sortByPriority' ||
      this.defaultSortMethod === 'sortByUrgency' ||
      this.defaultSortMethod === 'sortByKeyword'
    ) {
      return this.defaultSortMethod;
    }
    // Final safety fallback
    return 'default';
  }
  setSortMethod(method: SortMethod) {
    this.contentEl.setAttr('data-sort-method', method);
  }

  /** Non-mutating transform for rendering */
  private transformForView(
    tasks: Task[],
    mode: TaskListViewMode,
    outClassifications?: Map<Task, TaskClassification>,
  ): Task[] {
    const sortMethod = this.getSortMethod();
    return this.taskListFilter.transformForView(
      tasks,
      mode,
      sortMethod,
      outClassifications,
    );
  }

  /** Search query (persisted on root contentEl attribute to survive re-renders) */
  private getSearchQuery(): string {
    const q = this.contentEl.getAttr('data-search');
    return typeof q === 'string' ? q : '';
  }
  private setSearchQuery(q: string) {
    this.contentEl.setAttr('data-search', q);
  }

  /** Build toolbar with icon-only mode buttons plus right-aligned search; dispatch event for persistence */
  private buildToolbar(container: HTMLElement) {
    const toolbar = container.createDiv({ cls: 'todoseq-toolbar' });

    // First row: search input with mode icons on the right
    const firstRow = toolbar.createDiv({ cls: 'search-row' });

    // Right-aligned search input with icon
    const searchId = `todoseq-search-${Math.random().toString(36).slice(2, 8)}`;
    const searchLabel = firstRow.createEl('label', { attr: { for: searchId } });
    searchLabel.setText('Search');
    searchLabel.addClass('sr-only');
    const searchInputWrap = firstRow.createDiv({
      cls: 'search-input-container global-search-input-container',
    });
    const inputEl = searchInputWrap.createEl('input', {
      attr: {
        id: searchId,
        type: 'search',
        placeholder: 'Search tasks…',
        'aria-label': 'Search tasks',
      },
    });
    const clearSearch = searchInputWrap.createDiv({
      cls: 'search-input-clear-button',
      attr: { 'aria-label': 'Clear search' },
    });
    clearSearch.addEventListener('click', () => {
      void (async () => {
        inputEl.value = '';
        this.setSearchQuery('');
        this.updateSaveSearchBtnVisibility('');
        await this.refreshVisibleList();
      })();
    });
    const matchCase = searchInputWrap.createDiv({
      cls: 'input-right-decorator clickable-icon',
      attr: { 'aria-label': 'Match case' },
    });
    setIcon(matchCase, 'uppercase-lowercase-a');

    // Toggle case sensitivity
    matchCase.addEventListener('click', () => {
      void (async () => {
        this.isCaseSensitive = !this.isCaseSensitive;
        matchCase.toggleClass('is-active', this.isCaseSensitive);
        await this.refreshVisibleList();
      })();
    });
    // Narrow to HTMLInputElement via runtime guard
    if (!(inputEl instanceof HTMLInputElement)) {
      throw new Error('Failed to create search input element');
    }
    inputEl.value = this.getSearchQuery();
    inputEl.addEventListener('input', () => {
      // Debounce search refresh to avoid excessive re-renders
      if (this.searchRefreshDebounceTimer) {
        window.clearTimeout(this.searchRefreshDebounceTimer);
      }
      this.searchRefreshDebounceTimer = window.setTimeout(() => {
        this.searchRefreshDebounceTimer = null;
        // Update attribute and re-render list only, preserving focus
        this.setSearchQuery(inputEl.value);
        this.updateSaveSearchBtnVisibility(inputEl.value);
        void this.refreshVisibleList();
        // Start debounce timer for history capture
        this.handleSearchHistoryDebounce(inputEl.value);
      }, this.SEARCH_REFRESH_DEBOUNCE_MS);
    });

    // Capture search on Enter key (immediate) - only when both dropdowns are closed
    inputEl.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        // Only capture to history if both dropdowns are not visible
        // This prevents capturing when Enter is used to select from a dropdown
        const suggestionVisible = this.suggestionDropdown?.isVisible() ?? false;
        const optionsVisible = this.optionsDropdown?.isVisible() ?? false;
        if (!suggestionVisible && !optionsVisible) {
          this.captureSearchToHistory(inputEl.value);
        }
      }
    });

    // Also handle 'search' event for mobile keyboards (Android magnifying glass button)
    // The search event fires when user presses the search button on mobile
    inputEl.addEventListener('search', () => {
      // Only capture if there's a non-empty query and both dropdowns are closed
      const query = inputEl.value.trim();
      if (query) {
        const suggestionVisible = this.suggestionDropdown?.isVisible() ?? false;
        const optionsVisible = this.optionsDropdown?.isVisible() ?? false;
        if (!suggestionVisible && !optionsVisible) {
          this.captureSearchToHistory(query);
        }
      }
    });

    // Save/bookmark button for saving current search (outside input, left of settings)
    this.saveSearchBtn = firstRow.createDiv({
      cls: 'clickable-icon todoseq-save-search-btn',
      attr: { 'aria-label': 'Save search' },
    });
    setIcon(this.saveSearchBtn, 'lucide-bookmark');
    this.saveSearchBtn.addEventListener('click', () => {
      const query = this.getSearchQuery();
      const matchingSaved = query.trim()
        ? findSavedSearchByQuery(this.plugin.settings, query)
        : undefined;
      if (matchingSaved) {
        this.openEditSavedSearchDialog(matchingSaved);
      } else {
        this.openSaveSearchDialog();
      }
    });
    // Initially hidden - shown when search has content
    this.saveSearchBtn.addClass('todoseq-hidden');

    // Add Settings button to the right side of the first row
    const settingsPanelId = `todoseq-tasklist-settings-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const settingsBtn = firstRow.createDiv({ cls: 'clickable-icon' });
    setTooltip(settingsBtn, 'Task List settings');
    settingsBtn.setAttr('aria-label', 'Task List settings');
    settingsBtn.setAttr('aria-controls', settingsPanelId);
    settingsBtn.setAttr('aria-expanded', String(false));
    settingsBtn.setAttr('tabindex', '0');
    setIcon(settingsBtn, 'lucide-sliders-horizontal');

    // Create expandable settings section below the first row
    const settingsSection = toolbar.createDiv({
      cls: 'todoseq-tasklist-settings',
    });
    settingsSection.setAttr('id', settingsPanelId);
    settingsSection.addClass('todoseq-settings-section-hidden'); // Start hidden

    // Add "Show completed tasks" dropdown
    const completedTasksSetting = settingsSection.createDiv({
      cls: 'setting-item',
    });
    const completedTasksSettingInfo = completedTasksSetting.createDiv({
      cls: 'setting-item-info',
    });
    completedTasksSettingInfo.createDiv({
      cls: 'setting-item-name',
      text: 'Completed tasks:',
      attr: { for: 'completed-tasks-dropdown' },
    });

    const completedTasksSettingControl = completedTasksSetting.createDiv({
      cls: 'setting-item-control',
    });
    const dropdown = completedTasksSettingControl.createEl('select', {
      cls: 'mod-small ',
      attr: {
        id: 'completed-tasks-dropdown',
        'aria-label': 'Show completed tasks',
      },
    });

    // Add dropdown options
    const options = [
      { value: 'showAll', label: 'Show' },
      { value: 'sortCompletedLast', label: 'Sort to end' },
      { value: 'hideCompleted', label: 'Hide' },
    ];

    for (const option of options) {
      dropdown.createEl('option', {
        attr: { value: option.value },
        text: option.label,
      });
    }

    // Set current view mode
    const currentMode = this.getViewMode();
    dropdown.value = currentMode;

    // Toggle settings section visibility
    const toggleSettings = () => {
      const isNowVisible = settingsSection.hasClass(
        'todoseq-settings-section-visible',
      );
      if (isNowVisible) {
        settingsSection.removeClass('todoseq-settings-section-visible');
        settingsSection.addClass('todoseq-settings-section-hidden');
      } else {
        settingsSection.removeClass('todoseq-settings-section-hidden');
        settingsSection.addClass('todoseq-settings-section-visible');
      }
      settingsBtn.setAttr('aria-expanded', String(!isNowVisible));
      settingsBtn.toggleClass('is-active', !isNowVisible);
    };

    settingsBtn.addEventListener('click', toggleSettings);

    // Keyboard support for settings button
    settingsBtn.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleSettings();
      }
    });

    // Handle dropdown changes
    dropdown.addEventListener('change', () => {
      const selectedValue = dropdown.value as TaskListViewMode;
      this.setViewMode(selectedValue);

      // Persist settings directly
      this.plugin.settings.taskListViewMode = selectedValue;
      this.debouncedSaveSettings();

      // Refresh the visible list - preserve scroll position
      this.refreshVisibleList(false).catch((error) => {
        new Notice('Failed to refresh task list');
        console.error('Error refreshing task list:', error);
      });
    });

    // Add Future Task Sorting dropdown
    const futureTasksSetting = settingsSection.createDiv({
      cls: 'setting-item',
    });
    const futureTasksSettingInfo = futureTasksSetting.createDiv({
      cls: 'setting-item-info',
    });
    futureTasksSettingInfo.createDiv({
      cls: 'setting-item-name',
      text: 'Future dated tasks:',
      attr: { for: 'future-tasks-dropdown' },
    });
    //  futureTasksSettingInfo.createEl('div', {
    //    cls: 'setting-item-description',
    //    text: 'Control how tasks with future dates are displayed',
    //  });

    const futureTasksSettingControl = futureTasksSetting.createDiv({
      cls: 'setting-item-control',
    });
    const futureDropdown = futureTasksSettingControl.createEl('select', {
      cls: 'mod-small',
      attr: {
        id: 'future-tasks-dropdown',
        'aria-label': 'Future task sorting',
      },
    });

    // Add future task sorting options
    const futureOptions = [
      { value: 'showAll', label: 'Show' },
      { value: 'showUpcoming', label: 'Show upcoming' },
      { value: 'sortToEnd', label: 'Sort to end' },
      { value: 'hideFuture', label: 'Hide' },
    ];

    for (const option of futureOptions) {
      futureDropdown.createEl('option', {
        attr: { value: option.value },
        text: option.label,
      });
    }

    // Set current future task sorting mode
    futureDropdown.value = this.plugin.settings.futureTaskSorting;

    // Handle future task sorting changes
    futureDropdown.addEventListener('change', () => {
      void (async () => {
        const selectedValue = futureDropdown.value as
          'showAll' | 'showUpcoming' | 'sortToEnd' | 'hideFuture';

        // Update settings and re-render
        this.plugin.settings.futureTaskSorting = selectedValue;
        this.debouncedSaveSettings();

        // Re-render with new future task sorting - preserve scroll position
        await this.refreshVisibleList(false);
      })();
    });

    // Add "Task descriptions" dropdown
    const descriptionsSetting = settingsSection.createDiv({
      cls: 'setting-item',
    });
    const descriptionsSettingInfo = descriptionsSetting.createDiv({
      cls: 'setting-item-info',
    });
    descriptionsSettingInfo.createDiv({
      cls: 'setting-item-name',
      text: 'Task descriptions:',
    });

    const descriptionsSettingControl = descriptionsSetting.createDiv({
      cls: 'setting-item-control',
    });
    const descriptionsDropdown = descriptionsSettingControl.createEl('select', {
      cls: 'mod-small',
      attr: {
        id: 'task-descriptions-dropdown',
        'aria-label': 'Task description display',
      },
    });

    // Add description display options
    const descriptionOptions = [
      { value: 'hide', label: 'Hide' },
      { value: 'show', label: 'Show' },
    ];

    for (const option of descriptionOptions) {
      descriptionsDropdown.createEl('option', {
        attr: { value: option.value },
        text: option.label,
      });
    }

    // Set current description display mode
    descriptionsDropdown.value = this.plugin.settings.taskDescriptionDisplay;

    // Handle description display changes
    descriptionsDropdown.addEventListener('change', () => {
      void (async () => {
        const selectedValue = descriptionsDropdown.value as 'hide' | 'show';

        // Update settings and re-render
        this.plugin.settings.taskDescriptionDisplay = selectedValue;
        this.debouncedSaveSettings();

        // Refresh vault scanner's keyword manager so renderer sees fresh settings
        if (this.plugin.vaultScanner) {
          await this.plugin.vaultScanner.updateSettings(this.plugin.settings);
          // Sync main.ts keywordManager reference
          this.plugin.keywordManager =
            this.plugin.vaultScanner.getKeywordManager();
        }
        this.updateSettings();

        // Re-render with new setting
        await this.refreshVisibleList(false);
      })();
    });

    // Add search results info bar (second row)
    const searchResultsInfo = toolbar.createDiv({
      cls: 'search-results-info',
    });

    // Left side: task count
    const searchResultsWarp = searchResultsInfo.createDiv({
      cls: 'search-results-result-count',
    });
    const searchResultsCount = searchResultsWarp.createSpan();
    searchResultsCount.setText('0 of 0 tasks');

    this.issuesIndicatorEl = searchResultsInfo.createDiv({
      cls: 'todoseq-issues-indicator clickable-icon todoseq-hidden',
      attr: {
        role: 'button',
        tabindex: '0',
        'aria-label': 'Show task issues',
        'aria-expanded': 'false',
        'aria-controls': this.issuesPanelId,
      },
    });
    setIcon(this.issuesIndicatorEl, 'alert-triangle');
    this.issuesIndicatorEl.createSpan({
      cls: 'todoseq-issues-label',
      text: 'Issues',
    });
    this.issuesIndicatorEl.createSpan({ cls: 'todoseq-issues-count' });

    const toggleIssues = (): void => this.toggleIssuesPanel();
    this.issuesIndicatorEl.addEventListener('click', toggleIssues);
    this.issuesIndicatorEl.addEventListener(
      'keydown',
      (event: KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleIssues();
        }
      },
    );

    this.issuesPanelEl = toolbar.createDiv({
      cls: 'todoseq-issues-panel todoseq-hidden',
      attr: {
        id: this.issuesPanelId,
        role: 'region',
        'aria-label': 'Task issues',
      },
    });

    // Right side: sort dropdown
    // const sortDropdown = searchResultsInfo.createEl('div');
    const select = searchResultsInfo.createEl('select', {
      cls: 'dropdown',
      attr: {
        'aria-label': 'Sort tasks by',
        'data-sort-mode': 'default',
      },
    });

    const sortOptions = [
      { value: 'default', label: 'Default (file path)' },
      { value: 'sortByScheduled', label: 'Scheduled date' },
      { value: 'sortByDeadline', label: 'Deadline date' },
      { value: 'sortByClosedDate', label: 'Closed date' },
      { value: 'sortByStarted', label: 'Started date' },
      { value: 'sortByPriority', label: 'Priority' },
      { value: 'sortByUrgency', label: 'Urgency' },
      { value: 'sortByKeyword', label: 'Keyword' },
    ];

    for (const option of sortOptions) {
      const optionEl = select.createEl('option', {
        attr: { value: option.value },
      });
      optionEl.setText(option.label);
    }

    // Set current sort mode
    const currentSortMethod = this.getSortMethod();
    select.value = currentSortMethod;

    // Add change handler for dropdown
    select.addEventListener('change', () => {
      const selectedValue = select.value;
      let sortMethod: SortMethod = 'default';

      if (selectedValue === 'sortByScheduled') {
        sortMethod = 'sortByScheduled';
      } else if (selectedValue === 'sortByDeadline') {
        sortMethod = 'sortByDeadline';
      } else if (selectedValue === 'sortByPriority') {
        sortMethod = 'sortByPriority';
      } else if (selectedValue === 'sortByUrgency') {
        sortMethod = 'sortByUrgency';
      } else if (selectedValue === 'sortByKeyword') {
        sortMethod = 'sortByKeyword';
      } else if (selectedValue === 'sortByClosedDate') {
        sortMethod = 'sortByClosedDate';
      } else if (selectedValue === 'sortByStarted') {
        sortMethod = 'sortByStarted';
      }

      // Update the sort method (keep the current view mode)
      this.setSortMethod(sortMethod);

      // Update the dropdown to reflect the current sort method
      select.value = sortMethod;

      // Refresh the visible list (transformForView will handle the sorting)
      // Reset to top since sort order changed fundamentally
      void this.refreshVisibleList(true);
    });

    // Keep a reference for keyboard handlers to focus later
    this.searchInputEl = inputEl;
  }

  private getActionableIssues(): readonly DependencyIssue[] {
    return (
      this.plugin.taskDependencyManager
        ?.getIssues()
        .filter(isActionableTaskIssue) ?? []
    );
  }

  private isIssuesPending(): boolean {
    const manager = this.plugin.taskDependencyManager;
    if (!manager) return true;
    return !manager.isValidationReady() || !manager.getSnapshot().ready;
  }

  private setIssuesPanelOpen(open: boolean): void {
    this.issuesPanelOpen = open;
    this.issuesIndicatorEl?.setAttr('aria-expanded', String(open));
    this.issuesPanelEl?.toggleClass('todoseq-hidden', !open);

    if (open) {
      this.renderIssuesPanel(this.getActionableIssues());
      this.issuesPanelEl?.setAttr('tabindex', '-1');
      this.issuesPanelEl?.focus();
      return;
    }

    if (
      this.issuesIndicatorEl &&
      !this.issuesIndicatorEl.hasClass('todoseq-hidden')
    ) {
      this.issuesIndicatorEl.focus();
    }
  }

  private toggleIssuesPanel(): void {
    this.setIssuesPanelOpen(!this.issuesPanelOpen);
  }

  private refreshIssuesSurface(container: HTMLElement): void {
    const indicator =
      container.querySelector<HTMLElement>('.todoseq-issues-indicator') ??
      this.issuesIndicatorEl;
    if (!indicator) return;

    const issues = this.getActionableIssues();
    const summary = summarizeTaskIssues(issues);
    indicator.toggleClass('todoseq-hidden', summary.total === 0);

    const count = indicator.querySelector<HTMLElement>('.todoseq-issues-count');
    if (count) count.setText(String(summary.total));

    const label = `${summary.total} issue${summary.total === 1 ? '' : 's'}`;
    indicator.setAttr('aria-label', `Show ${label}`);
    setTooltip(indicator, label);

    // Keep an open panel open when the last issue is fixed: the empty state is
    // useful feedback and the panel's close control remains available.
    if (this.issuesPanelOpen) this.renderIssuesPanel(issues);
  }

  private renderIssuesPanel(issues: readonly DependencyIssue[]): void {
    const panel = this.issuesPanelEl;
    if (!panel) return;
    const hadFocus = panel.contains(activeDocument.activeElement);
    panel.empty();

    const header = panel.createDiv({ cls: 'todoseq-issues-header' });
    header.createSpan({ cls: 'todoseq-issues-title', text: 'Task issues' });
    const close = header.createDiv({
      cls: 'todoseq-issues-close clickable-icon',
      attr: {
        role: 'button',
        tabindex: '0',
        'aria-label': 'Close task issues',
      },
    });
    setIcon(close, 'x');
    const closePanel = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
      this.setIssuesPanelOpen(false);
    };
    close.addEventListener('click', closePanel);
    close.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') closePanel(event);
    });

    if (issues.length === 0) {
      panel.createDiv({
        cls: 'todoseq-issues-empty',
        text: this.isIssuesPending()
          ? 'Checking task diagnostics…'
          : 'No task issues. Invalid properties and broken dependency references will appear here.',
      });
      if (hadFocus) panel.focus();
      return;
    }

    for (const issue of issues) {
      const task = issue.sourceKey
        ? this.tasks.find(
            (candidate) => getTaskKey(candidate) === issue.sourceKey,
          )
        : undefined;
      const kindLabel = getIssueKindLabel(issue);
      // The visible source is the note name only (plan 138); the full
      // path:line lives in the tooltip below.
      const sourceText = task
        ? getIssueSourceLabel(task)
        : (issue.sourceKey ?? '');
      const row = panel.createDiv({ cls: 'todoseq-issue-row' });

      if (task) {
        row.addClass('is-clickable');
        row.setAttr('role', 'button');
        row.setAttr('tabindex', '0');
        row.setAttr(
          'aria-label',
          getIssueRowLabel(task, kindLabel, issue.message),
        );
        const open = (event: Event): void => {
          event.preventDefault();
          event.stopPropagation();
          this.openTaskLocationForRenderer(task);
        };
        row.addEventListener('click', open);
        row.addEventListener('keydown', (event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') open(event);
        });
      }

      // Row order (plan 138): the task it is about, then kind + note, then
      // the message — the parser's location is no longer the headline.
      if (task) {
        row.createDiv({ cls: 'todoseq-issue-task', text: task.text });
      }
      const meta = row.createDiv({ cls: 'todoseq-issue-meta' });
      meta.createSpan({ cls: 'todoseq-issue-kind', text: kindLabel });
      const sourceSpan = meta.createSpan({
        cls: 'todoseq-issue-source',
        text: sourceText,
      });
      if (task) {
        sourceSpan.setAttr('title', `${task.path}:${task.line + 1}`);
      }
      row.createDiv({ cls: 'todoseq-issue-message', text: issue.message });

      if (task) {
        const openIcon = row.createSpan({ cls: 'todoseq-issue-open' });
        setIcon(openIcon, 'chevron-right');
        openIcon.setAttr('aria-hidden', 'true');
      }
    }

    if (hadFocus) panel.focus();
  }

  /** Open the Task List issue panel from the command palette. */
  async showTaskIssues(): Promise<void> {
    this.setIssuesPanelOpen(true);
  }

  /** Setup search suggestion dropdowns for prefix filter autocomplete */
  private setupSearchSuggestions(): void {
    const inputEl = this.searchInputEl;
    if (!inputEl) return;

    // Clean up any existing dropdowns before creating new ones
    if (this.optionsDropdown) {
      this.optionsDropdown.cleanup();
      this.optionsDropdown = null;
    }
    if (this.suggestionDropdown) {
      this.suggestionDropdown.cleanup();
      this.suggestionDropdown = null;
    }

    // Import both dropdown classes dynamically to avoid circular dependencies
    Promise.all([
      import('../components/search-options-dropdown'),
      import('../components/search-suggestion-dropdown'),
    ])
      .then(([optionsModule, suggestionsModule]) => {
        this.suggestionDropdown =
          new suggestionsModule.SearchSuggestionDropdown(
            inputEl,
            this.app.vault,
            this.app,
            this.tasks,
            this.plugin.settings,
            this.getViewMode(),
          );

        this.optionsDropdown = new optionsModule.SearchOptionsDropdown(
          inputEl,
          this.app.vault,
          this.tasks,
          this.plugin.settings,
          this.suggestionDropdown,
        );

        // Set up visibility change callbacks to manage debounce timer
        this.suggestionDropdown.setOnVisibilityChange((isVisible) => {
          this.handleDropdownVisibilityChange(isVisible);
        });
        this.optionsDropdown.setOnVisibilityChange((isVisible) => {
          this.handleDropdownVisibilityChange(isVisible);
        });

        // Wire up saved search support
        this.optionsDropdown.setSavedSearches(
          this.plugin.settings.savedSearches,
        );
        const savedSearchCallbacks: SavedSearchCallbacks = {
          onApply: (search) => {
            void this.applySavedSearch(search);
          },
          onEdit: (search) => {
            this.openEditSavedSearchDialog(search);
          },
          onDelete: (search) => {
            this.deleteSavedSearch(search);
          },
          onSaveFromHistory: (query) => {
            this.openSaveSearchDialog(query);
          },
        };
        this.optionsDropdown.setSavedSearchCallbacks(savedSearchCallbacks);

        // Input event handler for dropdown triggering
        inputEl.addEventListener('input', () => {
          this.handleSearchInputForSuggestions();
        });

        // Focus event handler
        inputEl.addEventListener('focus', () => {
          this.handleSearchFocus();
        });

        // Listen for history selection to restore match case state
        this.historySelectHandler = (e: Event) => {
          const detail = (e as CustomEvent).detail as {
            query: string;
            matchCase: boolean;
          };
          // Guard: if the user typed a different query before this
          // setTimeout(0) fired, skip to avoid overwriting their input
          const currentInput = this.searchInputEl?.value ?? '';
          if (currentInput !== detail.query) return;
          this.isCaseSensitive = detail.matchCase;
          this.setSearchQuery(detail.query);
          const matchCaseBtn = this.contentEl.querySelector(
            '.input-right-decorator[aria-label="Match case"]',
          );
          if (matchCaseBtn) {
            matchCaseBtn.toggleClass('is-active', this.isCaseSensitive);
          }
          void this.refreshVisibleList();
        };
        window.addEventListener(
          'todoseq:history-select',
          this.historySelectHandler,
        );

        // Keydown event handler
        inputEl.addEventListener('keydown', (e) => {
          if (this.optionsDropdown && this.optionsDropdown.handleKeyDown(e)) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            this.suggestionDropdown &&
            this.suggestionDropdown.handleKeyDown(e)
          ) {
            e.preventDefault();
            e.stopPropagation();
          }
        });
      })
      .catch((error) => {
        console.error('Failed to load search suggestion dropdowns:', error);
      });
  }

  private handleSearchInputForSuggestions(): void {
    if (
      !this.searchInputEl ||
      !this.optionsDropdown ||
      !this.suggestionDropdown
    )
      return;

    const value = this.searchInputEl.value;
    const cursorPos = this.searchInputEl.selectionStart ?? 0;

    // Check if we should show suggestions
    if (value.length === 0) {
      // Empty input - show options dropdown
      this.optionsDropdown.showOptionsDropdown(value).catch((error) => {
        console.error('Error showing options dropdown:', error);
      });
      this.suggestionDropdown.hide();
      return;
    }

    // Check if cursor is at end of a prefix or typing after a prefix
    const textBeforeCursor = value.substring(0, cursorPos);

    // Match either:
    // 1. Complete prefix with colon and optional search term: path:search
    // 2. Incomplete prefix being typed: path
    const prefixMatch = textBeforeCursor.match(/(\w+)(:([^\s]*))?$/);

    if (prefixMatch) {
      const prefixBase = prefixMatch[1];
      const hasColon = prefixMatch[2] !== undefined;
      const searchTerm = prefixMatch[3] || ''; // Text typed after the colon

      // Check if this is a valid prefix
      const validPrefixes = [
        'path',
        'file',
        'tag',
        'state',
        'priority',
        'content',
        'description',
        'heading',
        'scheduled',
        'deadline',
        'closed',
        'started',
        'blocked',
      ];
      if (
        validPrefixes.includes(prefixBase) ||
        validPrefixes.some((p) => p.startsWith(prefixBase))
      ) {
        if (hasColon) {
          // Complete prefix with colon - show filtered suggestions
          const prefix = prefixBase + ':';
          void this.suggestionDropdown
            .showPrefixDropdown(prefix, searchTerm)
            .catch((error) => {
              console.error('Error showing suggestion dropdown:', error);
            });
          this.optionsDropdown.hide();
        } else {
          // Incomplete prefix being typed - show options dropdown if it matches the start of any prefix
          void this.optionsDropdown
            .showOptionsDropdown(prefixBase)
            .catch((error) => {
              console.error('Error showing options dropdown:', error);
            });
          this.suggestionDropdown.hide();
        }
        return;
      }
    }

    // Check if cursor is at end of text that ends with space
    if (cursorPos === value.length && value.endsWith(' ')) {
      // Show options dropdown
      void this.optionsDropdown.showOptionsDropdown().catch((error) => {
        console.error('Error showing options dropdown:', error);
      });
      this.suggestionDropdown.hide();
      return;
    }

    // No suggestions to show, but check if we're handling a prefix selection
    if (
      !this.optionsDropdown.isHandlingPrefixSelection &&
      !this.suggestionDropdown.isHandlingPrefixSelection
    ) {
      this.optionsDropdown.hide();
      this.suggestionDropdown.hide();
    }
  }

  private handleSearchFocus(): void {
    if (
      !this.searchInputEl ||
      !this.optionsDropdown ||
      !this.suggestionDropdown
    )
      return;

    const value = this.searchInputEl.value;

    if (value.length === 0) {
      // Show options dropdown when focusing empty input
      void this.optionsDropdown.showOptionsDropdown().catch((error) => {
        console.error('Error showing options dropdown:', error);
      });
      this.suggestionDropdown.hide();
    }
  }

  /**
   * Handle dropdown visibility changes
   * Clears debounce timer when dropdown opens, restarts when both close
   */
  private handleDropdownVisibilityChange(_isVisible: boolean): void {
    const suggestionVisible = this.suggestionDropdown?.isVisible() ?? false;
    const optionsVisible = this.optionsDropdown?.isVisible() ?? false;

    if (suggestionVisible || optionsVisible) {
      // A dropdown is visible - clear the debounce timer
      if (this.searchHistoryDebounceTimer) {
        window.clearTimeout(this.searchHistoryDebounceTimer);
        this.searchHistoryDebounceTimer = null;
      }
    } else {
      // Both dropdowns are closed - restart debounce timer with current query
      const query = this.getSearchQuery();
      if (query.trim()) {
        this.handleSearchHistoryDebounce(query);
      }
    }
  }

  /**
   * Handle search history debounce - starts/restarts idle timeout
   * Captures search query after user stops typing
   */
  private handleSearchHistoryDebounce(query: string): void {
    // Don't start debounce if either dropdown is visible
    const suggestionVisible = this.suggestionDropdown?.isVisible() ?? false;
    const optionsVisible = this.optionsDropdown?.isVisible() ?? false;
    if (suggestionVisible || optionsVisible) {
      return;
    }

    // Clear any existing timer
    if (this.searchHistoryDebounceTimer) {
      window.clearTimeout(this.searchHistoryDebounceTimer);
      this.searchHistoryDebounceTimer = null;
    }

    // Start new timer
    this.searchHistoryDebounceTimer = window.setTimeout(() => {
      this.captureSearchToHistory(query);
      this.searchHistoryDebounceTimer = null;
    }, this.SEARCH_HISTORY_DEBOUNCE_MS);
  }

  /**
   * Capture a search query to history
   * Called after debounce timeout or immediately on Enter key
   */
  private captureSearchToHistory(query: string): void {
    if (!this.optionsDropdown) return;
    this.optionsDropdown.addToHistory(query, this.isCaseSensitive);
  }

  /**
   * Debounced save for settings changes from dropdown handlers.
   */
  private debouncedSaveSettings(): void {
    if (this.settingsDebounceTimer) {
      window.clearTimeout(this.settingsDebounceTimer);
    }
    this.settingsDebounceTimer = window.setTimeout(() => {
      this.settingsDebounceTimer = null;
      void this.plugin.saveSettings();
    }, this.SETTINGS_DEBOUNCE_MS);
  }

  /**
   * Apply a saved search - sets query, view mode, sort method, and future task sorting
   */
  private async applySavedSearch(search: SavedSearch): Promise<void> {
    if (!this.searchInputEl) return;

    // Set the search query
    this.searchInputEl.value = search.query;
    this.setSearchQuery(search.query);

    // Apply view mode override if specified
    if (search.viewMode) {
      this.setViewMode(search.viewMode);
    }

    // Apply sort method override if specified
    if (search.sortMethod) {
      this.setSortMethod(search.sortMethod);
      // Sync the sort dropdown in the toolbar
      const sortDropdown = this.contentEl.querySelector(
        '.search-results-info select',
      ) as HTMLSelectElement;
      if (sortDropdown) {
        sortDropdown.value = search.sortMethod;
      }
    }

    // Apply future task sorting override if specified
    if (search.futureTaskSorting) {
      this.plugin.settings.futureTaskSorting = search.futureTaskSorting;
      void this.plugin.saveSettings();
      // Sync the future task dropdown in the settings section
      const futureDropdown = this.contentEl.querySelector(
        '#future-tasks-dropdown',
      ) as HTMLSelectElement;
      if (futureDropdown) {
        futureDropdown.value = search.futureTaskSorting;
      }
    }

    // Apply match case (defaults to false if not set)
    this.isCaseSensitive = search.matchCase ?? false;
    // Sync the match case button in the search input
    const matchCaseBtn = this.contentEl.querySelector(
      '.input-right-decorator[aria-label="Match case"]',
    ) as HTMLElement;
    if (matchCaseBtn) {
      matchCaseBtn.toggleClass('is-active', this.isCaseSensitive);
    }

    // Update save button visibility and active indicator
    this.updateSaveSearchBtnVisibility(search.query);

    // Refresh the list
    await this.refreshVisibleList(true);
  }

  /**
   * Set the search query programmatically and refresh the list
   * (dashboard drill-through). Matches applySavedSearch's refresh sequence
   * without touching view mode, sort, or match-case (the dashboard does not
   * carry those overrides).
   */
  async applyQueryAndRefresh(query: string): Promise<void> {
    if (this.searchInputEl) {
      this.searchInputEl.value = query;
    }
    this.setSearchQuery(query);
    this.updateSaveSearchBtnVisibility(query);
    await this.refreshVisibleList(true);
  }

  /**
   * Reset all shared-leaf UI state (query, view mode, sort, match case) back
   * to the plugin's defaults and refresh. Exists for the integration test
   * harness: tests share one Obsidian session, and a drill-through or saved
   * search can leave UI overrides that would leak into later tests. The view
   * owns its toolbar selectors, so the reset lives here rather than in
   * test-side DOM scraping. Absent toolbar elements are skipped, matching
   * applySavedSearch's defensive syncs.
   */
  async resetUiStateToDefaults(): Promise<void> {
    if (this.searchInputEl) {
      this.searchInputEl.value = '';
    }
    this.setSearchQuery('');
    this.setViewMode(this.plugin.settings.taskListViewMode);
    this.setSortMethod(this.plugin.settings.defaultSortMethod);
    this.isCaseSensitive = false;

    // Sync visible toolbar controls (same defensive lookups as applySavedSearch).
    const completedDropdown = this.contentEl.querySelector(
      '#completed-tasks-dropdown',
    );
    if (completedDropdown) {
      (completedDropdown as HTMLSelectElement).value =
        this.plugin.settings.taskListViewMode;
    }
    const sortDropdown = this.contentEl.querySelector(
      '.search-results-info select[aria-label="Sort tasks by"]',
    );
    if (sortDropdown) {
      (sortDropdown as HTMLSelectElement).value =
        this.plugin.settings.defaultSortMethod;
    }
    const matchCaseBtn = this.contentEl.querySelector(
      '.input-right-decorator[aria-label="Match case"]',
    );
    if (matchCaseBtn) {
      matchCaseBtn.toggleClass('is-active', false);
    }

    this.updateSaveSearchBtnVisibility('');
    await this.refreshVisibleList(true);
  }

  /**
   * Document hosting this view's chrome, for dialogs opened from its toolbar.
   */
  private get dialogHostDocument(): Document | undefined {
    const root = this.containerEl ?? this.contentEl;
    return root ? ownerDocumentOf(root) : undefined;
  }

  /**
   * Open save dialog for creating a new saved search
   */
  private openSaveSearchDialog(prefilledQuery?: string): void {
    const query =
      prefilledQuery ?? this.searchInputEl?.value ?? this.getSearchQuery();

    const dialog = new SavedSearchDialog({
      query,
      currentViewMode: this.getViewMode(),
      currentSortMethod: this.getSortMethod(),
      currentFutureTaskSorting: this.plugin.settings.futureTaskSorting,
      currentMatchCase: this.isCaseSensitive,
      onSave: (savedData) => {
        const newSearch = createSavedSearch(savedData.name, savedData.query, {
          viewMode: savedData.viewMode,
          sortMethod: savedData.sortMethod,
          futureTaskSorting: savedData.futureTaskSorting,
          matchCase: savedData.matchCase,
        });
        addSavedSearch(this.plugin.settings, newSearch);
        void this.plugin.saveSettings();
        // Refresh dropdown with updated saved searches
        this.refreshSavedSearchesInDropdown();
        new Notice(`Saved search "${newSearch.name}" created`);
      },
      onCancel: () => {
        // No-op
      },
    });
    dialog.open(this.dialogHostDocument);
  }

  /**
   * Open edit dialog for an existing saved search
   */
  private openEditSavedSearchDialog(search: SavedSearch): void {
    const dialog = new SavedSearchDialog({
      existingSearch: search,
      currentViewMode: this.getViewMode(),
      currentSortMethod: this.getSortMethod(),
      currentFutureTaskSorting: this.plugin.settings.futureTaskSorting,
      currentMatchCase: this.isCaseSensitive,
      onSave: (savedData) => {
        updateSavedSearch(this.plugin.settings, search.id, {
          name: savedData.name,
          query: savedData.query,
          viewMode: savedData.viewMode,
          sortMethod: savedData.sortMethod,
          futureTaskSorting: savedData.futureTaskSorting,
          matchCase: savedData.matchCase,
        });
        void this.plugin.saveSettings();
        this.refreshSavedSearchesInDropdown();
        // If this saved search was active, update the indicator
        this.updateSaveSearchBtnVisibility(this.getSearchQuery());
        new Notice(`Saved search "${savedData.name}" updated`);
      },
      onDelete: () => {
        this.deleteSavedSearch(search, () => dialog.close());
      },
      onCancel: () => {
        // No-op
      },
    });
    dialog.open(this.dialogHostDocument);
  }

  /**
   * Delete a saved search after confirmation via Obsidian ConfirmationModal
   */
  private deleteSavedSearch(search: SavedSearch, onDeleted?: () => void): void {
    const modal = new ConfirmationModal(this.app);
    modal.setTitle('Delete saved search');
    modal.setContent(
      `Are you sure you want to delete the saved search "${search.name}"?`,
    );
    modal.addButton((btn) => {
      btn.setButtonText('Delete');
      btn.setDestructive();
      btn.onClick(() => {
        removeSavedSearch(this.plugin.settings, search.id);
        void this.plugin.saveSettings();
        this.refreshSavedSearchesInDropdown();
        this.updateSaveSearchBtnVisibility(this.getSearchQuery());
        new Notice(`Saved search "${search.name}" deleted`);
        onDeleted?.();
      });
    });
    modal.addCancelButton();
    modal.open();
  }

  /**
   * Refresh the saved searches in the dropdown
   */
  private refreshSavedSearchesInDropdown(): void {
    if (this.optionsDropdown) {
      this.optionsDropdown.setSavedSearches(this.plugin.settings.savedSearches);
    }
  }

  /**
   * Update save button visibility and active saved search indicator
   * Shows save button when search has content, highlights when matching a saved search.
   * The saved search name is shown as a tooltip on the bookmark icon.
   */
  private updateSaveSearchBtnVisibility(query: string): void {
    const hasContent = query.trim().length > 0;

    if (this.saveSearchBtn) {
      this.saveSearchBtn.toggleClass('todoseq-hidden', !hasContent);

      const matchingSaved = hasContent
        ? findSavedSearchByQuery(this.plugin.settings, query)
        : undefined;

      this.saveSearchBtn.toggleClass(
        'todoseq-save-search-btn-active',
        !!matchingSaved,
      );

      // Show saved search name as tooltip; otherwise use default label
      if (matchingSaved) {
        this.saveSearchBtn.setAttr(
          'aria-label',
          `Saved search: ${matchingSaved.name}`,
        );
        setTooltip(this.saveSearchBtn, matchingSaved.name);
      } else {
        this.saveSearchBtn.setAttr('aria-label', 'Save search');
        setTooltip(this.saveSearchBtn, 'Save search');
      }
    }
  }

  /**
   * Handle priority change from context menu.
   * Uses TaskUpdateCoordinator for optimistic UI updates.
   */
  private getContextMenuSharedCallbacks() {
    return {
      onPriorityChange: (task: Task, priority: 'high' | 'med' | 'low' | null) =>
        this.handleContextMenuPriorityChange(task, priority),
      onScheduledDateChange: (
        task: Task,
        date: Date | null,
        repeat?: DateRepeatInfo | null,
        warningPeriod?: WarningPeriodInfo | null,
      ) =>
        this.handleContextMenuScheduledDateChange(
          task,
          date,
          repeat ?? null,
          warningPeriod ?? null,
        ),
      onDeadlineDateChange: (
        task: Task,
        date: Date | null,
        repeat?: DateRepeatInfo | null,
        warningPeriod?: WarningPeriodInfo | null,
      ) =>
        this.handleContextMenuDeadlineDateChange(
          task,
          date,
          repeat ?? null,
          warningPeriod ?? null,
        ),
      onCompleteAnyway: (task: Task) => {
        const current =
          this.taskStateManager.findTaskByPathAndLine(
            task.path,
            task.line,
            task.tableCell?.cellIndex,
          ) ?? task;
        const target = this.stateManager.getNextCompletedOrArchivedState(
          current.state,
        );
        return this.taskUpdateCoordinator?.updateTask({
          task: current,
          type: 'state',
          source: 'task-list',
          newState: target,
          forceCompletion: true,
        });
      },
    };
  }

  private async handleContextMenuPriorityChange(
    task: Task,
    priority: 'high' | 'med' | 'low' | null,
  ): Promise<void> {
    if (!this.taskUpdateCoordinator) {
      console.error('TODOseq: TaskUpdateCoordinator not available');
      return;
    }

    try {
      // Get the current task from state manager to ensure we have the latest data
      // The task parameter might be stale if the task was updated previously
      const currentTask = this.taskStateManager.findTaskByPathAndLine(
        task.path,
        task.line,
        task.tableCell?.cellIndex,
      );
      if (!currentTask) {
        console.error('TODOseq: Task not found in state manager');
        return;
      }

      // Use the centralized coordinator for the update
      // This handles optimistic updates, file writes, and embed refreshes
      await this.taskUpdateCoordinator.updateTaskPriority(
        currentTask,
        priority,
      );
    } catch (error) {
      console.error('TODOseq: Failed to update task priority:', error);
    }
  }

  /**
   * Handle scheduled date change from context menu.
   * Uses TaskUpdateCoordinator for optimistic UI updates.
   */
  private async handleContextMenuScheduledDateChange(
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<void> {
    if (!this.taskUpdateCoordinator) {
      console.error('TODOseq: TaskUpdateCoordinator not available');
      return;
    }

    try {
      // Get the current task from state manager to ensure we have the latest data
      // The task parameter might be stale if the task was updated previously
      const currentTask = this.taskStateManager.findTaskByPathAndLine(
        task.path,
        task.line,
        task.tableCell?.cellIndex,
      );
      if (!currentTask) {
        console.error('TODOseq: Task not found in state manager');
        return;
      }

      // Use the centralized coordinator for the update
      // This handles optimistic updates, file writes, and embed refreshes
      await this.taskUpdateCoordinator.updateTaskScheduledDate(
        currentTask,
        date,
        repeat,
        warningPeriod,
      );
    } catch (error) {
      console.error('TODOseq: Failed to update scheduled date:', error);
    }
  }

  /**
   * Handle deadline date change from context menu.
   * Uses TaskUpdateCoordinator for optimistic UI updates.
   */
  private async handleContextMenuDeadlineDateChange(
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<void> {
    if (!this.taskUpdateCoordinator) {
      console.error('TODOseq: TaskUpdateCoordinator not available');
      return;
    }

    try {
      // Get the current task from state manager to ensure we have the latest data
      // The task parameter might be stale if the task was updated previously
      const currentTask = this.taskStateManager.findTaskByPathAndLine(
        task.path,
        task.line,
        task.tableCell?.cellIndex,
      );
      if (!currentTask) {
        console.error('TODOseq: Task not found in state manager');
        return;
      }

      // Use the centralized coordinator for the update
      // This handles optimistic updates, file writes, and embed refreshes
      await this.taskUpdateCoordinator.updateTaskDeadlineDate(
        currentTask,
        date,
        repeat,
        warningPeriod,
      );
    } catch (error) {
      console.error('TODOseq: Failed to update deadline date:', error);
    }
  }

  // Cycle state via NEXT_STATE - delegates to taskUpdateCoordinator
  private async updateTaskState(
    task: Task,
    nextState: string,
  ): Promise<TaskUpdateOutcome | void> {
    if (!this.taskUpdateCoordinator) {
      console.error('TODOseq: TaskUpdateCoordinator not available');
      return;
    }

    try {
      // Use unified updateTaskState method - handles fresh lookup, optimistic update,
      // file write, recurrence, line adjustment, and UI refresh. The outcome is
      // returned so the row's checkbox can restore itself after a refusal.
      return await this.taskUpdateCoordinator.updateTaskState(
        task,
        nextState,
        'task-list',
      );
    } catch (error) {
      // Full refresh will be triggered by subscribe callback
      console.error('TODOseq: Failed to update task state:', error);
    }
  }

  /**
   * Update the task list and refresh the search suggestions dropdown
   * @param tasks New task list
   */
  public updateTasks(tasks: Task[]): void {
    this.tasks = tasks;
    // Update the dropdowns' task reference so they use the latest tasks
    if (this.optionsDropdown) {
      this.optionsDropdown.updateTasks(tasks);
    }
    if (this.suggestionDropdown) {
      this.suggestionDropdown.updateTasks(tasks);
    }
  }

  getViewType() {
    return TaskListView.viewType;
  }

  getDisplayText() {
    // workaround for aggressive obsidianmd/ui/sentence-case lint check
    return 'TODO' + 'seq';
  }

  getIcon(): string {
    // Use the same icon as the ribbon button
    return TASK_VIEW_ICON;
  }

  // Wrapper for TaskItemRenderer to open task location
  private openTaskLocationForRenderer(task: Task): void {
    // Create a synthetic click event for the existing openTaskLocation method
    const syntheticEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      view: window,
    });
    this.openTaskLocation(syntheticEvent, task).catch((error) => {
      new Notice('Failed to open task location');
      console.error('Error opening task location:', error);
    });
  }

  /**
   * Copy task to clipboard in Org mode format (no indentation, bullets, or checkbox)
   * Format: TODO [#B] task text\nSCHEDULED <2026-03-07 Sat>\nDEADLINE <2026-03-07 Sat>
   */
  private async copyTaskToClipboard(task: Task): Promise<void> {
    const allLines = await readTaskBlockFromVault(this.plugin.app, task);
    const textToCopy = allLines.join('\n');
    navigator.clipboard.writeText(textToCopy).then(
      () => {
        new Notice('Task copied to clipboard');
      },
      () => {
        new Notice('Failed to copy task');
      },
    );
  }

  /**
   * Copy, move or migrate a task into today's daily note through TaskWriter.
   */
  private async transferTaskToToday(
    task: Task,
    action: 'copy' | 'move' | 'migrate',
  ): Promise<void> {
    const todayNote = await getTodayDailyNote(this.plugin.app);
    if (!todayNote) {
      new Notice('Failed to get or create today daily note');
      return;
    }
    if (isTaskOnTodayDailyNote(task, todayNote)) {
      new Notice('Task is already on today daily note');
      return;
    }
    const writer = this.plugin.taskEditor;
    if (!writer) {
      new Notice('Failed to write task');
      return;
    }
    const result = await writer.transferTask(task, todayNote, action);
    this.notifyTransfer(
      result,
      action === 'copy'
        ? 'Task copied to today daily note'
        : action === 'move'
          ? 'Task moved to today daily note'
          : 'Task migrated to today daily note',
    );
  }

  private notifyTransfer(
    result: TaskTransferResult,
    successMessage: string,
  ): void {
    switch (result.status) {
      case 'success':
        new Notice(successMessage);
        break;
      case 'already-there':
        new Notice('Task is already on today daily note');
        break;
      case 'stale-source':
        new Notice('Task has changed since the panel was refreshed');
        break;
      case 'destination-failed':
        new Notice('Failed to write to today daily note');
        break;
      case 'partial':
        new Notice('Task copied, but the original could not be updated');
        break;
      case 'partial-references': {
        const failed =
          result.referenceRepairs?.reduce(
            (total, report) => total + report.failed.length,
            0,
          ) ?? 0;
        showReferenceRepairNotice(
          this.plugin.taskEditor,
          failed,
          result.unreadablePaths,
          result.referenceDiscoveryFailed,
        );
        break;
      }
    }
  }

  private async copyTaskToToday(task: Task): Promise<void> {
    await this.transferTaskToToday(task, 'copy');
  }

  private async moveTaskToToday(task: Task): Promise<void> {
    await this.transferTaskToToday(task, 'move');
  }

  private async migrateTaskToToday(task: Task): Promise<void> {
    await this.transferTaskToToday(task, 'migrate');
  }

  /**
   * Announce task state change to screen readers
   * @param task Task that was updated
   * @param oldState Previous state of the task
   */
  private announceTaskStateChange(task: Task, oldState: string): void {
    if (this.ariaLiveRegion) {
      const taskDescription = `${task.text} changed from ${oldState} to ${task.state}`;
      this.ariaLiveRegion.textContent = taskDescription;
    }
  }

  private buildText(task: Task, container: HTMLElement): HTMLSpanElement {
    return this.taskItemRenderer.buildText(task, container);
  }

  // Build a complete LI for a task (used by initial render and refresh)
  private buildTaskListItem(task: Task): HTMLLIElement {
    return this.taskItemRenderer.buildTaskListItem(task);
  }

  // Update an existing DOM element with new task data (for smart diff)
  private updateTaskElementContent(task: Task, element: HTMLLIElement): void {
    this.taskItemRenderer.updateTaskElementContent(task, element);
  }

  /**
   * The stable key an existing list row can be re-identified by — the DOM
   * counterpart of getTaskKey(). The format must match getTaskKey() in
   * task-utils.ts (`path:line[:cellIndex]`).
   */
  private getRowKeyFromElement(el: Element): string | null {
    const path = el.getAttribute('data-path');
    const line = el.getAttribute('data-line');
    if (!path || !line) return null;
    const cellIndex = el.getAttribute('data-cell-index');
    return cellIndex !== null
      ? `${path}:${line}:${cellIndex}`
      : `${path}:${line}`;
  }

  // Set up scroll listener for lazy loading
  private setupSentinelObserver(): void {
    this.cleanupSentinelObserver();

    const list = this.taskListContainer?.querySelector('ul.todoseq-task-list');
    if (!list || !this.taskListContainer) return;

    // Create sentinel element if not exists
    if (!this.sentinelElement) {
      this.sentinelElement = list.createDiv({
        cls: 'todo-sentinel',
        attr: { 'aria-hidden': 'true' },
      });
    }

    // Use scroll event listener instead of IntersectionObserver
    const scrollHandler = () => {
      if (!this.taskListContainer || !this.sentinelElement) return;

      const container = this.taskListContainer;
      const sentinel = this.sentinelElement;

      const scrollBottom = container.scrollTop + container.clientHeight;
      const sentinelTop = sentinel.offsetTop;
      const threshold = container.clientHeight + 200;
      const isNearBottom = sentinelTop <= scrollBottom + threshold;

      if (isNearBottom && !this.isLoadingMore && !this.isAllTasksLoaded) {
        window.requestAnimationFrame(() => {
          void this.loadMoreTasks().catch((error) => {
            new Notice('Failed to load more tasks');
            console.error('Error loading more tasks:', error);
          });
        });
      }
    };

    this.taskListContainer.addEventListener('scroll', scrollHandler);
    this.lazyLoadScrollHandler = scrollHandler;
  }

  private cleanupSentinelObserver(): void {
    // Remove scroll listener (reuse existing lazyLoadScrollHandler property)
    if (this.taskListContainer && this.lazyLoadScrollHandler) {
      this.taskListContainer.removeEventListener(
        'scroll',
        this.lazyLoadScrollHandler,
      );
    }

    // Disconnect observer (property typed as IntersectionObserver but scroll handler is used instead)
    if (this.sentinelObserver) {
      this.sentinelObserver.disconnect();
      this.sentinelObserver = null;
    }
    // Remove sentinel element
    if (this.sentinelElement) {
      this.sentinelElement.remove();
      this.sentinelElement = null;
    }
  }

  private async loadMoreTasks(): Promise<void> {
    if (this.isDisposed || this.isLoadingMore || this.isAllTasksLoaded) return;

    this.isLoadingMore = true;
    const currentGeneration = this.refreshGeneration;
    const list = this.taskListContainer?.querySelector('ul.todoseq-task-list');
    if (!list) {
      this.isLoadingMore = false;
      return;
    }

    const remaining = this.totalTaskCount - this.loadedTaskCount;
    if (remaining <= 0) {
      this.isAllTasksLoaded = true;
      this.isLoadingMore = false;
      this.cleanupSentinelObserver();
      return;
    }

    const toLoad = Math.min(remaining, LOAD_BATCH_SIZE);
    const visibleTasks = this.cachedVisibleTasks;
    const startIndex = this.loadedTaskCount;
    const endIndex = startIndex + toLoad;
    const tasksToLoad = visibleTasks.slice(startIndex, endIndex);

    // Use chunked rendering for the new batch
    await this.renderQueue.enqueue(
      tasksToLoad,
      (task) => {
        // Cache keys identify a location, not immutable content: a row that
        // was detached by an earlier refresh still holds the old text, state
        // and handlers. Patch it before it is shown again.
        const cachedElement = this.taskElementCache.get(task);
        if (cachedElement) {
          this.updateTaskElementContent(task, cachedElement);
          return cachedElement;
        }
        const element = this.buildTaskListItem(task);
        this.taskElementCache.set(task, element);
        return element;
      },
      list,
    );

    // Abort if another refresh or teardown happened while chunking lazy load
    if (!this.isCurrentRefresh(currentGeneration)) {
      this.isLoadingMore = false;
      return;
    }

    // Move sentinel to end so it's always after all loaded tasks
    if (this.sentinelElement) {
      list.appendChild(this.sentinelElement);
    }

    this.loadedTaskCount += toLoad;
    this.isLoadingMore = false;

    // Check if all tasks are now loaded
    if (this.loadedTaskCount >= this.totalTaskCount) {
      this.isAllTasksLoaded = true;
      this.cleanupSentinelObserver();
    }
  }

  /** Whether work started for `generation` may still commit its results. */
  private isCurrentRefresh(generation: number): boolean {
    return !this.isDisposed && this.refreshGeneration === generation;
  }

  /**
   * Reset pagination to a known result set. Every path that replaces the
   * visible rows calls this, so a scroll callback captured for an earlier
   * query cannot append its old tasks under the new state.
   */
  private resetPagination(total: number, loaded: number): void {
    this.renderQueue.clear();
    this.resetLazyLoading();
    this.totalTaskCount = total;
    this.loadedTaskCount = loaded;
    this.isAllTasksLoaded = loaded >= total;
  }

  private resetLazyLoading(): void {
    this.loadedTaskCount = 0;
    this.isAllTasksLoaded = false;
    this.isLoadingMore = false;
    this.cleanupSentinelObserver();
  }

  /** Recalculate visible tasks for current mode + search and update only the list subtree
   * Always does a full rebuild to ensure correct sort order
   * @param resetScroll If true, reset to top of list. If false, preserve scroll position.
   */
  async refreshVisibleList(resetScroll = false): Promise<void> {
    if (this.isDisposed) return;

    const currentGeneration = ++this.refreshGeneration;

    // Cancel any pending debounced refresh - this call takes precedence
    if (this.taskRefreshTimeout) {
      window.clearTimeout(this.taskRefreshTimeout);
      this.taskRefreshTimeout = null;
    }

    // Get saved scroll position (unless reset is requested)
    // This is updated continuously via scroll event listener, so it's always accurate
    const scrollContainer = this.taskListContainer;
    const previousScrollTop = resetScroll ? 0 : this.savedScrollPosition;

    const container = this.contentEl;

    // Yield to main thread to prevent blocking user typing
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    // Abort if another refresh or teardown happened while we yielded
    if (!this.isCurrentRefresh(currentGeneration)) {
      return;
    }

    // Sync dropdown with current sort method
    const sortDropdown = container.querySelector(
      '.sort-dropdown select',
    ) as HTMLSelectElement;
    if (sortDropdown) {
      const currentSortMethod = this.getSortMethod();
      sortDropdown.value = currentSortMethod;
    }

    const mode = this.getViewMode();
    const allTasks = this.tasks ?? [];
    // One classification pass shared by the sort and (when the empty state
    // needs it) the hidden-count pass below — same map, same `now`.
    const classifications = new Map<Task, TaskClassification>();
    let visible = this.transformForView(allTasks, mode, classifications);
    const preSearchCount = visible.length;

    // Apply search filtering. Results are computed locally and only committed
    // once this refresh is confirmed current: a property query can settle
    // after a newer plain or empty query, and must not overwrite its rows,
    // count or error.
    const q = this.getSearchQuery().trim();
    if (q.length > 0) {
      const validationError = Search.getError(q);
      let filtered: Task[];
      let nextSearchError: string | null = validationError;
      if (validationError) {
        filtered = [];
      } else
        try {
          // Replace the per-row Promise.all fan-out with the single-pass bulk
          // filter: property engines re-solve once per unique filter, then the
          // whole tree evaluates synchronously over the task set.
          filtered = await Search.filterTasks(
            visible,
            q,
            this.isCaseSensitive,
            this.plugin.settings,
            this.plugin.propertySearchEngine ?? undefined,
            this.plugin.taskDependencyManager ?? undefined,
          );
        } catch {
          // If there's an error in parsing, fall back to simple search
          const searchQuery = this.isCaseSensitive ? q : q.toLowerCase();
          const searchText = this.isCaseSensitive
            ? (text: string) => text
            : (text: string) => text.toLowerCase();

          filtered = visible.filter((t) => {
            const baseName = t.path.slice(t.path.lastIndexOf('/') + 1);
            // A trailing block anchor is identity, not task content.
            const rawText = t.rawText
              ? splitTrailingBlockAnchor(t.rawText).text
              : '';
            const text = t.text ? splitTrailingBlockAnchor(t.text).text : '';
            return (
              (rawText && searchText(rawText).includes(searchQuery)) ||
              (text && searchText(text).includes(searchQuery)) ||
              (t.path && searchText(t.path).includes(searchQuery)) ||
              (baseName && searchText(baseName).includes(searchQuery))
            );
          });

          // Store the error for display
          nextSearchError = Search.getError(q) || 'Invalid search query';
        }

      if (!this.isCurrentRefresh(currentGeneration)) {
        return;
      }
      visible = filtered;
      this.searchError = nextSearchError;
    } else {
      this.searchError = null;
    }

    if (!this.isCurrentRefresh(currentGeneration)) {
      return;
    }

    // Update search results info
    const searchResultsCount = container.querySelector(
      '.search-results-result-count',
    );
    if (searchResultsCount) {
      searchResultsCount.setText(
        `${visible.length} of ${preSearchCount} task` +
          (preSearchCount === 1 ? '' : 's'),
      );
    }
    this.refreshIssuesSurface(container);

    // Display search error if present
    const searchErrorContainer = container.querySelector(
      '.search-error-container',
    );
    if (this.searchError) {
      if (!searchErrorContainer) {
        const errorContainer = container.createDiv({
          cls: 'search-error-container',
        });
        const errorEl = errorContainer.createDiv({ cls: 'search-error' });
        errorEl.setText(this.searchError);
      }
    } else {
      if (searchErrorContainer) {
        searchErrorContainer.detach();
      }
    }

    // Empty-state guidance UI
    // Check scan status first - show scanning message even when tasks exist
    const isScanning =
      this.plugin.vaultScanner?.shouldShowScanningMessage() ?? false;

    // Check if the initial scan has completed at least once
    const hasCompletedInitialScan =
      this.plugin.vaultScanner?.hasCompletedInitialScan() ?? false;

    // Check if we're in initial load state (before first scan has started)
    // This prevents "No tasks found" from flashing before the scan begins
    const isInitialLoad =
      !isScanning &&
      !hasCompletedInitialScan &&
      visible.length === 0 &&
      allTasks.length === 0;

    if (isScanning || isInitialLoad) {
      // Remove any previous empty-state
      const prevEmpty = container.querySelector('.todoseq-empty-state');
      if (prevEmpty) prevEmpty.detach?.();

      // Show appropriate message based on state
      const emptyCopy = isScanning
        ? {
            title: 'Scanning vault...',
            subtitle: 'Please wait while your tasks are being indexed.',
          }
        : {
            title: 'Loading tasks...',
            subtitle: 'Please wait while your vault is being indexed.',
          };
      const emptyContainer = this.taskListContainer || container;
      renderEmptyStateView(emptyContainer, emptyCopy);

      // Keep toolbar enabled: do not disable or overlay; list remains empty
      if (visible.length === 0) {
        this.cachedVisibleTasks = [];
        this.resetPagination(0, 0);
      }
      return;
    } else if (visible.length === 0) {
      // Clear all existing tasks from the list first
      const taskList = this.taskListContainer?.querySelector(
        'ul.todoseq-task-list',
      );
      if (taskList) {
        taskList.empty();
      }

      // Remove any previous empty-state
      const prevEmpty = container.querySelector('.todoseq-empty-state');
      if (prevEmpty) prevEmpty.detach?.();

      // Build empty message container (below toolbar, above list)
      const emptyContainer = this.taskListContainer || container;
      renderEmptyStateView(
        emptyContainer,
        buildEmptyStateCopy({
          hasAnyTasks: allTasks.length > 0,
          hasSearchQuery: q.length > 0,
          hidden: this.taskListFilter.countHiddenByFilters(
            allTasks,
            mode,
            classifications,
          ),
        }),
      );

      this.cachedVisibleTasks = [];
      this.resetPagination(0, 0);

      // Keep toolbar enabled: do not disable or overlay; list remains empty
      return;
    } else {
      // Remove any empty-state if present
      const prevEmpty = container.querySelector('.todoseq-empty-state');
      if (prevEmpty) prevEmpty.detach?.();
    }

    // Render visible tasks using chunked rendering for performance
    // Ensure list container exists and is the sole place for items
    let list = this.taskListContainer?.querySelector('ul.todoseq-task-list');
    if (!list && this.taskListContainer) {
      list = this.taskListContainer.createEl('ul', {
        cls: 'todoseq-task-list',
      });
    }

    if (list) {
      // Smart diff: reuse existing DOM elements instead of full rebuild
      // This prevents visible flicker when tasks are updated

      // Get all existing elements by their stable ID (path:line[:cellIndex])
      const existingElements = new Map<string, HTMLElement>();
      list.querySelectorAll('li.todoseq-task-item').forEach((el) => {
        const key = this.getRowKeyFromElement(el);
        if (key) {
          existingElements.set(key, el as HTMLElement);
        }
      });

      // Determine which visible tasks to render
      const renderCount = Math.min(visible.length, INITIAL_LOAD_COUNT);
      const toRender = visible.slice(0, renderCount);

      // Build a set of keys we're keeping
      const keepKeys = new Set<string>();
      toRender.forEach((t) => {
        keepKeys.add(getTaskKey(t));
      });

      // Track which elements we've already used this render cycle
      const usedKeys = new Set<string>();

      // Build all elements first (no yields during incremental refresh to
      // prevent flicker), preserving reuse for keys present in the DOM.
      const rows = await this.renderQueue.renderToElements(
        toRender,
        (task) => {
          const key = getTaskKey(task);
          let element: HTMLLIElement;

          if (existingElements.has(key)) {
            // Reuse existing element - but update its content with new task data
            const existingEl = existingElements.get(key);
            if (existingEl) {
              element = existingEl as HTMLLIElement;
              this.updateTaskElementContent(task, element);
              usedKeys.add(key);
            } else {
              element = this.buildTaskListItem(task);
            }
          } else {
            // Create new element (task wasn't in DOM before)
            element = this.buildTaskListItem(task);
          }

          // Update cache with the element (whether reused or new)
          this.taskElementCache.set(task, element);

          return element;
        },
        false, // skip yielding during incremental refresh to prevent flicker
      );

      // Abort if another refresh superseded us while building!
      if (!this.isCurrentRefresh(currentGeneration)) {
        return;
      }

      // In-place keyed reconcile (see dom-reconcile.ts): the list element is
      // never replaced, unchanged rows keep their DOM node (no re-layout),
      // stale rows are detached, and changed/new rows are placed with
      // minimal insertBefore calls. The previous double-buffer swap
      // (cloneNode + replaceChild) re-parented every row on every refresh,
      // forcing a whole-list relayout per keystroke.
      reconcileRowsInPlace(list as HTMLElement, rows, (child) => {
        // Only task rows participate — anything else in the list (e.g.
        // the lazy-load sentinel, removed later by resetLazyLoading)
        // never counts as stale.
        const key = this.getRowKeyFromElement(child);
        return key !== null && !keepKeys.has(key);
      });

      // Update lazy loading state
      this.resetPagination(visible.length, renderCount);

      // Set up sentinel observer for lazy loading if there are more tasks
      if (!this.isAllTasksLoaded) {
        this.setupSentinelObserver();
      }
    }

    // Cache visible tasks
    this.cachedVisibleTasks = visible;

    // Restore scroll position (unless reset was requested)
    if (!resetScroll && scrollContainer) {
      scrollContainer.scrollTop = previousScrollTop;
    }
  }

  // Obsidian lifecycle methods for view open: keyed, minimal render
  async onOpen() {
    // The host may reuse this view instance; start a fresh lifetime.
    this.isDisposed = false;
    this.refreshGeneration++;

    const container = this.contentEl;
    container.empty();
    container.addClass('todoseq-panel');

    // Toolbar
    this.buildToolbar(container);

    // Create scrollable container for task list
    this.taskListContainer = container.createDiv({
      cls: 'todoseq-task-list-container',
    });

    // Set up scroll event listener to continuously track scroll position
    // This ensures scroll position is preserved across refreshes
    this.scrollEventListener = () => {
      if (this.taskListContainer) {
        this.savedScrollPosition = this.taskListContainer.scrollTop;
      }
    };
    this.taskListContainer.addEventListener('scroll', this.scrollEventListener);

    // Detect if this view is in the main tab area (not sidebar) and apply
    // the matching treatment (page margins, readable line length cap,
    // background context menu). Re-run on layout changes below so a leaf
    // moved between a sidebar and the main area updates too.
    this.refreshMainTabState();

    // Create aria-live region for screen reader announcements
    this.ariaLiveRegion = container.createDiv({
      attr: {
        role: 'status',
        'aria-live': 'polite',
        'aria-atomic': 'true',
        class: 'sr-only',
      },
    });

    // Setup search suggestions dropdown
    this.setupSearchSuggestions();

    // Initial list render (preserves focus since toolbar/input already exists)
    await this.refreshVisibleList();

    // Set up ResizeObserver to detect when panel becomes visible from collapsed
    this.setupVisibilityObserver();

    // Initialize drag-and-drop handler for task items
    this.taskDragDropHandler = new TaskDragDropHandler(
      this.app,
      this.plugin,
      container,
    );
    this.taskDragDropHandler.initialize({
      onGetTask: (path: string, line: number) =>
        this.tasks.find((t) => t.path === path && t.line === line),
    });

    // Keyboard shortcuts: Slash to focus search, Esc to clear
    const input: HTMLInputElement | null = this.searchInputEl ?? null;
    const keyHandler = (evt: KeyboardEvent) => {
      const active = window.activeDocument.activeElement as HTMLElement | null;
      const isTyping =
        !!active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          (active as unknown as { isContentEditable?: boolean })
            .isContentEditable === true);

      if (evt.key === '/' && !evt.metaKey && !evt.ctrlKey && !evt.altKey) {
        if (!isTyping && input) {
          evt.preventDefault();
          input.focus();
          input.select();
        }
      }

      if (evt.key === 'Escape') {
        if (active === input && input) {
          evt.preventDefault();
          input.value = '';
          this.setSearchQuery('');
          this.updateSaveSearchBtnVisibility('');
          void this.refreshVisibleList(); // re-render cleared without losing focus context
          queueMicrotask(() => input.blur());
        }
      }
    };

    // Save references for cleanup
    this._searchKeyHandler = keyHandler;
    window.addEventListener('keydown', keyHandler);
  }

  /**
   * Detect if this view's leaf is in the main tab area (not sidebar)
   */
  private isLeafInMainTab(): boolean {
    try {
      const root = this.leaf.getRoot();
      const container = (root as unknown as { containerEl: HTMLElement })
        .containerEl;
      return container.classList.contains('mod-root');
    } catch {
      return false;
    }
  }

  /**
   * Check whether Obsidian's readable line length setting is enabled
   * getConfig returns boolean when set via boolean, string when set via string
   */
  private getReadableLineLengthEnabled(): boolean {
    try {
      const vault = this.app.vault as unknown as {
        getConfig: (key: string) => unknown;
      };
      const val = vault.getConfig('readableLineLength');
      return val === true || val === 'true';
    } catch {
      return false;
    }
  }

  /**
   * Update the readable line length CSS class based on Obsidian's setting
   */
  private updateReadableLineLength(): void {
    try {
      this.contentEl.toggleClass(
        'todoseq-readable-line-length',
        this.getReadableLineLengthEnabled(),
      );
    } catch {
      // Config API may not be available
    }
  }

  /**
   * Re-evaluate whether this leaf sits in the main tab area and apply or
   * remove the main-tab treatment accordingly. Runs on open and on every
   * layout change, so a leaf dragged between a sidebar and the main area
   * picks up (or drops) the page margins, line-length cap, and background
   * context menu.
   */
  private refreshMainTabState(): void {
    const wasMainTab = this.isInMainTab;
    this.isInMainTab = this.isLeafInMainTab();
    this.contentEl.toggleClass('todoseq-is-main-tab', this.isInMainTab);

    if (this.isInMainTab) {
      this.updateReadableLineLength();
      this.setupLayoutAndConfigListeners();
      this.setupBackgroundContextMenu();
    } else if (wasMainTab) {
      // Moved back into a sidebar: drop the readable-line class so the panel
      // returns to full sidebar width. Listeners and the context-menu
      // listener stay registered so the view keeps working if the leaf is
      // moved to the main area again.
      this.contentEl.removeClass('todoseq-readable-line-length');
    }
  }

  /**
   * Track changes to Obsidian's readable line length setting by listening
   * for layout changes and re-checking when our tab gains focus.
   */
  private setupLayoutAndConfigListeners(): void {
    // Re-registration happens whenever the leaf re-enters a main tab; guard
    // against stacking duplicate subscriptions.
    if (this.layoutChangeObserver || this.activeLeafObserver) {
      return;
    }
    const check = () => {
      this.refreshMainTabState();
    };

    this.layoutChangeObserver = this.app.workspace.on('layout-change', check);

    // Re-check the config when our tab becomes active (catches setting
    // changes made from other tabs without polling or DOM observation)
    this.activeLeafObserver = this.app.workspace.on(
      'active-leaf-change',
      (leaf) => {
        if (leaf === this.leaf) {
          check();
        }
      },
    );
  }

  /**
   * Set up background context menu for toggling readable line length
   * Only active when view is in a main tab
   */
  private setupBackgroundContextMenu(): void {
    // Detach the previously registered handler *before* overwriting the field.
    // Reading the field after the assignment gives the new handler, which was
    // never added — so the old one survived and every re-registration stacked
    // another listener.
    const previous = this.backgroundContextMenuHandler;
    if (previous) {
      this.contentEl.removeEventListener('contextmenu', previous);
    }

    this.backgroundContextMenuHandler = (evt: MouseEvent) => {
      const target = evt.target as HTMLElement;

      // If right-clicking on a task item, let the task context menu handle it
      if (target.closest('.todoseq-task-item')) return;

      // Don't interfere with inputs and toolbar interactions
      if (target.closest('input, textarea, .todoseq-toolbar')) {
        return;
      }

      evt.preventDefault();

      const vault = this.app.vault as unknown as {
        setConfig: (key: string, value: unknown) => void;
      };
      const isEnabled = this.getReadableLineLengthEnabled();

      const menu = new Menu();
      menu.addItem((item) => {
        item.setTitle('Readable line length');
        item.setChecked(isEnabled);
        item.onClick(() => {
          vault.setConfig('readableLineLength', !isEnabled);
          this.updateReadableLineLength();
        });
      });
      menu.showAtPosition({ x: evt.clientX, y: evt.clientY });
    };

    // Re-registration must not stack duplicate listeners (this method runs
    // again whenever the leaf re-enters a main tab).
    this.contentEl.addEventListener(
      'contextmenu',
      this.backgroundContextMenuHandler,
    );
  }

  private renderTaskTextWithLinks(task: Task, parent: HTMLElement): void {
    this.taskItemRenderer.renderTaskTextWithLinks(task, parent);
  }

  // Open the source file in the vault where the task is declared, honoring Obsidian default-like modifiers.
  // Behavior:
  // - Default click (no modifiers): navigate to existing tab or open in new tab.
  // - Cmd (mac) / Ctrl (win/linux) click, or Middle-click: open in new tab.
  // - Shift-click: open in split.
  // - Alt-click: pin the target leaf after opening.
  // Additionally: Never open pages in the TODOseq tab (ensure this on mobile too).
  async openTaskLocation(evt: MouseEvent, task: Task) {
    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) return;

    const { workspace } = this.app;
    const isMac = Platform.isMacOS;
    const isMiddle = evt.button === 1;
    const metaOrCtrl = isMac ? evt.metaKey : evt.ctrlKey;

    // Helpers
    const isMarkdownLeaf = (
      leaf: WorkspaceLeaf | null | undefined,
    ): boolean => {
      if (!leaf) return false;
      if (leaf.view instanceof MarkdownView) return true;
      return leaf.view?.getViewType?.() === 'markdown';
    };
    const isTodoSeqLeaf = (leaf: WorkspaceLeaf | null | undefined): boolean => {
      if (!leaf) return false;
      return leaf.view instanceof TaskListView;
    };
    const findExistingLeafForFile = (): WorkspaceLeaf | null => {
      const leaves = workspace.getLeavesOfType('markdown');
      for (const leaf of leaves) {
        if (isTodoSeqLeaf(leaf)) continue;
        if (leaf.view instanceof MarkdownView) {
          const openFile = leaf.view.file;
          if (openFile && openFile.path === file.path) {
            return leaf;
          }
        }
      }
      return null;
    };
    const forceNewTab = isMiddle || metaOrCtrl;
    const doSplit = evt.shiftKey;

    let targetLeaf: WorkspaceLeaf | null = null;

    // Get current active leaf and check if it's a markdown view
    const currentActiveLeaf = workspace.getLeaf(false);
    const isCurrentActiveMarkdown =
      currentActiveLeaf && isMarkdownLeaf(currentActiveLeaf);

    // Check if file is already open
    const existingLeafForFile = findExistingLeafForFile();
    const isFileAlreadyOpen = existingLeafForFile !== null;

    // Shift-click: Always open new tab in split pane, even if already open
    if (doSplit) {
      targetLeaf = workspace.getLeaf('split');
      // For shift-click, we should ALWAYS use the split leaf, even if it's not perfect
      // Don't fall back to existing leaves - this ensures the page opens in the split
    }
    // Cmd/Ctrl-click: Always open new tab, even if page is already open
    else if (forceNewTab) {
      targetLeaf = workspace.getLeaf('tab');
      // For cmd/ctrl-click, we should ALWAYS use the new tab, even if it's not perfect
      // Don't fall back to existing leaves - this ensures the page opens in the new tab
    }
    // Default click: Order of preference
    // 1. Bring page into focus if already open
    // 2. Reuse existing open tab to display new page
    // 3. Open in current active tab if it's markdown
    // 4. Open new tab if no pages already open
    else {
      // Priority 1: If file is already open, focus it
      if (isFileAlreadyOpen) {
        targetLeaf = existingLeafForFile;
      }
      // Priority 2: Reuse existing markdown leaf (any leaf, not just same file)
      else {
        const allLeaves = workspace.getLeavesOfType('markdown');
        for (const leaf of allLeaves) {
          if (isMarkdownLeaf(leaf) && !isTodoSeqLeaf(leaf)) {
            targetLeaf = leaf;
            break;
          }
        }
        // Priority 3: If current active tab is markdown, use it
        if (!targetLeaf && isCurrentActiveMarkdown) {
          targetLeaf = currentActiveLeaf;
        }
        // Priority 4: Create new tab
        if (!targetLeaf) {
          targetLeaf = workspace.getLeaf('tab');
          // Guard against TODOseq leaf
          if (isTodoSeqLeaf(targetLeaf)) {
            const allLeaves = workspace.getLeavesOfType('markdown');
            for (const leaf of allLeaves) {
              if (isMarkdownLeaf(leaf) && !isTodoSeqLeaf(leaf)) {
                targetLeaf = leaf;
                break;
              }
            }
            // If still no good leaf, create regular tab
            if (isTodoSeqLeaf(targetLeaf) || !isMarkdownLeaf(targetLeaf)) {
              targetLeaf = workspace.getLeaf('tab');
            }
          }
        }
      }
    }

    if (!targetLeaf) {
      // Fallback to creating a new tab if somehow targetLeaf is null
      targetLeaf = workspace.getLeaf('tab');
    }
    await targetLeaf.openFile(file);

    if (evt.altKey) {
      try {
        (
          targetLeaf as {
            setPinned?: (pinned: boolean) => void;
          }
        ).setPinned?.(true);
      } catch {
        /* ignore */
      }
      try {
        (targetLeaf as { pinned?: boolean }).pinned = true;
      } catch {
        /* ignore */
      }
    }

    // Check if the correct file was successfully opened before navigation
    // This prevents navigation to invalid pages when Obsidian doesn't support
    // certain file types (e.g., .org files)
    const isFileOpenSuccessfully =
      targetLeaf.view instanceof MarkdownView &&
      targetLeaf.view.file &&
      targetLeaf.view.file.path === task.path;

    if (!isFileOpenSuccessfully) {
      console.debug(
        `TODOseq: File '${task.path}' was not successfully opened. The file type may not be supported by Obsidian.`,
      );
      return;
    }

    const markdownView = targetLeaf.view as MarkdownView;
    const editor = markdownView.editor;
    const lineContent = editor.getLine(task.line);
    const pos = { line: task.line, ch: lineContent.length };
    editor.setCursor(pos);
    try {
      (
        markdownView as unknown as {
          setEphemeralState?: (state: { line: number; col: number }) => void;
        }
      ).setEphemeralState?.({ line: task.line, col: lineContent.length });
    } catch {
      // Ignore if ephemeral state is not available
    }
    editor.scrollIntoView({ from: pos, to: pos }, true);

    if (targetLeaf) {
      await workspace.revealLeaf(targetLeaf);
    }

    // Collapse right side panel on mobile after opening task
    if (Platform.isMobile) {
      workspace.rightSplit.collapse();
    }
  }

  /**
   * Update the context menu configuration when settings change.
   */
  updateContextMenuConfig(): void {
    if (this.taskContextMenu) {
      this.taskContextMenu.updateConfig({
        weekStartsOn: this.plugin.settings.weekStartsOn,
        migrateToTodayState: this.plugin.settings.migrateToTodayState,
        enforceBlockedTasks: this.plugin.settings.enforceBlockedTasks,
        taskWriter: this.plugin.taskEditor,
        dependencyManager: this.plugin.taskDependencyManager,
        // Settings updates rebuild this object. Omitting the coordinator here
        // left the dependency menu reporting "not ready" after any settings
        // change for the rest of the session.
        taskUpdateCoordinator: this.plugin.taskUpdateCoordinator,
      });
    }
  }

  /**
   * Update settings when plugin settings change.
   * This ensures the task list view uses the latest keyword and state transition settings.
   */
  updateSettings(): void {
    // Get keyword manager from vaultScanner (single source of truth)
    this.keywordManager = (
      this.plugin as TodoTracker & { vaultScanner: VaultScanner }
    ).vaultScanner.getKeywordManager();

    // Keep our stored coordinator reference in sync with the plugin.
    // The coordinator is normally set once during onload, but re-syncing here
    // guards against any future reload paths that swap the coordinator.
    this.taskUpdateCoordinator = this.plugin.taskUpdateCoordinator;

    // Use the shared state transition manager from the coordinator
    this.stateManager = getStateTransitionManager(
      this.plugin.taskUpdateCoordinator,
      this.keywordManager,
      this.plugin.settings?.stateTransitions,
    );

    // Menu builder now directly accesses the plugin's keyword manager, so no need to recreate it

    // Update task list filter with new keyword manager
    this.taskListFilter = new TaskListFilter(this.plugin, this.keywordManager);

    // Update task item renderer with new keyword manager and state manager
    this.taskItemRenderer = new TaskItemRenderer(
      () => this.keywordManager,
      () => this.stateManager,
      () => this.menuBuilder,
      (task, newState) => this.updateTaskState(task, newState),
      (task) => this.openTaskLocationForRenderer(task),
      (task, evt, host) =>
        this.taskContextMenu.showAtMouseEvent(task, evt, host),
      () => this.plugin?.taskStateManager ?? null,
      () => this.plugin?.taskDependencyManager ?? null,
    );

    // Recreate context menu with updated task state manager reference
    this.taskContextMenu = new TaskContextMenu(
      {
        onGoToTask: (task) => this.openTaskLocationForRenderer(task),
        onCopyTask: (task) => {
          // Look up the fresh task from the current tasks array to get the latest state
          const freshTask = this.tasks.find(
            (t) => t.path === task.path && t.line === task.line,
          );
          if (freshTask) {
            void this.copyTaskToClipboard(freshTask);
          }
        },
        onCopyTaskToToday: async (task) => {
          // Look up the fresh task from the current tasks array to get the latest state
          const freshTask = this.tasks.find(
            (t) => t.path === task.path && t.line === task.line,
          );
          if (freshTask) {
            await this.copyTaskToToday(freshTask);
          }
        },
        onMoveTaskToToday: async (task) => {
          // Look up the fresh task from the current tasks array to get the latest state
          const freshTask = this.tasks.find(
            (t) => t.path === task.path && t.line === task.line,
          );
          if (freshTask) {
            await this.moveTaskToToday(freshTask);
          }
        },
        onMigrateTaskToToday: async (task) => {
          // Look up the fresh task from the current tasks array to get the latest state
          const freshTask = this.tasks.find(
            (t) => t.path === task.path && t.line === task.line,
          );
          if (freshTask) {
            await this.migrateTaskToToday(freshTask);
          }
        },
        ...this.getContextMenuSharedCallbacks(),
      },
      {
        weekStartsOn: this.plugin.settings.weekStartsOn,
        migrateToTodayState: this.plugin.settings.migrateToTodayState,
        enforceBlockedTasks: this.plugin.settings.enforceBlockedTasks,
        taskWriter: this.plugin.taskEditor,
        dependencyManager: this.plugin.taskDependencyManager,
        taskUpdateCoordinator: this.plugin.taskUpdateCoordinator,
      },
      this.plugin.app,
      this.taskStateManager,
    );

    // Refresh visible list to ensure all elements are using the updated settings
    void this.refreshVisibleList().catch((error) => {
      new Notice('Failed to refresh task list');
      console.error('Error refreshing task list:', error);
    });

    // Update context menu configuration
    this.updateContextMenuConfig();
  }

  // Cleanup listeners
  async onClose() {
    // Invalidate every pending refresh before teardown: late search results
    // must not touch a closed view's DOM, cache or pagination.
    this.isDisposed = true;
    this.refreshGeneration++;

    const handler = this._searchKeyHandler;
    if (handler) {
      window.removeEventListener('keydown', handler);
      this._searchKeyHandler = undefined;
    }

    // Cleanup search history debounce timer
    if (this.searchHistoryDebounceTimer) {
      window.clearTimeout(this.searchHistoryDebounceTimer);
      this.searchHistoryDebounceTimer = null;
    }

    // Cleanup search refresh debounce timer
    if (this.searchRefreshDebounceTimer) {
      window.clearTimeout(this.searchRefreshDebounceTimer);
      this.searchRefreshDebounceTimer = null;
    }

    // Cleanup task refresh debounce timer
    if (this.taskRefreshTimeout) {
      window.clearTimeout(this.taskRefreshTimeout);
      this.taskRefreshTimeout = null;
    }

    // Cleanup settings save debounce timer
    if (this.settingsDebounceTimer) {
      window.clearTimeout(this.settingsDebounceTimer);
      this.settingsDebounceTimer = null;
    }

    // Cleanup suggestion dropdowns
    if (this.optionsDropdown) {
      this.optionsDropdown.cleanup();
      this.optionsDropdown = null;
    }
    if (this.suggestionDropdown) {
      this.suggestionDropdown.cleanup();
      this.suggestionDropdown = null;
    }

    // Cleanup task context menu
    if (this.taskContextMenu) {
      this.taskContextMenu.cleanup();
    }

    // Cleanup drag-and-drop handler
    if (this.taskDragDropHandler) {
      this.taskDragDropHandler.destroy();
      this.taskDragDropHandler = null;
    }

    // Unsubscribe from state manager
    if (this.unsubscribeFromStateManager) {
      this.unsubscribeFromStateManager();
      this.unsubscribeFromStateManager = null;
    }

    // Cleanup layout-change and active-leaf-change listeners
    if (this.layoutChangeObserver) {
      this.app.workspace.offref(this.layoutChangeObserver);
      this.layoutChangeObserver = null;
    }
    if (this.activeLeafObserver) {
      this.app.workspace.offref(this.activeLeafObserver);
      this.activeLeafObserver = null;
    }

    // Cleanup background context menu
    if (this.backgroundContextMenuHandler) {
      this.contentEl.removeEventListener(
        'contextmenu',
        this.backgroundContextMenuHandler,
      );
      this.backgroundContextMenuHandler = null;
    }

    // Cleanup history selection listener
    if (this.historySelectHandler) {
      window.removeEventListener(
        'todoseq:history-select',
        this.historySelectHandler,
      );
      this.historySelectHandler = null;
    }

    // Cleanup ResizeObserver
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    // Cleanup sentinelObserver (property typed as IntersectionObserver but scroll handler is used instead)
    if (this.sentinelObserver) {
      this.sentinelObserver.disconnect();
      this.sentinelObserver = null;
    }

    // Cleanup scroll event listener and sentinel observer
    this.cleanupSentinelObserver();

    // Cleanup scroll position tracking listener
    if (this.taskListContainer && this.scrollEventListener) {
      this.taskListContainer.removeEventListener(
        'scroll',
        this.scrollEventListener,
      );
    }
    this.scrollEventListener = null;
    this.lazyLoadScrollHandler = null;

    // Clear task element cache
    this.taskElementCache.clear();
    this.renderQueue.clear();

    this.searchInputEl = null;
    this.saveSearchBtn = null;
    this.taskListContainer = null;
    this.issuesIndicatorEl = null;
    this.issuesPanelEl = null;
    this.issuesPanelOpen = false;
    await super.onClose?.();
  }

  /**
   * Set up ResizeObserver to detect when panel becomes visible from collapsed
   */
  private setupVisibilityObserver(): void {
    if (!this.contentEl) return;

    // Initialize visibility state
    const rect = this.contentEl.getBoundingClientRect();
    this.wasPanelVisible = rect.width > 0 && rect.height > 0;

    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        const isNowVisible = width > 0 && height > 0;

        // Panel went from hidden to visible - refresh the list
        if (isNowVisible && !this.wasPanelVisible) {
          void this.refreshVisibleList().catch((error) => {
            new Notice('Failed to refresh task list');
            console.error('Error refreshing task list:', error);
          });
        }

        this.wasPanelVisible = isNowVisible;
      }
    });

    this.resizeObserver.observe(this.contentEl);
  }
}
