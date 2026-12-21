import type TodoTracker from './main';
import {
  ArchiveDialog,
  showArchiveRunNotice,
} from './view/components/archive-dialog';
import { VaultScanner } from './services/vault-scanner';
import { SmartDateProcessor } from './services/smart-date-processor';
import { TaskWriter } from './services/task-writer';
import { EditorKeywordMenu } from './view/editor-extensions/editor-keyword-menu';
import { StatusBarManager } from './view/editor-extensions/status-bar';
import { TaskListView } from './view/task-list/task-list-view';
import { TodoTrackerSettingTab } from './settings/settings';
import { TaskParser } from './parser/task-parser';
import { OrgModeTaskParser } from './parser/org-mode-task-parser';
import { CodeCommentTaskParser } from './parser/code-comment-task-parser';
import { ParserRegistry } from './parser/parser-registry';
import { TASK_VIEW_ICON } from './utils/constants';
import {
  Editor,
  MarkdownFileInfo,
  MarkdownView,
  Platform,
  Notice,
  type Command,
} from 'obsidian';
import { getTaskKey } from './utils/task-utils';
import { parseUrgencyCoefficients } from './utils/task-urgency';
import { ReaderViewFormatter } from './view/markdown-renderers/reader-formatting';
import { PropertySearchEngine } from './services/property-search-engine';
import { EventCoordinator } from './services/event-coordinator';
import { TaskDependencyManager } from './services/task-dependency-manager';
import { TaskUpdateCoordinator } from './services/task-update-coordinator';
import {
  ArchiveService,
  shouldAutoArchive,
  type ArchiveReferenceFailure,
} from './services/archive-service';
import { Task } from './types/task';
import { TodoseqCodeBlockProcessor } from './view/embedded-task-list/code-block-processor';
import { DashboardCodeBlockProcessor } from './view/embedded-dashboard/dashboard-code-block-processor';
import {
  smartDatePlugin,
  smartDateHighlightPlugin,
} from './view/editor-extensions/smart-date-extension';
import { DisposalRegistry } from './utils/disposal-registry';
import {
  addBlockerFromClipboard,
  copyTaskAnchor,
  copyTaskId,
  type IdentityActionResult,
} from './services/task-identity-actions';

/** Window flag key to detect hot reload vs fresh Obsidian startup */
const TODOSEQ_HOT_RELOAD_FLAG = '__todoseq_wasUnloaded';

/**
 * `Command.aliases` ships in Obsidian 1.16.2 but is missing from the
 * pinned 1.16.0 typings. Older app versions simply ignore the property.
 */
type CommandWithAliases = Command & { aliases?: string[] };

export class PluginLifecycleManager {
  private eventCoordinator: EventCoordinator | null = null;
  /** Debounced promotion pass after a dependency revision. */
  private promotionTimer: number | null = null;
  private promotionUnsubscribe: (() => void) | null = null;
  /** Coalesces dependency-driven UI refreshes per published snapshot. */
  private dependencyRefreshTimer: number | null = null;
  /** Bridges task-state publications to the debounced dependency refresh. */
  private taskStateUnsubscribe: (() => void) | null = null;
  /** Component teardowns, drained in registration order by onunload. */
  private disposals = new DisposalRegistry();

  constructor(private plugin: TodoTracker) {}

  /**
   * Register a command, allowing the 1.16.2 `aliases` search terms that the
   * pinned typings do not declare yet.
   */
  private addCommand(command: CommandWithAliases): void {
    this.plugin.addCommand(command);
  }

  /**
   * Register an editor command that runs an identity action on the task under
   * the cursor. The menu and the command palette share the action functions.
   */
  private registerIdentityCommand(
    id: string,
    name: string,
    icon: string,
    run: (task: Task, writer: TaskWriter) => Promise<IdentityActionResult>,
    aliases: string[] = [],
    needsCoordinator = false,
  ): void {
    this.addCommand({
      id,
      name,
      icon,
      aliases,
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        const writer = this.plugin.taskEditor;
        const task = this.plugin.taskStateManager.findTaskByPathAndLine(
          ctx.file?.path ?? '',
          editor.getCursor().line,
        );
        if (!writer || !task) return false;
        if (needsCoordinator && !this.plugin.taskUpdateCoordinator)
          return false;
        if (checking) return true;
        void run(task, writer).then((result) => {
          new Notice(result.message);
        });
        return true;
      },
    });
  }

  /**
   * Obsidian lifecycle method called when the plugin is loaded.
   * Delegates to this.plugin.loadSettings() for settings initialization.
   */
  async onload() {
    await this.loadSettings();

    // Load urgency coefficients on startup
    const urgencyCoefficients = await parseUrgencyCoefficients(this.plugin.app);

    // Create parser registry and parsers
    const parserRegistry = new ParserRegistry();

    // Create and register TaskParser
    const taskParser = TaskParser.create(
      this.plugin.keywordManager,
      this.plugin.app,
      urgencyCoefficients,
      {
        includeCalloutBlocks: this.plugin.settings.includeCalloutBlocks,
        includeCodeBlocks: this.plugin.settings.includeCodeBlocks,
        includeCommentBlocks: this.plugin.settings.includeCommentBlocks,
        languageCommentSupport: this.plugin.settings.languageCommentSupport,
      },
    );
    parserRegistry.register(taskParser);

    // Create and register OrgModeTaskParser if enabled
    if (this.plugin.settings.detectOrgModeFiles) {
      const orgModeParser = OrgModeTaskParser.create(
        this.plugin.keywordManager,
        this.plugin.app,
        urgencyCoefficients,
      );
      parserRegistry.register(orgModeParser);
    }

    // Create and register CodeCommentTaskParser if enabled
    if (this.plugin.settings.scanCodeFiles) {
      const codeCommentParser = CodeCommentTaskParser.create(
        this.plugin.keywordManager,
      );
      parserRegistry.register(codeCommentParser);
    }

    // VaultScanner - use shared KeywordManager from main.ts
    this.plugin.vaultScanner = new VaultScanner(
      this.plugin,
      this.plugin.settings,
      this.plugin.taskStateManager,
      urgencyCoefficients,
      this.plugin.keywordManager,
      parserRegistry,
    );

    // Dependency state is derived from the central task snapshot. The scanner
    // supplies its exclusion policy so excluded link targets cannot silently
    // resolve as missing files.
    this.plugin.taskDependencyManager = new TaskDependencyManager(
      this.plugin.taskStateManager,
      {
        app: this.plugin.app,
        isPathExcluded: (path) =>
          this.plugin.vaultScanner?.isPathExcluded(path) ?? false,
        getStructuralSettings: () => ({
          hierarchy:
            this.plugin.settings.enforceTaskHierarchyDependencies === true,
          checkbox: this.plugin.settings.enforceCheckboxDependencies === true,
        }),
        getStructureEntries: () =>
          this.plugin.vaultScanner?.getStructuralEntries?.() ?? new Map(),
        getStructureRevision: () =>
          this.plugin.vaultScanner?.getStructureRevision?.() ?? 0,
        onSnapshot: () => this.scheduleDependencySurfaceRefresh(),
      },
    );
    // The dependency graph rebuilds lazily on read. A document edit publishes
    // its tasks after the editor has already rebuilt decorations, so bridge
    // that publication to the debounced surface refresh. Otherwise a newly
    // added BLOCKER keeps its old marker until the next edit.
    this.taskStateUnsubscribe?.();
    this.taskStateUnsubscribe = this.plugin.taskStateManager.subscribe(() => {
      this.scheduleDependencySurfaceRefresh();
    });

    // Restored archived references become active again in the derived graph.
    // The source property is repaired after the revision settles, never during
    // indexing, so a scan cannot trigger a storm of drawer writes.
    this.promotionUnsubscribe?.();
    this.promotionUnsubscribe = this.plugin.taskStateManager.subscribe(() => {
      this.scheduleDependencyPromotions();
    });

    // Initialize property search engine after vault scanner (it polls vault
    // scanner status during init, so the scanner must exist first).
    this.plugin.propertySearchEngine = new PropertySearchEngine(
      this.plugin.app,
      {
        taskStateManager: this.plugin.taskStateManager,
        refreshAllTaskListViews: () => this.plugin.refreshAllTaskListViews(),
        vaultScanner: this.plugin.vaultScanner,
      },
    );

    // Create EventCoordinator - single source for vault events
    this.eventCoordinator = new EventCoordinator(
      this.plugin.app,
      this.plugin.taskStateManager,
      this.plugin.vaultScanner,
      this.plugin.propertySearchEngine,
    );
    this.eventCoordinator.initialize();

    // Expose EventCoordinator on plugin for other components
    this.plugin.eventCoordinator = this.eventCoordinator;

    // Initialize task update coordinator
    this.plugin.taskUpdateCoordinator = new TaskUpdateCoordinator(
      this.plugin,
      this.plugin.taskStateManager,
      this.plugin.keywordManager,
      this.plugin.taskDependencyManager,
    );

    // Initialize archive service (Auto-Archive engine) — reads the shared
    // KeywordManager for group validation; settings live under
    // settings.taskArchive. Constructed after the coordinator because apply
    // wiring delegates writes to it.
    this.plugin.archiveService = new ArchiveService(
      this.plugin.keywordManager,
      this.plugin.settings.taskArchive,
    );

    // Initialize the todoseq-dashboard code block processor (plan 020)
    this.plugin.dashboardProcessor = new DashboardCodeBlockProcessor(
      this.plugin,
    );
    this.plugin.dashboardProcessor.registerProcessor();

    this.plugin.taskEditor = new TaskWriter(
      this.plugin,
      this.plugin.vaultScanner.getKeywordManager(),
    );

    // Initialize embedded task list processor after the task writer: its
    // context menu captures the writer when constructed and hides Copy ID /
    // Copy anchor without one.
    this.plugin.embeddedTaskListProcessor = new TodoseqCodeBlockProcessor(
      this.plugin,
    );
    this.plugin.embeddedTaskListProcessor.registerProcessor();

    this.plugin.editorKeywordMenu = new EditorKeywordMenu(this.plugin);
    this.plugin.statusBarManager = new StatusBarManager(this.plugin);
    this.plugin.statusBarManager.setupStatusBarItem();

    // Initialize reader view formatter with vaultScanner
    this.plugin.readerViewFormatter = new ReaderViewFormatter(
      this.plugin,
      this.plugin.vaultScanner,
    );
    this.plugin.readerViewFormatter.registerPostProcessor();

    // Initialize smart date processor and register its editor extension
    this.plugin.smartDateProcessor = new SmartDateProcessor(this.plugin);
    this.plugin.smartDateProcessor.setEnabled(
      this.plugin.settings.enableSmartDateRecognition,
    );
    this.plugin.registerEditorExtension([
      smartDatePlugin(this.plugin.smartDateProcessor, this.plugin.settings),
      smartDateHighlightPlugin(
        this.plugin.settings,
        () => this.plugin.vaultScanner?.getParser() ?? null,
      ),
    ]);

    // Register the custom view type
    // TaskListView now subscribes to TaskStateManager for task updates
    this.plugin.registerView(
      TaskListView.viewType,
      (leaf) =>
        new TaskListView(
          leaf,
          this.plugin.taskStateManager,
          this.plugin.settings.taskListViewMode,
          this.plugin,
          this.plugin.taskStateManager.getKeywordManager(),
        ),
    );

    // Add settings tab
    this.plugin.addSettingTab(
      new TodoTrackerSettingTab(this.plugin.app, this.plugin),
    );

    // Add command to show tasks
    this.addCommand({
      id: 'show-task-list',
      aliases: ['tasks', 'todo'],
      name: 'Show task list',
      icon: 'list-todo',
      callback: () => this.plugin.uiManager.showTasks(),
    });

    // Add command to open the Task List and reveal its issue panel.
    this.addCommand({
      id: 'show-task-issues',
      aliases: ['issues', 'problems'],
      name: 'Show task issues',
      icon: 'alert-triangle',
      callback: () => {
        void this.plugin.uiManager.showTasks().then(() => {
          const leaves = this.plugin.app.workspace.getLeavesOfType(
            TaskListView.viewType,
          );
          const view = leaves
            .map((leaf) => leaf.view)
            .find(
              (candidate): candidate is TaskListView =>
                candidate instanceof TaskListView,
            );
          if (view) void view.showTaskIssues();
        });
      },
    });

    // Add command to show tasks in a new tab
    this.addCommand({
      id: 'show-task-list-in-new-tab',
      aliases: ['tasks', 'todo'],
      name: 'Open task list in new tab',
      icon: 'list-todo',
      callback: () => this.plugin.uiManager.showTasksInNewTab(),
    });

    // Add command to rescan vault
    this.addCommand({
      id: 'rescan-vault',
      aliases: ['reindex', 'refresh'],
      name: 'Rescan vault',
      icon: 'refresh-cw',
      callback: async () => {
        await this.plugin.vaultScanner?.scanVault();
      },
    });

    // Retry exactly the reference links a transfer could not rewrite.
    this.addCommand({
      id: 'retry-task-reference-repair',
      aliases: ['links', 'repair'],
      name: 'Retry failed task reference repairs',
      icon: 'link',
      checkCallback: (checking: boolean) => {
        const writer = this.plugin.taskEditor;
        if (!writer?.hasPendingReferenceRepairs()) return false;
        if (!checking) {
          void writer.retryPendingReferenceRepairs().then((reports) => {
            const failed = reports.reduce(
              (total, report) => total + report.failed.length,
              0,
            );
            new Notice(
              failed === 0
                ? 'Task reference links repaired'
                : `${failed} reference link(s) still could not be updated`,
            );
          });
        }
        return true;
      },
    });

    // Add editor command to toggle task state
    this.addCommand({
      id: 'toggle-task-state',
      aliases: ['done', 'checkbox'],
      name: 'Toggle task state',
      icon: 'square-check',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleToggleTaskStateAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Explicit escape hatch for maintenance overrides. Complete anyway from
    // the task menu and this command are the only bypasses.
    this.addCommand({
      id: 'complete-blocked-task',
      aliases: ['force', 'done'],
      name: 'Complete anyway (blocked task)',
      icon: 'unlock',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        const task = this.plugin.taskStateManager.findTaskByPathAndLine(
          ctx.file?.path ?? '',
          editor.getCursor().line,
        );
        const manager = this.plugin.taskDependencyManager;
        if (!task || task.completed || !manager?.isBlocked(getTaskKey(task))) {
          return false;
        }
        if (checking) return true;
        const coordinator = this.plugin.taskUpdateCoordinator;
        if (!coordinator) return false;
        const target =
          coordinator.stateTransitionManager.getNextCompletedOrArchivedState(
            task.state,
          );
        void coordinator.updateTask({
          task,
          type: 'state',
          source: 'editor',
          newState: target,
          forceCompletion: true,
        });
        return true;
      },
    });

    // Identity actions, shared with the task context menu.
    this.registerIdentityCommand(
      'copy-task-id',
      'Copy task ID',
      'fingerprint',
      (task, writer) => copyTaskId(writer, task),
      ['copy id'],
    );
    this.registerIdentityCommand(
      'copy-task-anchor',
      'Copy task anchor',
      'link',
      (task, writer) => copyTaskAnchor(writer, task),
      ['copy link'],
    );
    this.registerIdentityCommand(
      'add-copied-link-as-blocker',
      'Add copied link as blocker',
      'git-branch',
      (task) =>
        addBlockerFromClipboard(
          {
            app: this.plugin.app,
            taskStateManager: this.plugin.taskStateManager,
            coordinator: this.plugin.taskUpdateCoordinator,
          },
          task,
        ),
      ['blocker', 'paste link'],
      true,
    );

    // Add editor command to cycle task state
    this.addCommand({
      id: 'cycle-task-state',
      aliases: ['next', 'state'],
      name: 'Cycle task state',
      icon: 'circle-check',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleCycleTaskStateAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to add scheduled date
    this.addCommand({
      id: 'add-scheduled-date',
      aliases: ['schedule'],
      name: 'Add scheduled date',
      icon: 'calendar-clock',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleAddScheduledDateAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to add deadline date
    this.addCommand({
      id: 'add-deadline-date',
      aliases: ['due'],
      name: 'Add deadline date',
      icon: 'calendar-range',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleAddDeadlineDateAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to add description
    this.addCommand({
      id: 'add-description',
      aliases: ['details'],
      name: 'Add description',
      icon: 'text',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleAddDescriptionAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to set high priority
    this.addCommand({
      id: 'set-priority-high',
      aliases: ['priority', 'high'],
      name: 'Set priority high',
      icon: 'chevrons-up',
      // The handler is async while editorCheckCallback is sync; the cast
      // preserves the existing fire-and-forget contract (see plan 169 scope).
      editorCheckCallback: ((
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleSetPriorityHighAtCursor(
          checking,
          editor,
          ctx,
        );
      }) as unknown as (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => boolean | void,
    });

    // Add editor command to set medium priority
    this.addCommand({
      id: 'set-priority-medium',
      aliases: ['priority', 'medium'],
      name: 'Set priority medium',
      icon: 'chevron-up',
      // The handler is async while editorCheckCallback is sync; the cast
      // preserves the existing fire-and-forget contract (see plan 169 scope).
      editorCheckCallback: ((
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleSetPriorityMediumAtCursor(
          checking,
          editor,
          ctx,
        );
      }) as unknown as (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => boolean | void,
    });

    // Add editor command to set low priority
    this.addCommand({
      id: 'set-priority-low',
      aliases: ['priority', 'low'],
      name: 'Set priority low',
      icon: 'chevrons-down',
      // The handler is async while editorCheckCallback is sync; the cast
      // preserves the existing fire-and-forget contract (see plan 169 scope).
      editorCheckCallback: ((
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleSetPriorityLowAtCursor(
          checking,
          editor,
          ctx,
        );
      }) as unknown as (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => boolean | void,
    });

    // Add editor command to copy task to today's daily note
    this.addCommand({
      id: 'copy-task-to-today',
      aliases: ['duplicate', 'today'],
      name: 'Copy task to today',
      icon: 'copy',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleCopyTaskToTodayAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to move task to today's daily note
    this.addCommand({
      id: 'move-task-to-today',
      aliases: ['today'],
      name: 'Move task to today',
      icon: 'arrow-right',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleMoveTaskToTodayAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to migrate task to today's daily note
    this.addCommand({
      id: 'migrate-task-to-today',
      aliases: ['migrate', 'today'],
      name: 'Migrate task to today',
      icon: 'arrow-up-right',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleMigrateTaskToTodayAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to open context menu
    this.addCommand({
      id: 'open-context-menu',
      aliases: ['menu', 'actions'],
      name: 'Open context menu',
      icon: 'square-menu',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleOpenContextMenuAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to open scheduled date picker
    this.addCommand({
      id: 'open-scheduled-date-picker',
      aliases: ['schedule', 'calendar'],
      name: 'Open scheduled date picker',
      icon: 'calendar-clock',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleOpenScheduledDatePickerAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add editor command to open deadline date picker
    this.addCommand({
      id: 'open-deadline-date-picker',
      aliases: ['due', 'calendar'],
      name: 'Open deadline date picker',
      icon: 'calendar-range',
      editorCheckCallback: (
        checking: boolean,
        editor: Editor,
        ctx: MarkdownView | MarkdownFileInfo,
      ) => {
        if (!(ctx instanceof MarkdownView)) return false;
        return this.plugin.editorController.handleOpenDeadlineDatePickerAtCursor(
          checking,
          editor,
          ctx,
        );
      },
    });

    // Add command to open the archive preview dialog
    this.addCommand({
      id: 'archive-completed-tasks',
      aliases: ['cleanup', 'archive'],
      name: 'Archive completed tasks',
      icon: 'archive',
      callback: () => {
        this.openArchiveDialog();
      },
    });

    // Add command to undo the most recent archive run (session-scoped)
    this.addCommand({
      id: 'archive-undo-last-run',
      aliases: ['restore', 'unarchive'],
      name: 'Undo last archive run',
      icon: 'undo-2',
      checkCallback: (checking: boolean) => {
        const service = this.plugin.archiveService;
        if (!service?.hasUndoableRun()) return false;
        if (!checking) {
          void this.performArchiveUndo();
        }
        return true;
      },
    });

    // Listen to VaultScanner events for task updates
    // Note: TaskListView now subscribes directly to TaskStateManager,
    // but we still refresh UI components that need updates
    this.plugin.vaultScanner.on('scan-started', () => {
      // A scan invalidates the current dependency snapshot. Incomplete tasks
      // that name dependencies report "Checking dependencies…" until the
      // authoritative publication completes.
      this.plugin.taskDependencyManager?.setValidationReady(false);
      // Refresh all task list views to show "Scanning vault..." message
      // This updates views that have no tasks yet to indicate scan is in progress
      this.plugin.uiManager.refreshOpenTaskListViews().catch((error) => {
        new Notice('Failed to refresh task list');
        console.error('Error refreshing task list:', error);
      });
      this.plugin.embeddedTaskListProcessor?.refreshAllEmbeddedTaskLists();
      this.plugin.dashboardProcessor?.refreshAllDashboards();
    });

    this.plugin.vaultScanner.on('scan-completed', () => {
      this.plugin.taskDependencyManager?.setValidationReady(true);
      // Use setTimeout to ensure tasks are fully set in TaskStateManager before refreshing
      window.setTimeout(() => {
        // Explicitly refresh the TaskListView to ensure it updates
        this.plugin.uiManager.refreshOpenTaskListViews().catch((error) => {
          new Notice('Failed to refresh task list');
          console.error('Error refreshing task list:', error);
        });
        // Also refresh embedded lists
        this.plugin.embeddedTaskListProcessor?.refreshAllEmbeddedTaskLists();
        this.plugin.dashboardProcessor?.refreshAllDashboards();
        // Opt-in auto-archive after a full scan (plan 013). scan-completed
        // only fires from scanVault() — incremental file updates emit
        // tasks-changed without it — so no extra full-scan gating is needed.
        this.runAutoArchiveIfEnabled();
      }, 0);
    });

    this.plugin.vaultScanner.on('tasks-changed', () => {
      // UI components that aren't subscribed to TaskStateManager directly
      // can be refreshed here if needed
      this.plugin.statusBarManager?.updateTaskCount();
    });

    this.plugin.vaultScanner.on('scan-error', (error) => {
      // Do not leave dependency validation stuck in "checking" after a
      // definitive scan failure; the retained snapshot remains authoritative.
      this.plugin.taskDependencyManager?.setValidationReady(true);
      // Readiness may have changed without a task revision; repaint both
      // surfaces so scores and blocked markers leave the checking state.
      this.scheduleDependencySurfaceRefresh();
      console.error('TODOseq: VaultScanner scan error:', error);
    });

    // Setup task formatting based on current settings
    this.plugin.uiManager.setupTaskFormatting();

    // Setup right-click event handlers for task keywords
    this.plugin.uiManager.setupTaskKeywordContextMenu();

    // Conditional ribbon icon - only show on mobile devices
    if (Platform.isMobile) {
      // workaround obsidianmd/ui/sentence-case -- "Open TODOseq"
      this.plugin.addRibbonIcon(TASK_VIEW_ICON, 'Open ' + 'TODOseq', () => {
        this.plugin.uiManager.showTasks().catch((error) => {
          new Notice('Failed to open task list');
          console.error('Error opening task list:', error);
        });
      });
    }

    // Auto-open task view in right sidebar when plugin loads
    // Use onLayoutReady to ensure workspace is fully initialized
    this.plugin.app.workspace.onLayoutReady(async () => {
      // Set initialization flag to show scanning message immediately
      // This ensures views show "Scanning vault..." before the scan starts
      this.plugin.vaultScanner?.setInitializationComplete();

      // IMPORTANT: Run the vault scan concurrently without an 'await' lock!
      // This is absolutely critical to achieving early Largest Contentful Paint (LCP).
      // If we wait for the vault to scan first, the UI widget will not even mount
      // to the screen until the 3-second block succeeds. By firing it off concurrently,
      // the TaskListView renders immediately, and the `chunkedRenderQueue` drops the
      // progressive LCP tasks down securely behind it!
      const scanPromise = this.plugin.vaultScanner?.scanVault();

      // Auto-open behavior:
      // - First install: always show the task list (with reveal/focus)
      // - Plugin reload (hot reload/update): recreate the task list (without focus)
      // - Fresh Obsidian startup: do NOT auto-open (user opens manually via command/ribbon)
      //
      // The window flag distinguishes hot reload from fresh startup:
      // onunload() sets it, and since hot reload reuses the same JS context,
      // the flag survives. A fresh Obsidian startup has no flag.
      const isReload =
        (window as unknown as Record<string, unknown>)[
          TODOSEQ_HOT_RELOAD_FLAG
        ] === true;

      if (!this.plugin.settings._hasShownFirstInstallView) {
        this.plugin.settings._hasShownFirstInstallView = true;
        await this.plugin.saveSettings();
        // First install: reveal=true to show the sidebar and bring view into focus
        this.plugin.uiManager.showTasks(true).catch((error) => {
          new Notice('Failed to open task list');
          console.error('Error opening task list:', error);
        });
      } else if (isReload) {
        // Plugin was just reloaded (hot reload or update) — leaves were detached
        // in onunload, so recreate the panel without stealing focus
        (window as unknown as Record<string, unknown>)[
          TODOSEQ_HOT_RELOAD_FLAG
        ] = false;
        this.plugin.uiManager.showTasks(false).catch((error) => {
          new Notice('Failed to open task list');
          console.error('Error opening task list:', error);
        });
      }
      // else: fresh Obsidian startup — do not auto-open

      // Allow any fatal exceptions inside the unawaited scan sequence to securely log
      // without failing the Obsidian Workspace startup initialization.
      scanPromise?.catch((err) => {
        console.error('TODOseq: Fatal background scanning error:', err);
      });
    });

    this.registerDisposals();
  }

  /**
   * Register every component teardown in the exact order `onunload` used to
   * perform it. The coordinator's synchronous timer stop stays ahead of the
   * EventCoordinator await because registration order is drain order.
   */
  private registerDisposals(): void {
    if (this.disposals.disposed || this.disposals.size > 0) return;
    const d = this.disposals;
    d.register('embedded task list processor', () =>
      this.plugin.embeddedTaskListProcessor?.cleanup(),
    );
    d.register('embedded dashboard processor', () =>
      this.plugin.dashboardProcessor?.cleanup(),
    );
    d.register('dependency refresh timer', () => {
      if (this.dependencyRefreshTimer !== null) {
        window.clearTimeout(this.dependencyRefreshTimer);
        this.dependencyRefreshTimer = null;
      }
    });
    d.register('task dependency manager', () => {
      this.plugin.taskDependencyManager?.destroy();
      this.plugin.taskDependencyManager = null;
    });
    d.register('task update coordinator', () => {
      this.plugin.taskUpdateCoordinator?.destroy();
      this.plugin.taskUpdateCoordinator = null;
    });
    d.register('event coordinator', () => this.eventCoordinator?.destroy());
    d.register('vault scanner', () => this.plugin.vaultScanner?.destroy());
    d.register('property search engine', () => {
      this.plugin.propertySearchEngine?.destroy();
      this.plugin.propertySearchEngine = null;
    });
    d.register('ui manager', () => this.plugin.uiManager?.cleanup());
    d.register('status bar manager', () => {
      this.plugin.statusBarManager?.cleanup();
      this.plugin.statusBarManager = null;
    });
    d.register('reader view formatter', () => {
      this.plugin.readerViewFormatter?.cleanup();
      this.plugin.readerViewFormatter = null;
    });
    d.register('smart date processor', () => {
      this.plugin.smartDateProcessor?.destroy();
      this.plugin.smartDateProcessor = null;
    });
    d.register('remaining references', () => {
      this.plugin.taskEditor = null;
      this.plugin.editorKeywordMenu = null;
      this.plugin.taskFormatters.clear();
    });
  }

  /**
   * Obsidian lifecycle method called when the plugin is unloaded
   */
  async onunload() {
    if (this.promotionTimer !== null) {
      window.clearTimeout(this.promotionTimer);
      this.promotionTimer = null;
    }
    this.promotionUnsubscribe?.();
    this.promotionUnsubscribe = null;
    this.taskStateUnsubscribe?.();
    this.taskStateUnsubscribe = null;

    // Set window flag to indicate this was a hot reload (not a fresh startup)
    // This survives the reload because hot reload reuses the same JS context.
    // Checked in onLayoutReady to recreate the task list on reload.
    (window as unknown as Record<string, unknown>)[TODOSEQ_HOT_RELOAD_FLAG] =
      true;

    // Close all task list leaves to prevent orphaned views during hot reload
    const leaves = this.plugin.app.workspace.getLeavesOfType(
      TaskListView.viewType,
    );
    for (const leaf of leaves) {
      leaf.detach();
    }

    // Drain every registered component teardown in registration (teardown)
    // order. The registry isolates failures and awaits async disposals.
    // Registration normally happens at the end of onload; the fallback covers
    // an unload that arrives before onload finished.
    if (!this.disposals.disposed && this.disposals.size === 0) {
      this.registerDisposals();
    }
    await this.disposals.disposeAll();
  }

  /**
   * Load settings from storage
   */
  private async loadSettings(): Promise<void> {
    await this.plugin.loadSettings();
  }

  /**
   * Save settings to storage
   */
  private async saveSettings(): Promise<void> {
    await this.plugin.saveSettings();
  }

  /**
   * Open the Auto-Archive preview dialog. Shared by the command, the
   * settings entry point, and (in plan 013) nowhere else — the auto-run
   * never opens a dialog.
   */
  openArchiveDialog(): void {
    const service = this.plugin.archiveService;
    const scanner = this.plugin.vaultScanner;
    const { taskStateManager, taskUpdateCoordinator, keywordManager } =
      this.plugin;
    if (
      !service ||
      !scanner ||
      !taskStateManager ||
      !taskUpdateCoordinator ||
      !keywordManager
    ) {
      new Notice(
        'Archive service is not ready yet. Try again after the vault scan completes.',
      );
      return;
    }
    const dialog = new ArchiveDialog(
      {
        settings: this.plugin.settings,
        taskStateManager,
        taskUpdateCoordinator,
        archiveService: service,
        keywordManager,
        vaultScanner: scanner,
        saveSettings: () => this.plugin.saveSettings(),
        performUndo: () => this.performArchiveUndo(),
        retryReferenceRepairs: () => this.retryArchiveReferenceRepairs(),
        migrateArchivedDependents: (task) =>
          this.migrateArchivedDependents(task),
        app: this.plugin.app,
      },
      scanner.getKeywordManager(),
    );
    dialog.open();
  }

  /**
   * Move one archived task's incoming active references into ARCHIVED_BLOCKER
   * history. Failures are returned, never thrown: the archive has already
   * happened and must not be rolled back because a dependent line changed.
   */
  private pendingArchiveReferenceRepairs: Array<{
    dependent: Task;
    references: string[];
  }> = [];

  private async migrateArchivedDependents(
    task: Task,
    incoming?: readonly { dependent: Task; references: string[] }[],
  ): Promise<{ migrated: number; failures: ArchiveReferenceFailure[] }> {
    const manager = this.plugin.taskDependencyManager;
    const coordinator = this.plugin.taskUpdateCoordinator;
    if (!manager || !coordinator) return { migrated: 0, failures: [] };

    // The caller must inventory active references before the archive write:
    // a completed prerequisite has no blocking reason, and once archived it
    // is no longer in the index.
    const referencesByDependent =
      incoming ?? manager.getIncomingActiveReferences(task);
    const byDependent = new Map<string, { task: Task; references: string[] }>();
    for (const { dependent, references } of referencesByDependent) {
      if (references.length > 0) {
        byDependent.set(getTaskKey(dependent), {
          task: dependent,
          references: [...new Set(references)],
        });
      }
    }

    let migrated = 0;
    const failures: ArchiveReferenceFailure[] = [];
    const retry: Array<{ dependent: Task; references: string[] }> = [];
    for (const { task: dependent, references } of byDependent.values()) {
      try {
        const result = await coordinator.updateTaskDependency(
          dependent,
          'archive',
          references,
        );
        if (result.status === 'applied') {
          migrated += references.length;
        } else {
          retry.push({ dependent, references });
          for (const reference of references) {
            failures.push({
              path: dependent.path,
              reference,
              reason:
                result.status === 'failed' && result.reason
                  ? result.reason
                  : result.status,
            });
          }
        }
      } catch (error) {
        retry.push({ dependent, references });
        for (const reference of references) {
          failures.push({
            path: dependent.path,
            reference,
            reason: error instanceof Error ? error.message : 'write failed',
          });
        }
      }
    }
    this.pendingArchiveReferenceRepairs = retry;
    return { migrated, failures };
  }

  /** Retry only dependent references that failed in the last archive run. */
  async retryArchiveReferenceRepairs(): Promise<void> {
    const pending = this.pendingArchiveReferenceRepairs;
    if (pending.length === 0) return;
    const target = pending[0].dependent;
    this.pendingArchiveReferenceRepairs = [];
    const result = await this.migrateArchivedDependents(target, pending);
    new Notice(
      result.failures.length === 0
        ? 'Archive dependent references repaired'
        : `${result.failures.length} dependent reference(s) still could not be updated`,
    );
  }

  private scheduleDependencyPromotions(): void {
    if (this.promotionTimer !== null) return;
    this.promotionTimer = window.setTimeout(() => {
      this.promotionTimer = null;
      void this.promoteArchivedReferences();
    }, 250);
  }

  /**
   * Coalesce UI refresh work after a dependency snapshot publication. A
   * blocker completed in another file changes derived state without changing
   * the visible files, so rows, embeds, reader badges and diagnostics must be
   * refreshed from the publication rather than from a file event.
   */
  scheduleDependencySurfaceRefresh(): void {
    if (!this.plugin.taskDependencyManager) return;
    if (this.dependencyRefreshTimer !== null) return;

    this.dependencyRefreshTimer = window.setTimeout(() => {
      const manager = this.plugin.taskDependencyManager;
      if (!manager) {
        this.dependencyRefreshTimer = null;
        return;
      }

      try {
        // Pump the lazy graph while the timer is still marked pending, so its
        // snapshot callback cannot queue an identical second refresh pass.
        manager.getSnapshot();
      } finally {
        this.dependencyRefreshTimer = null;
      }

      this.plugin.uiManager
        ?.refreshOpenTaskListViews?.()
        .catch((error: unknown) => {
          console.debug('[TODOseq] Failed to refresh task list:', error);
        });
      this.plugin.embeddedTaskListProcessor?.refreshAllEmbeddedTaskLists?.();
      this.plugin.dashboardProcessor?.refreshAllDashboards?.();
      this.plugin.refreshVisibleEditorDecorations?.();
      this.plugin.refreshReaderViewFormatter?.();
    }, 25);
  }

  /**
   * Move a restored target's history references back to BLOCKER. Idempotent:
   * the next pass sees no promotions once the source properties are updated.
   */
  async promoteArchivedReferences(): Promise<void> {
    const manager = this.plugin.taskDependencyManager;
    const coordinator = this.plugin.taskUpdateCoordinator;
    const stateManager = this.plugin.taskStateManager;
    if (!manager || !coordinator || !manager.isValidationReady()) return;

    const promotions = manager.getArchivedReferencePromotions();
    if (promotions.length === 0) return;

    const byDependent = new Map<string, { task: Task; references: string[] }>();
    for (const promotion of promotions) {
      const dependent = stateManager
        .getTasks()
        .find((task) => getTaskKey(task) === promotion.dependentKey);
      if (!dependent) continue;
      const entry = byDependent.get(promotion.dependentKey) ?? {
        task: dependent,
        references: [],
      };
      if (!entry.references.includes(promotion.reference)) {
        entry.references.push(promotion.reference);
      }
      byDependent.set(promotion.dependentKey, entry);
    }

    let changed = false;
    for (const { task, references } of byDependent.values()) {
      try {
        const result = await coordinator.updateTaskDependency(
          task,
          'promote',
          references,
        );
        if (result.status === 'applied') {
          changed = true;
        } else {
          console.debug(
            'TODOseq: archived reference promotion skipped for',
            task.path,
            result.status === 'failed' ? result.reason : result.status,
          );
        }
      } catch (error) {
        console.debug(
          'TODOseq: archived reference promotion failed for',
          task.path,
          error,
        );
      }
    }
    if (changed) stateManager.notifySubscribers();
  }

  /**
   * Opt-in auto-archive (plan 013): after a full vault scan, archive tasks
   * matching the days-mode criteria when the user enabled the setting.
   * Silent-except-notice: no matches → no notice; the completion notice
   * carries an Undo button that reuses the shared undo flow. Never throws
   * into the scan listener.
   */
  private runAutoArchiveIfEnabled(): void {
    const service = this.plugin.archiveService;
    const coordinator = this.plugin.taskUpdateCoordinator;
    const taskArchive = this.plugin.settings.taskArchive;
    const decision = shouldAutoArchive({
      autoArchiveEnabled: taskArchive?.autoArchiveEnabled === true,
      hasService: !!service && !!coordinator,
      isManualRunInProgress: service?.isRunning() === true,
    });
    if (!decision.run) {
      console.debug(`TODOseq: auto-archive skipped (${decision.reason})`);
      return;
    }

    // Fire-and-forget with full error containment — never break the scan listener.
    void (async () => {
      if (!service || !coordinator) return; // re-check inside the async closure
      // Enforce days-mode for automatic runs regardless of the saved
      // criterionMode: date mode is manual-run only by product decision.
      const matches = service.evaluateArchiveCriteria(
        this.plugin.taskStateManager.getTasks(),
        { ...taskArchive, criterionMode: 'days' },
        new Date(),
      );
      if (matches.length === 0) return; // no notice on no-ops

      const taskStateManager = this.plugin.taskStateManager;
      const result = await service.applyArchives(matches, {
        getTask: (path, line, cellIndex) =>
          taskStateManager.findTaskByPathAndLine(path, line, cellIndex),
        apply: (task, target) =>
          coordinator.updateTaskState(task, target, 'task-list'),
        getIncomingReferences: (task) =>
          this.plugin.taskDependencyManager?.getIncomingActiveReferences(
            task,
          ) ?? [],
        migrateDependents: (task, incoming) =>
          this.migrateArchivedDependents(task, incoming),
      });

      const archivedCount = result.archived.length;
      const failureCount = result.referenceFailures.length;
      if (archivedCount === 0) return;

      const failureSentence =
        failureCount > 0
          ? ` ${failureCount} dependent reference${
              failureCount === 1 ? '' : 's'
            } could not be updated.`
          : '';
      showArchiveRunNotice(
        `TODOseq auto-archived ${archivedCount} task${
          archivedCount === 1 ? '' : 's'
        }.${failureSentence}`,
        {
          actionLabel:
            failureCount > 0
              ? 'Retry repairs'
              : service.hasUndoableRun()
                ? 'Undo'
                : undefined,
          onAction:
            failureCount > 0
              ? () => void this.retryArchiveReferenceRepairs()
              : () => void this.performArchiveUndo(),
          timeoutMs: 10_000,
        },
      );
    })().catch((error) => {
      console.debug('TODOseq: auto-archive skipped:', error);
    });
  }

  /**
   * Revert the most recent archive run (session undo). Each journal record
   * is verified against the current file line before reverting; changed or
   * missing lines are skipped and reported. Shared by the undo command and
   * the auto-run completion notice (plan 013) so the flows cannot drift.
   */
  async performArchiveUndo(): Promise<void> {
    const service = this.plugin.archiveService;
    const coordinator = this.plugin.taskUpdateCoordinator;
    if (!service || !coordinator) return;

    try {
      const outcome = await service.undoLastRun({
        // Live line read: prefers the editor buffer for open files (cachedRead
        // can lag until autosave, which would fail undo verification).
        getRawLine: (path, line) => this.plugin.readLiveLine(path, line),
        apply: async (task, originalState) => {
          // The service re-applies the journaled full-task snapshot (current
          // rawText + archived state) — no reconstruction needed. Table-cell
          // tasks carry their isTableTask/tableCell identity in the
          // snapshot, so generateTaskLine regenerates the cell correctly.
          //
          // 'archive-undo', not 'task-list': the journaled state is a completed
          // keyword, and writing a completed keyword through the ordinary path
          // rolls a recurring task forward to its next occurrence instead of
          // restoring what was archived.
          await coordinator.updateTaskState(
            task,
            originalState,
            'archive-undo',
          );
        },
      });

      new Notice(
        `Restored ${outcome.reverted.length} task${
          outcome.reverted.length === 1 ? '' : 's'
        }` +
          (outcome.skipped.length > 0
            ? `, skipped ${outcome.skipped.length}`
            : ''),
      );
      // No full rescan: the coordinator re-added restored tasks to the state
      // manager (archived→non-archived re-add path). A rescan would read
      // stale pre-undo content via cachedRead for open files and undo the
      // manager update.
    } catch (error) {
      console.debug('TODOseq: archive undo failed:', error);
      new Notice('Undo failed. See console for details.');
    }
  }
}
