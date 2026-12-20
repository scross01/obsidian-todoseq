import { MarkdownPostProcessorContext, MarkdownRenderChild } from 'obsidian';
import type TodoTracker from '../../main';
import { VaultScanner } from '../../services/vault-scanner';
import { EmbeddedTaskListRenderer } from './task-list-renderer';
import { EmbeddedTaskListManager } from './task-list-manager';
import { EmbeddedTaskListEventHandler } from './event-handler';
import { TodoseqCodeBlockParser } from './code-block-parser';
import { interpolateSearchQuery } from '../../utils/search-interpolation';

/**
 * Main processor for todoseq code blocks.
 * Registers as a markdown code block processor and coordinates all components.
 */
export class TodoseqCodeBlockProcessor {
  private plugin: TodoTracker;
  private renderer: EmbeddedTaskListRenderer;
  private manager: EmbeddedTaskListManager;
  private eventHandler: EmbeddedTaskListEventHandler;
  private unsubscribeFromStateManager: (() => void) | null = null;
  private skipNextRefresh = false;
  private embedRefreshTimeout: number | null = null;

  constructor(plugin: TodoTracker) {
    this.plugin = plugin;
    this.renderer = new EmbeddedTaskListRenderer(plugin);
    this.manager = new EmbeddedTaskListManager(
      plugin.settings,
      plugin.keywordManager,
      plugin.propertySearchEngine,
      plugin.taskDependencyManager,
      () => plugin.vaultScanner?.getUrgencyCoefficients().blocking ?? 0,
      plugin.app,
    );
    this.eventHandler = new EmbeddedTaskListEventHandler(
      plugin,
      this.renderer,
      this.manager,
    );

    // Subscribe to task state changes from the centralized state manager
    // This ensures embedded lists refresh when tasks are updated, added, or removed
    // Use debouncing to prevent excessive re-renders during rapid changes
    const EMBED_REFRESH_DEBOUNCE_MS = 150;

    this.unsubscribeFromStateManager = plugin.taskStateManager.subscribe(
      (tasks) => {
        // Skip refresh if it was triggered by an embedded task list update
        if (this.skipNextRefresh) {
          this.skipNextRefresh = false;
          return;
        }
        if (this.embedRefreshTimeout !== null) {
          window.clearTimeout(this.embedRefreshTimeout);
        }
        this.embedRefreshTimeout = window.setTimeout(() => {
          this.embedRefreshTimeout = null;
          this.onTasksChanged();
        }, EMBED_REFRESH_DEBOUNCE_MS);
      },
    );

    // Register with EventCoordinator for file-level notifications
    // This consolidates debouncing - EventCoordinator handles debounce (250ms)
    // so we don't need separate debounce in eventHandler
    if (plugin.eventCoordinator) {
      plugin.eventCoordinator.onFileChange((event) => {
        // Handle file deletion/rename cleanup for embedded lists
        if (event.type === 'delete') {
          this.eventHandler.handleFileDeleted(event.file.path);
        } else if (event.type === 'rename' && event.oldPath) {
          this.eventHandler.handleFileRenamed(event.oldPath, event.file.path);
        }
        // For modify/create, the TaskStateManager subscription will handle refresh
      });
    }
  }

  /**
   * Register the code block processor with Obsidian
   */
  registerProcessor(): void {
    // Register the markdown code block processor for 'todoseq' language
    this.plugin.registerMarkdownCodeBlockProcessor(
      'todoseq',
      async (source, el, ctx) => {
        await this.processCodeBlock(source, el, ctx);
      },
    );

    // Register event listeners for real-time updates
    this.eventHandler.registerEventListeners();
  }

  /**
   * Process a todoseq code block
   * @param source The code block source content
   * @param el The container element
   * @param ctx The markdown post processor context
   */
  /** Register this render with Obsidian's Markdown render lifetime. */
  private registerRenderChild(
    ctx: MarkdownPostProcessorContext,
    el: HTMLElement,
    onDispose: () => void,
  ): { disposed: boolean } {
    const lifetime = { disposed: false };
    const RenderChild = MarkdownRenderChild as unknown;
    if (
      typeof RenderChild !== 'function' ||
      typeof ctx.addChild !== 'function'
    ) {
      return lifetime;
    }
    const child = new (
      RenderChild as new (containerEl: HTMLElement) => MarkdownRenderChild
    )(el);
    child.onunload = () => {
      lifetime.disposed = true;
      onDispose();
    };
    ctx.addChild(child);
    return lifetime;
  }

  private async processCodeBlock(
    source: string,
    el: HTMLElement,
    ctx: MarkdownPostProcessorContext,
  ): Promise<void> {
    const containerId = `todoseq-${Math.random().toString(36).slice(2, 8)}`;
    const lifetime = this.registerRenderChild(ctx, el, () =>
      this.eventHandler.untrackCodeBlock(containerId),
    );

    try {
      // Parse parameters from code block
      const params = TodoseqCodeBlockParser.parse(source);

      if (lifetime.disposed) return;
      if (params.error) {
        this.renderer.renderError(el, params.error);
        return;
      }
      params.searchQuery = interpolateSearchQuery(
        params.searchQuery,
        ctx.sourcePath,
      );

      // Get all tasks from the vault
      const allTasks = this.plugin.getTasks();

      // Filter, sort, and get count in a single operation
      const {
        tasks: filteredTasks,
        totalCount,
        urgencyContext,
      } = await this.manager.filterAndSortTasksWithCount(allTasks, params);

      if (lifetime.disposed) return;

      el.id = containerId;

      // Determine initial collapse state (collapsed if collapse: true)
      const initialCollapsed = params.collapse === true;

      // Track this code block for real-time updates with initial collapse state
      this.eventHandler.trackCodeBlock(
        containerId,
        el,
        source,
        ctx.sourcePath,
        initialCollapsed,
      );

      // Render the task list with collapse support
      this.renderer.renderTaskList(
        el,
        filteredTasks,
        params,
        totalCount,
        initialCollapsed,
        (id: string) => this.eventHandler.toggleCollapse(id),
        containerId,
        urgencyContext,
      );
    } catch (error: unknown) {
      if (lifetime.disposed) return;
      console.error('Error processing TODOseq code block:', error);
      const message = error instanceof Error ? error.message : String(error);
      this.renderer.renderError(el, `Processing error: ${message}`);
    }
  }

  /**
   * Update settings when plugin settings change
   */
  updateSettings(): void {
    // Recreate manager with new settings and keywordManager reference
    this.manager = new EmbeddedTaskListManager(
      this.plugin.settings,
      (
        this.plugin as TodoTracker & { vaultScanner: VaultScanner }
      ).vaultScanner.getKeywordManager(),
      this.plugin.propertySearchEngine,
      this.plugin.taskDependencyManager,
      () => this.plugin.vaultScanner?.getUrgencyCoefficients().blocking ?? 0,
      this.plugin.app,
    );
    // Update event handler's manager reference
    this.eventHandler.setManager(this.manager);
    this.eventHandler.updateSettings(this.plugin.settings);
    // Update renderer's menu builder with new keyword manager
    this.renderer.updateSettings();
    // Refresh all embedded task lists to reflect new settings
    this.refreshAllEmbeddedTaskLists();
  }

  /**
   * Refresh all active embedded task lists
   * This is called when tasks are updated directly in views (not via file changes)
   */
  refreshAllEmbeddedTaskLists(): void {
    // Set flag to skip the next subscriber refresh (to avoid double refresh)
    // This is needed because we call refreshAllEmbeddedTaskLists() from multiple places
    // and each call would trigger a subscriber notification
    this.skipNextRefresh = true;
    // Invalidate the cache to ensure we get fresh results
    // This increments the version number to force cache miss
    this.manager.invalidateCache();
    // Refresh all active code blocks
    this.eventHandler.refreshAllCodeBlocks();
    // Cleared here rather than left for the subscriber to consume: this method
    // does not always cause a notification, so a flag that only the subscriber
    // cleared would stay set and swallow the next genuine task change. The
    // subscriber also clears it (above) for the echo this refresh does cause.
    this.skipNextRefresh = false;
  }

  /**
   * Called when tasks change in the state manager
   */
  private onTasksChanged(): void {
    this.refreshAllEmbeddedTaskLists();
  }

  /**
   * Clean up resources when plugin unloads
   */
  cleanup(): void {
    if (this.embedRefreshTimeout !== null) {
      window.clearTimeout(this.embedRefreshTimeout);
      this.embedRefreshTimeout = null;
    }
    // Unsubscribe from state manager
    if (this.unsubscribeFromStateManager) {
      this.unsubscribeFromStateManager();
      this.unsubscribeFromStateManager = null;
    }
    this.eventHandler.clearAllCodeBlocks();
  }
}
