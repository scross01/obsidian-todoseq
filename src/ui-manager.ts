import { MarkdownView, WorkspaceLeaf, TFile, Notice } from 'obsidian';
import { EditorView } from '@codemirror/view';
import type TodoTracker from './main';
import { taskKeywordPlugin } from './view/editor-extensions/task-formatting';
import { dateAutocompleteExtension } from './view/editor-extensions/date-autocomplete';
import { propertyDrawerFoldExtension } from './view/editor-extensions/property-drawer-fold';
import { parseTableCells, getTableCellIndex } from './utils/task-line-utils';
import { TaskListView } from './view/task-list/task-list-view';
import { getStateTransitionManager } from './services/task-update-coordinator';

/**
 * Manages UI elements and interactions in the editor
 */
export class UIManager {
  // Cache for table cell lookups: compositeKey (keyword|cellIndex) -> line number
  private tableLineCache: Map<string, number> | null = null;
  private tableLineCacheDoc: unknown = null;

  constructor(private plugin: TodoTracker) {}

  /**
   * Setup task formatting based on current settings
   */
  setupTaskFormatting(): void {
    this.updateTaskFormatting();
    this.setupCheckboxEventListeners();
  }

  /**
   * Setup editor decorations for task formatting
   */
  setupEditorDecorations(): void {
    // Register editor extension for all markdown editors
    // Pass a function that gets the parser dynamically from VaultScanner
    // This ensures that when the parser is recreated (e.g., when custom keywords are added),
    // the editor decorations will use the updated parser
    const extension = this.plugin.registerEditorExtension([
      taskKeywordPlugin(
        this.plugin.settings,
        () => this.plugin.vaultScanner?.getParser() ?? null,
        () => this.plugin.taskDependencyManager,
      ),
      dateAutocompleteExtension(
        this.plugin.settings,
        () => this.plugin.keywordManager,
      ),
      propertyDrawerFoldExtension(() => {
        const parser = this.plugin.vaultScanner?.getParser() ?? null;
        if (!parser) return null;
        return (line) =>
          parser.testRegex.test(line) || parser.isHeadingTaskLine(line);
      }),
    ]);
    this.plugin.taskFormatters.set('editor-extension', extension);
  }

  /**
   * Setup event listeners for checkbox interactions
   */
  // Track registered event listeners for cleanup
  private registeredEventListeners: {
    target: EventTarget;
    type: string;
    handler: EventListener;
    options?: AddEventListenerOptions;
  }[] = [];

  /** Plugin-owned delayed setup timers, cleared on cleanup. */
  private delayedSetupTimers = new Set<number>();

  /** Layout-change debounce timer for context menu re-attachment. */
  private layoutChangeDebounceTimer: number | null = null;

  /** True once cleanup ran; delayed setup must not reattach afterwards. */
  private isDisposed = false;

  /** Record and attach a capture-phase listener with matching removal options. */
  private registerCapturedListener(
    target: EventTarget,
    type: string,
    handler: EventListener,
  ): void {
    const options: AddEventListenerOptions = { capture: true };
    this.registeredEventListeners.push({ target, type, handler, options });
    target.addEventListener(type, handler, options);
  }

  /** Run delayed setup only while this manager is alive, and own the handle. */
  private scheduleSetup(callback: () => void, delay: number): void {
    const timer = window.setTimeout(() => {
      this.delayedSetupTimers.delete(timer);
      if (this.isDisposed) return;
      callback();
    }, delay);
    this.delayedSetupTimers.add(timer);
  }

  setupCheckboxEventListeners(): void {
    if (!this.plugin.settings.formatTaskKeywords) {
      return;
    }
    this.isDisposed = false;

    // Track which editors have had listeners attached to avoid duplicates
    const attachedEditors = new Set<HTMLElement>();

    // Set up event listeners on all active markdown editors immediately
    const setupEditorListeners = () => {
      if (this.isDisposed) return;
      const leaves = this.plugin.app.workspace.getLeavesOfType('markdown');
      leaves.forEach((leaf) => {
        const view = leaf.view;
        if (view instanceof MarkdownView && view.editor) {
          const cmEditor = (view.editor as { cm?: EditorView })?.cm;
          if (cmEditor && cmEditor.dom) {
            const editorContent = cmEditor.dom;

            // Skip if we've already attached listeners to this editor
            if (attachedEditors.has(editorContent)) {
              return;
            }
            attachedEditors.add(editorContent);

            // Handle click events on checkboxes and task keywords
            const clickHandler = (event: Event): void => {
              if (!(event instanceof MouseEvent)) return;
              const target = event.target as HTMLElement;

              // Handle checkbox clicks
              if (target.classList.contains('task-list-item-checkbox')) {
                this.handleCheckboxToggle(
                  target as HTMLInputElement,
                  event,
                ).catch((error) => {
                  new Notice('Failed to update task');
                  console.error('Error updating task:', error);
                });
              }
              // Handle task keyword clicks (check target or any ancestor)
              else {
                const keywordElement = target.closest(
                  '.todoseq-keyword-formatted',
                );
                if (keywordElement) {
                  // Handle task state update with double-click detection
                  this.handleTaskKeywordClickWithDoubleClickDetection(
                    keywordElement as HTMLElement,
                    view,
                    event,
                  );
                }
              }
            };

            // Handle touch events to prevent text selection and ensure consistent behavior
            let touchStartTime: number;
            const touchHandler = (event: Event): void => {
              if (!(event instanceof TouchEvent)) return;
              const target = event.target as HTMLElement;
              const keywordElement = target.closest(
                '.todoseq-keyword-formatted',
              );

              if (keywordElement && event.touches.length === 1) {
                if (event.type === 'touchstart') {
                  // Record touch start time
                  touchStartTime = Date.now();
                } else if (event.type === 'touchend') {
                  // Calculate touch duration
                  const touchDuration = Date.now() - touchStartTime;

                  // Distinguish between single tap (short duration) and long press (long duration)
                  if (touchDuration < 500) {
                    // 500ms threshold for single tap
                    event.preventDefault();
                    event.stopPropagation();

                    // Create a synthetic click event
                    const touch = event.changedTouches[0];
                    const clickEvent = new MouseEvent('click', {
                      bubbles: true,
                      cancelable: true,
                      view: window,
                      clientX: touch.clientX,
                      clientY: touch.clientY,
                    });

                    keywordElement.dispatchEvent(clickEvent);
                  }
                  // For long presses (>= 500ms), we allow the default behavior (context menu)
                }
              }
            };

            // Store cleanup information and add event listeners
            this.registeredEventListeners.push(
              {
                target: editorContent,
                type: 'click',
                handler: clickHandler,
                options: { capture: true },
              },
              {
                target: editorContent,
                type: 'touchstart',
                handler: touchHandler,
                options: { capture: true, passive: true },
              },
              {
                target: editorContent,
                type: 'touchend',
                handler: touchHandler,
                options: { capture: true },
              },
            );

            editorContent.addEventListener('click', clickHandler, {
              capture: true,
            });
            editorContent.addEventListener('touchstart', touchHandler, {
              capture: true,
              passive: true,
            });
            editorContent.addEventListener('touchend', touchHandler, {
              capture: true,
            });
          }
        }
      });
    };

    setupEditorListeners();

    // Also set up listeners for newly opened editors
    this.plugin.registerEvent(
      this.plugin.app.workspace.on('layout-change', setupEditorListeners),
    );

    // Set up listeners when a new file is opened (for the first editor)
    this.plugin.registerEvent(
      this.plugin.app.workspace.on('file-open', () => {
        // Small delay to allow the editor to fully initialize
        this.scheduleSetup(setupEditorListeners, 100);
      }),
    );
  }

  /**
   * When the task checkbox is updated update the task keyword to match.
   * The file update is handled by our task update system, preventing
   * conflicts with Obsidian's natural behavior.
   */
  private async handleCheckboxToggle(
    checkbox: HTMLInputElement,
    event?: MouseEvent,
  ): Promise<void> {
    // Snapshot the checkbox state at handler entry so early-return paths
    // can restore it. Obsidian's CodeMirror-based task checkbox may toggle
    // visually outside of our control, and `event.preventDefault()` does
    // not always undo that. If we bail out before writing an update, leave
    // the DOM consistent with the original click intent so the checkbox
    // does not remain visually wrong until the next Obsidian re-render.
    const originalChecked = checkbox.checked;
    const restoreCheckboxIfChanged = () => {
      if (checkbox.checked !== originalChecked) {
        checkbox.checked = originalChecked;
      }
    };

    // Find the task keyword span in the same line first
    const lineElement = checkbox.closest('.cm-line, .HyperMD-task-line');
    if (!lineElement) {
      restoreCheckboxIfChanged();
      return;
    }

    // Find the task keyword span - if not a TODOseq task, handle checkbox-only subtasks
    const keywordSpan = lineElement.querySelector('.todoseq-keyword-formatted');

    // Handle checkbox-only subtasks (no keyword)
    if (!keywordSpan) {
      const currentLine = this.getLineForElement(lineElement as HTMLElement);
      if (currentLine !== null) {
        const view =
          this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
        if (view && view.file) {
          const lineNumber = currentLine - 1; // Convert to 0-indexed
          const filePath = view.file.path;

          // Get the original line content from editor to extract indent
          const lineContent = view.editor.getLine(lineNumber);

          // Extract indent from the line (leading whitespace)
          const indentMatch = lineContent.match(/^(\s*)/);
          const indent = indentMatch ? indentMatch[1] : '';

          // wasCompleted is opposite of the new checkbox state
          // (if checkbox is now checked, task was NOT completed before)
          const wasCompleted = !checkbox.checked;
          const isCompleted = checkbox.checked;

          // Update parent subtask counts immediately for optimistic UI
          this.plugin.taskStateManager.updateParentSubtaskCountsForCheckbox(
            filePath,
            lineNumber,
            indent,
            wasCompleted,
            isCompleted,
            true, // notify subscribers immediately
          );
        }
      }
      return; // Let Obsidian's natural checkbox behavior handle the file update
    }

    // Prevent default behavior and stop propagation to take full control of the update
    // This prevents Obsidian's natural checkbox behavior from fighting with our update
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }

    // Get current keyword
    const currentKeyword = keywordSpan.getAttribute('data-task-keyword');
    if (!currentKeyword) {
      restoreCheckboxIfChanged();
      return;
    }

    const stateManager = getStateTransitionManager(
      this.plugin.taskUpdateCoordinator,
      this.plugin.keywordManager,
      this.plugin.settings?.stateTransitions,
    );

    // CRITICAL: Look up fresh task state from state manager BEFORE computing transition
    // This ensures we use the actual current state, not stale DOM/state
    const currentLine = this.getLineForElement(lineElement as HTMLElement);
    let freshState = currentKeyword;
    if (currentLine !== null) {
      const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
      if (view && view.file) {
        const lineNumber = currentLine - 1;
        const freshTask = this.plugin.taskStateManager.findTaskByPathAndLine(
          view.file.path,
          lineNumber,
        );
        if (freshTask) {
          freshState = freshTask.state;
        }
      }
    }

    let newKeyword: string | null = null;
    if (checkbox.checked) {
      // Checkbox is being checked - try to complete the task
      newKeyword = stateManager.getNextCompletedOrArchivedState(freshState);
    } else {
      // Checkbox is being unchecked - move to next non-completed state (usually TODO)
      newKeyword = stateManager.getNextState(freshState);
    }

    // If no state change AND the checkbox state already matches, don't proceed
    if (
      newKeyword === freshState &&
      checkbox.checked === stateManager.isCompletedState(freshState)
    ) {
      restoreCheckboxIfChanged();
      return;
    }

    // Trigger update for the task. We don't update the DOM directly here
    // to avoid sync issues with CodeMirror. Instead, we let the document
    // update trigger a clean re-render of the line.
    if (currentLine !== null) {
      const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
      if (view && view.file) {
        const lineNumber = currentLine - 1; // Convert to 0-indexed
        const filePath = view.file.path;

        if (this.plugin.taskUpdateCoordinator) {
          const existingTask =
            this.plugin.taskStateManager?.findTaskByPathAndLine(
              filePath,
              lineNumber,
            );
          this.plugin.taskUpdateCoordinator
            .updateTaskByPath(
              filePath,
              lineNumber,
              newKeyword,
              'editor',
              existingTask?.tableCell?.cellIndex,
            )
            .catch((error) => {
              new Notice('Failed to update task');
              console.error('Error updating task:', error);
            });
        } else if (this.plugin.taskEditor) {
          // Fallback to TaskEditor if coordinator not available
          const line = view.editor.getLine(lineNumber);
          const task = this.plugin.editorController.parseTaskFromLine(
            line,
            lineNumber,
            filePath,
          );
          if (task) {
            await this.plugin.taskEditor.updateTaskState(task, newKeyword);
          }
        }
        // Refresh task list views
        this.plugin.refreshAllTaskListViews();
      }
    }
  }

  /**
   * Handles the single-click event on the task keyword to cycle the task state
   */
  private async handleTaskKeywordClick(
    keywordElement: HTMLElement,
    view: MarkdownView,
    event?: MouseEvent,
  ): Promise<void> {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }

    // Get current keyword
    const currentKeyword = keywordElement.getAttribute('data-task-keyword');
    if (!currentKeyword) {
      return;
    }

    const currentLine = this.getLineForElement(keywordElement);
    if (currentLine !== null) {
      // The cursor positioning is now handled by TaskEditor.applyLineUpdate
      // which detects when the cursor is on the same line and positions it
      // after the new keyword
      this.plugin.editorController.handleUpdateTaskStateAtLine(
        false,
        currentLine - 1,
        view.editor,
        view,
      );
    }
  }

  /**
   * Handle task keyword click with double-click detection
   * Uses a timeout to determine if a second click occurs (double-click)
   */
  private pendingClickTimeout: number | null = null;
  private lastClickedElement: HTMLElement | null = null;
  private lastClickTime = 0;
  private isMouseDownOnKeyword = false;
  private mouseMoveHandler: ((event: MouseEvent) => void) | null = null;
  private mouseUpHandler: ((event: MouseEvent) => void) | null = null;

  private handleTaskKeywordClickWithDoubleClickDetection(
    keywordElement: HTMLElement,
    view: MarkdownView,
    event: MouseEvent,
  ): void {
    const currentTime = Date.now();
    const isDoubleClick =
      this.lastClickedElement === keywordElement &&
      currentTime - this.lastClickTime < 300;

    // Clear any pending single click timeout
    if (this.pendingClickTimeout) {
      window.clearTimeout(this.pendingClickTimeout);
      this.pendingClickTimeout = null;
    }

    // If this is a double click, don't process it - let browser handle word selection
    if (isDoubleClick) {
      this.lastClickedElement = null;
      this.lastClickTime = 0;
      return; // Don't process this as a single click
    }

    // Store the clicked element and time for double-click detection
    this.lastClickedElement = keywordElement;
    this.lastClickTime = currentTime;
    let clickCancelled = false;

    // Set up mouse movement tracking to detect if mouse leaves the element
    this.mouseMoveHandler = (moveEvent: MouseEvent) => {
      if (moveEvent.buttons === 1) {
        // Left mouse button is down
        const relatedTarget = moveEvent.relatedTarget as HTMLElement | null;
        // Check if mouse has moved outside the keyword element
        if (!keywordElement.contains(relatedTarget)) {
          // Mouse has moved away from the keyword element while button is down
          // This indicates text selection, not a single click
          clickCancelled = true;
        }
      }
    };

    // Set up mouse up tracking to detect when mouse button is released
    this.mouseUpHandler = (upEvent: MouseEvent) => {
      if (!keywordElement.contains(upEvent.target as HTMLElement)) {
        // Mouse was released outside the keyword element
        // This indicates text selection, not a single click
        clickCancelled = true;
      }
    };

    // Add temporary event listeners for mouse tracking
    window.activeDocument.addEventListener('mousemove', this.mouseMoveHandler);
    window.activeDocument.addEventListener('mouseup', this.mouseUpHandler);

    // Set a timeout to process as single click if no second click occurs
    this.pendingClickTimeout = window.setTimeout(() => {
      // Clean up mouse event listeners
      if (this.mouseMoveHandler) {
        window.activeDocument.removeEventListener(
          'mousemove',
          this.mouseMoveHandler,
        );
        this.mouseMoveHandler = null;
      }
      if (this.mouseUpHandler) {
        window.activeDocument.removeEventListener(
          'mouseup',
          this.mouseUpHandler,
        );
        this.mouseUpHandler = null;
      }

      this.pendingClickTimeout = null;
      this.lastClickedElement = null;
      this.lastClickTime = 0;

      // Process as single click only if click wasn't cancelled
      if (!clickCancelled) {
        this.handleTaskKeywordClick(keywordElement, view, event).catch(
          (error) => {
            new Notice('Failed to update task');
            console.error('Error updating task:', error);
          },
        );
      }
    }, 300); // Standard double-click detection window
  }

  /**
   * Cancel pending click processing when mouse moves away during click
   */
  private cancelPendingClick(): void {
    if (this.pendingClickTimeout) {
      window.clearTimeout(this.pendingClickTimeout);
      this.pendingClickTimeout = null;
    }

    // Remove mouse event listeners
    if (this.mouseMoveHandler) {
      window.activeDocument.removeEventListener(
        'mousemove',
        this.mouseMoveHandler,
      );
      this.mouseMoveHandler = null;
    }
    if (this.mouseUpHandler) {
      window.activeDocument.removeEventListener('mouseup', this.mouseUpHandler);
      this.mouseUpHandler = null;
    }

    this.lastClickedElement = null;
    this.lastClickTime = 0;
    this.isMouseDownOnKeyword = false;
  }

  /**
   * Get the line number for a DOM element in the editor
   */
  public getLineForElement(element: HTMLElement): number | null {
    // Find the closest line element if the element itself isn't one
    const lineElement =
      element.classList.contains('cm-line') ||
      element.classList.contains('HyperMD-task-line')
        ? element
        : (element.closest('.cm-line, .HyperMD-task-line') as HTMLElement);

    const targetElement = lineElement || element;

    // Get the EditorView for this element
    const editorView = this.getEditorViewFromElement(targetElement);
    if (!editorView) {
      return null;
    }

    // Live Preview renders tables as a DOM tree separate from the CodeMirror
    // content view. posAtDOM on elements in that tree does NOT throw — it
    // resolves to the start of the rendered block (the table header line),
    // which is the wrong source line for the keyword. Resolve the row line
    // from the document text instead.
    if (element.closest('.table-cell-wrapper')) {
      return this.getTableRowLineFromDocument(editorView, element);
    }

    try {
      // Use CodeMirror 6's posAtDOM to get the position of the element
      const pos = editorView.posAtDOM(targetElement);

      // Get the line number from the position
      const lineNumber = editorView.state.doc.lineAt(pos).number;

      return lineNumber;
    } catch (error) {
      // Table cells are in a separate DOM tree — posAtDOM fails.
      if (element.closest('.table-cell-wrapper')) {
        return this.getTableRowLineFromDocument(editorView, element);
      }
      console.debug('Failed to get line number for element:', error);
      return null;
    }
  }

  /**
   * Find the source line of a Live Preview rendered table cell by matching its
   * text against the cells of each document line. posAtDOM cannot be used: the
   * rendered table lives outside the CodeMirror content tree, so the position
   * resolves to the start of the whole block instead of the specific row.
   */
  private getTableRowLineFromDocument(
    editorView: EditorView,
    element: HTMLElement,
  ): number | null {
    const tableCell = element.closest('.table-cell-wrapper');
    if (!tableCell) return null;

    const keyword = element.getAttribute('data-task-keyword');
    if (!keyword) return null;

    const cellIndex = this.getCellIndexFromWrapper(tableCell);
    if (cellIndex === null) return null;

    const doc = editorView.state.doc;

    // Invalidate cache if document changed (use doc object identity)
    if (this.tableLineCacheDoc !== doc) {
      this.tableLineCache = new Map();
      this.tableLineCacheDoc = doc;
    }

    // Cache lookup key
    const cacheKey = `${keyword}|${cellIndex}`;
    const cachedLine = this.tableLineCache!.get(cacheKey);
    if (cachedLine !== undefined) {
      return cachedLine;
    }

    // Cache miss: scan document lines
    for (let i = 1; i <= doc.lines; i++) {
      const line = doc.line(i);
      if (!line.text.includes('|')) continue;
      const cells = parseTableCells(line.text);
      const targetCell = cells[cellIndex];
      if (!targetCell) continue;
      if (targetCell.content.includes(keyword)) {
        // Cache the result for future lookups
        this.tableLineCache!.set(cacheKey, i);
        return i;
      }
    }

    // Not found - cache null-equivalent by not setting it
    return null;
  }

  /**
   * Determine the cell index of a .table-cell-wrapper within its
   * table row. Returns 0 if the wrapper is not inside a row.
   */
  private getCellIndexFromWrapper(tableCell: Element | null): number | null {
    if (!tableCell) return null;
    return getTableCellIndex(tableCell as HTMLElement);
  }

  /**
   * Get the EditorView from a DOM element
   */
  public getEditorViewFromElement(element: HTMLElement): EditorView | null {
    // Find the closest CodeMirror editor container
    const editorContainer = element.closest('.cm-editor');
    if (!editorContainer) {
      return null;
    }

    // Try to find the MarkdownView that contains this editor container
    const allLeaves = this.plugin.app.workspace.getLeavesOfType('markdown');
    for (const leaf of allLeaves) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.editor) {
        const cmEditor = (view.editor as { cm?: EditorView })?.cm;
        if (cmEditor && cmEditor.dom === editorContainer) {
          return cmEditor;
        }
      }
    }

    // Fallback: try to get the active view
    const activeView =
      this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (activeView && activeView.editor) {
      const cmEditor = (activeView.editor as { cm?: EditorView })?.cm;
      if (cmEditor) {
        return cmEditor;
      }
    }

    return null;
  }

  /**
   * Update task formatting based on current settings
   */
  updateTaskFormatting(): void {
    // Clear existing decorations
    this.clearEditorDecorations();

    // Re-setup decorations with current settings
    if (this.plugin.settings.formatTaskKeywords) {
      this.setupEditorDecorations();
    }
  }

  /**
   * Clear editor decorations
   */
  clearEditorDecorations(): void {
    // Clear editor decorations by registering an empty extension
    const emptyExtension = this.plugin.registerEditorExtension([]);
    this.plugin.taskFormatters.set('editor-extension', emptyExtension);
  }

  /**
   * Setup task keyword context menu
   */
  setupTaskKeywordContextMenu(): void {
    this.isDisposed = false;
    // Track which editors have had the context menu handler attached to
    // avoid stacking duplicate handlers when setup re-runs (layout-change,
    // file-open, editor rebuilds).
    const attachedEditors = new Set<HTMLElement>();

    // Set up context menu listeners on all markdown editors
    const setupContextMenuListeners = () => {
      if (this.isDisposed) return;
      const leaves = this.plugin.app.workspace.getLeavesOfType('markdown');
      leaves.forEach((leaf) => {
        const view = leaf.view;
        if (view instanceof MarkdownView && view.editor) {
          const cmEditor = (view.editor as { cm?: EditorView })?.cm;
          if (cmEditor && cmEditor.dom) {
            const editorContent = cmEditor.dom;

            // Skip if we've already attached listeners to this editor
            if (attachedEditors.has(editorContent)) {
              return;
            }
            attachedEditors.add(editorContent);

            const contextMenuHandler = (evt: Event): void => {
              if (!(evt instanceof MouseEvent)) return;
              const target = evt.target as HTMLElement;

              // Use .closest() to reliably find the keyword element regardless of nesting
              // This handles cases where the click target is a child element of the keyword span
              const keywordElement = target.closest(
                '.todoseq-keyword-formatted',
              );

              if (keywordElement) {
                const keyword =
                  keywordElement.getAttribute('data-task-keyword');

                if (keyword && view.file && this.plugin.editorKeywordMenu) {
                  evt.preventDefault();
                  evt.stopImmediatePropagation();

                  // Open the context menu
                  this.plugin.editorKeywordMenu.openStateMenuAtMouseEvent(
                    keyword,
                    keywordElement as HTMLElement,
                    evt,
                  );
                }
              }
            };

            // Capture phase so we run before CodeMirror's own contextmenu
            // handler on .cm-content (which stops propagation, letting the
            // native menu through) while still defaulting to preventDefault.
            // Recording the same options is required for removal to work.
            this.registerCapturedListener(
              editorContent,
              'contextmenu',
              contextMenuHandler,
            );
          }
        }
      });
    };

    setupContextMenuListeners();

    // Re-attach when the layout changes: toggling source/live-preview mode
    // rebuilds the .cm-editor DOM node and drops the previously attached
    // handler (without a handler, right-click falls through to the native
    // menu instead of the plugin's DOM menu).
    this.plugin.registerEvent(
      this.plugin.app.workspace.on('layout-change', () => {
        // Debounce to avoid running on every layout event (pane moves, mode toggles, etc.)
        if (this.layoutChangeDebounceTimer !== null) {
          window.clearTimeout(this.layoutChangeDebounceTimer);
        }
        this.layoutChangeDebounceTimer = window.setTimeout(() => {
          this.layoutChangeDebounceTimer = null;
          setupContextMenuListeners();
        }, 50);
      }),
    );

    // Set up listeners when a new file is opened (for the first editor)
    this.plugin.registerEvent(
      this.plugin.app.workspace.on('file-open', (file) => {
        if (file instanceof TFile && file.extension === 'md') {
          // Small delay to allow the editor to fully load
          this.scheduleSetup(setupContextMenuListeners, 100);
        }
      }),
    );
  }

  /**
   * Show the tasks view
   * @param reveal - Whether to reveal/open the sidebar panel (default: true)
   *
   * Prioritizes showing existing task list in this order:
   * 1. Right sidebar (default location)
   * 2. Left sidebar (in case user moved it)
   * 3. Page tab
   * 4. If no existing task list found, creates a new one in the right sidebar
   */
  async showTasks(reveal = true): Promise<void> {
    const { workspace } = this.plugin.app;

    // Get all task list leaves
    const leaves = workspace.getLeavesOfType(TaskListView.viewType);

    if (leaves.length > 0) {
      // Find existing task list in priority order: right sidebar, left sidebar, tab
      const leaf = this.findTaskLeafInPriorityOrder(leaves);

      if (leaf) {
        // Only reveal if the leaf is not already active to avoid focus stealing
        const activeLeaf = workspace.getLeaf(false);
        if (activeLeaf !== leaf && reveal) {
          await workspace.revealLeaf(leaf);
        }
        return;
      }
    }

    // No existing task list found, create a new one in the right sidebar
    // Use try-catch to handle workspace initialization issues
    let leaf: WorkspaceLeaf | null = null;
    try {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) {
        // If no right leaf exists, create one by splitting the active leaf
        const activeLeaf = workspace.getLeaf(false);
        if (activeLeaf) {
          leaf = workspace.createLeafBySplit(activeLeaf, 'vertical');
        } else {
          // Fallback to main area if no active leaf is available
          leaf = workspace.getLeaf(true);
        }
      }
      // Use active: false to prevent focus stealing on first install
      leaf
        .setViewState({ type: TaskListView.viewType, active: false })
        .catch((error) => {
          new Notice('Failed to set view state');
          console.error('Error setting view state:', error);
        });
      // Only reveal if the leaf is not already active to avoid focus stealing
      const activeLeaf = workspace.getLeaf(false);
      if (activeLeaf !== leaf && reveal) {
        await workspace.revealLeaf(leaf);
      }
    } catch (error) {
      console.warn(
        'Failed to open task view in right sidebar, falling back to main area:',
        error,
      );
      // Fallback to main area if right sidebar access fails
      leaf = workspace.getLeaf(true);
      leaf
        .setViewState({ type: TaskListView.viewType, active: false })
        .catch((error) => {
          new Notice('Failed to set view state');
          console.error('Error setting view state:', error);
        });
    }
  }

  /**
   * Show the tasks view and apply a search query programmatically
   * (dashboard drill-through).
   *
   * newTab === false reuses the existing task list leaf with the same
   * priority order as showTasks() (right sidebar → left sidebar → tab),
   * creating one in the right sidebar when none exists. newTab === true
   * opens the task list in a new main-area tab. The query is then applied
   * to the view's search state and the list refreshes.
   *
   * @param query - The search query to apply
   * @param newTab - Whether to open a new tab instead of reusing the leaf
   */
  async showTasksWithQuery(query: string, newTab = false): Promise<void> {
    const { workspace } = this.plugin.app;

    if (newTab) {
      const leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type: TaskListView.viewType, active: true });
      if (leaf.view instanceof TaskListView) {
        await leaf.view.applyQueryAndRefresh(query);
      }
      return;
    }

    // Get all task list leaves
    const leaves = workspace.getLeavesOfType(TaskListView.viewType);

    if (leaves.length > 0) {
      // Find existing task list in priority order: right sidebar, left sidebar, tab
      const leaf = this.findTaskLeafInPriorityOrder(leaves);

      if (leaf) {
        // Only reveal if the leaf is not already active to avoid focus stealing
        const activeLeaf = workspace.getLeaf(false);
        if (activeLeaf !== leaf) {
          await workspace.revealLeaf(leaf);
        }
        if (leaf.view instanceof TaskListView) {
          await leaf.view.applyQueryAndRefresh(query);
        }
        return;
      }
    }

    // No existing task list found — create a new one in the right sidebar
    // (same fallback as showTasks), then apply the query.
    let leaf: WorkspaceLeaf | null = null;
    try {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) {
        // If no right leaf exists, create one by splitting the active leaf
        const activeLeaf = workspace.getLeaf(false);
        if (activeLeaf) {
          leaf = workspace.createLeafBySplit(activeLeaf, 'vertical');
        } else {
          // Fallback to main area if no active leaf is available
          leaf = workspace.getLeaf(true);
        }
      }
      await leaf.setViewState({ type: TaskListView.viewType, active: false });
      // Only reveal if the leaf is not already active to avoid focus stealing
      const activeLeaf = workspace.getLeaf(false);
      if (activeLeaf !== leaf) {
        await workspace.revealLeaf(leaf);
      }
    } catch (error) {
      console.warn(
        'Failed to open task view in right sidebar, falling back to main area:',
        error,
      );
      // Fallback to main area if right sidebar access fails
      leaf = workspace.getLeaf(true);
      await leaf.setViewState({ type: TaskListView.viewType, active: false });
    }
    if (leaf.view instanceof TaskListView) {
      await leaf.view.applyQueryAndRefresh(query);
    }
  }

  /**
   * Find a task list leaf in priority order: right sidebar, left sidebar, tab
   * @param leaves - Array of task list leaves to search through
   * @returns The first leaf found in priority order, or null if none found
   */
  private findTaskLeafInPriorityOrder(
    leaves: WorkspaceLeaf[],
  ): WorkspaceLeaf | null {
    // Helper function to check if a leaf is in the right sidebar
    const isLeafInRightSidebar = (leaf: WorkspaceLeaf): boolean => {
      try {
        const root = leaf.getRoot();
        const container = (root as unknown as { containerEl: HTMLElement })
          .containerEl;
        return container.classList.contains('mod-right-split');
      } catch {
        return false;
      }
    };

    // Helper function to check if a leaf is in the left sidebar
    const isLeafInLeftSidebar = (leaf: WorkspaceLeaf): boolean => {
      try {
        const root = leaf.getRoot();
        const container = (root as unknown as { containerEl: HTMLElement })
          .containerEl;
        return container.classList.contains('mod-left-split');
      } catch {
        return false;
      }
    };

    // Priority 1: Right sidebar
    for (const leaf of leaves) {
      if (isLeafInRightSidebar(leaf)) {
        return leaf;
      }
    }

    // Priority 2: Left sidebar
    for (const leaf of leaves) {
      if (isLeafInLeftSidebar(leaf)) {
        return leaf;
      }
    }

    // Priority 3: Tab (any leaf not in sidebars)
    for (const leaf of leaves) {
      if (!isLeafInRightSidebar(leaf) && !isLeafInLeftSidebar(leaf)) {
        return leaf;
      }
    }

    // Fallback: Return the first leaf if priority search failed
    // This ensures we always use an existing leaf instead of creating a new one
    if (leaves.length > 0) {
      return leaves[0];
    }

    return null;
  }

  /**
   * Show the tasks view in a new tab
   * Opens the task list in a regular page tab rather than the side panel
   */
  async showTasksInNewTab(): Promise<void> {
    const { workspace } = this.plugin.app;

    // Create a new leaf in the main area as a tab
    const leaf = workspace.getLeaf('tab');
    leaf
      .setViewState({ type: TaskListView.viewType, active: true })
      .catch((error) => {
        new Notice('Failed to set view state');
        console.error('Error setting view state:', error);
      });
  }

  /**
   * Clean up all registered event listeners
   */
  cleanup(): void {
    this.isDisposed = true;

    // Cancel plugin-owned delayed setup before it can reattach handlers.
    for (const timer of this.delayedSetupTimers) {
      window.clearTimeout(timer);
    }
    this.delayedSetupTimers.clear();
    if (this.layoutChangeDebounceTimer !== null) {
      window.clearTimeout(this.layoutChangeDebounceTimer);
      this.layoutChangeDebounceTimer = null;
    }

    // Remove all registered event listeners
    this.registeredEventListeners.forEach(
      ({ target, type, handler, options }) => {
        try {
          target.removeEventListener(type, handler, options);
        } catch (error) {
          console.warn(
            'Failed to remove event listener during cleanup:',
            error,
          );
        }
      },
    );
    this.registeredEventListeners = [];

    // Clear any pending timeouts and mouse handlers
    this.cancelPendingClick();

    // Clear editor decorations
    this.clearEditorDecorations();
  }

  /**
   * Refresh all open task views
   */
  async refreshOpenTaskListViews(): Promise<void> {
    const { workspace } = this.plugin.app;
    const leaves = workspace.getLeavesOfType(TaskListView.viewType);
    const tasks = this.plugin.getTasks();

    for (const leaf of leaves) {
      if (leaf.view instanceof TaskListView) {
        // Update the dropdown's task reference so it uses the latest tasks
        leaf.view.updateTasks(tasks);
        // Full refresh of visible list
        leaf.view.refreshVisibleList().catch((error) => {
          new Notice('Failed to refresh task list');
          console.error('Error refreshing task list:', error);
        });
      }
    }
  }
}
