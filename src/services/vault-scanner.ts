import { TFile, TAbstractFile } from 'obsidian';
import { Task, WarningPeriodInfo } from '../types/task';
import { TaskParser } from '../parser/task-parser';
import { ParserRegistry } from '../parser/parser-registry';
import { ITaskParser, ParserConfig } from '../parser/types';
import { TodoTrackerSettings } from '../settings/settings-types';
import { taskComparator } from '../utils/task-sort';
import { escapeRegExp } from '../utils/patterns';
import type TodoTracker from '../main';
import {
  getDefaultCoefficients,
  parseUrgencyCoefficients,
  UrgencyCoefficients,
} from '../utils/task-urgency';
import { TaskStateManager } from './task-state-manager';
import { RegexCache } from '../utils/regex-cache';
import { IVaultScannerStatusProvider } from './property-search-engine';
import { KeywordManager } from '../utils/keyword-manager';
import { ChangeTracker } from './change-tracker';
import { EventEmitter } from '../utils/event-emitter';
import { yieldToEventLoop } from '../utils/event-loop';
import { collectStructuralEntries } from '../utils/task-structure-entries';
import type { StructuralEntry } from '../types/task-structure';

// Define the event types that VaultScanner will emit
export interface VaultScannerEvents {
  'tasks-changed': (tasks: Task[]) => void;
  'scan-started': () => void;
  'scan-completed': () => void;
  'scan-error': (error: Error) => void;
  'file-changed': (file: TAbstractFile) => void;
  'file-deleted': (file: TAbstractFile) => void;
}

export class VaultScanner
  extends EventEmitter<VaultScannerEvents>
  implements IVaultScannerStatusProvider
{
  private _isScanning = false;
  /**
   * A scan was asked for while one was running.
   *
   * Returning early dropped the request outright, so a "Rescan vault" during the
   * initial scan did nothing at all and said nothing either. Held instead, and
   * run once the scan in progress finishes.
   */
  private _rescanRequested = false;
  private _isInitializing = true; // Track Obsidian initialization state
  private _hasCompletedInitialScan = false; // Track if the first scan has completed
  private urgencyCoefficients: UrgencyCoefficients = getDefaultCoefficients();
  private regexCache = new RegexCache();
  private parserRegistry: ParserRegistry;
  private keywordManager: KeywordManager;
  private skipIncrementalChanges = new Map<string, number>();
  /**
   * Paths whose scanner-visible state changed while a full scan was running.
   * Null outside an active scan. Bounded to the pass and used only to stop a
   * scan's older snapshots overwriting newer per-file publications.
   */
  private activeScanDirtyPaths: Set<string> | null = null;
  /** Plugin writes currently between addSkip and completion. */
  private inFlightWritePaths = new Set<string>();
  /** Memory-only structural publication, keyed by path. */
  private structuralEntriesByPath = new Map<
    string,
    readonly StructuralEntry[]
  >();
  private structureRevision = 0;

  constructor(
    private plugin: TodoTracker,
    private settings: TodoTrackerSettings,
    private taskStateManager: TaskStateManager,
    urgencyCoefficients: UrgencyCoefficients,
    keywordManager: KeywordManager,
    parserRegistry: ParserRegistry,
    private changeTracker: ChangeTracker,
  ) {
    super('VaultScanner');
    this.keywordManager = keywordManager;
    this.parserRegistry = parserRegistry;

    // Use provided urgency coefficients or load them if not provided
    if (urgencyCoefficients) {
      this.urgencyCoefficients = urgencyCoefficients;
    } else {
      // Fallback: load urgency coefficients on startup if not provided
      this.loadUrgencyCoefficients().catch((error) => {
        console.error('Error loading urgency coefficients:', error);
      });
    }
  }

  // Widens inherited protected `emit` to public for tests that fire events
  // directly. Internal call sites inside VaultScanner use the protected form
  // through this same override.
  public override emit<K extends keyof VaultScannerEvents>(
    event: K,
    ...args: Parameters<VaultScannerEvents[K]>
  ): void {
    super.emit(event, ...args);
  }

  /**
   * Get the parser registry.
   * @returns The ParserRegistry instance
   */
  getParserRegistry(): ParserRegistry {
    return this.parserRegistry;
  }

  /**
   * Get the shared KeywordManager instance.
   * Used by parsers to get the same KeywordManager reference.
   */
  getKeywordManager(): KeywordManager {
    return this.keywordManager;
  }

  /** Current coefficients, including the synchronous default before startup loads. */
  getUrgencyCoefficients(): Readonly<UrgencyCoefficients> {
    return this.urgencyCoefficients;
  }

  /** Monotonic revision for published structural entries. */
  getStructureRevision(): number {
    return this.structureRevision;
  }

  getStructuralEntries(): ReadonlyMap<string, readonly StructuralEntry[]> {
    return this.structuralEntriesByPath;
  }

  private publishStructure(
    path: string,
    entries: readonly StructuralEntry[],
  ): void {
    this.structuralEntriesByPath.set(path, entries);
    this.structureRevision++;
  }

  private removeStructure(path: string): void {
    if (this.structuralEntriesByPath.delete(path)) this.structureRevision++;
  }

  /**
   * Load urgency coefficients from urgency.ini file
   */
  private async loadUrgencyCoefficients(): Promise<void> {
    try {
      this.urgencyCoefficients = await parseUrgencyCoefficients(
        this.plugin.app,
      );
    } catch {
      // Failed to load urgency coefficients
      // Fallback to defaults handled in parseUrgencyCoefficients
    }
  }

  // Core scanning methods
  async scanVault(): Promise<void> {
    if (this._isScanning) {
      this._rescanRequested = true;
      return;
    }
    this._isScanning = true;
    // A write may already be in flight when the scan starts. Keep those paths
    // dirty for this pass so the scan cannot publish the pre-write snapshot.
    this.activeScanDirtyPaths = new Set(this.inFlightWritePaths);
    this.structuralEntriesByPath.clear();
    this.structureRevision++;

    const startTime = performance.now();

    try {
      this.emit('scan-started');
      const newTasks: Task[] = [];
      const files = this.plugin.app.vault.getFiles();

      // Yield configuration: how often to yield a frame while scanning
      const YIELD_EVERY_FILES = 50;
      let hasEmittedInitialBatch = false;

      // Filter files that should be scanned first
      const filesToScan = files.filter((f) => this.shouldScanFile(f));

      // Process in batches to maximize async read throughput without locking the event loop
      for (let i = 0; i < filesToScan.length; i += YIELD_EVERY_FILES) {
        const batch = filesToScan.slice(i, i + YIELD_EVERY_FILES);

        // Execute scan asynchronously in parallel for the current batch
        const batchResults = await Promise.all(
          batch.map((file) => this.scanFile(file)),
        );

        // Flatten the task arrays from the batch
        for (const fileTasks of batchResults) {
          // Filter out archived tasks - they are styled but NOT collected
          // Note: Archived tasks are identified using KeywordManager instead
          // of being tracked by individual parsers for consistency across all formats
          const nonArchivedTasks = fileTasks.filter(
            (task) => !this.keywordManager.isArchived(task.state),
          );
          newTasks.push(...nonArchivedTasks);
        }

        // Emit an initial chunk of tasks to the UI to unblock Largest Contentful Paint (LCP)
        if (newTasks.length > 0 && !hasEmittedInitialBatch) {
          const initialTasks = this.reconcileWithCurrentState(newTasks);
          initialTasks.sort(taskComparator);
          this.taskStateManager.setTasksFromScan(
            initialTasks,
            this.activeScanDirtyPaths ?? [],
          );
          // UI elements will now mount instantly while the rest of the vault continues
          // to scan invisibly in the background.
          hasEmittedInitialBatch = true;
        }

        // Yield to the event loop between batches to keep Obsidian UI responsive
        await yieldToEventLoop();
      }

      // Default sort
      newTasks.sort(taskComparator);

      // Check for completed recurring tasks and warn about them
      // These tasks should be handled by completing them again to advance their dates
      const completedRecurringTasks = newTasks.filter(
        (task) =>
          this.keywordManager.isCompleted(task.state) &&
          ((task.scheduledDateRepeat != null && task.scheduledDate != null) ||
            (task.deadlineDateRepeat != null && task.deadlineDate != null)),
      );

      if (completedRecurringTasks.length > 0) {
        console.warn(
          `[VaultScanner] Found ${completedRecurringTasks.length} completed recurring task(s) that should be updated. ` +
            `Complete them again to advance their dates. Tasks: ${completedRecurringTasks.map((t) => `${t.path}:${t.line}`).join(', ')}`,
        );
      }

      // Update the centralized state manager. Reconcile synchronously just
      // before publication: a path whose newer state was published while
      // this pass was reading must win over the scan's older snapshot.
      const reconciledTasks = this.reconcileWithCurrentState(newTasks);
      this.taskStateManager.setTasksFromScan(
        reconciledTasks,
        this.activeScanDirtyPaths ?? [],
      );

      // Emit events for backward compatibility
      this.emit('tasks-changed', reconciledTasks);
      this.emit('scan-completed');

      const endTime = performance.now();
      const scanDuration = endTime - startTime;
      console.debug(
        `TODOseq: scan vault completed in ${scanDuration.toFixed(2)}ms (${reconciledTasks.length} tasks found)`,
      );
    } catch (error) {
      console.error('VaultScanner scanVault error', error);
      this.emit(
        'scan-error',
        error instanceof Error ? error : new Error(String(error)),
      );
    } finally {
      this._hasCompletedInitialScan = true;
      this._isScanning = false;
      this.activeScanDirtyPaths = null;
    }

    // Outside the try, so the deferred pass runs even if this one threw.
    // Cleared first: a request that arrives during the deferred pass queues
    // another one rather than making this recurse forever.
    if (this._rescanRequested) {
      this._rescanRequested = false;
      await this.scanVault();
    }
  }

  /**
   * Public eligibility seam for live file events: the same rules a scan uses,
   * read from the current settings (so enabling a format needs no restart) and
   * including compound configured suffixes such as `.txt.bak`.
   */
  isScannableFile(file: TFile): boolean {
    return this.shouldScanFile(file);
  }

  /**
   * Check if a file should be scanned based on extension and exclusion rules
   * @param file The file to check
   * @returns true if the file should be scanned
   */
  private shouldScanFile(file: TFile): boolean {
    // Check if file is excluded by Obsidian's user ignore filters
    if (this.isExcluded(file.path)) {
      return false;
    }

    // Check if file is a markdown file
    if (file.extension === 'md') {
      return true;
    }

    // Check if file extension matches any additional extensions from settings
    const additionalExtensions = this.settings.additionalFileExtensions ?? [];
    if (additionalExtensions.length > 0) {
      const fileExtension = '.' + file.extension.toLowerCase();
      // Check for exact match (e.g., .org matches file.extension 'org')
      if (additionalExtensions.includes(fileExtension)) {
        return true;
      }
      // Check for multi-level extension match (e.g., .txt.bak matches file.bak)
      // The file.extension in Obsidian is the last part after the last dot
      // For multi-level extensions, we need to check the full filename
      const fileName = file.name.toLowerCase();
      for (const ext of additionalExtensions) {
        if (fileName.endsWith(ext.toLowerCase())) {
          return true;
        }
      }
    }

    return false;
  }

  /** Public dependency-graph seam for the scanner's exclusion policy. */
  isPathExcluded(filePath: string): boolean {
    return this.isExcluded(filePath);
  }

  /**
   * Check if a file path should be excluded based on Obsidian's userIgnoreFilters
   *
   * @param filePath The file path to check
   * @returns true if the file should be excluded, false otherwise
   */
  private isExcluded(filePath: string): boolean {
    try {
      // Use type assertion since getConfig is not part of the public Obsidian API
      // but is available in practice (undocumented)
      const rawPatterns = (
        this.plugin.app.vault as unknown as {
          getConfig: (key: string) => unknown;
        }
      ).getConfig('userIgnoreFilters');
      const excludedPatterns = Array.isArray(rawPatterns)
        ? rawPatterns.map(String)
        : [];

      return excludedPatterns.some((pattern: string) => {
        try {
          // Handle regex patterns (wrapped in /)
          if (pattern.startsWith('/') && pattern.endsWith('/')) {
            const regexPattern = pattern.slice(1, -1); // Remove / delimiters
            const regex = this.regexCache.get(regexPattern);
            return regex.test(filePath);
          }
          // Handle path patterns (ending with /)
          else if (pattern.endsWith('/')) {
            // Convert path to regex: match path prefix
            // Escape special regex characters in the path
            const escapedPath = escapeRegExp(pattern);
            const pathRegex = this.regexCache.get(`^${escapedPath}`);
            return pathRegex.test(filePath);
          }
          // Handle simple string matching
          else {
            return filePath.includes(pattern);
          }
        } catch (e) {
          // Invalid pattern - skip it and log warning
          console.warn(
            `TODOseq: Invalid ignore filter pattern "${pattern}"`,
            e,
          );
          return false;
        }
      });
    } catch {
      // If we can't get the config, don't exclude anything
      return false;
    }
  }

  /**
   * Scans a single file for tasks using Vault.cachedRead() API for better performance
   *
   * @param file The TFile to scan for tasks
   * @returns Array of tasks found in the file
   */
  async scanFile(file: TFile): Promise<Task[]> {
    try {
      const content = await this.plugin.app.vault.cachedRead(file);

      // Get the appropriate parser for this file extension
      const parser = this.parserRegistry.getParserForExtension(file.extension);

      if (!parser) {
        // No parser registered for this extension, return empty
        this.removeStructure(file.path);
        return [];
      }

      // Fast-path rejection: if the file text doesn't contain any task keywords natively,
      // skip expensive line-by-line regex parsing completely.
      if (!parser.hasAnyKeyword(content)) {
        this.removeStructure(file.path);
        return [];
      }

      const format =
        file.extension.toLowerCase() === 'org' ? 'org' : 'markdown';
      this.publishStructure(
        file.path,
        collectStructuralEntries(
          content,
          file.path,
          format,
          this.keywordManager,
        ),
      );

      // Parse tasks using the matched parser
      const fileTasks = parser.parseFile(content, file.path, file);
      return fileTasks;
    } catch (err) {
      console.error(`VaultScanner scanFile error for file ${file.path}`, err);
      this.emit(
        'scan-error',
        err instanceof Error ? err : new Error(String(err)),
      );
      return [];
    }
  }

  // Get the current scanning state
  isScanning(): boolean {
    return this._isScanning;
  }

  /**
   * Check if Obsidian's vault is still initializing
   * Set to false after initial scan completes
   */
  isObsidianInitializing(): boolean {
    return this._isInitializing;
  }

  /**
   * Mark Obsidian initialization as complete
   * Called after the initial vault scan completes
   */
  setInitializationComplete(): void {
    this._isInitializing = false;
  }

  /**
   * Check if the initial vault scan has completed at least once.
   * Returns false before the first scan finishes, true afterwards.
   */
  hasCompletedInitialScan(): boolean {
    return this._hasCompletedInitialScan;
  }

  /**
   * Check if we should show the scanning message
   * Returns true if either the plugin is scanning or Obsidian is still initializing,
   * UNLESS we have already begun emitting progressive task arrays to the UI.
   */
  shouldShowScanningMessage(): boolean {
    if (this.taskStateManager.getTasks().length > 0) {
      return false; // Yield to TaskListView for LCP paint if progressive chunks exist
    }
    return this._isScanning || this._isInitializing;
  }

  // Get the current tasks from the state manager
  getTasks(): Task[] {
    return this.taskStateManager.getTasks();
  }

  // Get the TaskStateManager instance
  getTaskStateManager(): TaskStateManager {
    return this.taskStateManager;
  }

  // Get the current parser instance (backward compatibility)
  getParser(): TaskParser | null {
    // Return the markdown parser for backward compatibility
    return this.parserRegistry.getParser('markdown') as TaskParser | null;
  }

  /** Get the registered parser for a vault path without scanning the file. */
  getParserForPath(filePath: string): ITaskParser | null {
    const fileName = filePath.slice(filePath.lastIndexOf('/') + 1);
    const dot = fileName.lastIndexOf('.');
    return this.parserRegistry.getParserForExtension(
      dot >= 0 ? fileName.slice(dot + 1) : '',
    );
  }

  // Update settings and update existing parsers with new configuration
  async updateSettings(
    newSettings: TodoTrackerSettings,
    urgencyCoefficients?: UrgencyCoefficients,
  ): Promise<void> {
    this.settings = newSettings;
    // Clear regex cache when settings change (userIgnoreFilters may have changed)
    this.regexCache.clear();
    const previousCoefficients = { ...this.urgencyCoefficients };
    // Use provided urgency coefficients or reload them if not provided
    if (urgencyCoefficients) {
      this.urgencyCoefficients = urgencyCoefficients;
    } else {
      await this.loadUrgencyCoefficients();
    }
    if (this.haveUrgencyCoefficientsChanged(previousCoefficients)) {
      // Sorting and embedded scores are derived from this scalar, so direct
      // updateSettings() callers (settings UI and the list dropdown) must not
      // leave an open embed on the old coefficient.
      this.plugin.lifecycleManager?.scheduleDependencySurfaceRefresh?.();
    }

    // Create a new KeywordManager with the updated settings
    // KeywordManager reads directly from settings, so we just need to create a new one
    this.keywordManager = new KeywordManager(newSettings);

    // Update parsers with new settings - they will read fresh keywords from KeywordManager
    const config: ParserConfig = {
      keywords: this.keywordManager.getAllKeywords(),
      completedKeywords:
        this.keywordManager.getKeywordsForGroup('completedKeywords'),
      keywordManager: this.keywordManager,
      urgencyCoefficients: this.urgencyCoefficients,
      includeCalloutBlocks: newSettings.includeCalloutBlocks,
      includeCodeBlocks: newSettings.includeCodeBlocks,
      includeCommentBlocks: newSettings.includeCommentBlocks,
      languageCommentSupport: newSettings.languageCommentSupport,
    };

    // Update all registered parsers with new config
    for (const parser of this.parserRegistry.getAllParsers()) {
      parser.updateConfig(config);
    }
  }

  private haveUrgencyCoefficientsChanged(
    previous: Readonly<UrgencyCoefficients>,
  ): boolean {
    return (
      Object.keys(this.urgencyCoefficients) as (keyof UrgencyCoefficients)[]
    ).some((key) => previous[key] !== this.urgencyCoefficients[key]);
  }

  /**
   * Reconcile one file from persisted truth after a failed plugin write.
   *
   * Deliberately bypasses the skip marker this plugin wrote before the failed
   * write and the ChangeTracker's expected-content suppression: the file is
   * the authority after a failure. Publication is guarded by the caller so an
   * older failure cannot overwrite a newer optimistic request.
   *
   * Returns the parsed, non-archived tasks for the file, or null when the
   * path is excluded. A missing file removes only that file's tasks.
   */
  async reconcileFileAfterFailedWrite(
    filePath: string,
    file: TFile | null,
    publish: boolean | (() => boolean),
  ): Promise<Task[] | null> {
    const shouldPublish = (): boolean =>
      typeof publish === 'function' ? publish() : publish;
    if (this.isExcluded(filePath)) {
      return null;
    }
    if (file === null) {
      if (!shouldPublish()) return null;
      const updatedTasks = this.taskStateManager
        .getTasks()
        .filter((task) => task.path !== filePath);
      this.taskStateManager.setTasksForPaths(updatedTasks, [filePath]);
      this.emit('tasks-changed', updatedTasks);
      return [];
    }

    try {
      const fileTasks = await this.scanFile(file);
      const nonArchivedTasks = fileTasks.filter(
        (task) => !this.keywordManager.isArchived(task.state),
      );

      if (shouldPublish()) {
        const currentTasks = this.taskStateManager.getTasks();
        const updatedTasks = currentTasks.filter(
          (task) => task.path !== file.path,
        );
        updatedTasks.push(...nonArchivedTasks);
        updatedTasks.sort(taskComparator);
        this.taskStateManager.setTasksForPaths(updatedTasks, [filePath]);
        this.emit('tasks-changed', updatedTasks);
      } else {
        // A successor owns the visible projection. Still commit persisted
        // truth so dependency checks and queued resolution see the write.
        this.taskStateManager.setCommittedTasksForPaths(nonArchivedTasks, [
          filePath,
        ]);
      }

      return nonArchivedTasks;
    } catch (err) {
      console.error('VaultScanner reconcileFileAfterFailedWrite error', err);
      this.emit(
        'scan-error',
        err instanceof Error ? err : new Error(String(err)),
      );
      return null;
    }
  }

  // Process incremental file change (called by EventCoordinator)
  async processIncrementalChange(file: TFile): Promise<void> {
    if (this.isExcluded(file.path)) {
      return;
    }

    // Skip processing if this file path is in the skip set (plugin-initiated file write)
    // Use timestamp-based expiration to handle chained updates properly
    if (this.skipIncrementalChanges.has(file.path)) {
      const skipTime = this.skipIncrementalChanges.get(file.path);
      if (skipTime !== undefined) {
        const now = Date.now();
        // Check if the skip has expired (5 seconds) - allows for chained rapid updates
        if (now - skipTime > 5000) {
          // Skip has expired, remove it and continue with processing
          this.skipIncrementalChanges.delete(file.path);
        } else {
          // Skip is still valid - don't process this change
          return;
        }
      } else {
        // No timestamp found, remove and continue
        this.skipIncrementalChanges.delete(file.path);
      }
    }

    try {
      // Journal BEFORE the awaited reads: anything this event publishes must
      // win over a full scan's older snapshot for the same path.
      this.activeScanDirtyPaths?.add(file.path);

      const fileTasks = await this.scanFile(file);

      // Filter out archived tasks - they are styled but NOT collected
      // Note: Archived tasks are identified using KeywordManager instead
      // of being tracked by individual parsers for consistency across all formats
      const nonArchivedTasks = fileTasks.filter(
        (task) => !this.keywordManager.isArchived(task.state),
      );

      // Check if this is an expected change using ChangeTracker
      const fileContent = await this.plugin.app.vault.read(file);
      const checkResult = this.changeTracker.isExpectedChange(
        file.path,
        fileContent,
      );

      // Skip update if this is an expected change (plugin-initiated)
      if (checkResult.isExpected) {
        return;
      }

      // Capture current state AFTER the awaited reads. A scan or another
      // event may have published newer state for unrelated paths (or this
      // one) while we were reading; merging a pre-read snapshot would undo it.
      const currentTasks = this.taskStateManager.getTasks();
      const fileTasksBefore = currentTasks.filter(
        (task) => task.path === file.path,
      );
      const committedBefore = this.taskStateManager
        .getCommittedTasks()
        .filter((task) => task.path === file.path);

      // Skip only when both the UI projection and committed truth already
      // match the scan. A persisted write may match the optimistic UI while
      // committed dependency state still needs to advance.
      if (
        this.tasksIdentical(fileTasksBefore, nonArchivedTasks) &&
        this.tasksIdentical(committedBefore, nonArchivedTasks)
      ) {
        return;
      }

      const updatedTasks = currentTasks.filter(
        (task) => task.path !== file.path,
      );
      updatedTasks.push(...nonArchivedTasks);

      updatedTasks.sort(taskComparator);

      // Update and emit after all checks
      this.taskStateManager.setTasksForPaths(updatedTasks, [file.path]);
      this.emit('tasks-changed', updatedTasks);
    } catch (err) {
      console.error('VaultScanner processIncrementalChange error', err);
      this.emit(
        'scan-error',
        err instanceof Error ? err : new Error(String(err)),
      );
    }
  }

  /**
   * Add a file path to the skip set for incremental change processing.
   * This is used to prevent vault scanner from processing
   * file changes that were initiated by the plugin itself.
   *
   * @param filePath - The file path to skip
   */
  addSkipIncrementalChange(filePath: string): void {
    this.skipIncrementalChanges.set(filePath, Date.now());
    this.inFlightWritePaths.add(filePath);
    // A plugin write during a full scan is invisible to that scan's reads,
    // so the scan must publish the current central state for this path.
    this.activeScanDirtyPaths?.add(filePath);
  }

  /** Mark a plugin write complete so the next scan can read its result. */
  completeFileWrite(filePath: string): void {
    this.inFlightWritePaths.delete(filePath);
  }

  /**
   * Replace the accumulated scan's entries for paths that changed during the
   * pass with the latest central-state entries. Clean paths keep their scan
   * result; deleted paths and old renamed paths drop out; paths created after
   * file enumeration are added; archived tasks stay excluded.
   *
   * Runs synchronously on already-collected arrays: no reads, no reparse and
   * no per-task cloning.
   */
  private reconcileWithCurrentState(scanTasks: Task[]): Task[] {
    const dirtyPaths = this.activeScanDirtyPaths;
    if (!dirtyPaths || dirtyPaths.size === 0) return scanTasks;

    const latestByPath = new Map<string, Task[]>();
    for (const task of this.taskStateManager.getTasks()) {
      const existing = latestByPath.get(task.path);
      if (existing) existing.push(task);
      else latestByPath.set(task.path, [task]);
    }

    const reconciled: Task[] = [];
    const handledPaths = new Set<string>();
    for (const task of scanTasks) {
      if (!dirtyPaths.has(task.path)) {
        reconciled.push(task);
        continue;
      }
      if (handledPaths.has(task.path)) continue;
      handledPaths.add(task.path);
      const latest = latestByPath.get(task.path);
      if (!latest) continue;
      reconciled.push(
        ...latest.filter(
          (current) => !this.keywordManager.isArchived(current.state),
        ),
      );
    }

    for (const path of dirtyPaths) {
      if (handledPaths.has(path)) continue;
      const latest = latestByPath.get(path);
      if (!latest) continue;
      reconciled.push(
        ...latest.filter(
          (current) => !this.keywordManager.isArchived(current.state),
        ),
      );
    }

    return reconciled;
  }

  // Compare two WarningPeriodInfo objects by value (not reference)
  private static wpEqual(
    a: WarningPeriodInfo | null,
    b: WarningPeriodInfo | null,
  ): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
      a.value === b.value &&
      a.unit === b.unit &&
      a.isFirstOnly === b.isFirstOnly
    );
  }

  private static stringListsEqual(
    a: readonly string[] | undefined,
    b: readonly string[] | undefined,
  ): boolean {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  /**
   * Dependency and property data lives beside the task line, so a drawer-only
   * edit leaves rawText unchanged. Compare it explicitly or a BLOCKER added or
   * removed in the drawer is discarded as an unchanged file.
   */
  private static taskPropertiesEqual(a: Task, b: Task): boolean {
    return (
      a.id === b.id &&
      a.ordered === b.ordered &&
      a.noblocking === b.noblocking &&
      a.embedReference === b.embedReference &&
      VaultScanner.stringListsEqual(a.blockedBy, b.blockedBy) &&
      VaultScanner.stringListsEqual(a.archivedBlockers, b.archivedBlockers) &&
      JSON.stringify(a.properties ?? null) ===
        JSON.stringify(b.properties ?? null) &&
      JSON.stringify(a.propertyIssues ?? null) ===
        JSON.stringify(b.propertyIssues ?? null)
    );
  }

  // Compare two task arrays for equality, including metadata that lives outside
  // the task line such as dates, properties and dependency references.
  private tasksIdentical(before: Task[], after: Task[]): boolean {
    if (before.length !== after.length) {
      return false;
    }
    for (let i = 0; i < before.length; i++) {
      const b = before[i];
      const a = after[i];
      if (
        b.path !== a.path ||
        b.line !== a.line ||
        b.rawText !== a.rawText ||
        b.description !== a.description ||
        b.parentHeading !== a.parentHeading ||
        (b.scheduledDate?.getTime() ?? null) !==
          (a.scheduledDate?.getTime() ?? null) ||
        (b.deadlineDate?.getTime() ?? null) !==
          (a.deadlineDate?.getTime() ?? null) ||
        (b.startedDate?.getTime() ?? null) !==
          (a.startedDate?.getTime() ?? null) ||
        (b.closedDate?.getTime() ?? null) !==
          (a.closedDate?.getTime() ?? null) ||
        b.scheduledDateRepeat?.raw !== a.scheduledDateRepeat?.raw ||
        b.deadlineDateRepeat?.raw !== a.deadlineDateRepeat?.raw ||
        !VaultScanner.wpEqual(
          b.scheduledWarningPeriod,
          a.scheduledWarningPeriod,
        ) ||
        !VaultScanner.wpEqual(
          b.deadlineWarningPeriod,
          a.deadlineWarningPeriod,
        ) ||
        b.subtaskCount !== a.subtaskCount ||
        b.subtaskCompletedCount !== a.subtaskCompletedCount ||
        !VaultScanner.taskPropertiesEqual(b, a)
      ) {
        return false;
      }
    }
    return true;
  }

  // Process file deletion (called by EventCoordinator)
  async processFileDelete(file: TFile): Promise<void> {
    try {
      this.activeScanDirtyPaths?.add(file.path);
      this.removeStructure(file.path);
      const currentTasks = this.taskStateManager.getTasks();
      const updatedTasks = currentTasks.filter(
        (task) => task.path !== file.path,
      );

      updatedTasks.sort(taskComparator);
      this.taskStateManager.setTasksForPaths(updatedTasks, [file.path]);
      this.emit('tasks-changed', updatedTasks);
    } catch (err) {
      console.error('VaultScanner processFileDelete error', err);
      this.emit(
        'scan-error',
        err instanceof Error ? err : new Error(String(err)),
      );
    }
  }

  // Process file rename (called by EventCoordinator)
  async processFileRename(file: TFile, oldPath: string): Promise<void> {
    try {
      // Capture the new path as a string before awaiting: a later TFile
      // mutation must not change what the scan journal recorded.
      const newPath = file.path;
      this.activeScanDirtyPaths?.add(oldPath);
      this.activeScanDirtyPaths?.add(newPath);
      this.removeStructure(oldPath);

      let renamedTasks: Task[] = [];
      if (!this.isExcluded(newPath)) {
        const fileTasks = await this.scanFile(file);
        // Archived tasks are styled but never collected, including on rename.
        renamedTasks = fileTasks.filter(
          (task) => !this.keywordManager.isArchived(task.state),
        );
      }

      // Read current state after the awaited scan, then merge.
      const currentTasks = this.taskStateManager.getTasks();
      const updatedTasks = currentTasks.filter((t) => t.path !== oldPath);
      updatedTasks.push(...renamedTasks);

      updatedTasks.sort(taskComparator);
      this.taskStateManager.setTasksForPaths(updatedTasks, [oldPath, newPath]);
      this.emit('tasks-changed', updatedTasks);
    } catch (err) {
      console.error('VaultScanner processFileRename error', err);
      this.emit(
        'scan-error',
        err instanceof Error ? err : new Error(String(err)),
      );
    }
  }

  // Clean up resources
  destroy(): void {
    this.removeAllListeners();
  }
}
