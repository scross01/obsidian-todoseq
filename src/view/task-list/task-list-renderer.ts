import { Notice } from 'obsidian';
import type TodoTracker from '../../main';
import type { Task } from '../../types/task';
import { TaskClassification } from '../../utils/task-sort';
import { Search } from '../../search/search';
import { getTaskKey } from '../../utils/task-utils';
import { splitTrailingBlockAnchor } from '../../utils/block-anchor';
import { TaskElementCache } from './task-element-cache';
import { ChunkedRenderQueue } from './chunked-render-queue';
import { reconcileRowsInPlace } from './dom-reconcile';
import type {
  TaskListFilter,
  TaskListViewMode,
  SortMethod,
} from './task-list-filter';
import { buildEmptyStateCopy } from './empty-state-copy';
import { renderEmptyStateView } from '../components/empty-state-view';

const INITIAL_LOAD_COUNT = 50;
const LOAD_BATCH_SIZE = 30;

export interface TaskListRendererDeps {
  getPlugin(): TodoTracker;
  getContentEl(): HTMLElement;
  getTaskListContainer(): HTMLElement | null;
  getTasks(): Task[];
  getViewMode(): TaskListViewMode;
  getSortMethod(): SortMethod;
  getSearchQuery(): string;
  isCaseSensitive(): boolean;
  getSavedScrollPosition(): number;
  transformForView(
    tasks: Task[],
    mode: TaskListViewMode,
    outClassifications?: Map<Task, TaskClassification>,
  ): Task[];
  countHiddenByFilters(
    tasks: Task[],
    mode: TaskListViewMode,
    classifications: Map<Task, TaskClassification>,
  ): ReturnType<TaskListFilter['countHiddenByFilters']>;
  refreshIssuesSurface(container: HTMLElement): void;
  buildTaskListItem(task: Task): HTMLLIElement;
  updateTaskElementContent(task: Task, element: HTMLLIElement): void;
  isDisposed(): boolean;
  currentGeneration(): number;
  beginRefresh(): number;
  isCurrentRefresh(generation: number): boolean;
  cancelPendingTaskRefresh(): void;
}

/**
 * List rendering for the Task List view: search filtering, in-place row
 * reconciliation, lazy pagination and scroll tracking.
 */
export class TaskListRenderer {
  private readonly taskElementCache = new TaskElementCache();
  private readonly renderQueue = new ChunkedRenderQueue();
  private cachedVisibleTasks: Task[] = [];
  private searchError: string | null = null;

  // Lazy loading state
  private loadedTaskCount = 0;
  private totalTaskCount = 0;
  private isAllTasksLoaded = false;
  private isLoadingMore = false;
  private sentinelElement: HTMLElement | null = null;
  private sentinelObserver: IntersectionObserver | null = null;
  private lazyLoadScrollHandler: (() => void) | null = null;

  constructor(private readonly deps: TaskListRendererDeps) {}

  // Calculate how many tasks are scrolled off the top (scroll anchor)
  calculateScrollAnchor(): number {
    const taskListContainer = this.deps.getTaskListContainer();
    if (!taskListContainer || !this.cachedVisibleTasks) {
      return 0;
    }

    const list = taskListContainer.querySelector('ul.todoseq-task-list');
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
  restoreScrollByTaskCount(anchor: number): void {
    const taskListContainer = this.deps.getTaskListContainer();
    if (!taskListContainer || !this.cachedVisibleTasks) {
      return;
    }

    const list = taskListContainer.querySelector('ul.todoseq-task-list');
    if (!list) return;

    // Get the task at the anchor position
    const targetTask = this.cachedVisibleTasks[anchor];
    if (!targetTask) {
      taskListContainer.scrollTop = 0;
      return;
    }

    // Find the DOM element for that task
    const selector = `li.todoseq-task-item[data-path="${CSS.escape(targetTask.path)}"][data-line="${targetTask.line}"]`;
    const targetElement = list.querySelector(selector) as HTMLElement;

    if (!targetElement) {
      taskListContainer.scrollTop = 0;
      return;
    }

    // Scroll so that element is at the top
    const containerTop = taskListContainer.scrollTop;
    const elementTop = targetElement.offsetTop - taskListContainer.offsetTop;
    const scrollDelta = elementTop - containerTop;

    taskListContainer.scrollTop += scrollDelta;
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

    const taskListContainer = this.deps.getTaskListContainer();
    const list = taskListContainer?.querySelector('ul.todoseq-task-list');
    if (!list || !taskListContainer) return;

    // Create sentinel element if not exists
    if (!this.sentinelElement) {
      this.sentinelElement = list.createDiv({
        cls: 'todo-sentinel',
        attr: { 'aria-hidden': 'true' },
      });
    }

    // Use scroll event listener instead of IntersectionObserver
    const scrollHandler = () => {
      if (!this.deps.getTaskListContainer() || !this.sentinelElement) return;

      const container = this.deps.getTaskListContainer()!;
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

    taskListContainer.addEventListener('scroll', scrollHandler);
    this.lazyLoadScrollHandler = scrollHandler;
  }

  private cleanupSentinelObserver(): void {
    const taskListContainer = this.deps.getTaskListContainer();
    // Remove scroll listener (reuse existing lazyLoadScrollHandler property)
    if (taskListContainer && this.lazyLoadScrollHandler) {
      taskListContainer.removeEventListener(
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

  async loadMoreTasks(): Promise<void> {
    if (this.deps.isDisposed() || this.isLoadingMore || this.isAllTasksLoaded)
      return;

    this.isLoadingMore = true;
    const currentGeneration = this.deps.currentGeneration();
    const list = this.deps
      .getTaskListContainer()
      ?.querySelector('ul.todoseq-task-list');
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
          this.deps.updateTaskElementContent(task, cachedElement);
          return cachedElement;
        }
        const element = this.deps.buildTaskListItem(task);
        this.taskElementCache.set(task, element);
        return element;
      },
      list,
    );

    // Abort if another refresh or teardown happened while chunking lazy load
    if (!this.deps.isCurrentRefresh(currentGeneration)) {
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
    if (this.deps.isDisposed()) return;

    const currentGeneration = this.deps.beginRefresh();

    // Cancel any pending debounced refresh - this call takes precedence
    this.deps.cancelPendingTaskRefresh();

    // Get saved scroll position (unless reset is requested)
    // This is updated continuously via scroll event listener, so it's always accurate
    const scrollContainer = this.deps.getTaskListContainer();
    const previousScrollTop = resetScroll
      ? 0
      : this.deps.getSavedScrollPosition();

    const container = this.deps.getContentEl();

    // Yield to main thread to prevent blocking user typing
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    // Abort if another refresh or teardown happened while we yielded
    if (!this.deps.isCurrentRefresh(currentGeneration)) {
      return;
    }

    // Sync dropdown with current sort method
    const sortDropdown = container.querySelector(
      '.sort-dropdown select',
    ) as HTMLSelectElement;
    if (sortDropdown) {
      const currentSortMethod = this.deps.getSortMethod();
      sortDropdown.value = currentSortMethod;
    }

    const mode = this.deps.getViewMode();
    const allTasks = this.deps.getTasks() ?? [];
    // One classification pass shared by the sort and (when the empty state
    // needs it) the hidden-count pass below — same map, same `now`.
    const classifications = new Map<Task, TaskClassification>();
    let visible = this.deps.transformForView(allTasks, mode, classifications);
    const preSearchCount = visible.length;

    // Apply search filtering. Results are computed locally and only committed
    // once this refresh is confirmed current: a property query can settle
    // after a newer plain or empty query, and must not overwrite its rows,
    // count or error.
    const q = this.deps.getSearchQuery().trim();
    if (q.length > 0) {
      const plugin = this.deps.getPlugin();
      const isCaseSensitive = this.deps.isCaseSensitive();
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
            isCaseSensitive,
            plugin.settings,
            plugin.propertySearchEngine ?? undefined,
            plugin.taskDependencyManager ?? undefined,
            plugin.app,
          );
        } catch {
          // If there's an error in parsing, fall back to simple search
          const searchQuery = isCaseSensitive ? q : q.toLowerCase();
          const searchText = isCaseSensitive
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

      if (!this.deps.isCurrentRefresh(currentGeneration)) {
        return;
      }
      visible = filtered;
      this.searchError = nextSearchError;
    } else {
      this.searchError = null;
    }

    if (!this.deps.isCurrentRefresh(currentGeneration)) {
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
    this.deps.refreshIssuesSurface(container);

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
    const plugin = this.deps.getPlugin();
    const isScanning =
      plugin.vaultScanner?.shouldShowScanningMessage() ?? false;

    // Check if the initial scan has completed at least once
    const hasCompletedInitialScan =
      plugin.vaultScanner?.hasCompletedInitialScan() ?? false;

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
      const emptyContainer = this.deps.getTaskListContainer() || container;
      renderEmptyStateView(emptyContainer, emptyCopy);

      // Keep toolbar enabled: do not disable or overlay; list remains empty
      if (visible.length === 0) {
        this.cachedVisibleTasks = [];
        this.resetPagination(0, 0);
      }
      return;
    } else if (visible.length === 0) {
      // Clear all existing tasks from the list first
      const taskList = this.deps
        .getTaskListContainer()
        ?.querySelector('ul.todoseq-task-list');
      if (taskList) {
        taskList.empty();
      }

      // Remove any previous empty-state
      const prevEmpty = container.querySelector('.todoseq-empty-state');
      if (prevEmpty) prevEmpty.detach?.();

      // Build empty message container (below toolbar, above list)
      const emptyContainer = this.deps.getTaskListContainer() || container;
      renderEmptyStateView(
        emptyContainer,
        buildEmptyStateCopy({
          hasAnyTasks: allTasks.length > 0,
          hasSearchQuery: q.length > 0,
          hidden: this.deps.countHiddenByFilters(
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
    const taskListContainer = this.deps.getTaskListContainer();
    let list = taskListContainer?.querySelector('ul.todoseq-task-list');
    if (!list && taskListContainer) {
      list = taskListContainer.createEl('ul', {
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
              this.deps.updateTaskElementContent(task, element);
              usedKeys.add(key);
            } else {
              element = this.deps.buildTaskListItem(task);
            }
          } else {
            // Create new element (task wasn't in DOM before)
            element = this.deps.buildTaskListItem(task);
          }

          // Update cache with the element (whether reused or new)
          this.taskElementCache.set(task, element);

          return element;
        },
        false, // skip yielding during incremental refresh to prevent flicker
      );

      // Abort if another refresh superseded us while building!
      if (!this.deps.isCurrentRefresh(currentGeneration)) {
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

  /** Clear caches, sentinel listeners and pending work when the view closes. */
  clear(): void {
    if (this.sentinelObserver) {
      this.sentinelObserver.disconnect();
      this.sentinelObserver = null;
    }
    this.cleanupSentinelObserver();
    this.lazyLoadScrollHandler = null;
    this.taskElementCache.clear();
    this.renderQueue.clear();
  }
}
