import { ItemView, WorkspaceLeaf, Notice } from 'obsidian';
import { TASK_VIEW_ICON } from '../../utils/constants';
import { Task, DateRepeatInfo, WarningPeriodInfo } from '../../types/task';
import { TaskClassification } from '../../utils/task-sort';
import { SavedSearch } from '../../settings/settings-types';
import { StateMenuBuilder } from '../components/state-menu-builder';
import type { TaskContextMenu } from '../components/task-context-menu';
import type TodoTracker from '../../main';
import { KeywordManager } from '../../utils/keyword-manager';
import { ownerDocumentOf } from '../../utils/element-context';
import { VaultScanner } from '../../services/vault-scanner';
import type { TaskStateTransitionManager } from '../../services/task-state-transition-manager';
import {
  getStateTransitionManager,
  TaskUpdateCoordinator,
  type TaskUpdateOutcome,
} from '../../services/task-update-coordinator';
import { TaskStateManager } from '../../services/task-state-manager';
import { TaskItemRenderer } from './task-item-renderer';
import { TaskDragDropHandler } from './task-drag-drop';
import {
  TaskListFilter,
  TaskListViewMode,
  SortMethod,
} from './task-list-filter';
import { TaskIssuesSurface } from './task-issues-surface';
import { SearchSuggestionsController } from './search-suggestions';
import { TaskListToolbar } from './task-list-toolbar';
import {
  TaskListTaskActions,
  createTaskListContextMenu,
} from './task-list-task-actions';
import { TaskListNavigation } from './task-list-navigation';
import { TaskListMainTab } from './task-list-main-tab';
import { TaskListRenderer } from './task-list-renderer';
import { TaskListKeyboardInset } from './task-list-keyboard-inset';
import { SavedSearchesController } from './saved-searches';

export type { TaskListViewMode, SortMethod } from './task-list-filter';

export class TaskListView extends ItemView {
  static viewType = 'todoseq-view';

  tasks: Task[];
  private defaultViewMode: TaskListViewMode;
  private defaultSortMethod: SortMethod;
  private readonly toolbar: TaskListToolbar;
  private _searchKeyHandler: ((e: KeyboardEvent) => void) | undefined;
  private isCaseSensitive = false;
  private readonly searchSuggestions: SearchSuggestionsController;
  private readonly savedSearches: SavedSearchesController;
  private taskListContainer: HTMLElement | null = null;
  private readonly issuesSurface: TaskIssuesSurface;
  private ariaLiveRegion: HTMLElement | null = null;
  private unsubscribeFromStateManager: (() => void) | null = null;
  private wasPanelVisible = false;
  private resizeObserver: ResizeObserver | null = null;
  private keyboardInset: TaskListKeyboardInset | null = null;
  private readonly renderer: TaskListRenderer;

  // Scroll position tracking for preserving scroll across refreshes
  private savedScrollPosition = 0;
  private scrollEventListener: (() => void) | null = null;

  // Menu builder for state management
  private menuBuilder: StateMenuBuilder;

  // Task context menu (right-click on task items)
  private taskContextMenu: TaskContextMenu;

  // Task item renderer for single task DOM elements
  private taskItemRenderer: TaskItemRenderer;

  // Drag-and-drop handler for task items
  private taskDragDropHandler: TaskDragDropHandler | null = null;

  // Task state refresh debounce timer (class property for cleanup)
  private taskRefreshTimeout: number | null = null;
  private readonly TASK_REFRESH_DEBOUNCE_MS = 150;

  // Task list filter for filtering and sorting
  private taskListFilter: TaskListFilter;

  // Main-tab rendering (page margins, readable line length, background menu)
  private readonly mainTab: TaskListMainTab;
  private readonly taskNavigation: TaskListNavigation;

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
  private readonly taskActions: TaskListTaskActions;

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
    this.plugin = plugin;
    // Capture the coordinator from the plugin (set by PluginLifecycleManager).
    // Mirrors how this.taskStateManager is passed explicitly via the constructor.
    this.taskUpdateCoordinator = plugin.taskUpdateCoordinator;
    this.stateManager = getStateTransitionManager(
      plugin.taskUpdateCoordinator,
      keywordManager,
      plugin.settings?.stateTransitions,
    );
    this.menuBuilder = new StateMenuBuilder(plugin);
    this.taskActions = new TaskListTaskActions({
      getPlugin: () => this.plugin,
      getCoordinator: () => this.taskUpdateCoordinator,
      getStateManager: () => this.stateManager,
      getTaskStateManager: () => this.taskStateManager,
    });
    // Create context menu for task items (right-click actions)
    this.taskContextMenu = createTaskListContextMenu(this.taskActions, {
      getPlugin: () => this.plugin,
      getTasks: () => this.tasks,
      getTaskStateManager: () => this.taskStateManager,
      openTask: (task) => this.openTaskLocationForRenderer(task),
    });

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
    this.renderer = new TaskListRenderer({
      getPlugin: () => this.plugin,
      getContentEl: () => this.contentEl,
      getTaskListContainer: () => this.taskListContainer,
      getTasks: () => this.tasks,
      getViewMode: () => this.getViewMode(),
      getSortMethod: () => this.getSortMethod(),
      getSearchQuery: () => this.getSearchQuery(),
      isCaseSensitive: () => this.isCaseSensitive,
      getSavedScrollPosition: () => this.savedScrollPosition,
      transformForView: (tasks, mode, outClassifications) =>
        this.transformForView(tasks, mode, outClassifications),
      countHiddenByFilters: (tasks, mode, classifications) =>
        this.taskListFilter.countHiddenByFilters(tasks, mode, classifications),
      refreshIssuesSurface: (container) => this.refreshIssuesSurface(container),
      buildTaskListItem: (task) =>
        this.taskItemRenderer.buildTaskListItem(task),
      updateTaskElementContent: (task, element) =>
        this.taskItemRenderer.updateTaskElementContent(task, element),
      isDisposed: () => this.isDisposed,
      currentGeneration: () => this.refreshGeneration,
      beginRefresh: () => ++this.refreshGeneration,
      isCurrentRefresh: (generation) =>
        !this.isDisposed && this.refreshGeneration === generation,
      cancelPendingTaskRefresh: () => {
        if (this.taskRefreshTimeout) {
          window.clearTimeout(this.taskRefreshTimeout);
          this.taskRefreshTimeout = null;
        }
      },
    });
    this.issuesSurface = new TaskIssuesSurface({
      getManager: () => this.plugin.taskDependencyManager,
      getTasks: () => this.tasks,
      openTask: (task) => this.openTaskLocationForRenderer(task),
    });
    this.searchSuggestions = new SearchSuggestionsController({
      app: plugin.app,
      getPlugin: () => this.plugin,
      getInput: () => this.toolbar.getSearchInput(),
      getContentEl: () => this.contentEl,
      getTasks: () => this.tasks,
      getViewMode: () => this.getViewMode(),
      getCaseSensitive: () => this.isCaseSensitive,
      setCaseSensitive: (value) => {
        this.isCaseSensitive = value;
      },
      getSearchQuery: () => this.getSearchQuery(),
      setSearchQuery: (q) => this.setSearchQuery(q),
      refreshVisibleList: () => this.refreshVisibleList(),
      applySavedSearch: (search) => this.applySavedSearch(search),
      openEditSavedSearch: (search) => this.openEditSavedSearchDialog(search),
      deleteSavedSearch: (search) => this.deleteSavedSearch(search),
      openSaveSearch: (query) => this.openSaveSearchDialog(query),
    });
    this.savedSearches = new SavedSearchesController({
      app: plugin.app,
      getPlugin: () => this.plugin,
      getDialogHostDocument: () => this.dialogHostDocument,
      getSearchInputValue: () => this.toolbar.getSearchInput()?.value,
      getSearchQuery: () => this.getSearchQuery(),
      getSaveSearchBtn: () => this.toolbar.getSaveSearchBtn(),
      getViewMode: () => this.getViewMode(),
      getSortMethod: () => this.getSortMethod(),
      getCaseSensitive: () => this.isCaseSensitive,
      setSavedSearchesInDropdown: (savedSearches) =>
        this.searchSuggestions.refreshSavedSearches(savedSearches),
    });
    this.toolbar = new TaskListToolbar({
      getPlugin: () => this.plugin,
      getViewMode: () => this.getViewMode(),
      setViewMode: (mode) => this.setViewMode(mode),
      getSortMethod: () => this.getSortMethod(),
      setSortMethod: (method) => this.setSortMethod(method),
      getSearchQuery: () => this.getSearchQuery(),
      setSearchQuery: (q) => this.setSearchQuery(q),
      getCaseSensitive: () => this.isCaseSensitive,
      setCaseSensitive: (value) => {
        this.isCaseSensitive = value;
      },
      refreshVisibleList: (resetScroll) => this.refreshVisibleList(resetScroll),
      updateSettings: () => this.updateSettings(),
      handleSearchHistoryDebounce: (query) =>
        this.searchSuggestions.handleSearchHistoryDebounce(query),
      captureSearchToHistory: (query) =>
        this.searchSuggestions.captureSearchToHistory(query),
      isAnyDropdownVisible: () => this.searchSuggestions.isAnyDropdownVisible(),
      debouncedSaveSettings: () =>
        this.searchSuggestions.debouncedSaveSettings(),
      onSaveSearchClick: (query) =>
        this.savedSearches.handleSaveButtonClick(query),
      updateSaveSearchBtnVisibility: (query) =>
        this.updateSaveSearchBtnVisibility(query),
      mountIssuesSurface: (toolbar, indicatorHost) =>
        this.issuesSurface.mount(toolbar, indicatorHost),
    });
    this.mainTab = new TaskListMainTab({
      getApp: () => this.app,
      getLeaf: () => this.leaf,
      getContentEl: () => this.contentEl,
    });
    this.taskNavigation = new TaskListNavigation({
      app: plugin.app,
      isOwnView: (view) => view instanceof TaskListView,
    });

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
    this.toolbar.build(container);
  }

  private refreshIssuesSurface(container: HTMLElement): void {
    this.issuesSurface.refresh(container);
  }

  /** Open the Task List issue panel from the command palette. */
  async showTaskIssues(): Promise<void> {
    this.issuesSurface.showTaskIssues();
  }

  /** Setup search suggestion dropdowns for prefix filter autocomplete */
  private setupSearchSuggestions(): void {
    this.searchSuggestions.setup();
  }

  /**
   * Apply a saved search - sets query, view mode, sort method, and future task sorting
   */
  private async applySavedSearch(search: SavedSearch): Promise<void> {
    const searchInputEl = this.toolbar.getSearchInput();
    if (!searchInputEl) return;

    // Set the search query
    searchInputEl.value = search.query;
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
    const searchInputEl = this.toolbar.getSearchInput();
    if (searchInputEl) {
      searchInputEl.value = query;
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
    const searchInputEl = this.toolbar.getSearchInput();
    if (searchInputEl) {
      searchInputEl.value = '';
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
    this.savedSearches.openSaveDialog(prefilledQuery);
  }

  /**
   * Open edit dialog for an existing saved search
   */
  private openEditSavedSearchDialog(search: SavedSearch): void {
    this.savedSearches.openEditDialog(search);
  }

  /**
   * Delete a saved search after confirmation via Obsidian ConfirmationModal
   */
  private deleteSavedSearch(search: SavedSearch, onDeleted?: () => void): void {
    this.savedSearches.deleteSavedSearch(search, onDeleted);
  }

  /**
   * Update save button visibility and active saved search indicator
   */
  private updateSaveSearchBtnVisibility(query: string): void {
    this.savedSearches.updateSaveBtnVisibility(query);
  }

  /**
   * Handle priority change from context menu.
   * Uses TaskUpdateCoordinator for optimistic UI updates.
   */
  private getContextMenuSharedCallbacks() {
    return this.taskActions.getContextMenuSharedCallbacks();
  }

  private async handleContextMenuPriorityChange(
    task: Task,
    priority: 'high' | 'med' | 'low' | null,
  ): Promise<void> {
    await this.taskActions.handlePriorityChange(task, priority);
  }

  private async handleContextMenuScheduledDateChange(
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<void> {
    await this.taskActions.handleScheduledDateChange(
      task,
      date,
      repeat,
      warningPeriod,
    );
  }

  private async handleContextMenuDeadlineDateChange(
    task: Task,
    date: Date | null,
    repeat?: DateRepeatInfo | null,
    warningPeriod?: WarningPeriodInfo | null,
  ): Promise<void> {
    await this.taskActions.handleDeadlineDateChange(
      task,
      date,
      repeat,
      warningPeriod,
    );
  }

  private async updateTaskState(
    task: Task,
    nextState: string,
  ): Promise<TaskUpdateOutcome | void> {
    return this.taskActions.updateTaskState(task, nextState);
  }

  /**
   * Update the task list and refresh the search suggestions dropdown
   * @param tasks New task list
   */
  public updateTasks(tasks: Task[]): void {
    this.tasks = tasks;
    // Update the dropdowns' task reference so they use the latest tasks
    this.searchSuggestions.updateTasks(tasks);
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

  private async loadMoreTasks(): Promise<void> {
    await this.renderer.loadMoreTasks();
  }

  /** Recalculate visible tasks for current mode + search and update only the list subtree */
  async refreshVisibleList(resetScroll = false): Promise<void> {
    await this.renderer.refreshVisibleList(resetScroll);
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

    // Keep the Task List's content area above the mobile soft keyboard.
    // The phone sidebar is not resized by the keyboard, so the panel measures
    // the covered part itself (no-op on desktop and when already accounted for).
    this.keyboardInset = new TaskListKeyboardInset(container);
    this.keyboardInset.attach();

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
    const input: HTMLInputElement | null = this.toolbar.getSearchInput();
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

  private refreshMainTabState(): void {
    this.mainTab.refreshMainTabState();
  }

  private setupBackgroundContextMenu(): void {
    this.mainTab.setupBackgroundContextMenu();
  }

  private renderTaskTextWithLinks(task: Task, parent: HTMLElement): void {
    this.taskItemRenderer.renderTaskTextWithLinks(task, parent);
  }

  async openTaskLocation(evt: MouseEvent, task: Task): Promise<void> {
    await this.taskNavigation.openTaskLocation(evt, task);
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
    this.taskContextMenu = createTaskListContextMenu(this.taskActions, {
      getPlugin: () => this.plugin,
      getTasks: () => this.tasks,
      getTaskStateManager: () => this.taskStateManager,
      openTask: (task) => this.openTaskLocationForRenderer(task),
    });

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

    // Cleanup toolbar timers and element references
    this.toolbar.cleanup();

    // Cleanup task refresh debounce timer
    if (this.taskRefreshTimeout) {
      window.clearTimeout(this.taskRefreshTimeout);
      this.taskRefreshTimeout = null;
    }

    // Cleanup suggestion dropdowns, history listener and debounce timers
    this.searchSuggestions.cleanup();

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

    // Cleanup main-tab layout/leaf listeners and background context menu
    this.mainTab.dispose();

    // Cleanup ResizeObserver
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    // Cleanup keyboard inset tracking
    this.keyboardInset?.dispose();
    this.keyboardInset = null;

    // Cleanup lazy-load listeners, caches and scroll position tracking
    this.renderer.clear();

    // Cleanup scroll position tracking listener
    if (this.taskListContainer && this.scrollEventListener) {
      this.taskListContainer.removeEventListener(
        'scroll',
        this.scrollEventListener,
      );
    }
    this.scrollEventListener = null;

    this.taskListContainer = null;
    this.issuesSurface.reset();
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
