# Architecture Documentation

## Overview

TODOseq is a lightweight, keyword-based task tracker for Obsidian that provides advanced task management capabilities while preserving users' original Markdown formatting. The architecture is designed around principles of **centralized state management**, **event-driven updates**, and **layered separation of concerns**.

### Core Philosophy

1. **Non-intrusive Integration**: Tasks exist as plain text in Markdown files - no special syntax required
2. **Performance First**: Incremental scanning, optimistic updates, and efficient parsing
3. **Reactive UI**: Immediate feedback with async persistence for smooth user experience
4. **Type Safety**: Comprehensive TypeScript interfaces throughout the codebase

## High-Level System Architecture

```mermaid
graph TB
    subgraph "Obsidian Platform"
        ObsidianAPI["Obsidian APIs"]
        Workspace["Workspace Manager"]
        FileSystem["File System"]
        Editor["Editor (CodeMirror)"]
    end

    subgraph "TODOseq Plugin"
        Main[Main Plugin Class<br/>TodoTracker]

         subgraph "Service Layer"
             StateManager["TaskStateManager<br/>Central State"]
             VaultScanner["VaultScanner<br/>File Monitoring"]
             UpdateCoordinator["TaskUpdateCoordinator<br/>Update Pipeline"]
             EditorController["EditorController<br/>Editor Operations"]
             TaskWriter["TaskWriter<br/>File Operations"]
             EventCoordinator["EventCoordinator<br/>Unified Event Handling"]
             PropertySearchEngine["PropertySearchEngine<br/>Property Search"]
             StateTransitionManager["TaskStateTransitionManager<br/>State Transitions"]
             RecurrenceCoordinator["RecurrenceCoordinator<br/>Recurrence Coordination + Date Math"]
             TransitionParser["TransitionParser<br/>State Transition Syntax"]
             SmartDateProcessor["SmartDateProcessor<br/>Date Conversion"]
             SavedSearchManager["SavedSearchManager<br/>Saved Searches"]
             ArchiveService["ArchiveService<br/>Auto-Archive Engine"]
         end

        subgraph "UI Layer"
            UIManager["UIManager<br/>UI Coordination"]
            TaskListView["TaskListView<br/>Main Task Panel"]
            ReaderFormatter["ReaderViewFormatter<br/>Reader Mode"]
            StatusBarManager["StatusBarManager<br/>Status Bar"]
            EditorKeywordMenu["EditorKeywordMenu<br/>Keyword Menu"]
            StateMenuBuilder["StateMenuBuilder<br/>State Menu"]
            EmbeddedProcessor["TodoseqCodeBlockProcessor<br/>Embedded Lists"]
            SearchOptionsDropdown["SearchOptionsDropdown<br/>Search Options"]
            SearchSuggestionDropdown["SearchSuggestionDropdown<br/>Search Suggestions"]
            DatePicker["DatePicker<br/>Date Picker Dialog"]
            SavedSearchDialog["SavedSearchDialog<br/>Saved Search Dialog"]
            TaskContextMenu["TaskContextMenu<br/>Task Context Menu"]
            TaskDragDropHandler["TaskDragDropHandler<br/>Drag & Drop"]
            TaskItemRenderer["TaskItemRenderer<br/>Task Item Rendering"]
            TaskListFilter["TaskListFilter<br/>View Mode & Sort"]
            ChunkedRenderQueue["ChunkedRenderQueue<br/>Chunked Rendering"]
            TaskElementCache["TaskElementCache<br/>Element Caching"]
            EmbeddedTaskItemRenderer["EmbeddedTaskItemRenderer<br/>Embedded Item Rendering"]
            EmbeddedTaskListManager["EmbeddedTaskListManager<br/>Embedded Filtering"]
            EmbeddedTaskListEventHandler["EmbeddedTaskListEventHandler<br/>Embedded Events"]
            DashboardProcessor["DashboardCodeBlockProcessor<br/>Dashboard Cards"]
            DashboardAggregator["DashboardAggregator<br/>Dashboard Aggregation"]
            DashboardRenderer["DashboardRenderer<br/>Dashboard Rendering"]
            ArchiveDialog["ArchiveDialog<br/>Archive Preview & Confirm"]
        end

        subgraph "Parser Layer"
            TaskParser["TaskParser<br/>Markdown Engine"]
            OrgModeParser["OrgModeTaskParser<br/>Org-mode Engine"]
            CodeCommentParser["CodeCommentTaskParser<br/>Code File Parser"]
            ParserRegistry["ParserRegistry<br/>Parser Router"]
            LanguageRegistry["LanguageRegistry<br/>Comment Syntax"]
            DateParser["DateParser<br/>Date Recognition"]
            NaturalDateParser["NaturalDateParser<br/>Natural Date Parsing"]
        end

        subgraph "Search Layer"
            Search["Search System<br/>Query Engine"]
            SearchParser["Search Parser<br/>AST Builder"]
            SearchEvaluator["Search Evaluator<br/>Task Filtering"]
            SearchTokenizer["SearchTokenizer<br/>Lexical Analysis"]
            SearchSuggestions["SearchSuggestions<br/>Auto-complete"]
        end

        subgraph "Utilities"
            TaskUtils["Task Utilities"]
            KeywordManager["KeywordManager<br/>Keyword Classification"]
            SettingsMigration["SettingsMigration<br/>Settings Migration"]
            DateUtils["Date Utilities"]
            SettingsUtils["Settings Utils"]
            RegexCache["RegexCache<br/>Pattern Caching"]
            Patterns["Regex Patterns"]
            TaskSort["Task Sorting"]
            TaskUrgency["Task Urgency"]
            DailyNoteUtils["Daily Note Utils"]
            TaskSubBullets["TaskSubBullets<br/>Subtask Operations"]
            PropertyEvaluator["PropertyEvaluator<br/>Property Evaluation"]
            MobileUtils["MobileUtils<br/>Mobile Detection"]
            OrgPatterns["OrgPatterns<br/>Org-mode Patterns"]
            DateRepeater["DateRepeater<br/>Date Repeat Logic"]
            TaskFormat["TaskFormat<br/>Task Formatting"]
        end

        subgraph "Lifecycle"
            LifecycleManager["PluginLifecycleManager<br/>Plugin Lifecycle"]
        end
    end

    subgraph "External Dependencies"
        DailyNotes["Daily Notes Interface"]
        ChronoNode["chrono-node<br/>Date Parsing Library"]
    end

    %% Connections
    Main --> StateManager
    Main --> VaultScanner
    Main --> UpdateCoordinator
    Main --> UIManager
    Main --> EventCoordinator
    Main --> PropertySearchEngine
    Main --> RecurrenceCoordinator
    Main --> SmartDateProcessor

    StateManager --> TaskListView
    StateManager --> EmbeddedProcessor
    StateManager --> Search

    VaultScanner --> ParserRegistry
    ParserRegistry --> TaskParser
    ParserRegistry --> OrgModeParser
    ParserRegistry --> CodeCommentParser
    CodeCommentParser --> LanguageRegistry
    TaskParser --> LanguageRegistry
    TaskParser --> DateParser
    OrgModeParser --> DateParser
    VaultScanner --> FileSystem

    SmartDateProcessor --> Editor
    SmartDateProcessor --> NaturalDateParser
    NaturalDateParser --> ChronoNode

    UpdateCoordinator --> StateManager
    UpdateCoordinator --> TaskWriter
    UpdateCoordinator --> UIManager
    UpdateCoordinator --> RecurrenceCoordinator

    Main --> ArchiveService
    ArchiveService --> UpdateCoordinator
    ArchiveService --> KeywordManager
    ArchiveDialog --> ArchiveService
    ArchiveDialog --> KeywordManager

    EventCoordinator --> VaultScanner
    EventCoordinator --> PropertySearchEngine
    EventCoordinator --> FileSystem

    PropertySearchEngine --> Search
    Search --> SearchParser
    Search --> SearchEvaluator
    Search --> StateManager

    UIManager --> Editor
    UIManager --> TaskListView
    UIManager --> ReaderFormatter

    TaskListView --> Search
    TaskWriter --> FileSystem

    TaskParser --> DateParser
    TaskParser --> LanguageRegistry
    TaskParser --> TaskUtils
    TaskParser --> KeywordManager
    TaskWriter --> KeywordManager
    EditorController --> KeywordManager

    %% Keyword and State Management
    KeywordManager --> TaskStateTransitionManager
    TaskStateTransitionManager --> TaskWriter
    TaskStateTransitionManager --> EditorController

    %% Search dropdown connections
    TaskListView --> SearchOptionsDropdown
    TaskListView --> SearchSuggestionDropdown
    SearchOptionsDropdown --> SearchSuggestionDropdown

    %% External connections
    Main --> ObsidianAPI
    Main --> Workspace
    VaultScanner --> FileSystem
    TaskWriter --> FileSystem
    DateUtils --> DailyNotes

    %% Styling
    classDef pluginLayer fill:#e1f5fe
    classDef serviceLayer fill:#f3e5f5
    classDef uiLayer fill:#e8f5e8
    classDef parserLayer fill:#fff3e0
    classDef searchLayer fill:#fce4ec
    classDef external fill:#f5f5f5

    class Main pluginLayer
    class StateManager,VaultScanner,UpdateCoordinator,EditorController,TaskWriter,EventCoordinator,PropertySearchEngine,TaskStateTransitionManager,RecurrenceCoordinator,SmartDateProcessor,SavedSearchManager,ArchiveService serviceLayer
    class UIManager,TaskListView,TaskWriter,ReaderFormatter,EmbeddedProcessor,SearchOptionsDropdown,SearchSuggestionDropdown,DatePicker,SavedSearchDialog,TaskContextMenu,TaskDragDropHandler,TaskItemRenderer,TaskListFilter,ChunkedRenderQueue,TaskElementCache,EmbeddedTaskItemRenderer,EmbeddedTaskListManager,EmbeddedTaskListEventHandler,ArchiveDialog uiLayer
    class TaskParser,OrgModeParser,CodeCommentParser,ParserRegistry,LanguageRegistry,DateParser,NaturalDateParser parserLayer
    class Search,SearchParser,SearchEvaluator searchLayer
    class TaskUtils,KeywordManager,DateUtils,SettingsUtils,Patterns,RegexCache,TaskSort,TaskUrgency,DailyNoteUtils,TaskSubBullets,PropertyEvaluator,MobileUtils,OrgPatterns,DateRepeater,TaskFormat utilityLayer
    class ObsidianAPI,Workspace,FileSystem,Editor,DailyNotes,ChronoNode external
```

### Component initialization

**Core Services (created in main.ts):**

- These are fundamental services that must be created early and are used by multiple components
- `TaskStateManager` - Central state management
- `KeywordManager` - Keyword classification

**Dependent Services (created in PluginLifecycleManager):**

- These are services that depend on core services and are managed together as a lifecycle group
- `VaultScanner` - File monitoring (receives `TaskStateManager`, `KeywordManager`)
- `TaskUpdateCoordinator` - Update pipeline (receives `TaskStateManager`, `KeywordManager`)
- `ArchiveService` - Auto-Archive engine (receives `KeywordManager`, `taskArchive` settings); constructed after `TaskUpdateCoordinator` because apply wiring delegates writes to it
- `TodoseqCodeBlockProcessor` - Embedded lists (receives `TaskUpdateCoordinator`)
- `EventCoordinator` - Event handling (receives `VaultScanner`, `PropertySearchEngine`)
- `SmartDateProcessor` - Automatic date conversion (constructed by the lifecycle manager with the main plugin instance; `setEnabled()` controlled by setting)
- `CodeCommentTaskParser` - Code file scanning (conditionally registered with `ParserRegistry` when `scanCodeFiles` setting enabled)
- Other UI and lifecycle components

**Benefits of this pattern:**

1. **Clear separation**: Core services vs dependent services
2. **Avoids circular dependencies**: Core services created first, dependent services can safely reference them
3. **Centralized lifecycle**: `PluginLifecycleManager` handles all dependent service initialization and cleanup
4. **Consistent ownership**: Each component has a clear owner responsible for its lifecycle

## Component Layering and Separation of Concerns

### 1. Service Layer (Business Logic)

**TaskStateManager** (`src/services/task-state-manager.ts`)

- **Responsibility**: Single source of truth for all task data
- **Key Patterns**: Observer pattern for reactive updates, defensive copying, re-add on undo (`optimisticUpdate()` re-adds a task absent from the manager — the archived → non-archived undo path, since archived tasks are not collected on rescan)
- **Interface**: `findTaskByPathAndLine(path, line, cellIndex?)` (cellIndex disambiguates table-cell siblings), `getTasks()` (returns shallow copy), `setTasks()`, `subscribe(callback)`, `optimisticUpdate()`, `updateTaskByPathAndLine()`, `addTask()`, `removeTasks()`, `adjustLineIndices()`
- **Mutation Policy**: External consumers receive shallow copies; internal methods may mutate task objects for performance

**VaultScanner** (`src/services/vault-scanner.ts`)

- **Responsibility**: File system monitoring, incremental scanning, owns KeywordManager. Publication is generation-aware: an active full scan journals paths whose state changed while it ran (incremental update, delete, rename, plugin write) and, in one synchronous tail before each partial/final `setTasks`, replaces its older snapshot for those paths with the current central state. Clean paths keep their scan result; no extra parse or clone happens in the tail.
- **Key Patterns**: Event-driven architecture, performance optimization, yielding to event loop
- **Interface**: `scanVault()`, `updateSettings()`, `getKeywordManager()`, `getParserRegistry()`, `getParser()`, plus inherited `on/off/emit/removeAllListeners` from `EventEmitter<VaultScannerEvents>` for typed event subscription (see [EventEmitter](#eventemittert-src-utilsevent-emitterts))
- **Ownership**: Receives and uses KeywordManager instance; receives fully configured ParserRegistry via constructor
- **Skip Set**: Uses timestamp-based expiration for `skipIncrementalChanges` set (5-second window) to handle chained rapid updates properly

**TaskUpdateCoordinator** (`src/services/task-update-coordinator.ts`)

The unified `updateTask` entry is also the blocked-completion gate. Before it reserves a file generation or performs an optimistic mutation, it consults the current `TaskDependencyManager` snapshot for incomplete→completed state transitions. The default-on `enforceBlockedTasks` setting controls the gate; `forceCompletion` is an explicit, narrowly scoped bypass used by the Complete anyway menu action and the `complete-blocked-task` command. The dependency manager is injected by `PluginLifecycleManager`, so the gate uses the same revisioned graph as search and rendering. Dependency-property mutations (`BLOCKER` add/remove, archive history and promotion) also route through `updateTask` as a typed `dependency-reference` update, so they serialize with state and date writes in the per-file queue; `TaskWriter` remains the primary content writer for task lines and their metadata; the documented exceptions are inline editor-command edits in `EditorController`, block-anchor relocation in `task-block-anchor.ts`, and reference-link repair in `task-reference-service.ts`. Task identity writes (ID and Markdown block anchor) remain TaskWriter operations, and the context menu only copies after a successful persistence result.

- **Responsibility**: Centralized, unified update pipeline with optimistic UI and race condition prevention
- **Key Patterns**: Command pattern, optimistic updates, sync/async phase separation, per-task locking, file queue management
- **Interface**: `updateTask(context)`, `updateTaskState()`, `updateTaskPriority()`, `updateTaskScheduledDate()`, `updateTaskDeadlineDate()`, `updateTaskRecurrence()`, `updateTaskByPath()`
- **Architecture**:
  - **Single Entry Point**: `updateTask(UpdateContext)` is the unified entry point for all task updates
  - **Sync Phase**: Always completes immediately - optimistic update, DOM manipulation, UI refresh
  - **Async Phase**: Background execution - file write, recurrence scheduling, state finalization
  - **Update Types**: `state`, `scheduled-date`, `deadline-date`, `priority`, `closed-date`, `recurrence`
  - **Update Sources**: `editor`, `reader`, `task-list`, `embedded`, `archive-undo` (archive undo restores journaled state verbatim — deliberately skips the recurrence rollover)
- **Recurrence Handling**: Uses `originalNewState` to track user's requested completion state, schedules `RecurrenceCoordinator` for date advancement
- **Undo re-add**: state finalization re-adds a task that is absent from the manager (`addTask`), completing the archived → non-archived undo path when the async phase resolved a different line via `rawText`
- **Per-Task Locking**: Uses `pendingTaskUpdates` Map to serialize rapid updates to the same task (path + line)
- **File Queue**: Uses `fileUpdateQueues` Map to serialize updates per file, preventing race conditions when multiple tasks in the same file are updated rapidly
- **Editor Checkbox Updates**: `performDirectEditorCheckboxUpdate()` updates checkbox visual state after markdown has been updated

**ArchiveService** (`src/services/archive-service.ts`)

- **Responsibility**: Auto-Archive engine — evaluates which completed tasks match archive criteria and applies/undoes bulk keyword rewrites
- **Key Patterns**: Pure/injected design (file writes and state access via `ApplyArchiveDeps`/`UndoDeps`), immutable product invariants (no-CLOSED never matches; first enabled mapping wins; archived states terminal), per-match re-verification before write, per-match error containment in apply and undo (a partially failed run still journals the tasks it archived, so undo covers exactly what executed), session undo journal with per-line verification, `RegexCache` for undo line patterns
- **Interface**: `evaluateArchiveCriteria()`, `applyArchives()`, `undoLastRun()`, `hasUndoableRun()`, `isRunning()`, `updateKeywordManager()`; auto-run eligibility is the module-level `shouldAutoArchive()` helper
- **KeywordManager Currency**: holds a replaceable reference — `recreateParser()` swaps in the fresh manager via `updateKeywordManager()` (KeywordManager snapshots its resolution at construction; a stale reference rejected newly added archived keywords as invalid targets)
- **Used by**: `PluginLifecycleManager` (commands, auto-run, undo), `ArchiveDialog`
- **Ownership**: Created and owned by `PluginLifecycleManager`; stored on main plugin as `archiveService`

**EditorController** (`src/services/editor-controller.ts`)

- **Responsibility**: Editor operations, task parsing under cursor, intent detection
- **Key Patterns**: Bridge pattern, command delegation
- **Interface**: Task cycling, priority changes, keyword toggling
- **Command Palette Actions**: Provides three editor-specific commands that use `editorCheckCallback`:
  - **Open context menu** (`open-context-menu`, icon: `square-menu`): Opens the task context menu at cursor position, providing access to priority, scheduled date, deadline date, and copy/move to today options. Uses CodeMirror editor API (`cmEditor.coordsAtPos()`) to get screen coordinates for positioning the menu. Only appears when cursor is on a valid task line.
  - **Open scheduled date picker** (`open-scheduled-date-picker`, icon: `calendar-clock`): Opens the date picker dialog for setting the scheduled date at cursor position. Uses CodeMirror editor API for positioning. Only appears when cursor is on a valid task line.
  - **Open deadline date picker** (`open-deadline-date-picker`, icon: `calendar-range`): Opens the date picker dialog for setting the deadline date at cursor position. Uses CodeMirror editor API for positioning. Only appears when cursor is on a valid task line.
- **Implementation Details**: All three commands delegate to methods in EditorController: `handleOpenContextMenuAtCursor()`, `handleOpenScheduledDatePickerAtCursor()`, and `handleOpenDeadlineDatePickerAtCursor()`. These methods use the standard Obsidian `editorCheckCallback` signature `(checking: boolean, editor: Editor, view: MarkdownView)` and integrate with `TaskUpdateCoordinator` for task updates.

**TaskWriter** (`src/services/task-writer.ts`)

- **Responsibility**: Atomic file operations, state preservation, formatting, editor-aware writes
- **Key Patterns**: Strategy pattern, atomic operations, editor/vault API handling
- **Interface**: `updateTaskState()`, `updateTaskCycleState()`, `applyLineUpdate()`, `applyRecurrenceUpdate()`, static `generateTaskLine()`, date update methods (`updateTaskScheduledDate()`, `removeTaskScheduledDate()`, `updateTaskDeadlineDate()`, `removeTaskDeadlineDate()`, `updateTaskStartedDate()`, `updateTaskClosedDate()`, `removeTaskClosedDate()`), file persistence
- **Inline Date-Line Helpers**: SCHEDULED/DEADLINE/CLOSED/STARTED line insertion/removal is inlined as private methods on `TaskWriter` (`updateOrInsertDateLine`, `updateOrInsertStartedDateLine`, `removeDateLine`, `removeDateLineInEditor`, `calcDateLineInsertIndex`, `getEffectiveDateLineIndent`, `getExistingDateLineIndent` — formerly a separate `DateLineOperator` module). Insertion order: STARTED first (immediately under the task), then SCHEDULED before DEADLINE, CLOSED after both. Both Editor-API and Vault-API paths route through these shared helpers for consistent indent preservation.
- **Editor Awareness**: Uses Editor API (`editor.replaceRange()`) for active files in source mode to preserve cursor/selection/folds; falls back to Vault API (`vault.process()`) for inactive files or preview mode
- **Table-Cell Writes**: tasks in markdown table cells are written via `applyTableCellUpdate()`, a cell-level `vault.process()` path that rewrites only the cell content, never the surrounding table row structure
- **Extracted Writers**: table-cell writes live in `TaskTableWriter` (`src/services/task-table-writer.ts`) and properties-drawer writes in `TaskPropertiesWriter` (`src/services/task-properties-writer.ts`); `TaskWriter` owns and delegates to both and remains the public write entry point
- **Atomic CLOSED Date Handling**: For non-source mode, CLOSED date is handled atomically with task line update in a single `vault.process()` operation
- **STARTED Date Handling**: `updateTaskStartedDate()` is mode-gated by the `startedDateMode` setting (`'first'` writes the stamp once; `'last'` re-stamps on each fresh entry into an active state); recurring-task rollover clears the finished occurrence's STARTED line inside the same atomic write. `parseStartedDateFromLine()` (static) re-reads a retained STARTED line on both write paths so rapid stale-snapshot state updates keep the correct date
- **Line Delta Returns**: Date update methods return `Task & { lineDelta?: number }` for line index adjustments
- **Checkbox Preservation**: Preserves list marker character (`-`, `*`, `+`) and checkbox state when changing to archived states

**EventCoordinator** (`src/services/event-coordinator.ts`)

- **Responsibility**: Unified vault event handling with debouncing and batching
- **Key Patterns**: Event aggregation, debouncing, batch processing
- **Interface**: `onFileChange()`, `initialize()`, plus inherited `on/off/removeAllListeners` from `EventEmitter<EventCoordinatorEvents>` (typed event subscription; emit is protected). `VaultScanner` and `PropertySearchEngine` are injected as optional constructor parameters. See [EventEmitter](#eventemittert-src-utilsevent-emitterts).

**PropertySearchEngine** (`src/services/property-search-engine.ts`)

- **Responsibility**: Property-based search with caching and optimization
- **Key Patterns**: Lifecycle-owned instance (created and destroyed by
  `PluginLifecycleManager`; no static singleton), caching, async initialization
- **Interface**: `searchProperties()`, `isReady()`, `onFileChanged()`, property cache management

**TransitionParser** (`src/services/transition-parser.ts`)

- **Responsibility**: Parser for declarative state transition syntax, supporting chain transitions, group alternatives, and terminal states
- **Key Patterns**: Parser combinators, syntax tree construction, error handling
- **Interface**: `parse()`, `isTerminalState()` (static), supports syntax like `TODO -> DOING -> DONE` or `(WAIT | WAITING) -> IN-PROGRESS`
- **Used by**: TaskStateTransitionManager
- **Output**: Returns `ParsedTransitionResult` with transitions map and errors

**KeywordManager** (`src/utils/keyword-manager.ts`)

- **Responsibility**: Single source of truth for keyword classification and detection
- **Key Patterns**: Reads directly from settings (no caching), static builtin sets
- **Interface**: `isCompleted()`, `isActive()`, `isWaiting()`, `isInactive()`, `isArchived()`, `getGroup()`, `getAllKeywords()`, `getKeywordsForGroup()`, `getBuiltinActiveKeywords()`, `getBuiltinInactiveKeywords()`, `getBuiltinWaitingKeywords()`, `getBuiltinCompletedKeywords()`, `getBuiltinArchivedKeywords()`, `getDefaultInactive()`, `getDefaultActive()`, `getDefaultCompleted()`
- **Default Keywords**: Provides methods to get default keywords for each group (`getDefaultInactive()`, `getDefaultActive()`, `getDefaultCompleted()`) which prefer standard keywords (TODO, DOING, DONE) when available
- **Used by**: TaskParser, OrgModeTaskParser, VaultScanner (owns instance), TaskWriter, EditorController, RecurrenceCoordinator, UI components (task-list-view, task-renderer), task-sort, task-urgency
- **Ownership**: the initial instance is created in `main.ts`; `VaultScanner` recreates it on settings updates and exposes the current instance via `vaultScanner.getKeywordManager()`

**TaskStateTransitionManager** (`src/services/task-state-transition-manager.ts`)

- **Responsibility**: State transition logic for task cycling and toggling
- **Key Patterns**: State machine, immutable archived states
- **Interface**: `getNextState()`, `getCycleState()`, `canTransition()`, `isArchivedState()`
- **Used by**: TaskWriter, EditorController, UI components

**RecurrenceCoordinator** (`src/services/recurrence-coordinator.ts`)

- **Responsibility**: Centralized coordination for recurrence updates (date advancement for recurring tasks) **and** owns the recurrence date math (next-date calculation + warning-period carry-over for repeats)
- **Key Patterns**: Per-task tracking, delayed updates, vault-based file operations, pure-math date calculation
- **Interface**: `scheduleRecurrence()`, `cancelRecurrence()`, `performRecurrenceUpdate()`, `calculateNextDates()`, `destroy()`, `setTaskUpdateCoordinator()`, `setKeywordManager()`
- **Inline Date Math**: `calculateNextDates()` is an inlined public method on `RecurrenceCoordinator` (the previous delegation to a separate `RecurrenceManager` service has been removed). It accepts the structural `RecurrenceDateLineParser` interface — which replaces the deleted `DateLineParser` interface — and any object satisfying its `getDateLineType(line, indent)` shape is accepted. The pure-math result is typed as `RecurrenceDateCalculationResult`, while the orchestration result (`performRecurrenceUpdate`) is typed as `RecurrenceUpdateResult`. The two result types are intentionally separate shapes (no field overlap — cross-assignment is a compile error) to prevent accidental confusion between math output and orchestration outcome. Warning-period semantics: `-Nd` (non-firstOnly) is preserved across repeats; `--Nd` (isFirstOnly) is stripped after first occurrence (returned as `null` to signal stripping downstream).
- **Editor-Aware Reads**: `getFileContent()` prefers the live editor buffer (source-mode view of the file) and falls back to a vault read, so a recurrence update never overwrites unsaved edits
- **TaskUpdateCoordinator Integration**: Uses `setTaskUpdateCoordinator()` to avoid circular dependency, delegates all updates to `TaskUpdateCoordinator`
- **State Independence**: For recurring tasks (those with repeat dates), advances dates regardless of current task state (since DONE state is intentionally skipped during completion)
- **Used by**: TaskUpdateCoordinator, VaultScanner

**SmartDateProcessor** (`src/services/smart-date-processor.ts`)

- **Responsibility**: Automatic conversion of natural language dates in task text (e.g., "today", "next Monday") to structured org-mode date lines (SCHEDULED/DEADLINE) when the user finishes typing a task line
- **Key Patterns**: Debounce strategy, cursor-leave detection, editor dispatch
- **Interface**: `handleEditorUpdate(view, update)`, `handleCursorLeave(view, previousLine)`, `setEnabled(state)`, `destroy()`
- **Trigger Sources**: Two triggers — `'debounce'` (user presses Enter/Down/Right, cursor leaves line) and `'cursorLeave'` (user presses Up/Left/clicks away)
- **Implementation**: Uses 1500ms debounce per editor line via `Map<string, number>`; when triggered, consumes `ParsedDateInfo` from `NaturalDateParser` and applies the date transformation via `EditorView.dispatch()` (single CM6 change)
- **Dependencies**: Uses `NaturalDateParser` for date extraction; `formatOrgDate()` for date formatting; `getDateLineIndent()` for indentation
- **Ownership**: Created and owned by `PluginLifecycleManager`; stored on main plugin as `smartDateProcessor`
- **Lifecycle**: `setEnabled()` controlled by `smartDateParsing.enabled` setting; `destroy()` clears all debounce timers

**SavedSearchManager** (`src/services/saved-search-manager.ts`)

- **Responsibility**: CRUD operations for saved searches (create, read, update, delete, reorder)
- **Key Patterns**: Pure functions operating on settings, validation, unique ID generation
- **Interface**: `createSavedSearch()`, `addSavedSearch()`, `updateSavedSearch()`, `deleteSavedSearch()`, `getSavedSearches()`, `findSavedSearch()`, `findSavedSearchByQuery()`, `reorderSavedSearches()`, `validateSavedSearchName()`
- **Validation**: Name length capped at 50 characters; empty names rejected
- **Used by**: SearchOptionsDropdown, settings UI

### 2. UI Layer (User Interaction)

**UIManager** (`src/ui-manager.ts`)

- **Responsibility**: Central UI coordination, extension registration, checkbox handling
- **Key Patterns**: Extension system, event delegation, default behavior prevention
- **Interface**: UI component lifecycle, event coordination
- **Checkbox Handling**: `handleCheckboxToggle()` prevents default Obsidian checkbox behavior and uses `updateTaskByPath()` for full control of updates

**TaskListView** (`src/view/task-list/task-list-view.ts`)

- **Responsibility**: Main task panel with search, filtering, sorting
- **Key Patterns**: Observer pattern, component-based rendering
- **Interface**: Obsidian View API implementation
- **Task Updates**: Uses `updateTaskState()` directly through `TaskUpdateCoordinator` with task object
- **Modules**: `task-list-view.ts` holds view state and lifecycle and delegates to focused modules: `task-list-toolbar.ts` (toolbar construction), `task-issues-surface.ts` (issues indicator and panel), `search-suggestions.ts` (suggestion dropdowns, history capture, debounced settings save), `saved-searches.ts` (saved-search dialogs and bookmark button), `task-list-task-actions.ts` (context-menu callbacks and task mutations), `task-list-navigation.ts` (opening task locations), `task-list-main-tab.ts` (main-tab margins, readable line length, background menu) and `task-list-renderer.ts` (search filtering, row reconciliation, lazy pagination)

**ReaderViewFormatter** (`src/view/markdown-renderers/reader-formatting.ts`)

- **Responsibility**: Task keyword formatting in reader/preview mode
- **Key Patterns**: Double-click detection, settings change detection
- **Interface**: `registerPostProcessor()`, `updateSettings()`, `cleanup()`, keyword styling, state menus
- **Task Updates**: Uses `updateTaskByPath()` through `TaskUpdateCoordinator`
- **Extracted Renderers**: priority-pill rendering lives in `reader-priority-pills.ts`, the properties disclosure and line/range helpers in `reader-metadata.ts`, and source-line location in `reader-task-locator.ts`; the formatter owns the post-processor pipeline and delegates to all three

**StatusBarManager** (`src/view/editor-extensions/status-bar.ts`)

- **Responsibility**: Status bar integration with task count display
- **Key Patterns**: Event subscription, UI updates
- **Interface**: `setupStatusBarItem()`, task count display

**EditorKeywordMenu** (`src/view/editor-extensions/editor-keyword-menu.ts`)

- **Responsibility**: In-editor keyword interaction and menu display
- **Key Patterns**: Context menu, keyword detection
- **Interface**: Keyword menu management

**StateMenuBuilder** (`src/view/components/state-menu-builder.ts`)

- **Responsibility**: Context menu generation for task state changes
- **Key Patterns**: Dynamic menu building, state categorization
- **Interface**: `getSelectableStatesForMenu()`, menu generation
- **Menu policy**: Forces a DOM menu on desktop (macOS `nativeMenus` vault config defaults to true); leaves the menu native on mobile, where Obsidian 1.16 renders `Menu` natively and owns placement inside the sidebar document.

**TodoseqCodeBlockProcessor** (`src/view/embedded-task-list/code-block-processor.ts`)

- **Responsibility**: Embedded task list processing in markdown blocks
- **Key Patterns**: Post-processor registration, separate lifecycle
- **Interface**: Code block parsing, embedded list rendering
- **Task Updates**: Uses `updateTaskByPath()` directly through `TaskUpdateCoordinator`

**SearchOptionsDropdown** (`src/view/components/search-options-dropdown.ts`)

- **Responsibility**: Search options and history management with dropdown UI
- **Key Patterns**: Dropdown UI, search history, debounced updates
- **Interface**: Search history management, options display, debounce control

**SearchSuggestionDropdown** (`src/view/components/search-suggestion-dropdown.ts`)

- **Responsibility**: Search query suggestions and autocomplete
- **Key Patterns**: Prefix matching, suggestion ranking, dropdown UI
- **Interface**: Suggestion generation, prefix filtering, keyboard navigation

**TaskContextMenu** (`src/view/components/task-context-menu.ts`)

- **Responsibility**: Right-click context menu for tasks in the main task list, providing quick access to common actions
- **Key Patterns**: Single-instance pattern, keyboard navigation, mobile long-press support
- **Interface**: `show(task, position)`, `showAtMouseEvent()`, `hide()`, `isVisible()`, `cleanup()`
- **Features**: Go to task, priority selection, scheduled date shortcuts, deadline date picker, copy/move to today
- **Used by**: TaskListView, EmbeddedTaskItemRenderer

**ArchiveDialog** (`src/view/components/archive-dialog.ts`)

- **Responsibility**: Preview-and-confirm modal for archive runs — criteria selection, mapping rows, capped preview with per-row and bulk include/exclude, apply
- **Key Patterns**: Custom modal with focus trap and `activeDocument` popout support, 200-row render cap with "+N more" footer, cell-scoped selection keys via `getMatchKey()` (`path:line:cellIndex`) so sibling table-cell tasks are included/excluded independently, merge-write persistence via `mergeMappingRowsIntoStored()` so settings-tab and dialog writes cannot clobber each other, shared `showArchiveRunNotice()` for both run paths
- **Used by**: `PluginLifecycleManager.openArchiveDialog()`
- **Ownership**: Constructed on demand by `PluginLifecycleManager`

**DatePicker** (`src/view/components/date-picker-menu.ts`)

- **Responsibility**: Comprehensive date and time picker with repeat options, calendar grid, and warning period support
- **Key Patterns**: Single-instance pattern, submenu overlay, quick select options, calendar navigation
- **Interface**: `show(position, mode, initialDate?, initialRepeat?, initialWarningPeriod?)`, `hide()`, `isVisible()`, `cleanup()`
- **Features**: Quick date selections (Today, Tomorrow, Next weekend, Next week); calendar grid with month navigation; time picker with 30-minute increments; repeat options (Daily, Weekly, Monthly, Yearly, Custom); custom repeat dialog; warning period selection; scheduled/deadline modes
- **Single-instance**: Only one picker open at a time via `BaseDialog.closeAnyActiveDialog()`
- **Mobile Support**: Centers dialog on phones, adds backdrop for focus
- **Used by**: TaskContextMenu, TaskListView

**SavedSearchDialog** (`src/view/components/saved-search-dialog.ts`)

- **Responsibility**: Modal dialog for creating or editing saved searches with form fields for name, query, view mode, sort method, and future task sorting
- **Key Patterns**: Backdrop management, form validation, edit/create modes
- **Interface**: `open()`, `close()`
- **Features**: Pre-filled fields from current view state; validation for name and query; delete button in edit mode; keyboard navigation (Enter to save, Escape to cancel)
- **Used by**: SearchOptionsDropdown

**BaseDialog** (`src/view/components/base-dialog.ts`)

- **Responsibility**: Abstract base class for modal dialogs providing common functionality for dialog management
- **Key Patterns**: Single-instance active dialog management, backdrop handling, keyboard navigation, positioning logic
- **Interface**: `hide()`, `isVisible()`, `cleanup()`, `positionDialog()`, `attachGlobalListeners()`, `detachGlobalListeners()`, `moveFocus()`
- **Features**: Global menu management (only one menu open at a time); phone-specific backdrop and centered positioning; desktop cursor-based positioning with viewport bounds checking; arrow key navigation; scroll-to-hide behavior; mobile touch suppression delay. Listeners and positioning bind to the host element's `doc`/`win` via `src/utils/element-context.ts`, so popups stay in pop-out windows and the Obsidian 1.16 phone sidebar document.
- **Subclasses**: DatePicker, TaskContextMenu (`StateMenuBuilder` is a standalone class, not a `BaseDialog` subclass)

**BaseDropdown** (`src/view/components/base-dropdown.ts`)

- **Responsibility**: Abstract base class for dropdown components providing common positioning, event handling, and keyboard navigation
- **Key Patterns**: Input-relative positioning, visibility change callbacks, blur handling
- **Interface**: `show()`, `hide()`, `isVisible()`, `handleKeyDown()`, `updatePosition()`, `setOnVisibilityChange()`, `cleanup()`
- **Features**: Positioned below input element; tracks visibility state; keyboard navigation (ArrowDown, ArrowUp, Enter, Escape, Tab); resize and scroll repositioning. Position and events bind to the input's owning document/window via `src/utils/element-context.ts`.
- **Subclasses**: SearchOptionsDropdown, SearchSuggestionDropdown

**TaskDragDropHandler** (`src/view/task-list/task-drag-drop.ts`)

- **Responsibility**: Drag and drop support for tasks between files in the task list view
- **Key Patterns**: Modifier key detection (copy/move/migrate), editor drop positioning, drag overlay UI
- **Interface**: `initialize(callbacks)`, `destroy()`
- **Features**: Copy (default), Move (Alt), Migrate (Alt+Ctrl) actions; custom drag overlay showing task text and action label; editor drop position detection via CodeMirror `posAtCoords()`; source file modification (removal for move, keyword replacement for migrate)
- **Desktop Only**: Disabled on mobile via `Platform.isMobile` check
- **Used by**: TaskListView

**TaskItemRenderer** (`src/view/task-list/task-item-renderer.ts`)

- **Responsibility**: Handles rendering individual task items for the Task List View, encapsulating all DOM building logic
- **Key Patterns**: Component-based rendering, link detection, state menu integration, context menu handlers
- **Interface**: `buildTaskListItem(task)`, `updateTaskElementContent(task, element)`, `buildCheckbox()`, `buildKeyword()`, `buildText()`, `buildDateDisplay()`, `buildSubtaskIndicator()`, `renderTaskTextWithLinks()`
- **Features**: Checkbox with extended style support; keyword button with state menu (click, keyboard, context menu, long-press); priority badge; date display with warning period arrows and repeat icons; subtask indicator; file info with source chip; text with clickable wiki links, markdown links, URLs, and tags
- **Smart Diff**: `updateTaskElementContent()` only rebuilds text portion when rawText actually changes
- **Used by**: TaskListView

**TaskListFilter** (`src/view/task-list/task-list-filter.ts`)

- **Responsibility**: View mode and sort method management for the task list, including three-block sorting (active, future, completed)
- **Key Patterns**: Cached keyword sort config, three-block sorting system
- **Interface**: `getViewMode()`, `setViewMode()`, `getSortMethod()`, `setSortMethod()`, `filterTasksByViewMode()`, `transformForView()`, `getKeywordSortConfig()`
- **Sort Methods**: default, sortByScheduled, sortByDeadline, sortByClosedDate, sortByStarted, sortByPriority, sortByUrgency, sortByKeyword
- **View Modes**: showAll, sortCompletedLast, hideCompleted
- **Hidden-count invariant**: `countHiddenByFilters()` shares `classifyTask` + warning-period settings with `transformForView()`, so shown + hidden-future + hidden-completed always equals the input count
- **Used by**: TaskListView

**ChunkedRenderQueue** (`src/view/task-list/chunked-render-queue.ts`)

- **Responsibility**: Chunked rendering with yielding for large task lists to prevent UI freezing
- **Key Patterns**: Batch processing, generation tracking, yield-to-event-loop
- **Interface**: `enqueue(tasks, renderFn, container)`, `clear()`, `renderToFragment(tasks, renderFn, yieldDuringRender?)`
- **Configuration**: 15 tasks per batch, yields every 5 tasks, prioritizes first 10 tasks
- **Generation Tracking**: New `enqueue()` calls invalidate previous renders via generation counter
- **Used by**: TaskListView

**TaskElementCache** (`src/view/task-list/task-element-cache.ts`)

- **Responsibility**: DOM element caching for task items to avoid redundant re-rendering
- **Key Patterns**: Path:line key-based cache, Map storage
- **Interface**: `get(task)`, `set(task, element)`, `invalidate(task)`, `invalidateByKey(key)`, `clear()`, `has(task)`
- **Cache Key**: `getTaskKey(task)` — `${task.path}:${task.line}`, plus `:${cellIndex}` for table-cell tasks
- **Used by**: TaskListView

**Shared row primitives** (`src/view/shared/`)

- **Responsibility**: Row-level rendering and interaction pieces consumed by both the Task List and embedded-list item renderers
- **Modules**: `task-row-text.ts` (link/tag scanning with surface-supplied classes), `task-row-dates.ts` (warning days, arrow direction, warning-period tooltip), `task-row-checkbox.ts` (checkbox presentation/build and the shared toggle skeleton), `task-row-badges.ts` (keyword shell, priority badge, subtask indicator), `task-row-dependency.ts` (dependency marker glyph), `long-press.ts` (touch long-press gesture), `menu-position.ts` (menu-at-event fallback)
- **Surface contract**: `src/view/shared/` owns the row primitives (checkbox, keyword/priority badges, date helpers, text-with-links) consumed by the Task List and embedded list renderers; every surface-specific CSS class, wrapper element and handler wiring stays in its renderer. Reader/editor surfaces are not yet unified: `reader-formatting.ts` still renders its own row decorations.

**EmbeddedTaskItemRenderer** (`src/view/embedded-task-list/embedded-task-item-renderer.ts`)

- **Responsibility**: Renders individual task items within embedded task lists (code blocks)
- **Key Patterns**: State menu integration, context menu handlers, navigation to task source
- **Interface**: `createTaskListItem(task, index, params)`
- **Features**: Three layout modes: default (compact), wrap (full-width with date info rows), dynamic (wrap with inline date badges); checkbox with extended style support; state menu on keyword (click, keyboard, context menu, long-press); priority badge; clickable tags and links; subtask indicator; date badges; repeat icons; file info with urgency display; warning period arrows
- **Navigation**: Click-to-navigate with support for new tab (Ctrl/Cmd+click), split (Shift+click), and middle-click
- **Used by**: EmbeddedTaskListRenderer

**EmbeddedTaskListManager** (`src/view/embedded-task-list/task-list-manager.ts`)

- **Responsibility**: Manages task filtering and sorting for embedded task lists with caching
- **Key Patterns**: Cache with TTL, version-based invalidation, search-based filtering
- **Interface**: `filterAndSortTasks(tasks, params)`, `getTotalTasksCount(tasks, params)`, `filterAndSortTasksWithCount(tasks, params)`, `clearCache()`, `invalidateCache()`, `updateSettings()`
- **Cache**: 5-second TTL with version-based invalidation; cache key includes task count, search hash, sort method, and all parameters
- **Used by**: EmbeddedTaskListEventHandler, TodoseqCodeBlockProcessor

**EmbeddedTaskListEventHandler** (`src/view/embedded-task-list/event-handler.ts`)

- **Responsibility**: Handles real-time updates for embedded task lists, monitoring vault events and triggering re-rendering
- **Key Patterns**: Code block tracking, collapse state management, file-based refresh
- **Interface**: `trackCodeBlock()`, `untrackCodeBlock()`, `toggleCollapse()`, `getCollapseState()`, `refreshAllCodeBlocks()`, `handleFileDeleted()`, `handleFileRenamed()`, `updateSettings()`
- **Features**: Tracks active code blocks by ID; collapse/expand toggle; refreshes code blocks on file open, delete, and rename
- **Used by**: TodoseqCodeBlockProcessor

**DashboardCodeBlockProcessor** (`src/view/embedded-dashboard/dashboard-code-block-processor.ts`)

- **Responsibility**: `todoseq-dashboard` code block processing — aggregated dashboard cards (counts grouped by state, priority, keyword, tag, or date bucket) embedded in any note
- **Key Patterns**: Post-processor registration, archived-task exclusion at the processor input gate (`filterArchivedTasks()`, matching the vault-scanner and Task List rules), 150ms-debounced `TaskStateManager` subscription (no skip-echo flag — dashboards never write tasks), code block tracking with file delete/rename untracking
- **Interface**: `registerProcessor()`, `refreshAllDashboards()`, `updateSettings()`, `cleanup()`
- **Used by**: `PluginLifecycleManager` (constructed + registered after the embedded list processor)

**DashboardAggregator** (`src/view/embedded-dashboard/aggregation.ts`)

- **Responsibility**: Pure aggregation engine — filters tasks through the shared `Search` evaluator, groups matched tasks, and produces click-through filter strings so card counts agree with the Task List by construction
- **Key Patterns**: Evaluator-driven bucket assignment (first-true-wins date buckets), negation-composition "Later" filter from today's search vocabulary, version + params + tasks-reference memo invalidated via `invalidateCache()`
- **Interface**: `aggregate(tasks, params)`, `invalidateCache()`, `composeFilterQuery()`, `WINDOW_BUCKET_FILTERS`, `LATER_FILTER`
- **Used by**: DashboardCodeBlockProcessor

**DashboardRenderer** (`src/view/embedded-dashboard/dashboard-renderer.ts`)

- **Responsibility**: Renders dashboard cards (bar, column, donut, tiles, heatmap, strip) with theme-variable-only styling, and patches counts/shares/shapes in place when group keys are unchanged on task updates
- **Key Patterns**: In-place patch vs. rebuild (`updateContent()`), button semantics with full-context aria-labels, `setTooltip` re-application after patches, container-query responsive layout
- **Interface**: `renderCard()`, `renderContent()`, `updateContent()`, `renderError()`
- **Used by**: DashboardCodeBlockProcessor

### 3. Parser Layer (Data Extraction)

**ITaskParser Interface** (`src/parser/types.ts`)

- **Responsibility**: Defines the contract for all task parsers
- **Key Patterns**: Interface segregation, strategy pattern
- **Interface**: `parseFile()`, `parseLine()`, `supportsFile()`, `getFileExtensions()`

**ParserRegistry** (`src/parser/parser-registry.ts`)

- **Responsibility**: Manages multiple parsers and routes files to appropriate parser
- **Key Patterns**: Registry pattern, factory pattern, file extension routing
- **Interface**: `registerParser()`, `getParserForExtension()`, `getParser()`, `getAllParsers()`, `hasParserForExtension()`, `getSupportedExtensions()`, `unregister()`

**TaskParser** (`src/parser/task-parser.ts`)

- **Responsibility**: Complex regex-based task extraction for Markdown files
- **Key Patterns**: State machine, builder pattern, security-first design
- **Interface**: Implements `ITaskParser`, `parseFile()`, `parseLine()`, language-aware parsing
- **Section headings**: `parseFile`'s line loop tracks the nearest enclosing markdown heading into `Task.parentHeading` (hashes stripped; heading-task lines carry their own text; skipped inside code fences) — the data behind the search `heading:` prefix
- **Creation**: TaskParser.create(keywordManager, app, urgencyCoefficients, parserSettings) - first parameter must be KeywordManager
- **Subtasks**: Supports subtask detection via indented checkbox lines (see [Subtasks](#subtasks) section)

**OrgModeTaskParser** (`src/parser/org-mode-task-parser.ts`)

- **Responsibility**: Parse tasks from Org-mode files (`.org` extension)
- **Key Patterns**: Headline-based parsing, org-mode syntax support
- **Interface**: Implements `ITaskParser`, supports priorities, scheduled/deadline dates
- **Creation**: OrgModeTaskParser.create(keywordManager, app, urgencyCoefficients) - first parameter must be KeywordManager

**LanguageRegistry** (`src/parser/language-registry.ts`)

- **Responsibility**: Defines per-language comment syntax patterns (single-line, multi-line, string literals) used by `CodeCommentTaskParser` to scan code files for TODOseq keywords
- **Key Patterns**: Registry pattern, factory pattern
- **Interface**: `LanguageDefinition`, `LanguageCommentPatterns`, `RegexPair`
- **Used by**: `CodeCommentTaskParser` for language-specific comment detection and string-literal exclusion

**NaturalDateParser** (`src/parser/natural-date-parser.ts`)

- **Responsibility**: Parses natural language date expressions from task text using chrono-node
- **Key Patterns**: Two-pass parsing (recurrence overlay + chrono-node fallback)
- **Interface**: `parse(text, referenceDate?)` returns `ParsedDateInfo | null` with date, type (SCHEDULED/DEADLINE), recurrence info, and matched text range
- **Output**: Consumed by `SmartDateProcessor` for automatic date line insertion in editor
- **Dependency**: Uses `chrono-node` library (`chrono.casual.parse()`) for general date expressions

**CodeCommentTaskParser** (`src/parser/code-comment-task-parser.ts`)

- **Responsibility**: Parses tasks from programming language files by detecting TODOseq keywords inside code comments
- **Key Patterns**: State-machine based line scanning with per-line comment/string context tracking
- **Interface**: Implements `ITaskParser`; `supportsFile()` matches ~40 file extensions; `parseFile()` scans lines with comment-aware keyword detection
- **String Literal Exclusion**: Detects and skips keywords found inside string literals to prevent false positives
- **Registration**: Conditionally registered with `ParserRegistry` in `PluginLifecycleManager` when `scanCodeFiles` setting is enabled (disabled by default)
- **Language Support**: Covers JS, TS, Python, Ruby, Java, Rust, Go, C/C++, C#, Swift, Kotlin, Shell, YAML, TOML, SQL, INI, R, Dockerfile, PowerShell, and more

### 4. Search Layer (Query Processing)

**Search System** (`src/search/search.ts`)

- **Responsibility**: Thin façade over SearchParser and SearchEvaluator — single public entry point for query parsing and evaluation used by views, dropdowns, and the saved-search manager
- **Key Patterns**: Compiler pattern (parsing → AST → evaluation), façade pattern
- **Interface**: `parse()`, `evaluate()`, `validate()`, `getError()`, `clearCache()` (delegates to `SearchParser.clearCache()`), query validation, error handling
- **Note**: All AST caching lives in SearchParser (see below). The cache is transparent — `Search.validate()` and `Search.getError()` pre-warm the cache transparently, so subsequent `Search.evaluate()` calls hit warm ASTs without re-parsing.

**SearchParser** (`src/search/search-parser.ts`)

- **Responsibility**: AST building from query tokens, **and** owns the parsed-AST cache (formerly a private field on `Search`)
- **Key Patterns**: Parser combinators, syntax tree construction, AST caching with FIFO eviction
- **Interface**: Query parsing, AST generation, property filter parsing, `clearCache()` for AST cache invalidation
- **AST Cache**: `astCache: Map<string, SearchNode>` capped at 50 entries (`AST_CACHE_MAX_SIZE`) with strict FIFO eviction on insertion (`astCache.keys().next().value → delete`) when the size cap is reached. Repeat calls for the same query string return the identical AST instance — the AST is immutable post-parse (SearchEvaluator never mutates it), so sharing is safe. Invalid queries are not cached: the parser throws `SearchError` before reaching the cache-write branch, so invalid-query evaluation still re-parses on each call.
- **Validation contract**: closed-domain values are rejected at parse time — `priority:` accepts only high/med/medium/low/none (aliases a/b/c), `blocked:` accepts only unquoted lowercase `true`/`false`, and date prefixes reject date-shaped calendar-invalid values (`2026-02-30`), including range bounds and `<`/`<=`/`>`/`>=` forms; open-domain values (path, file, tag, content, description, heading, state, non-date words) stay accepted. Operator tokens match case-insensitively (`OR`/`AND`); the quoted forms "or"/"and" search the literal words. Errors are `SearchError`s surfaced to users via `Search.getError()`.

**SearchEvaluator** (`src/search/search-evaluator.ts`)

- **Responsibility**: Task matching and filtering based on query AST
- **Key Patterns**: Visitor pattern, filter chain execution, property search integration
- **Interface**: Task evaluation, result filtering, `evaluatePropertyFilter()`, and a batch-local dependency blocked-key set acquired once per pass for `blocked:` filters
- **Default search domain**: an unprefixed term or phrase (`evaluateTerm`/`evaluatePhrase`, via `getSearchableFields`) matches the full original task line (`rawText`), the task's `DESCRIPTION:` line, the file path, or the filename. It also matches `text` when it differs from `rawText`: the parser strips the keyword, priority token and footnote/embed references, so displayed text such as `Review report` (from `Review[^1] report`) is not a contiguous substring of the raw line. Use `content:` for the displayed task text alone, `description:` for the description alone, and `heading:` for the enclosing heading. `parentHeading` is excluded from default matching and reached only through `heading:`.
- **Text matching**: default mode folds both sides through `SearchTextCache` (`src/utils/search-text.ts`) — lowercase, NFD, removal of marks whose preceding base is Latin, the ø/ł/đ/ð/ħ/ı/ß/æ/œ/þ table, then NFC. Only pass-local non-ASCII values are memoized; ASCII takes a lowercase fast path. Strict mode (the A/a toggle) skips folding and compares original text. Phrase leaves use escaped literal text with Unicode outer boundaries (`[\p{L}\p{N}\p{M}\p{Pc}]` on each side), not `\b` or the `i` flag; prefix values keep their substring behavior. Tags are extracted from the original line before folding, and `state:` group aliases are resolved from the original value before any literal comparison.
- **Note**: evaluation assumes parse-time validation has run — `DateUtils.parseDateValue` fails closed on invalid dates so the evaluator's remaining `false` fallbacks are last-resort, not primary behavior

**SearchTokenizer** (`src/search/search-tokenizer.ts`)

- **Responsibility**: Lexical analysis of search queries
- **Key Patterns**: Tokenization, pattern matching, property token detection
- **Interface**: Token generation, lexical analysis, property token handling
- **Case**: operator tokens (`OR`/`AND`) match case-insensitively (Obsidian-parity grammar, word-boundary anchored); the quoted forms "or"/"and" are the escape hatch for searching the literal words.

**SearchSuggestions** (`src/search/search-suggestions.ts`)

- **Responsibility**: Auto-complete functionality for search queries
- **Key Patterns**: Suggestion ranking, prefix matching
- **Interface**: Suggestion generation, completion lists

### 5. Editor Extensions (CodeMirror Plugins)

**smartDateHighlightPlugin** (`src/view/editor-extensions/smart-date-extension.ts`)

- **Responsibility**: Highlights natural-language date expressions on the active task line using a subtle outline and background
- **Key Patterns**: ViewPlugin, Decoration marks, rightmost isolated match
- **Interface**: CodeMirror ViewPlugin via `buildSmartDateDecorations()`
- **Features**: Rebuilds decorations on every document change and selection move; finds rightmost isolated occurrence of matched date expression; skips when inline structured dates are present; case-insensitive matching for naturally-capitalized expressions
- **Dependencies**: Uses `NaturalDateParser`, `SmartDateProcessor.hasInlineStructuredDates()`, `TaskParser.isTaskLine()`

**smartDatePlugin** (`src/view/editor-extensions/smart-date-extension.ts`)

- **Responsibility**: Monitors editor changes and cursor movements to trigger smart date conversion via `SmartDateProcessor`
- **Key Patterns**: ViewPlugin, cursor line tracking, cursor-leave detection
- **Interface**: CodeMirror ViewPlugin
- **Features**: Tracks cursor line across document changes and cursor movements; calls `SmartDateProcessor.handleCursorLeave()` when cursor leaves a line; calls `SmartDateProcessor.handleEditorUpdate()` on document changes
- **Lifecycle**: Does NOT call `smartDateProcessor.destroy()` in `destroy()` — global lifecycle cleanup is handled by `PluginLifecycleManager.onunload()`

**taskKeywordPlugin** (`src/view/editor-extensions/task-formatting.ts`)

- **Responsibility**: CodeMirror extension for task keyword formatting, priority pills, and date line styling in the editor
- **Key Patterns**: ViewPlugin, Decoration marks and widgets, state machine for block tracking
- **Interface**: `TaskKeywordDecorator` class, `PriorityWidget` widget
- **Features**: Keyword highlighting with CSS classes (completed, archived, code block, comment, quote, callout, footnote); priority pills rendered as widgets in Live Preview (raw text when cursor is near); SCHEDULED/DEADLINE/CLOSED date line decoration; language-aware keyword detection in code blocks; code block, comment block, quote block, and footnote state tracking
- **Settings Change Detection**: Uses `SettingsChangeDetector` to detect when formatting settings change
- **Mode Detection**: Handles Source mode vs Live Preview mode transitions

**DateAutocompleteExtension** (`src/view/editor-extensions/date-autocomplete.ts`)

- **Responsibility**: Automatically inserts current date after SCHEDULED: and DEADLINE: keywords when the user types a colon
- **Key Patterns**: Keymap extension, colon detection, context validation
- **Interface**: `dateAutocompleteExtension(settings)` returns CodeMirror Extension
- **Features**: Detects colon after SCHEDULED or DEADLINE; validates keyword position (start of line with optional indentation); validates line context (must follow a task line or another date line); inserts date in YYYY-MM-DD format with selection highlighting
- **Used by**: EditorController (registered as editor extension)

## Component Dependency Diagram

```mermaid
graph TD
    subgraph "Core Components"
        Main[TodoTracker<br/>Main Plugin]
    end

    subgraph "Service Layer Dependencies"
    StateManager[TaskStateManager]
    VaultScanner[VaultScanner]
    UpdateCoordinator[TaskUpdateCoordinator]
    EventCoordinator[EventCoordinator]
    PropertySearchEngine[PropertySearchEngine]
    RecurrenceCoordinator[RecurrenceCoordinator]
    SmartDateProcessor[SmartDateProcessor]
end

     subgraph "UI Layer Dependencies"
         UIManager[UIManager]
         TaskListView[TaskListView]
         ReaderFormatter[ReaderViewFormatter]
         StatusBar[StatusBarManager]
         EditorKeywordMenu[EditorKeywordMenu]
         StateMenuBuilder[StateMenuBuilder]
         EmbeddedProcessor[TodoseqCodeBlockProcessor]
         SearchOptionsDropdown[SearchOptionsDropdown]
         SearchSuggestionDropdown[SearchSuggestionDropdown]
         DatePickerComp[DatePicker]
         SavedSearchDialogComp[SavedSearchDialog]
         TaskContextMenuComp[TaskContextMenu]
         ArchiveDialogComp[ArchiveDialog]
         TaskDragDrop[TaskDragDropHandler]
         TaskItemRendererComp[TaskItemRenderer]
         TaskListFilterComp[TaskListFilter]
         ChunkedRender[ChunkedRenderQueue]
         ElementCache[TaskElementCache]
         EmbeddedItemRenderer[EmbeddedTaskItemRenderer]
         EmbeddedListManager[EmbeddedTaskListManager]
         EmbeddedEventHandler[EmbeddedTaskListEventHandler]
     end

    subgraph "Parser Dependencies"
        TaskParser[TaskParser]
        OrgModeParser[OrgModeTaskParser]
        CodeCommentParser[CodeCommentTaskParser]
        ParserRegistry[ParserRegistry]
        LanguageRegistry[LanguageRegistry]
        DateParser[DateParser]
        NaturalDateParser[NaturalDateParser]
    end

    subgraph "Search Dependencies"
        Search[Search]
        SearchParser[SearchParser]
        SearchEvaluator[SearchEvaluator]
        SearchTokenizer[SearchTokenizer]
        SearchSuggestions[SearchSuggestions]
    end

    subgraph "Utility Dependencies"
        TaskUtils[TaskUtils]
        KeywordManager[KeywordManager]
        DateUtils[DateUtils]
        SettingsUtils[SettingsUtils]
        Patterns[Patterns]
        RegexCache[RegexCache]
        TaskSort[TaskSort]
        TaskUrgency[TaskUrgency]
        DailyNoteUtils[DailyNoteUtils]
        TaskSubBulletsComp[TaskSubBullets]
        PropertyEvaluatorComp[PropertyEvaluator]
        MobileUtilsComp[MobileUtils]
        OrgPatternsComp[OrgPatterns]
        DateRepeaterComp[DateRepeater]
        TaskFormatComp[TaskFormat]
    end

    subgraph "Service Layer Dependencies"
        EditorController[EditorController]
        TaskWriter[TaskWriter]
        SavedSearchMgr[SavedSearchManager]
        ArchiveService[ArchiveService]
    end

    subgraph "Lifecycle Dependencies"
        LifecycleManager[PluginLifecycleManager]
    end

    subgraph "External APIs"
        Obsidian[Obsidian API]
        DailyNotes[Daily Notes Interface]
        ChronoNode[chrono-node]
    end

    %% Dependency arrows (A depends on B)
    Main --> StateManager
    Main --> VaultScanner
    Main --> UpdateCoordinator
    Main --> UIManager
    Main --> EditorController
    Main --> TaskWriter
    Main --> LifecycleManager
    Main --> EventCoordinator
    Main --> PropertySearchEngine
    Main --> RecurrenceCoordinator
    Main --> SmartDateProcessor

    StateManager -.-> Main
    VaultScanner -.-> Main
    UpdateCoordinator -.-> Main
    UIManager -.-> Main
    EditorController -.-> Main
    TaskWriter -.-> Main
    LifecycleManager -.-> Main
    EventCoordinator -.-> Main
    PropertySearchEngine -.-> Main
    SmartDateProcessor -.-> Main

    UpdateCoordinator --> StateManager
    UpdateCoordinator --> TaskWriter
    UpdateCoordinator --> RecurrenceCoordinator

    UIManager --> TaskListView
    UIManager --> ReaderFormatter
    UIManager --> StatusBar
    UIManager --> EditorKeywordMenu
    UIManager --> StateMenuBuilder

     TaskListView --> StateManager
     TaskListView --> Search
     TaskListView --> SearchOptionsDropdown
     TaskListView --> SearchSuggestionDropdown
     SearchOptionsDropdown --> SearchSuggestionDropdown

    VaultScanner --> ParserRegistry
    ParserRegistry --> TaskParser
    ParserRegistry --> OrgModeParser
    ParserRegistry --> CodeCommentParser
    CodeCommentParser --> LanguageRegistry
    TaskParser --> LanguageRegistry
    TaskParser --> DateParser
    OrgModeParser --> DateParser
    TaskParser --> TaskUtils
    TaskParser --> Patterns

    Search --> SearchParser
    Search --> SearchEvaluator
    SearchParser --> SearchTokenizer
    Search --> SearchSuggestions
    Search --> StateManager
    SearchEvaluator --> PropertySearchEngine

    EventCoordinator --> VaultScanner
    EventCoordinator --> PropertySearchEngine

    EditorController --> TaskWriter
    EditorController --> StateManager

    SmartDateProcessor --> NaturalDateParser
    NaturalDateParser --> ChronoNode

    TaskWriter --> Obsidian
    VaultScanner --> Obsidian
    DateUtils --> DailyNotes
    PropertySearchEngine --> Obsidian

    TaskListView --> Obsidian
    ReaderFormatter --> Obsidian

    %% Utility dependencies
    TaskWriter --> TaskUtils
    TaskListView --> TaskUtils
    SearchEvaluator --> TaskUtils
    EditorController --> Patterns

    %% RegexCache dependencies
    VaultScanner --> RegexCache
    SearchEvaluator --> RegexCache

    %% Lifecycle dependencies
    LifecycleManager --> VaultScanner
    LifecycleManager --> TaskWriter
    LifecycleManager --> EditorKeywordMenu
    LifecycleManager --> StatusBar
    LifecycleManager --> TaskListView

    %% Archive dependencies
    LifecycleManager --> ArchiveService
    ArchiveService --> KeywordManager
    ArchiveService --> UpdateCoordinator
    ArchiveDialogComp --> ArchiveService
    ArchiveDialogComp --> KeywordManager
    ArchiveDialogComp --> StateManager

    %% Styling for dependency direction
    linkStyle 0,1,2,3,4,5,6 stroke:#2196f3,stroke-width:2px
    linkStyle 7,8,9,10,11,12 stroke:#4caf50,stroke-width:2px
    linkStyle 13,14,15,16,17,18,19,20,21,22 stroke:#ff9800,stroke-width:2px
    linkStyle 23,24,25,26,27,28,29,30,31 stroke:#9c27b0,stroke-width:2px
    linkStyle 32,33,34,35,36 stroke:#f44336,stroke-width:2px
    linkStyle 37,38,39,40,41 stroke:#607d8b,stroke-width:2px

    %% Class styling for component types
    class Main,LifecycleManager pluginLayer
    class StateManager,VaultScanner,UpdateCoordinator,EditorController,TaskWriter,EventCoordinator,PropertySearchEngine,TaskStateTransitionManager,RecurrenceCoordinator,SmartDateProcessor,SavedSearchMgr,ArchiveService serviceLayer
     class UIManager,TaskListView,ReaderFormatter,StatusBar,EditorKeywordMenu,StateMenuBuilder,EmbeddedProcessor,SearchOptionsDropdown,SearchSuggestionDropdown,DatePickerComp,SavedSearchDialogComp,TaskContextMenuComp,TaskDragDrop,TaskItemRendererComp,TaskListFilterComp,ChunkedRender,ElementCache,EmbeddedItemRenderer,EmbeddedListManager,EmbeddedEventHandler,ArchiveDialogComp uiLayer
    class TaskParser,OrgModeParser,CodeCommentParser,ParserRegistry,LanguageRegistry,DateParser,NaturalDateParser parserLayer
    class Search,SearchParser,SearchEvaluator,SearchTokenizer,SearchSuggestions searchLayer
    class TaskUtils,KeywordManager,DateUtils,SettingsUtils,Patterns,RegexCache,TaskSort,TaskUrgency,DailyNoteUtils,TaskSubBulletsComp,PropertyEvaluatorComp,MobileUtilsComp,OrgPatternsComp,DateRepeaterComp,TaskFormatComp utilityLayer
    class Obsidian,DailyNotes,ChronoNode external
```

## Data Flow Architecture: Task Updates

```mermaid
sequenceDiagram
    participant User
    participant UI as UI Component
    participant Coordinator as TaskUpdateCoordinator
    participant RecurCoord as RecurrenceCoordinator
    participant StateMgr as TaskStateManager
    participant TaskWriter as TaskWriter
    participant Editor as CodeMirror Editor
    participant FileSys as File System
    participant EventCoord as EventCoordinator
    participant VaultScan as VaultScanner
    participant PropertySearch as PropertySearchEngine
    participant Views as All Views
User->>UI: Click task keyword / edit task
UI->>Coordinator: updateTask(UpdateContext)

Note over Coordinator: SYNC PHASE (always completes)
Coordinator->>Coordinator: Build ProcessingContext
Note over Coordinator: For recurring tasks: calculate finalState<br/>but preserve originalNewState
Coordinator->>StateMgr: optimisticUpdate()
StateMgr->>StateMgr: Update internal state
StateMgr->>Views: notifySubscribers()
Views->>Views: Update UI immediately
Coordinator->>Coordinator: performDirectEmbedDOMUpdate()
Coordinator->>Coordinator: refreshVisibleEditorDecorations()

Note over Coordinator: ASYNC PHASE (background execution)
Coordinator->>Coordinator: Queue via fileUpdateQueues
Note over Coordinator: Per-file serialization
Coordinator->>Coordinator: Fetch fresh task state
Coordinator->>TaskWriter: performFileWrite()
TaskWriter->>Editor: editor.replaceRange() (if source mode)
Editor-->>TaskWriter: Success
TaskWriter-->>Coordinator: Success (with lineDelta)
Coordinator->>Coordinator: finalizeTaskState()
StateMgr->>Views: notifySubscribers()
Note over Coordinator: For state updates only
Coordinator->>Coordinator: performDirectEditorCheckboxUpdate()

Note over Coordinator: Recurrence Handling
alt Recurring task completed (originalNewState is completed)
    Coordinator->>RecurCoord: scheduleRecurrence(50ms)
    RecurCoord->>RecurCoord: Queue delayed update
end

Note over RecurCoord: Recurrence Update (after delay)
RecurCoord->>RecurCoord: getFileContent() (editor buffer first)
RecurCoord->>Coordinator: updateTaskRecurrence()
Note over Coordinator: Updates dates and state atomically
Coordinator->>TaskWriter: performFileWrite()
TaskWriter->>Editor: editor.replaceRange() / vault.process()
Editor-->>TaskWriter: Success
TaskWriter-->>Coordinator: Success
Coordinator->>Coordinator: finalizeTaskState()
Coordinator->>VaultScan: addSkipIncrementalChange()
Coordinator->>StateMgr: notifySubscribers()

Note over Coordinator: Event Coordination
FileSys-->>EventCoord: File change event
EventCoord->>EventCoord: Debounce and batch
EventCoord->>VaultScan: processFileChange()
VaultScan->>VaultScan: Check skipIncrementalChanges
alt In Skip Set (within 5s)
    VaultScan->>VaultScan: Skip processing
else Not in Skip Set
    VaultScan->>VaultScan: Re-parse affected file
    VaultScan->>StateMgr: updateTasks()
    StateMgr->>Views: notifySubscribers()
    Views->>Views: Refresh with confirmed state
end
```

## Search System Architecture

```mermaid
graph LR
    subgraph "Query Input"
        UserInput[User Search Query]
        PrefixFilters[Prefix Filters<br/>title:, tag:, etc.]
        PropertyFilters[Property Filters<br/>[key:value]]
        SearchHistory[Search History<br/>Recent Queries]
        SearchOptions[Search Options<br/>Case sensitivity, etc.]
    end

    subgraph "Parsing Pipeline"
        Tokenizer[SearchTokenizer<br/>Lexical Analysis]
        Parser[SearchParser<br/>AST Building]
        Validator[Query Validator<br/>Error Checking]
    end

    subgraph "Evaluation Engine"
        Evaluator[SearchEvaluator<br/>Task Matching]
        FilterChain[Filter Chain<br/>Multi-criteria]
        SortEngine[Sort Engine<br/>Results Ordering]
        PropertySearch[PropertySearchEngine<br/>Property Lookup]
    end

    subgraph "UI Components"
        SearchDropdown[SearchOptionsDropdown<br/>Options & History]
        SearchSuggestions[SearchSuggestionDropdown<br/>Autocomplete]
        ViewUpdater[TaskListView<br/>UI Updates]
        EmbeddedUpdater[EmbeddedTaskLists<br/>In-note Updates]
    end

    UserInput --> Tokenizer
    PrefixFilters --> Tokenizer
    PropertyFilters --> Tokenizer

    Tokenizer --> Parser
    Parser --> Validator
    Validator --> Evaluator

    TaskSource[TaskStateManager<br/>Task Data Source] --> Evaluator
    Evaluator --> FilterChain
    Evaluator --> PropertySearch
    PropertySearch --> Evaluator
    FilterChain --> SortEngine
    SortEngine --> ViewUpdater
    SortEngine --> EmbeddedUpdater

    SearchOptions --> Evaluator
    SearchHistory --> SearchDropdown
    SearchDropdown --> SearchSuggestions
    SearchSuggestions --> UserInput

    subgraph "AST Node Types"
        AND[AND Operation]
        OR[OR Operation]
        NOT[NOT Operation]
        TERM[Term Match]
        PHRASE[Phrase Match]
        PREFIX[prefix_filter]
        RANGE[range_filter]
        PROPERTY[property_filter]
    end

    Parser -.-> AND
    Parser -.-> OR
    Parser -.-> NOT
    Parser -.-> TERM
    Parser -.-> PHRASE
    Parser -.-> PREFIX
    Parser -.-> RANGE
    Parser -.-> PROPERTY

    classDef input fill:#e3f2fd
    classDef parser fill:#f3e5f5
    classDef evaluator fill:#e8f5e8
    classDef integration fill:#fff3e0
    classDef ast fill:#fce4ec
    classDef ui fill:#ffecb3

    class UserInput,PrefixFilters,PropertyFilters,SearchHistory,SearchOptions input
    class Tokenizer,Parser,Validator parser
    class Evaluator,FilterChain,SortEngine,PropertySearch evaluator
    class TaskSource,ViewUpdater,EmbeddedUpdater integration
    class AND,OR,NOT,TERM,PHRASE,PREFIX,RANGE,PROPERTY ast
    class SearchDropdown,SearchSuggestions ui
```

## Core Architectural Patterns

### 1. Centralized State Management

- **Single Source of Truth**: `TaskStateManager` holds all task data
- **Observer Pattern**: Components subscribe to state changes
- **Immutable Updates**: State changes return new arrays, prevent mutation
- **Optimistic Updates**: UI updates immediately, persists asynchronously

#### Where the truth lives

| Question                                | Authority                                                                               |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| What is the user seeing now?            | `TaskStateManager.getTasks()` (may be optimistic)                                       |
| What is persisted?                      | `TaskStateManager.getCommittedTasks()`                                                  |
| Is this file write ours?                | skip set + in-flight set in `VaultScanner`; write generation in `TaskUpdateCoordinator` |
| Is a task blocked?                      | `TaskDependencyManager` snapshot, rebuilt from the committed task revision              |
| Is a keyword active/completed/archived? | `KeywordManager` (recreated on settings change; holders receive the new instance)       |
| Which parser owns a file?               | `ParserRegistry` by extension                                                           |

The write-side invariants these authorities enforce are listed under
[Write-pipeline invariants](#write-pipeline-invariants).

### 2. Event-Driven Architecture

- **File Change Events**: `VaultScanner` monitors vault for changes
- **State Change Events**: `TaskStateManager` notifies subscribers
- **UI Events**: `UIManager` coordinates user interactions
- **Error Events**: Graceful error handling and recovery

### 3. Repeating Task System

- **Inline State Skipping**: When completing a recurring task, TODOseq writes the final inactive state (e.g., TODO) directly instead of DONE. The `TaskUpdateCoordinator` tracks `originalNewState` to detect user's completion intent and schedules `RecurrenceCoordinator` for date advancement.
- **Delayed Updates**: Recurring tasks use 50ms delay via `RecurrenceCoordinator` before advancing dates (scheduled by `TaskUpdateCoordinator`)
- **Editor-Aware Reads**: `RecurrenceCoordinator.getFileContent()` prefers the live editor buffer and falls back to the vault — never read from disk over a user's unsaved edits
- **File Write Consistency**: `TaskWriter` routes every write through the Editor API (active source-mode files) or a single `vault.process()` (everything else), so cursor, selection, and folds are preserved
- **Atomic CLOSED Date**: For non-source mode, CLOSED date is handled atomically with task line update in a single `vault.process()` operation
- **Line Delta Tracking**: Date update methods return `Task & { lineDelta?: number }` to allow `TaskUpdateCoordinator` to adjust subsequent task indices
- **Recovery Processing**: `VaultScanner` identifies completed recurring tasks on vault reload and coordinates with `RecurrenceCoordinator` to prevent duplicate updates
- **Date Repeater Logic**: Supports three types: `+` (plain), `.+` (delay from now), `++` (catch-up) with units h, d, w, m, y
- **Time Preservation**: Always writes day of week before time; supports quoted, indented, checkbox, and callout blocks
- **First-Only Updates**: Only first SCHEDULED and first DEADLINE lines are updated; subsequent occurrences are ignored
- **Race Condition Prevention**: Per-task locking in `TaskUpdateCoordinator` serializes rapid updates; per-file queueing ensures serialized writes; timestamp-based skip set in `VaultScanner` handles chained updates

### 4. Plugin Architecture

- **Language Registry**: Extensible language support via `LanguageRegistry`
- **Editor Extensions**: Pluggable CodeMirror decorations and commands
- **Search Extensions**: Customizable search filters and evaluators
- **Format Extensions**: Configurable task formatting options
- **Property Search**: Extensible property-based search via `PropertySearchEngine`

### 5. Utility Components

**TaskSubBullets** (`src/utils/task-sub-bullets.ts`)

- **Responsibility**: Subtask/sub-bullet operations for drag-and-drop migration and task block extraction
- **Key Patterns**: Line range calculation, indentation-based hierarchy
- **Interface**: `taskHasCheckbox()`, `buildRemovalRange()`, `findSubtaskEnd()`, `extractSubtaskLines()`, `getTaskRemovalRange()`, `modifyLinesForMigration()`, `readTaskBlockFromLines()`, `readTaskBlockFromVault()`, `readSubtaskLinesFromVault()`
- **Used by**: TaskDragDropHandler, TaskUpdateCoordinator

**PropertyEvaluator** (`src/utils/property-evaluator.ts`)

- **Responsibility**: Utility class for evaluating property values in search queries, centralizing date parsing, comparison, and evaluation logic
- **Key Patterns**: Static utility methods, date parsing, comparison operators
- **Interface**: `matchingKeys()`, `matchesPropertyValue()`, `matchesPropertyFilter()`, `parsePropertyValueAsDate()`, `parseDateForComparison()`, `compareDate()`, `evaluateDateComparison()`
- **Date Formats**: YYYY-MM-DD, YYYY-MM, YYYY, relative dates (today, tomorrow, overdue), date ranges, ISO date-times (value side only: the date is used, the time is ignored)
- **Used by**: SearchEvaluator, PropertySearchEngine

**MobileUtils** (`src/utils/mobile-utils.ts`)

- **Responsibility**: Mobile device detection utilities for distinguishing phones from tablets
- **Key Patterns**: Platform-based device mode detection
- **Interface**: `isPhoneDevice()`
- **Logic**: Phone = `Platform.isPhone` (Obsidian's device mode): true in mobile
  apps with very limited screen space, false on tablets and desktop. Landscape
  phones, folded/unfolded iPhone Duo widths, and live phone/tablet layout
  switches are classified by the mode Obsidian reports, not a viewport-width
  guess.
- **Used by**: BaseDialog, DatePicker, TaskContextMenu

**OrgPatterns** (`src/utils/org-patterns.ts`)

- **Responsibility**: Org-mode regex patterns for task parsing (headlines, priorities, date lines, properties drawers)
- **Key Patterns**: RegexCache-aware pattern building, capture groups
- **Interface**: `buildOrgHeadlineRegex()`, `extractOrgPriority()`, `getNestingLevel()`, `isInPropertiesDrawer()`, and regex constants for headlines, priorities, scheduled/deadline lines, properties drawers, closed timestamps, and file directives
- **Used by**: OrgModeTaskParser

**DateRepeater** (`src/utils/date-repeater.ts`)

- **Responsibility**: Date repeater utility functions for org-mode compatible repeating dates (+, .+, ++) with warning period support
- **Key Patterns**: Regex parsing, date calculation, three repeat types
- **Interface**: `parseRepeater()`, `extractRepeaterFromDate()`, `extractDateMetadata()`, `buildWarningPeriodString()`, `calculateNextRepeatDate()`, `hasRepeater()`, `getEffectiveDate()`, `formatDateLine()`, `formatRepeatDescription()`
- **Repeat Types**: `+` (plain), `.+` (delay from now), `++` (catch-up) with units h, d, w, m, y
- **Warning Periods**: `-Nd` (recurring), `--Nd` (first-only only)
- **Used by**: DateParser, TaskParser, TaskUpdateCoordinator, RecurrenceCoordinator

**TaskFormat** (`src/utils/task-format.ts`)

- **Responsibility**: Task line formatting utilities for generating formatted task lines with date lines
- **Key Patterns**: Template-based formatting, org-mode date formatting
- **Interface**: `formatTaskLines(task)`, `formatOrgDate(date, repeat?, time?)`
- **Used by**: TaskWriter, search export features

**SettingsUtils** (`src/utils/settings-utils.ts`)

- **Responsibility**: Settings change detection (closure-based factory that captures a previous fingerprint) and keyword input parsing utilities
- **Key Patterns**: Closure-based change detection — `createSettingsChangeDetector(initial)` returns a `SettingsChangeDetector` interface pairing `hasChanged(settings)` (compares current fingerprint to the closure-captured previous) and `markCurrent(settings)` (updates the closure's previous). Replaces the former class-based detector; no init/reset guards are needed because the previous fingerprint is captured at construction.
- **Interface**: `getSettingsFingerprint(settings)` (top-level helper for direct calls), `createSettingsChangeDetector(initial)` returns the `SettingsChangeDetector` interface (`hasChanged`, `markCurrent`), `parseKeywordInput()`, `formatKeywordsForInput()`, `validateKeywordGroupsDetailed()`
- **Settings Fingerprint**: Tracks formatTaskKeywords, includeCodeBlocks, includeCalloutBlocks, includeCommentBlocks, languageCommentSupport, additional keywords, and smart date settings. `JSON.stringify` failures (e.g. circular references in a keyword array) return an empty string — when that side changes while the other side is valid, `hasChanged` returns true (conservative — re-decorate rather than silently miss a real change).
- **Used by**: TaskKeywordDecorator, ReaderViewFormatter, settings UI

**<a id="eventemittert-src-utilsevent-emitterts"></a>EventEmitter\<T\>** (`src/utils/event-emitter.ts`)

- **Responsibility**: Shared typed pub/sub base class used by services that need to fan out typed events to multiple subscribers (currently `VaultScanner` and `EventCoordinator`).
- **Key Patterns**: Generic-typed listener signatures (`T extends Record<keyof T, (...args: unknown[]) => void>`); inheritance-based reuse; lazy listener-array init on first `on()` call; per-listener try/catch isolation so one failing subscriber can't break the rest.
- **Interface**: `on\<K extends keyof T\>(event: K, listener: T[K])`, `off\<K extends keyof T\>(event: K, listener: T[K])`, `protected emit\<K extends keyof T\>(event: K, ...args: Parameters<T[K]>)`, `removeAllListeners()`.
- **Log Format**: `Error in ${emitterName} event listener for ${String(event)}:` — `emitterName` is passed via the `super(name)` call in each subclass.
- **Visibility Model**: `on/off/removeAllListeners` are public. `emit` is `protected` by default — subclasses call it internally to fire events. `VaultScanner` widens `emit` to `public` via a one-line override because its test suite calls `vaultScanner.emit(...)` directly. `EventCoordinator` keeps `emit` protected because its tests subscribe via `coordinator.on(...)`.
- **Used by**: `VaultScanner`, `EventCoordinator`
- **Test-Only Follow-up**: `'file-changed'` and `'file-deleted'` on `VaultScannerEvents` are exercised only by `tests/vault-scanner-comprehensive.test.ts` (10+ emit/on calls); production code never emits or subscribes to them. Pruning them would require a parallel test update; deferred to a separate PR.

### 6. Performance Patterns

- **Incremental Scanning**: Only re-scan changed files
- **Yielding to Event Loop**: Prevent UI freezing during large operations
- **Lazy Loading**: Components created on-demand
- **Efficient Parsing**: Optimized regex patterns and caching
- **Regex Caching**: `RegexCache` utility caches compiled regex patterns to avoid repeated compilation during vault scans and searches
- **Property Caching**: `PropertySearchEngine` caches frontmatter properties for fast lookup with lazy initialization
- **Event Debouncing**: `EventCoordinator` debounces file change events to avoid unnecessary processing with configurable delay
- **Batch Processing**: `EventCoordinator` batches events for efficient handling with interrupt pattern
- **Chunked Rendering**: TaskListView uses chunked rendering with lazy loading for large task lists
- **Scroll Position Preservation**: TaskListView preserves scroll position across refreshes using anchor-based restoration
- **Element Caching**: TaskListView caches DOM elements to avoid redundant re-rendering
- **Debounced Refresh**: TaskListView uses debounced refresh to handle rapid state changes

### 7. Security Patterns

- **Input Validation**: All user inputs validated before processing
- **Regex Injection Prevention**: User input sanitized before regex compilation
- **File Path Validation**: Prevents path traversal attacks
- **Type Safety**: Comprehensive TypeScript interfaces

## Parser Architecture

The parser layer uses a strategy pattern with a registry to support multiple file formats. This allows TODOseq to parse tasks from both Markdown and Org-mode files using a unified interface.

### ITaskParser Interface

All parsers implement the `ITaskParser` interface defined in [`src/parser/types.ts`](src/parser/types.ts):

```typescript
interface ITaskParser {
  parseFile(content: string, filePath: string): Task[];
  parseLine(line: string, lineNumber: number, filePath: string): Task | null;
  supportsFile(filePath: string): boolean;
  getFileExtensions(): string[];
}
```

### ParserRegistry

The [`ParserRegistry`](src/parser/parser-registry.ts) manages multiple parsers and routes files to the appropriate parser based on file extension:

- **Registration**: Parsers are registered with `registerParser(parser: ITaskParser)`
- **Routing**: `getParserForExtension(extension)` returns the appropriate parser
- **Delegation**: `parseFile()` and `parseLine()` delegate to the correct parser

### Parser Lifecycle

1. **Initialization**: `PluginLifecycleManager` creates the `ParserRegistry`, then registers `TaskParser` (and conditionally `OrgModeTaskParser` / `CodeCommentTaskParser` when their settings are enabled) via `registry.register(parser)`. `TaskParser.create()` receives KeywordManager as the first argument. `VaultScanner` is constructed with the fully configured registry.
2. **Settings Updates**: When settings change, `VaultScanner.updateSettings()` creates a new KeywordManager and updates parsers via `updateConfig()`; `TodoTracker.replaceKeywordManager()` is the single sanctioned point that installs the new instance into every holder (state manager, update coordinator and its recurrence coordinator, task writer, archive service). `TodoTracker.recreateParser()` dynamically registers/unregisters the org-mode and code-comment parsers when their feature toggles change.
3. **File Scanning**: `VaultScanner` uses `ParserRegistry` to parse files based on extension
4. **Parser Access**: Use `vaultScanner.getParser()` (markdown parser) or `vaultScanner.getParserRegistry()` to access registered parsers

### Supported Parsers

| Parser                  | File Extensions                                                                          | Features                                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TaskParser`            | `.md`, `.markdown`                                                                       | Markdown tasks, checkboxes, code blocks, comments                                                                                                           |
| `OrgModeTaskParser`     | `.org`                                                                                   | Org-mode headlines, priorities, scheduled/deadline dates                                                                                                    |
| `CodeCommentTaskParser` | `.js`, `.ts`, `.py`, `.rs`, `.go`, `.java`, `.cpp`, `.sh`, `.yaml`, `.sql`, and ~30 more | Scans code file comments for TODOseq keywords; uses `LanguageRegistry` for comment syntax; conditionally registered when `scanCodeFiles` setting is enabled |

> **Note**: The `OrgModeTaskParser` is registered conditionally based on the `detectOrgModeFiles` experimental feature setting. When disabled (default), `.org` files are not parsed. Enable it in Settings → TODOseq → Experimental features.
> **Note**: The `CodeCommentTaskParser` is registered conditionally based on the `scanCodeFiles` experimental feature setting. When disabled (default), code files are not scanned. Enable it in Settings → TODOseq → Experimental features.

### Extending with New Parsers

To add support for a new file format:

1. Implement the `ITaskParser` interface
2. Register the parser in `PluginLifecycleManager.registerParsers()`
3. Add tests following the patterns in `tests/org-mode-parser.test.ts`

## Task property drawers

Structural rebuilds use one source-order sweep per file for Org checkbox ownership and a per-path first-word index for reader row lookup, so work scales with the entries in scope rather than parent × all-tasks or row × all-tasks cross products. `src/utils/task-structure.ts` builds a source-ordered parent, sibling-group and checkbox-ownership index in one bounded pass per file. Heading tasks own their section; indented tasks nest by effective indentation. `VaultScanner` publishes a parallel, memory-only `StructuralEntry[]` per path (`src/utils/task-structure-entries.ts`) with a monotonic `structureRevision`: non-task headings, dedented prose, keywordless checkbox rows and archived task lines. Blank lines are implicit (their absence preserves the group). The dependency manager rebuilds when either the task revision or the structure revision changes and consumes both; non-task headings and archived branches are barriers, and prose closure replaces the affected group key so later indentation cannot reconnect. Org checkbox scope is computed from published heading lines (current entry body only), while Markdown walks the task subtree. `ORDERED` and `NOBLOCKING` are local typed drawer properties with Org non-nil semantics; `NOBLOCKING` suppresses effective blocked status and its reasons but is not inherited and does not complete the task. Structure is never persisted and is rebuilt from the current source publication.

`src/services/task-dependency-manager.ts` derives the dependency graph from the central task snapshot. It indexes IDs and file-scoped block anchors, resolves only local `BLOCKER` / `ARCHIVED_BLOCKER` source, and publishes immutable per-revision blocked keys plus typed reasons. Only direct prerequisites gate completion; SCCs are diagnostics and never override direct checks. Reads validate `TaskStateManager.getRevision()` synchronously, so silent updates, line shifts and replacement arrays cannot leave a stale blocked result. During a scan, incomplete tasks with dependencies report pending validation rather than a broken reference. The manager owns no persistent index and performs no writes; archived references are inactive until an exact target re-enters the permitted scanned set, at which point they participate immediately while 089 reconciles the source property.

`src/utils/task-properties.ts` is the single bounded reader for Org-style `:PROPERTIES:` drawers. It returns ordered lexical entries with source spans, classifies only `ID`, `BLOCKER` and `ARCHIVED_BLOCKER`, and emits typed `TaskPropertyIssue` diagnostics for malformed drawers, malformed property entries, misplaced date or description metadata, duplicate keys, invalid IDs and invalid references. The Markdown and Org parsers attach the extracted values to `Task`; unknown properties remain source data and are never modeled, while reserved date and description names are diagnosed as misplaced metadata. `TaskWriter` uses the same scanner to mutate supported keys through its existing editor/vault serialization, while copy, move and migrate retain the entire bounded drawer as part of the task block. Dependency references share one format-aware lexer: whitespace-separated exact IDs, plus file-qualified `[[note#^anchor]]` tokens in Markdown; `previous-sibling` is a reserved relation token rather than an ID. Property inheritance and trigger execution are not part of this layer.

`src/view/editor-extensions/property-drawer-fold.ts` registers a CodeMirror fold service for task-owned drawers. `src/utils/property-drawer-fold.ts` performs a bounded 60-line owner and drawer read, accepts only closed drawers with at least one property, and returns a range starting after the `:PROPERTIES:` line so the header remains visible while the entries and `:END:` fold. Fold state is editor-owned and is never written to the note or plugin data.

`ReaderViewFormatter` turns a closed, non-empty, task-owned drawer into an in-place Reading-view disclosure. A separate icon-only button using Obsidian's native `collapse-icon` and `right-triangle` indicator is inserted before the `:PROPERTIES:` header; the header span remains visible, the button carries `aria-expanded`, and the entry and close spans plus their line breaks carry a drawer-scoped body attribute. The toggle only changes DOM `hidden` state. When the default-off `hideTaskPropertiesInReadingView` setting is enabled, every recognized task-owned block is marked hidden and no button is created, including empty, unclosed and otherwise-expanded blocks. This path also works when `formatTaskKeywords` is off. No editor path reads the setting, so the editor fold remains independent. Drawer state is never written to the note; enabling the setting saves only the preference through the normal settings path. Standalone and unsupported blocks remain unchanged.

## Data Models and Type System

### Core Task Interface

```typescript
interface Task {
  path: string; // File path in vault
  line: number; // Line number in file
  rawText: string; // Original full line
  indent: string; // Leading whitespace
  listMarker: string; // List marker plus trailing space (e.g. "- ")
  footnoteMarker?: string; // Footnote marker
  text: string; // Task content (without keywords/priority)
  description?: string; // DESCRIPTION: line text
  textDisplay?: string; // Lazy-computed markdown-stripped text for display
  state: string; // Current state (TODO, DOING, etc.)
  completed: boolean; // Completion status
  priority: 'high' | 'med' | 'low' | null;
  scheduledDate: Date | null;
  scheduledDateRepeat: DateRepeatInfo | null; // Repeat info for scheduled date
  deadlineDate: Date | null;
  deadlineDateRepeat: DateRepeatInfo | null; // Repeat info for deadline date
  closedDate: Date | null; // Closed date (for completed tasks)
  startedDate: Date | null; // STARTED date (entry into an active state)

  // Warning periods
  scheduledWarningPeriod: WarningPeriodInfo | null; // isFirstOnly marks --Nd syntax
  deadlineWarningPeriod: WarningPeriodInfo | null;
  tail?: string; // Trailing characters
  urgency: number | null; // Calculated urgency score
  file?: TFile; // Obsidian file reference
  tags?: string[]; // Extracted tags
  isDailyNote: boolean; // Daily note detection
  dailyNoteDate: Date | null;
  embedReference?: string;
  footnoteReference?: string;
  quoteNestingLevel?: number; // Number of nested quote levels (e.g., 1 for "> ", 2 for "> > ")
  headingLevel?: number; // Heading level (1-6) for heading tasks
  subtaskCount: number; // Total number of subtasks (checkbox lines indented under this task)
  subtaskCompletedCount: number; // Number of completed subtasks
  _lastUpdateTime?: number; // Timestamp of last TODOseq write (race prevention)
  isTableTask?: boolean; // Parsed from a markdown table cell
  tableCell?: { cellIndex: number }; // Position info for table cell tasks
}
```

### Search Types and Interfaces

```typescript
// Search query AST node types (src/search/search-types.ts)
export interface SearchNode {
  type:
    | 'and'
    | 'or'
    | 'not'
    | 'term'
    | 'phrase'
    | 'prefix_filter'
    | 'range_filter'
    | 'property_filter';
  children?: SearchNode[]; // and/or/not operands
  value?: string;
  field?: SearchPrefix | 'property'; // prefix_filter field (path, tag, state, scheduled, ...)
  start?: string; // range_filter bounds
  end?: string;
  position?: number;
  exact?: boolean; // value was originally quoted (exact match)
}

// Search sort methods
type SortMethod =
  | 'default'
  | 'sortByScheduled'
  | 'sortByDeadline'
  | 'sortByClosedDate'
  | 'sortByStarted'
  | 'sortByPriority'
  | 'sortByUrgency'
  | 'sortByKeyword';

// View modes for task list
type TaskListViewMode = 'showAll' | 'sortCompletedLast' | 'hideCompleted';

// Future task sorting options
type FutureTaskSorting =
  'showAll' | 'showUpcoming' | 'sortToEnd' | 'hideFuture';
```

### Key Type Definitions

- **State Transitions**: `TaskStateTransitionManager` class handles all state transitions (see `src/services/task-state-transition-manager.ts`)
- **Search AST**: `SearchNode` interface for query representation
- **Event Types**: Typed event interfaces for file changes and state updates
- **Configuration**: `TodoTrackerSettings` with validation

## Extension Points and Plugin Architecture

### Subtasks

TODOseq supports subtasks through indented checkbox detection. When a task has checkbox items immediately indented below it (one level deeper), those are treated as subtasks.

#### Subtask Detection Rules

1. **Indentation**: Subtasks must be indented from the parent task by at least one space or tab (one level deeper)
2. **Checkbox only**: Only markdown checkbox items (`- [ ]`, `- [x]`, `- [X]`) are considered subtasks
3. **Same file**: Subtasks are detected within the same file as the parent task
4. **Date lines**: Subtasks can appear after SCHEDULED/DEADLINE lines
5. **Nested tasks stop detection**: When another task keyword appears at the same or lesser indentation, subtask detection stops

#### Display Format

Tasks with subtasks display a subtask count indicator in the format `[x/y]` where:

- `x` = number of completed subtasks
- `y` = total number of subtasks

Example: `TODO my task [1/3]`

The indicator uses monospace font and appears in both the main task list and embedded task lists.

#### Implementation

- **Task interface** ([`src/types/task.ts`](src/types/task.ts)): Added `subtaskCount` and `subtaskCompletedCount` fields
- **TaskParser** ([`src/parser/task-parser.ts`](src/parser/task-parser.ts)): Added `isSubtaskLine()` and `extractSubtasks()` methods
- **TaskUtils** ([`src/utils/task-utils.ts`](src/utils/task-utils.ts)): Added `hasSubtasks()` and `getSubtaskDisplayText()` functions
- **TaskItemRenderer** ([`src/view/task-list/task-item-renderer.ts`](src/view/task-list/task-item-renderer.ts)): `buildSubtaskIndicator()` method
- **Embedded lists** ([`src/view/embedded-task-list/task-list-renderer.ts`](src/view/embedded-task-list/task-list-renderer.ts)): Added subtask indicator rendering

### 1. Language Support Extensions

- **Language Definition**: Add new programming languages to `LanguageRegistry`
- **Comment Patterns**: Define language-specific comment syntax
- **Keyword Mappings**: Map language-specific keywords to standard states

### 2. Search Extension Points

- **Custom Filters**: Implement new search criteria
- **AST Node Types**: Add new query syntax elements
- **Evaluation Functions**: Custom task matching logic
- **Property Search**: Extend property-based search capabilities via `PropertySearchEngine`

### 3. UI Extension Points

- **Editor Decorations**: Add new visual indicators
- **Context Menu Items**: Extend task interaction menus
- **View Modes**: Create new task display formats

### 4. Parser Extensions

- **ITaskParser Interface**: Implement new parsers for different file formats
- **ParserRegistry**: Register custom parsers for file extensions
- **Format Handlers**: Support new task formats
- **Date Parsers**: Add new date format recognition
- **Priority Systems**: Custom priority token parsing

### 5. Property Search Extensions

- **Property Extractors**: Add support for custom property types
- **Search Operators**: Implement new property comparison operators
- **Cache Strategies**: Custom property cache invalidation and refresh strategies
- **Property Comparators**: Extend property comparison logic for dates, numbers, and strings
- **OR Operation Support**: Implement OR operations for property values
- **Case Insensitive Search**: Customize case sensitivity behavior for property keys and values

### 6. Search UI Extensions

- **Search Options**: Add new search options to SearchOptionsDropdown
- **Search Suggestions**: Customize search suggestion generation in SearchSuggestionDropdown
- **Search History**: Implement custom search history management
- **Search Filters**: Extend prefix filter suggestions and behavior

## Development Guidelines

### For Developers

1. **State Management**: Always use `TaskStateManager` for task data access
2. **File Operations**: Use `TaskWriter` for task content and metadata writes. Inline editor-command edits, anchor relocation and reference repair are the documented exceptions; do not add a new one without updating this list.
3. **Event Handling**: Subscribe to state changes via EventCoordinator, don't poll
4. **Error Handling**: Implement proper error boundaries and recovery
5. **Performance**: Use `yieldToEventLoop()` for long-running operations
6. **Property Search**: Use `PropertySearchEngine` for efficient frontmatter property searches
7. **Event Coordination**: Use `EventCoordinator` for unified vault event handling

### For AI Coding Assistants

1. **Dependency Injection**: Components receive dependencies via constructors
2. **Interface Compliance**: Implement required interfaces for new components
3. **Type Safety**: Use TypeScript interfaces for all public APIs
4. **Testing Patterns**: Mock `Obsidian` API using provided test utilities
5. **Build Process**: Use `npm run build`

### Critical Gotchas

1. **Circular Dependencies**: Avoid importing components that depend on each other
2. **Parser Recreation**: When settings change, `VaultScanner.updateSettings()` updates all registered parsers via `parser.updateConfig()` without recreating them.
3. **State Consistency**: Use `TaskUpdateCoordinator` for all state changes
4. **Editor Operations**: Use `EditorController` for intent detection and `TaskWriter` for file operations
5. **File Race Conditions**: Use `RecurrenceCoordinator` for centralized recurrence management; use per-task locking in `TaskUpdateCoordinator` for rapid update handling
6. **Rapid Update Handling**: `TaskUpdateCoordinator` uses per-task locking (`pendingTaskUpdates` Map) to serialize rapid updates to the same task. Per-file queueing (`fileUpdateQueues` Map) ensures serialized writes to same file.
7. **Editor/File Sync**: `RecurrenceCoordinator.getFileContent()` prefers the live editor buffer and falls back to the vault — never read from disk over a user's unsaved edits
8. **Skip Set Expiration**: The vault scanner's `skipIncrementalChanges` uses timestamp-based expiration (5 seconds) instead of setTimeout to handle chained rapid updates
9. **Performance Testing**: Test with large vaults (1000+ files, 10000+ tasks)
10. **Embedded Lists**: Use `TodoseqCodeBlockProcessor` with separate lifecycle from main plugin
11. **Parser Registry**: All parsers are created and registered in `PluginLifecycleManager` before `VaultScanner` creation; `VaultScanner` receives fully configured `ParserRegistry` via constructor
12. **Org-Mode Limitations**: Org-mode tasks are detected by vault scanning only and get no editor styling; state changes happen from the Task List (the headline keyword is rewritten in place)
13. **Property Search Initialization**: `PropertySearchEngine` initializes lazily - ensure to await `initialize()` before using
14. **Event Debouncing**: `EventCoordinator` handles debouncing of file change events automatically
15. **Property Cache Invalidation**: File changes automatically invalidate the property cache via EventCoordinator
16. **Task List Performance**: TaskListView uses chunked rendering - avoid synchronous DOM updates for large task sets
17. **Scroll Position Management**: TaskListView preserves scroll position - use anchor-based restoration for state changes
18. **Search Debouncing**: SearchOptionsDropdown and SearchSuggestionDropdown use debounced updates - handle search history with care
19. **Visibility Detection**: TaskListView detects panel visibility using ResizeObserver - refresh UI only when visible
20. **Dropdown Coordination**: SearchOptionsDropdown and SearchSuggestionDropdown coordinate visibility - ensure proper cleanup
21. **Keyword Sorting**: Keyword-based sorting requires configuration - use `buildKeywordSortConfig()` for setup
22. **Keyword Classification**: Use `KeywordManager` for all keyword detection - do not check keywords directly in components
23. **State Transitions**: Use `TaskStateTransitionManager` for state cycling - handles custom keywords and archived states correctly
24. **KeywordManager Ownership**: Components should get KeywordManager from `vaultScanner.getKeywordManager()` rather than creating new instances
25. **Parser Keyword Parameter**: TaskParser.create() and OrgModeTaskParser.create() require KeywordManager as first argument - never pass settings object
26. **Default Keyword Methods**: Use `KeywordManager.getDefaultInactive()`, `getDefaultActive()`, `getDefaultCompleted()` to get default keywords for each group instead of accessing settings directly
27. **Keyword Group Access**: Use `getKeywordsForGroup('groupName', settings)` for all keyword groups - do not use separate getInactiveKeywords()
28. **Urgency Calculation**: task-urgency functions require keyword sets to be passed via UrgencyContext - no fallback defaults
29. **Subtask Detection**: Subtasks are only detected when indented one level deeper than the parent task; deeper nesting is not supported
30. **Mobile Async Context**: On mobile (Android/iPad), async contexts may be destroyed after UI elements close (command palette, menus). Avoid awaits before critical operations like optimistic updates. Use `taskStateManager.optimisticUpdate()` synchronously first, then `taskEditor.updateTaskState()` for async file writes.
31. **Archive Target Validation**: ArchiveService validates mapping targets against the live archived keyword group — its KeywordManager reference is swapped by `recreateParser()`; do not cache managers across keyword edits
32. **Simultaneous Mapping Writers**: settings tab and archive dialog both write `taskArchive.stateMappings` — dialog writes must use `mergeMappingRowsIntoStored()`; never replace the array wholesale
33. **Archive Run Gating**: automatic runs fire only from `scanVault()`'s `scan-completed` event and are gated by `shouldAutoArchive()` (opt-in + days mode forced + not while a manual run is in flight)

### Testing Architecture

- **Unit Tests**: Comprehensive Jest test suite in `/tests` directory
- **Mock Setup**: Global test setup in `tests/test-setup.ts`
- **Language Tests**: Separate test files for each supported language
- **Performance Tests**: Utility tests for parsing and scanning performance
- **Coverage**: Excludes `src/main.ts` from coverage reporting

## Performance Characteristics

### Optimizations Built Into Architecture

1. **Incremental Updates**: Only re-scan changed files
2. **Optimistic UI**: Immediate feedback with async persistence
3. **Efficient Parsing**: Optimized regex patterns and state machines
4. **Yielding**: `yieldToEventLoop()` prevents UI freezing during vault scans
5. **Lazy Loading**: Components created when needed
6. **Regex Caching**: `RegexCache` utility caches compiled regex patterns to avoid repeated compilation during vault scans and searches
7. **Shared Parser**: Single parser instance reused across vault scans, recreated only when settings change
8. **Chunked Rendering**: TaskListView uses chunked rendering with lazy loading for large task lists
9. **Element Caching**: TaskListView caches DOM elements to avoid redundant re-rendering
10. **Scroll Position Preservation**: Anchor-based scroll position restoration across refreshes
11. **Debounced Updates**: Search and task refresh operations use debouncing to prevent excessive processing
12. **Visibility Detection**: UI updates only occur when the panel is visible
13. **Property Caching**: PropertySearchEngine caches frontmatter properties with lazy initialization
14. **Batch Processing**: EventCoordinator batches file change events for efficient handling

### Performance Bottlenecks to Monitor

1. **Large Vault Scans**: Initial vault scan can be slow
2. **Regex Compilation**: Complex regex patterns for parsing (mitigated by `RegexCache` utility)
3. **DOM Updates**: Frequent view updates can impact performance
4. **File I/O**: Synchronous file operations during updates
5. **Search Evaluation**: Complex queries on large task sets
6. **Editor Refresh**: Complex `requestMeasure()` + `dispatch()` + `setTimeout` sequence for decoration updates

This architecture provides a robust, maintainable, and extensible foundation for task management while ensuring optimal performance and user experience through careful design patterns, performance optimizations, and a well-structured component hierarchy.

## Task transfers

Copy, move and migrate are owned by `TaskWriter.transferTask`. It reads the live editor buffer when a file is open, appends to the destination with an atomic vault write, and revalidates the source task identity immediately before changing it. A table cell task transfers as a plain task line; moving one clears only its cell. The panel, embedded list and drag-and-drop handler only resolve the destination and report the typed outcome — they never write task bytes.

## Embedded render ownership

Embedded task lists and dashboards register each render as a
`MarkdownRenderChild` of the post-processor context, keyed by container id.
Unloading the child removes the tracked instance and advances a per-instance
generation, so a pending initial render or in-flight refresh becomes a no-op
instead of painting a detached block. Refreshes carry the generation they
started with and only the newest commits; debounce timers belong to the
processor and are cleared by `cleanup()`. `refreshAllEmbeddedTaskLists` and
`refreshAllDashboards` therefore touch only blocks that are still mounted.

## Property index invalidation

`PropertySearchEngine.processPendingUpdates` publishes one view notification after a drained, nonempty batch commits. The injected callback runs `refreshAllTaskListViews`, which refreshes the main list, embedded lists and dashboards. A disposed engine (after `destroy`) publishes nothing, and a throwing recipient is logged without stopping the batch.

## Task source provenance

`Task.sourceFormat` records which parser produced a task (`markdown`, `org`, `code-comment`; an absent value is treated as Markdown for older snapshots). `supportsTaskMetadata` is the single authority for whether TODOseq may write metadata lines: code comments cannot, so writers suppress automatic dates and make direct date actions no-ops while still returning the unchanged task. Org tasks emit new metadata as whitespace-indented lines below the headline, and the Org parser reads CLOSED/STARTED history back into the task.

## Write-pipeline invariants

Correct task writes rest on these invariants; each is enforced by the named mechanism, and `tests/write-pipeline-invariants.test.ts` pins them.

1. **Single writer per file**: no two writes to one file run concurrently (`fileUpdateQueues`, task-update-coordinator.ts).
2. **Single writer per task**: rapid updates to one task serialize on `pendingTaskUpdates`.
3. **Optimistic UI never authorizes dependencies**: `getTasks()` may lead persisted truth, but dependency evaluation reads `getCommittedTasks()`.
4. **A failed write never suppresses its own recovery**: recovery bypasses the failed write's skip marker, and publishes only if its generation still owns the file.
5. **An older failure never overwrites newer intent**: publication is gated on `fileWriteGenerations.get(path) === generation`.
6. **The skip set is time-bounded**: a plugin write suppresses incremental scanning for 5 s; after that the file event is processed normally.
7. **Rows are shared, arrays are not**: `getTasks()`/`getCommittedTasks()` return new arrays whose element objects are shared and may be mutated in place for performance (`adjustLineIndices`, `optimisticUpdate`). Consumers must not retain them across a revision without re-reading.

## Failed write recovery

`TaskUpdateCoordinator` records a per-file write generation when a request is made and keeps the per-file queues serialized. When a write fails it asks `VaultScanner.reconcileFileAfterFailedWrite` for the file's persisted tasks; that path deliberately bypasses the skip marker the plugin wrote for the failed write, because the note is authoritative after a failure. The parsed snapshot is retained as the baseline for the next queued edit, while publication is skipped when a newer request for that file is already pending, so an older failure cannot overwrite newer optimistic intent.

## Plugin teardown ownership

Settings carry only persisted configuration; the Obsidian app and the services are runtime dependencies passed explicitly (search now receives `app` through its batch context instead of stashing it on settings). `PluginLifecycleManager.onunload` owns the update coordinator and destroys and clears it synchronously, before awaiting `EventCoordinator.destroy`, so its repeating cleanup timer and pending recurrence timeouts stop with the plugin. Component teardowns are registered in a `DisposalRegistry` in the exact order they must run, and `onunload` drains it: each disposable runs in registration order, a throwing teardown is logged and skipped, and a second drain is a no-op. `UIManager` records the exact capture-phase options it installs, clears their removal options with the same object shape, and tracks delayed editor setup in owned timer handles guarded by a disposal flag, so cleanup cancels setup instead of letting it reattach handlers.

## Search grammar and validation

The tokenizer treats adjacency as conjunction at `AND` binding power (80), above `OR` (60). Range lookahead is bounded to the current value token, so a later date range cannot consume an earlier prefix value; when an implicit conjunction has already grouped a date prefix, the range attaches to that last prefix filter. Top-level parsing requires every token to be consumed, and an unterminated quote raises `SearchError` instead of being skipped. `TaskListView` validates a nonblank query with `Search.getError` before filtering, so structural and closed-domain errors are displayed with no rows and are cleared on correction, while `Search.filterTasks` keeps its `SearchError` → `[]` facade for other callers.

## Parsed subtask ancestry

`TaskParser.extractSubtasks` records an inclusive `subtaskSpan` on a task when it counts checkbox children, in addition to the counts. `TaskStateManager` uses that parser-owned span plus checkbox and indentation qualification for both keyword-task and checkbox-only optimistic updates; it does not infer ancestry from indentation alone or invent it for snapshots without a span. `adjustLineIndices` shifts or removes span endpoints when metadata lines are inserted or deleted. Reparsing replaces the span along with the counts, so a later scan restores source truth.

## Property filter resolution

A parsed `property_filter` node owns a lossless `PropertyQueryDescriptor` (`key`, `kind`, `value`, `exact`, `keyExact`). The bulk path transports that descriptor to the engine from both `Search.filterTasks` and the dashboard window adapters; it does not rebuild it from a display string, which cannot distinguish `[type:""]` from `[type]` or `[type:"null"]` from `[type:null]`. Resolution identity is built by one helper from every descriptor field plus the effective case mode, encoded as length-prefixed parts, so separators and quoting cannot collide. Duplicate nodes resolve once per batch; distinct intent resolves separately. The legacy string adapter remains only for older string callers.

## Module boundaries

Runtime imports flow one way: `types`/`utils` → `parser`/`search` → `services` → `view`/`settings` → plugin root (`main.ts`, `plugin-lifecycle.ts`, `ui-manager.ts`). `import type` is erased, so type-only imports may point anywhere. `tests/module-boundaries.test.ts` enforces the direction as a ratchet: a new upward value import fails, an exception may only shrink, and the largest import cycle is capped at `MAX_SCC_SIZE = 5`.

The only documented exceptions are three `EditorController` service→view imports (task context menu, date picker, reference repair notice), deferred to the runtime-ownership plan. The remaining 5-node service cycle (`task-writer`, `task-update-coordinator`, `task-state-manager`, `recurrence-coordinator`, `task-dependency-manager`) is accepted: those modules are mutually dependent by design and should be split by interfaces, not by more import moves.

## Batch search context

`Search.filterTasks` builds one per-pass context. State-group aliases (`state:active`, `state:waiting`, and so on) resolve once through `KeywordManager` into exact/lowercase sets, passed down through `filterTasksByNode`, `evaluateSync`, and `evaluateStateFilter`; rows only do set membership. The same context owns the `SearchTextCache` used for folded values and phrase patterns, so repeated query leaves, shared paths and repeated tags are folded once per pass. Per-row `Search.evaluate` creates a minimal context per call, and every batch rebuilds its context, so settings edits, custom keywords, renames and text edits are visible on the next pass without invalidation. `collectEngineResolutions` remains the separate batch seam for property-engine filters.
