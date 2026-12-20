import type { App } from 'obsidian';
import { Task } from '../../types/task';
import { Search } from '../../search/search';
import { TodoTrackerSettings } from '../../settings/settings-types';
import {
  sortTasksWithThreeBlockSystem,
  SortMethod as TaskSortMethod,
  buildKeywordSortConfig,
  KeywordSortConfig,
} from '../../utils/task-sort';
import { TodoseqParameters, TodoseqCodeBlockParser } from './code-block-parser';
import { KeywordManager } from '../../utils/keyword-manager';
import { PropertySearchEngine } from '../../services/property-search-engine';
import { DependencyStatusProvider } from '../../search/search-types';
import {
  createUrgencyScoreAccessor,
  UrgencyScoreAccessor,
  UrgencyScoreContext,
} from '../../utils/task-urgency';
import type { DependencySnapshot } from '../../types/task-dependency';

/**
 * Manages task filtering and sorting for embedded task lists.
 * Reuses existing Search and task-sort utilities for maximum consistency.
 */
export class EmbeddedTaskListManager {
  private settings: TodoTrackerSettings;
  private keywordManager: KeywordManager;
  private propertySearchEngine: PropertySearchEngine | null;
  private dependencyStatus: DependencyStatusProvider | null;
  private taskCache: Map<
    string,
    { tasks: Task[]; timestamp: number; urgencyContext?: UrgencyScoreContext }
  > = new Map();
  private cacheTTL = 5000; // 5 seconds cache TTL
  private cacheVersion = 0; // Version number to invalidate cache on task changes

  // Keyword sort config caching
  private cachedKeywordConfig: KeywordSortConfig | null = null;
  private cachedKeywords: string | null = null;
  private scoreCacheToken = 0;
  private lastSnapshot: DependencySnapshot | null = null;
  private lastBlockingCoefficient = 0;

  constructor(
    settings: TodoTrackerSettings,
    keywordManager: KeywordManager,
    propertySearchEngine: PropertySearchEngine | null = null,
    dependencyStatus: DependencyStatusProvider | null = null,
    private readonly getBlockingCoefficient: () => number = () => 0,
    private readonly app: App | null = null,
  ) {
    this.settings = settings;
    this.keywordManager = keywordManager;
    this.propertySearchEngine = propertySearchEngine;
    this.dependencyStatus = dependencyStatus;
  }

  /**
   * Filter and sort tasks based on code block parameters
   * @param tasks All tasks from the vault
   * @param params Parsed code block parameters
   * @returns Filtered and sorted tasks
   */
  async filterAndSortTasks(
    tasks: Task[],
    params: TodoseqParameters,
  ): Promise<Task[]> {
    const urgencyContext = this.getUrgencyScoreContext();
    // Generate cache key
    const cacheKey = this.generateCacheKey(tasks, params, urgencyContext);

    // Check cache
    const cached = this.taskCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.cacheTTL) {
      return cached.tasks;
    }

    try {
      // Filter tasks based on search query
      let filteredTasks = tasks;

      if (params.searchQuery) {
        filteredTasks = await this.filterTasks(tasks, params.searchQuery);
      }

      // Sort tasks based on sort method
      let sortedTasks = this.sortTasks(
        filteredTasks,
        params,
        createUrgencyScoreAccessor(filteredTasks, urgencyContext),
      );

      // Apply limit if specified
      if (params.limit && params.limit > 0) {
        sortedTasks = sortedTasks.slice(0, params.limit);
      }

      // Cache the result
      this.taskCache.set(cacheKey, {
        tasks: sortedTasks,
        timestamp: Date.now(),
        urgencyContext,
      });

      return sortedTasks;
    } catch (error) {
      console.error('Error filtering/sorting tasks:', error);
      // Return unfiltered tasks as fallback
      return tasks;
    }
  }

  /**
   * Get the total number of tasks that match the search query (before applying limit)
   * @param tasks All tasks from the vault
   * @param params Parsed code block parameters
   * @returns Total number of matching tasks
   */
  async getTotalTasksCount(
    tasks: Task[],
    params: TodoseqParameters,
  ): Promise<number> {
    try {
      // Filter tasks based on search query
      let filteredTasks = tasks;

      if (params.searchQuery) {
        filteredTasks = await this.filterTasks(tasks, params.searchQuery);
      }

      // Sort tasks based on sort method (needed for consistent filtering)
      const sortedTasks = this.sortTasks(filteredTasks, params);

      return sortedTasks.length;
    } catch (error) {
      console.error('Error counting tasks:', error);
      return tasks.length;
    }
  }

  /**
   * Filter and sort tasks with total count in a single operation.
   * More efficient than calling filterAndSortTasks and getTotalTasksCount separately.
   * @param tasks All tasks from the vault
   * @param params Parsed code block parameters
   * @returns Object containing filtered/sorted tasks and total count before limit
   */
  async filterAndSortTasksWithCount(
    tasks: Task[],
    params: TodoseqParameters,
  ): Promise<{
    tasks: Task[];
    totalCount: number;
    urgencyContext?: UrgencyScoreContext;
  }> {
    try {
      const urgencyContext = this.getUrgencyScoreContext();
      // Filter tasks based on search query
      let filteredTasks = tasks;

      if (params.searchQuery) {
        filteredTasks = await this.filterTasks(tasks, params.searchQuery);
      }

      const totalCount = filteredTasks.length;

      // Sort tasks, carrying the captured score context with the result so a
      // graph publication during the await cannot mix versions in one render.
      let sortedTasks = this.sortTasks(
        filteredTasks,
        params,
        createUrgencyScoreAccessor(filteredTasks, urgencyContext),
      );

      // Apply limit if specified
      if (params.limit && params.limit > 0) {
        sortedTasks = sortedTasks.slice(0, params.limit);
      }

      return { tasks: sortedTasks, totalCount, urgencyContext };
    } catch (error) {
      console.error('Error filtering/sorting tasks:', error);
      return { tasks, totalCount: tasks.length };
    }
  }

  /**
   * Filter tasks using the existing Search class
   * @param tasks Tasks to filter
   * @param searchQuery Search query string
   * @returns Filtered tasks
   */
  private async filterTasks(
    tasks: Task[],
    searchQuery: string,
  ): Promise<Task[]> {
    try {
      // Bulk single-pass filter through the Search facade for consistent
      // filtering (same deployment the Task List uses per keystroke).
      return await Search.filterTasks(
        tasks,
        searchQuery,
        false,
        this.settings,
        this.propertySearchEngine ?? undefined,
        this.dependencyStatus ?? undefined,
        this.app ?? undefined,
      );
    } catch (error) {
      console.error('Error evaluating search query:', error);
      // Return all tasks if search fails
      return tasks;
    }
  }

  /**
   * Sort tasks using the existing task-sort utilities
   * @param tasks Tasks to sort
   * @param params Parsed parameters
   * @returns Sorted tasks
   */
  private sortTasks(
    tasks: Task[],
    params: TodoseqParameters,
    urgencyAccessor?: UrgencyScoreAccessor,
  ): Task[] {
    try {
      const now = new Date();
      const sortMethod = this.getSortMethod(params);

      // Use code block specific settings if provided, otherwise fall back to global settings
      const futureSetting =
        params.future !== undefined
          ? TodoseqCodeBlockParser.getFutureSetting(params.future)
          : this.settings?.futureTaskSorting || 'showAll';

      const completedSetting =
        params.completed !== undefined
          ? TodoseqCodeBlockParser.getCompletedSetting(params.completed)
          : 'showAll'; // Default embedded lists to show all unless overridden

      // Build keyword config if sorting by keyword, priority, urgency, scheduled, deadline, or closed date
      let keywordConfig: KeywordSortConfig | undefined;
      if (
        sortMethod === 'sortByKeyword' ||
        sortMethod === 'sortByUrgency' ||
        sortMethod === 'sortByPriority' ||
        sortMethod === 'sortByScheduled' ||
        sortMethod === 'sortByDeadline' ||
        sortMethod === 'sortByClosedDate' ||
        sortMethod === 'sortByStarted'
      ) {
        keywordConfig = this.getKeywordSortConfig();
      }

      // Use the existing three-block sorting system
      // Code block params override global settings for warning periods and upcoming period
      // Use explicit !== undefined checks (not ??) so that 0 and false overrides work correctly
      const sorted = sortTasksWithThreeBlockSystem(
        tasks,
        now,
        futureSetting,
        completedSetting,
        sortMethod,
        keywordConfig,
        this.settings
          ? {
              upcomingPeriod:
                params.upcomingPeriod !== undefined
                  ? params.upcomingPeriod
                  : this.settings.upcomingPeriod,
              defaultDeadlineWarningPeriod:
                params.deadlineWarningPeriod !== undefined
                  ? params.deadlineWarningPeriod
                  : this.settings.defaultDeadlineWarningPeriod,
              defaultScheduledWarningPeriod:
                params.scheduledWarningPeriod !== undefined
                  ? params.scheduledWarningPeriod
                  : this.settings.defaultScheduledWarningPeriod,
              skipScheduledWarningPeriodIfDeadline:
                params.skipScheduledWarningIfDeadline !== undefined
                  ? params.skipScheduledWarningIfDeadline
                  : this.settings.skipScheduledWarningPeriodIfDeadline,
              skipDeadlinePrewarningIfScheduled:
                params.skipDeadlineWarningIfScheduled !== undefined
                  ? params.skipDeadlineWarningIfScheduled
                  : this.settings.skipDeadlinePrewarningIfScheduled,
            }
          : undefined,
        undefined,
        urgencyAccessor,
      );

      return sorted;
    } catch (error) {
      console.error('Error sorting tasks:', error);
      // Return unsorted tasks as fallback
      return tasks;
    }
  }

  /**
   * Get cached keyword sort config, rebuilding only when keywords change
   */
  private getKeywordSortConfig(): KeywordSortConfig {
    const keywords = this.keywordManager.getAllKeywords().join(',');
    if (!this.cachedKeywordConfig || this.cachedKeywords !== keywords) {
      this.cachedKeywords = keywords;
      this.cachedKeywordConfig = buildKeywordSortConfig(this.keywordManager);
    }

    return this.cachedKeywordConfig;
  }

  /**
   * Get the sort method for task-sort utilities
   * @param params Parsed parameters
   * @returns Sort method compatible with task-sort utilities
   */
  private getSortMethod(params: TodoseqParameters): TaskSortMethod {
    const sortMap: Record<string, TaskSortMethod> = {
      default: 'default',
      filepath: 'default',
      scheduled: 'sortByScheduled',
      deadline: 'sortByDeadline',
      closed: 'sortByClosedDate',
      started: 'sortByStarted',
      priority: 'sortByPriority',
      urgency: 'sortByUrgency',
      keyword: 'sortByKeyword',
    };

    const result = sortMap[params.sortMethod] || 'default';

    return result;
  }

  /**
   * Generate a cache key for the current task set and parameters
   * @param tasks Tasks to cache
   * @param params Parameters used for filtering/sorting
   * @returns Cache key string
   */
  private generateCacheKey(
    tasks: Task[],
    params: TodoseqParameters,
    urgencyContext?: UrgencyScoreContext,
  ): string {
    // Use cache version and task count for cache key
    // This ensures cache is invalidated when tasks change
    const taskCount = tasks.length;
    const scoreToken = this.getScoreCacheToken(urgencyContext);
    const searchHash = params.searchQuery
      ? this.hashString(params.searchQuery)
      : 'none';
    const sortHash = params.sortMethod;
    const completedHash = params.completed || 'default';
    const futureHash = params.future || 'default';
    const limitHash = params.limit || 'none';

    const upcomingHash = params.upcomingPeriod ?? 'global';
    const schedWarnHash = params.scheduledWarningPeriod ?? 'global';
    const deadWarnHash = params.deadlineWarningPeriod ?? 'global';
    const skipSchedHash = params.skipScheduledWarningIfDeadline ?? 'global';
    const skipDeadHash = params.skipDeadlineWarningIfScheduled ?? 'global';

    return `${this.cacheVersion}-${taskCount}-${scoreToken}-${searchHash}-${sortHash}-${completedHash}-${futureHash}-${limitHash}-${upcomingHash}-${schedWarnHash}-${deadWarnHash}-${skipSchedHash}-${skipDeadHash}`;
  }

  private getUrgencyScoreContext(): UrgencyScoreContext | undefined {
    const snapshot = this.dependencyStatus?.getSnapshot?.();
    const coefficient = this.getBlockingCoefficient();
    if (
      !snapshot?.ready ||
      !snapshot.blockingKeys ||
      !Number.isFinite(coefficient) ||
      coefficient === 0
    ) {
      return undefined;
    }
    return {
      blockingKeys: snapshot.blockingKeys,
      blockingCoefficient: coefficient,
    };
  }

  private getScoreCacheToken(context?: UrgencyScoreContext): number {
    const snapshot =
      context === undefined
        ? null
        : (this.dependencyStatus?.getSnapshot?.() ?? null);
    const coefficient = context?.blockingCoefficient ?? 0;
    if (
      snapshot !== this.lastSnapshot ||
      coefficient !== this.lastBlockingCoefficient
    ) {
      this.lastSnapshot = snapshot;
      this.lastBlockingCoefficient = coefficient;
      this.scoreCacheToken++;
    }
    return this.scoreCacheToken;
  }

  /**
   * Simple string hash for cache keys
   * @param str String to hash
   * @returns Hash string
   */
  private hashString(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return hash.toString(36);
  }

  /**
   * Clear the task cache
   */
  clearCache(): void {
    this.taskCache.clear();
  }

  /**
   * Invalidate the cache by incrementing the version number
   * This should be called when tasks are updated or removed
   */
  invalidateCache(): void {
    this.cacheVersion++;
    this.taskCache.clear();
  }

  /**
   * Invalidate cache entries for a specific file path.
   * Removes only entries whose filtered tasks reference the changed file;
   * entries for unchanged files remain valid. Does not bump cacheVersion, so
   * unaffected entries stay reusable across this invalidation.
   *
   * Note: if a change causes a previously-filtered-out task from this file
   * to now match a search query, that entry will still resolve to stale data
   * until the cacheTTL expires. This is acceptable because the TTL is short
   * (5s) and the alternative (full cache wipe) is the perf regression we are
   * avoiding here.
   *
   * @param filePath Path of the file that changed
   */
  invalidateCacheForFile(filePath: string): void {
    for (const [key, entry] of this.taskCache) {
      if (entry.tasks.some((task) => task.path === filePath)) {
        this.taskCache.delete(key);
      }
    }
  }

  /**
   * Update settings
   * @param settings New settings
   */
  updateSettings(settings: TodoTrackerSettings): void {
    this.settings = settings;
    this.clearCache();
    this.cachedKeywordConfig = null; // Invalidate keyword config cache
    this.cachedKeywords = null;
  }
}
