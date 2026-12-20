import { Task } from '../../types/task';
import { DateUtils } from '../../utils/date-utils';
import { formatRepeatDescription } from '../../utils/date-repeater';
import { setIcon, Platform, Notice, setTooltip } from 'obsidian';
import {
  getFilename,
  getTaskSource,
  getSubtaskDisplayText,
  hasSubtasks,
  getTaskTextDisplay,
  buildDescriptionDisplay,
  stripDescriptionMarkdown,
} from '../../utils/task-utils';
import { KeywordManager } from '../../utils/keyword-manager';
import type { TaskStateTransitionManager } from '../../services/task-state-transition-manager';
import { StateMenuBuilder } from '../components/state-menu-builder';
import { BaseDialog } from '../components/base-dialog';
import type { TaskDependencyManager } from '../../services/task-dependency-manager';
import type { TaskUpdateOutcome } from '../../services/task-update-coordinator';
import { resolveDependencyMarker } from '../components/dependency-marker';
import { renderTaskTextWithLinks as renderSharedTaskTextWithLinks } from '../shared/task-row-text';
import {
  getWarningArrow as getSharedWarningArrow,
  buildWarningPeriodTooltip as buildSharedWarningPeriodTooltip,
} from '../shared/task-row-dates';
import {
  buildTaskCheckbox,
  runCheckboxToggle,
  applyCheckboxPresentation,
  getCheckboxPresentation as getSharedCheckboxPresentation,
} from '../shared/task-row-checkbox';
import {
  buildKeywordButton,
  buildPriorityBadge,
  buildSubtaskIndicator as buildSharedSubtaskIndicator,
} from '../shared/task-row-badges';
import { attachLongPressGesture } from '../shared/long-press';
import { showMenuAtMouseEvent } from '../shared/menu-position';
import {
  configureDependencyMarkerIcon,
  dependencyMarkerClass,
} from '../shared/task-row-dependency';

export type TaskStateChangeCallback = (
  task: Task,
  newState: string,
) => Promise<TaskUpdateOutcome | void>;

export type TaskLocationOpenCallback = (task: Task) => void | Promise<void>;

export type TaskContextMenuCallback = (
  task: Task,
  evt: MouseEvent,
  host?: Document,
) => void | Promise<void>;

/**
 * TaskItemRenderer - Handles rendering individual task items for the Task List View.
 * This class encapsulates all DOM building logic for tasks, including:
 * - Checkbox building
 * - Keyword/priority badges
 * - Date displays (scheduled/deadline)
 * - Subtask indicators
 * - Text with links rendering
 */
export class TaskItemRenderer {
  private getKeywordManager: () => KeywordManager;
  private getStateManager: () => TaskStateTransitionManager;
  private getMenuBuilder: () => StateMenuBuilder;
  private getTaskStateManager: () => {
    findTaskByPathAndLine: (
      path: string,
      line: number,
      cellIndex?: number,
    ) => Task | null;
  } | null;
  private onStateChange: TaskStateChangeCallback;
  private onLocationOpen: TaskLocationOpenCallback;
  private onContextMenu: TaskContextMenuCallback | null;
  private getDependencyManager: () => TaskDependencyManager | null;

  constructor(
    getKeywordManager: () => KeywordManager,
    getStateManager: () => TaskStateTransitionManager,
    getMenuBuilder: () => StateMenuBuilder,
    onStateChange: TaskStateChangeCallback,
    onLocationOpen: TaskLocationOpenCallback,
    onContextMenu: TaskContextMenuCallback | null = null,
    getTaskStateManager: () => {
      findTaskByPathAndLine: (
        path: string,
        line: number,
        cellIndex?: number,
      ) => Task | null;
    } | null = () => null,
    getDependencyManager: () => TaskDependencyManager | null = () => null,
  ) {
    this.getKeywordManager = getKeywordManager;
    this.getDependencyManager = getDependencyManager;
    this.getStateManager = getStateManager;
    this.getMenuBuilder = getMenuBuilder;
    this.getTaskStateManager = getTaskStateManager;
    this.onStateChange = onStateChange;
    this.onLocationOpen = onLocationOpen;
    this.onContextMenu = onContextMenu;
  }

  private get keywordManager(): KeywordManager {
    return this.getKeywordManager();
  }

  private get stateManager(): TaskStateTransitionManager {
    return this.getStateManager();
  }

  private get menuBuilder(): StateMenuBuilder {
    return this.getMenuBuilder();
  }

  /**
   * Set the context menu callback (can be set after construction)
   */
  setContextMenuCallback(callback: TaskContextMenuCallback | null): void {
    this.onContextMenu = callback;
  }

  /**
   * Build checkbox element for a task
   */
  buildCheckbox(task: Task, container: HTMLElement): HTMLInputElement {
    return buildTaskCheckbox(
      container,
      task,
      this.getCheckboxPresentation(task),
      (checkbox) => this.handleCheckboxToggle(checkbox, task),
      'todoseq-task-checkbox',
    );
  }

  /** Surface-specific update flow behind the shared checkbox skeleton. */
  private handleCheckboxToggle(checkbox: HTMLInputElement, task: Task): void {
    runCheckboxToggle({
      checkbox,
      task,
      // CRITICAL: Look up fresh task state BEFORE computing transition.
      // The task object in closure may be stale after recurrence updates.
      findFreshTask: () =>
        this.getTaskStateManager()?.findTaskByPathAndLine(
          task.path,
          task.line,
          task.tableCell?.cellIndex,
        ),
      getStateManager: () => this.stateManager,
      applyStateChange: (currentTask, targetState) =>
        this.onStateChange(currentTask, targetState),
      onRefused: (currentTask) => {
        // The gate wrote nothing; the browser already toggled the control.
        applyCheckboxPresentation(
          checkbox,
          this.getCheckboxPresentation(currentTask),
        );
      },
    });
  }

  /** Checkbox character and checked state for a task, used for render and rollback. */
  private getCheckboxPresentation(task: Task): {
    char: string;
    checked: boolean;
  } {
    return getSharedCheckboxPresentation(task, this.keywordManager);
  }

  /**
   * Build keyword span element for a task
   */
  buildKeyword(task: Task, parent: HTMLElement): HTMLSpanElement {
    const todoSpan = buildKeywordButton(parent, task, 'todo-task-keyword');

    this.attachKeywordHandlers(todoSpan, task);

    return todoSpan;
  }

  /**
   * Attach event handlers to a keyword span for click, keyboard, contextmenu, and touch events.
   */
  attachKeywordHandlers(todoSpan: HTMLSpanElement, task: Task): void {
    const activate = async (evt: Event) => {
      evt.stopPropagation();
      await this.onStateChange(
        task,
        this.stateManager.getNextState(task.state),
      );
    };

    // Click advances to next state (quick action)
    todoSpan.addEventListener('click', (evt) => {
      void activate(evt);
    });

    // Keyboard support: Enter/Space and menu keys
    todoSpan.addEventListener('keydown', (evt: KeyboardEvent) => {
      const key = evt.key;
      if (key === 'Enter' || key === ' ') {
        evt.preventDefault();
        evt.stopPropagation();
        activate(evt).catch((error) => {
          new Notice('Failed to activate task');
          console.error('Error activating task:', error);
        });
      }
      if (key === 'F10' && evt.shiftKey) {
        evt.preventDefault();
        evt.stopPropagation();
        const rect = todoSpan.getBoundingClientRect();
        this.openStateMenuAtPosition(task, { x: rect.left, y: rect.bottom });
      }
      if (key === 'ContextMenu') {
        evt.preventDefault();
        evt.stopPropagation();
        const rect = todoSpan.getBoundingClientRect();
        this.openStateMenuAtPosition(task, { x: rect.left, y: rect.bottom });
      }
    });

    // Prevent duplicate context menu on Android: contextmenu + long-press both firing
    let suppressNextContextMenu = false;
    // Also guard re-entrancy so we never open two menus within a short window
    let lastMenuOpenTs = 0;
    const MENU_DEBOUNCE_MS = 350;

    const openMenuAtMouseEventOnce = (evt: MouseEvent) => {
      const now = Date.now();
      if (now - lastMenuOpenTs < MENU_DEBOUNCE_MS) {
        evt.preventDefault();
        evt.stopPropagation();
        return;
      }
      lastMenuOpenTs = now;
      this.openStateMenuAtMouseEvent(task, evt);
    };

    const openMenuAtPositionOnce = (x: number, y: number) => {
      const now = Date.now();
      if (now - lastMenuOpenTs < MENU_DEBOUNCE_MS) return;
      lastMenuOpenTs = now;
      this.openStateMenuAtPosition(task, { x, y });
    };

    // Right-click to open selection menu (Obsidian style)
    todoSpan.addEventListener('contextmenu', (evt: MouseEvent) => {
      // If a long-press just opened the menu, ignore the subsequent contextmenu
      if (suppressNextContextMenu) {
        evt.preventDefault();
        evt.stopPropagation();
        return;
      }
      openMenuAtMouseEventOnce(evt);
    });

    // Long-press for mobile
    let touchTimer: number | null = null;
    todoSpan.addEventListener(
      'touchstart',
      (evt: TouchEvent) => {
        if (evt.touches.length !== 1) return;
        const touch = evt.touches[0];
        suppressNextContextMenu = true;
        touchTimer = window.setTimeout(() => {
          const x = touch.clientX;
          const y = touch.clientY;
          openMenuAtPositionOnce(x, y);
        }, 350);
      },
      { passive: true },
    );

    const clearTouch = () => {
      if (touchTimer) {
        window.clearTimeout(touchTimer);
        touchTimer = null;
      }
      window.setTimeout(() => {
        suppressNextContextMenu = false;
      }, 250);
    };
    todoSpan.addEventListener('touchend', clearTouch, { passive: true });
    todoSpan.addEventListener('touchcancel', clearTouch, { passive: true });

    // Additionally, ignore a click that may be synthesized after contextmenu on mobile
    todoSpan.addEventListener(
      'click',
      (evt) => {
        const now = Date.now();
        if (now - lastMenuOpenTs < MENU_DEBOUNCE_MS) {
          evt.preventDefault();
          evt.stopPropagation();
          return;
        }
      },
      true,
    );
  }

  /**
   * Open state menu at mouse event location
   */
  private openStateMenuAtMouseEvent(task: Task, evt: MouseEvent): void {
    evt.preventDefault();
    evt.stopPropagation();

    // Close any active dialog (task context menu, date picker, etc.)
    BaseDialog.closeAnyActiveDialog();

    const menu = this.menuBuilder.buildStateMenu(
      task.state,
      async (newState: string) => {
        await this.onStateChange(task, newState);
      },
    );

    showMenuAtMouseEvent(menu, evt);
  }

  /**
   * Open state menu at a specific screen position
   */
  private openStateMenuAtPosition(
    task: Task,
    pos: { x: number; y: number },
  ): void {
    BaseDialog.closeAnyActiveDialog();
    const menu = this.menuBuilder.buildStateMenu(
      task.state,
      async (newState: string) => {
        await this.onStateChange(task, newState);
      },
    );

    menu.showAtPosition({ x: pos.x, y: pos.y });
  }

  /**
   * Attach contextmenu and long-press handlers to a task LI element.
   * Excludes clicks on the keyword span (which has its own state menu).
   */
  private attachTaskContextMenuHandlers(li: HTMLLIElement, task: Task): void {
    const isOnKeyword = (target: EventTarget | null): boolean =>
      target instanceof HTMLElement &&
      (target.hasClass('todo-task-keyword') ||
        target.closest('.todo-task-keyword') !== null);

    // Long-press for mobile
    const gesture = attachLongPressGesture(li, {
      shouldIgnoreTarget: isOnKeyword,
      onLongPress: ({ x, y }) => {
        if (!this.onContextMenu) return;
        // Create a synthetic MouseEvent for positioning
        const syntheticEvt = new MouseEvent('contextmenu', {
          clientX: x,
          clientY: y,
          bubbles: true,
        });
        void this.onContextMenu(task, syntheticEvt, li.ownerDocument);
      },
    });

    li.addEventListener('contextmenu', (evt: MouseEvent) => {
      // Don't intercept right-clicks on the keyword (it has its own state menu)
      if (isOnKeyword(evt.target)) {
        return;
      }

      if (gesture.isSuppressed()) {
        evt.preventDefault();
        evt.stopPropagation();
        return;
      }

      evt.preventDefault();
      evt.stopPropagation();
      if (this.onContextMenu) {
        void this.onContextMenu(task, evt, li.ownerDocument);
      }
    });
  }

  /**
   * Build text content (keyword + priority + task text) for a task
   */
  buildText(task: Task, container: HTMLElement): HTMLSpanElement {
    const taskText = container.createSpan({ cls: 'todoseq-task-text' });

    // Keyword button
    this.buildKeyword(task, taskText);

    // Priority badge
    if (task.priority) {
      buildPriorityBadge(taskText, task.priority);
    }

    // Remaining text - use lazy-computed textDisplay for better performance
    if (task.text) {
      taskText.appendText(' ');
      this.renderTaskTextWithLinks(task, taskText);
    }

    taskText.toggleClass('completed', task.completed);
    return taskText;
  }

  /**
   * Build a complete LI for a task (used by initial render and refresh)
   */
  buildTaskListItem(task: Task): HTMLLIElement {
    const li = createEl('li', { cls: 'todoseq-task-item' });
    // The initial render is the only path that reaches the stylesheet without
    // going through the update path first, so the state classes have to be set
    // here too — otherwise styling only appeared after a row was refreshed in
    // place. One helper for both paths, so they cannot drift apart again.
    this.applyStateClasses(li, task);
    const source = getTaskSource(task.path);
    li.setAttribute('data-source', source);
    li.setAttribute('data-path', task.path);
    li.setAttribute('data-line', String(task.line));
    if (task.isTableTask && task.tableCell) {
      li.setAttribute('data-cell-index', String(task.tableCell.cellIndex));
    }
    li.setAttribute('data-raw-text', task.rawText);
    li.draggable = !Platform.isMobile;

    // Create a flex container for checkbox + text + indicator (all on same row)
    const mainContent = li.createDiv({ cls: 'todo-main-content' });

    const checkbox = this.buildCheckbox(task, mainContent);

    // Set data-task on the <li> for theme compatibility.
    // Obsidian natively sets data-task on both <li> and <input>. Some themes
    // (Iridium, Velocity) target li[data-task] or [data-task] ancestor selectors
    // rather than input[data-task] directly (like Border does).
    li.setAttribute('data-task', checkbox.getAttribute('data-task') || ' ');

    // Create wrapper div for checkbox + text (they stay together)
    const textWrapper = mainContent.createDiv({
      cls: 'todoseq-task-text-wrapper',
    });
    textWrapper.appendChild(checkbox);
    this.buildText(task, textWrapper);

    // Add subtask indicator inside the flex container (right-aligned)
    if (hasSubtasks(task)) {
      this.buildSubtaskIndicator(task, mainContent);
    }

    // Add description display if description exists
    const settings = this.keywordManager.getSettings();
    const descMode = settings.taskDescriptionDisplay ?? 'hide';
    if (task.description) {
      if (descMode === 'show') {
        this.buildDescriptionDisplay(task, li);
      } else {
        // Hide mode: icon only, flows inline with title
        const iconEl = textWrapper.createSpan({
          cls: 'todoseq-task-description-icon',
        });
        setIcon(iconEl, 'text');
        setTooltip(iconEl, stripDescriptionMarkdown(task.description));
      }
    }

    // Add date display if scheduled, deadline, or closed dates exist
    const hasDatesToShow =
      (!task.completed && (task.scheduledDate || task.deadlineDate)) ||
      (task.completed && task.closedDate);
    if (hasDatesToShow) {
      this.buildDateDisplay(task, li);
    }

    // File info
    const fileInfo = li.createDiv({ cls: 'todoseq-task-file-info' });
    const fileName = getFilename(task.path);
    const displayName = fileName.replace(/\.md$/, '');
    if (source !== 'markdown') {
      fileInfo.createSpan({ cls: 'todoseq-source-chip' });
    }
    if (task.isTableTask && task.tableCell) {
      fileInfo.appendText(
        `${displayName}:${task.line + 1}.${task.tableCell.cellIndex + 1}`,
      );
    } else {
      fileInfo.appendText(`${displayName}:${task.line + 1}`);
    }
    setTooltip(fileInfo, task.path);
    this.applyDependencyMarker(li, task);

    // Click to open source (avoid checkbox and keyword)
    li.addEventListener('click', (evt) => {
      const target = evt.target;
      if (
        target !== checkbox &&
        target instanceof HTMLElement &&
        !target.hasClass('todo-task-keyword')
      ) {
        void this.onLocationOpen(task);
      }
    });

    // Right-click context menu (exclude keyword which has its own state menu)
    if (this.onContextMenu) {
      this.attachTaskContextMenuHandlers(li, task);
    }

    return li;
  }

  /**
   * Update an existing DOM element with new task data (for smart diff)
   */
  updateTaskElementContent(task: Task, element: HTMLLIElement): void {
    // Ensure draggable is set for reused elements
    element.draggable = !Platform.isMobile;

    // 1. Update checkbox
    const checkbox = element.querySelector(
      'input.todoseq-task-checkbox',
    ) as HTMLInputElement;
    if (checkbox) {
      const presentation = this.getCheckboxPresentation(task);
      applyCheckboxPresentation(checkbox, presentation);
      // Also set data-task on the <li> for theme compatibility.
      // Obsidian natively sets data-task on both <li> and <input>. Some themes
      // (Iridium, Velocity) target li[data-task] or [data-task] ancestor selectors.
      element.setAttribute('data-task', presentation.char);
    }

    // 2. Update keyword button
    const keywordBtn = element.querySelector(
      '.todo-task-keyword',
    ) as HTMLSpanElement;
    if (keywordBtn) {
      keywordBtn.textContent = task.state;
      keywordBtn.setAttribute('aria-checked', String(task.completed));
    }

    // 3. Update todoseq-task-text: rebuild the text portion (after keyword and priority)
    // ONLY rebuild if the underlying raw text actually changed (smart diff)
    const currentRawText = element.getAttribute('data-raw-text');
    const settings = this.keywordManager.getSettings();
    const descMode = settings.taskDescriptionDisplay ?? 'hide';
    const textChanged = currentRawText !== task.rawText;

    if (textChanged) {
      element.setAttribute('data-raw-text', task.rawText);
      const todoText = element.querySelector(
        '.todoseq-task-text',
      ) as HTMLElement;
      if (todoText) {
        // Get keyword info BEFORE clearing
        const keywordSpan = element.querySelector('.todo-task-keyword');
        const keywordState = keywordSpan?.textContent || task.state;
        const keywordAriaChecked =
          keywordSpan?.getAttribute('aria-checked') || 'false';

        // Clear existing text content
        todoText.empty();

        // Re-add keyword span
        const newKeywordSpan = todoText.createSpan({
          cls: 'todo-task-keyword',
        });
        newKeywordSpan.setText(keywordState);
        newKeywordSpan.setAttr('role', 'button');
        newKeywordSpan.setAttr('tabindex', '0');
        newKeywordSpan.setAttr('aria-checked', keywordAriaChecked);
        this.attachKeywordHandlers(newKeywordSpan, task);
        todoText.appendText(' ');

        // Rebuild priority badge
        if (task.priority) {
          buildPriorityBadge(todoText, task.priority);
          todoText.appendText(' ');
        }

        // Re-add task text with links
        if (task.text) {
          this.renderTaskTextWithLinks(task, todoText);
        }

        todoText.classList.toggle('completed', task.completed);
      }
    } else {
      // Even if text didn't change, we still need to toggle the completed class
      const todoText = element.querySelector(
        '.todoseq-task-text',
      ) as HTMLElement;
      if (todoText) {
        todoText.classList.toggle('completed', task.completed);
      }

      const keywordSpan = element.querySelector('.todo-task-keyword');
      if (keywordSpan) {
        keywordSpan.setAttribute('aria-checked', String(task.completed));
      }
    }

    // 4. Handle subtask indicator updates
    // Find the content wrapper (now uses todo-main-content)
    const contentWrapper = element.querySelector('.todo-main-content');
    const existingIndicator = element.querySelector(
      '.todoseq-subtask-indicator',
    );
    if (hasSubtasks(task)) {
      if (existingIndicator) {
        existingIndicator.textContent = getSubtaskDisplayText(task);
      } else if (contentWrapper) {
        this.buildSubtaskIndicator(task, contentWrapper as HTMLElement);
      } else {
        // Fallback: create main content wrapper and add indicator
        const newWrapper = element.createDiv({
          cls: 'todo-main-content',
        });
        const todoText = element.querySelector('.todoseq-task-text');
        if (todoText && todoText instanceof HTMLElement) {
          // Insert newWrapper before the text wrapper
          const textWrapper = element.querySelector(
            '.todoseq-task-text-wrapper',
          );
          if (textWrapper) {
            element.insertBefore(newWrapper, textWrapper);
          } else {
            element.insertBefore(newWrapper, todoText);
          }
          // Move checkbox and text to the new wrapper
          const checkbox = element.querySelector('.todoseq-task-checkbox');
          if (checkbox) {
            newWrapper.appendChild(checkbox);
            newWrapper.appendChild(todoText);
          }
        }
        this.buildSubtaskIndicator(task, newWrapper);
      }
    } else if (existingIndicator) {
      existingIndicator.remove();
    }

    // 4b. Update description display
    const fileInfoElement = element.querySelector('.todoseq-task-file-info');
    const hasDescription = !!task.description;

    // Always clean up both modes first
    const existingInlineIcon = element.querySelector(
      '.todoseq-task-text-wrapper > .todoseq-task-description-icon',
    );
    const existingDescDisplay = element.querySelector(
      '.todoseq-task-description',
    );

    if (descMode === 'hide') {
      // Hide mode: icon only, remove show-mode description div
      existingDescDisplay?.remove();
      if (hasDescription) {
        const strippedDesc = stripDescriptionMarkdown(task.description ?? '');
        if (existingInlineIcon) {
          setTooltip(existingInlineIcon as HTMLElement, strippedDesc);
        } else {
          const textWrapper = element.querySelector(
            '.todoseq-task-text-wrapper',
          );
          if (textWrapper) {
            const iconEl = textWrapper.createSpan({
              cls: 'todoseq-task-description-icon',
            });
            setIcon(iconEl, 'text');
            setTooltip(iconEl, strippedDesc);
          }
        }
      } else {
        existingInlineIcon?.remove();
      }
    } else {
      // Show mode: icon + description text, remove any inline icon
      existingInlineIcon?.remove();
      if (hasDescription) {
        if (existingDescDisplay) {
          existingDescDisplay.remove();
        }
        const newDescEl = this.buildDescriptionDisplay(task, element);
        if (fileInfoElement) element.insertBefore(newDescEl, fileInfoElement);
      } else {
        existingDescDisplay?.remove();
      }
    }

    // 5. Update date display
    const hasDates =
      (!task.completed && (task.scheduledDate || task.deadlineDate)) ||
      (task.completed && task.closedDate);
    const existingDateDisplay = element.querySelector(
      '.todoseq-task-date-container',
    );
    if (existingDateDisplay) {
      if (hasDates) {
        existingDateDisplay.remove();
        if (fileInfoElement) {
          const newDateContainer = this.buildDateDisplay(task, element);
          element.insertBefore(newDateContainer, fileInfoElement);
        } else {
          this.buildDateDisplay(task, element);
        }
      } else {
        existingDateDisplay.remove();
      }
    } else if (hasDates) {
      if (fileInfoElement) {
        const newDateContainer = this.buildDateDisplay(task, element);
        element.insertBefore(newDateContainer, fileInfoElement);
      } else {
        this.buildDateDisplay(task, element);
      }
    }

    // 6. Update LI classes for task state
    this.applyStateClasses(element, task);
    this.applyDependencyMarker(element, task);
  }

  /**
   * One status glyph per row, placed after the checkbox and before the keyword
   * on every surface. The row class stays even though it no longer dims, so
   * themes and tests keep a stable semantic hook.
   */
  private applyDependencyMarker(element: HTMLElement, task: Task): void {
    const manager = this.getDependencyManager();
    const key = `${task.path}:${task.line}${
      task.isTableTask && task.tableCell ? `:${task.tableCell.cellIndex}` : ''
    }`;
    const marker = task.completed
      ? null
      : resolveDependencyMarker(manager, key);
    element.classList.toggle('todoseq-task-blocked', marker !== null);

    const existing = element.querySelector<HTMLElement>(
      '.todoseq-task-blocked-icon, .todoseq-dependency-issue-icon',
    );
    if (!marker) {
      existing?.remove();
      return;
    }

    const markerClass = dependencyMarkerClass(marker);
    // A diagnostic outranks the lock, so a kind change replaces the node
    // rather than leaving two glyphs or stale button handlers behind.
    let icon = existing?.classList.contains(markerClass) ? existing : null;
    if (existing && !icon) existing.remove();
    if (!icon) icon = createSpan({ cls: markerClass });

    const wrapper = element.querySelector<HTMLElement>(
      '.todoseq-task-text-wrapper',
    );
    const anchor =
      wrapper?.querySelector<HTMLElement>('.todoseq-task-text') ?? null;
    if (wrapper) {
      if (icon.parentElement !== wrapper) wrapper.insertBefore(icon, anchor);
    } else if (icon.parentElement !== element) {
      (element.querySelector('.todo-main-content') ?? element).appendChild(
        icon,
      );
    }

    configureDependencyMarkerIcon(icon, marker);
  }

  /**
   * Stamp a task's state onto its `li`. Shared by the build and update paths:
   * they must produce the same classes for the same task, or a row changes
   * appearance the first time it is refreshed in place. Nothing in styles.css
   * reads `cancelled` / `in-progress` / `active` yet, but the invariant is the
   * point — a fourth class should not need a second edit to reach first paint.
   */
  private applyStateClasses(element: HTMLElement, task: Task): void {
    element.classList.toggle('completed', task.completed);
    element.classList.toggle(
      'cancelled',
      this.keywordManager.isCompleted(task.state),
    );
    element.classList.toggle(
      'in-progress',
      this.keywordManager.isActive(task.state),
    );
    element.classList.toggle(
      'active',
      this.keywordManager.isActive(task.state),
    );
  }

  /**
   * Format a date for display with relative time indicators
   */
  formatDateForDisplay(date: Date | null, includeTime = false): string {
    if (!date) return '';
    return DateUtils.formatDateForDisplay(date, includeTime);
  }

  /**
   * Build tooltip string for a date value element.
   * Contains only the label and the formatted date. Warning period details
   * live on the warning arrow `(`<-` / `->`)` hover and repeat details live
   * on the repeat icon hover so this tooltip stays minimal.
   * @param label The date label (e.g. "Scheduled" or "Deadline")
   * @param date The actual date
   */
  private buildDateTooltip(label: string, date: Date): string {
    return `${label}: ${DateUtils.formatDateTooltip(date, true)}`;
  }

  /**
   * Get CSS classes for date display based on deadline status
   */
  getDateStatusClasses(date: Date | null, _isDeadline = false): string[] {
    if (!date) return [];

    // Calendar-day distance, matching the relative date labels: elapsed-hour
    // arithmetic mislabels the day after a DST transition.
    const diffDays = DateUtils.calendarDayDifference(date);

    const classes = ['todoseq-task-date'];

    if (diffDays < 0) {
      classes.push('todoseq-task-date-overdue');
    } else if (diffDays === 0) {
      classes.push('todoseq-task-date-today');
    } else if (diffDays <= 7) {
      classes.push('todoseq-task-date-soon');
    }

    return classes;
  }

  /**
   * Build date display element for a task
   */
  buildDateDisplay(task: Task, parent: HTMLElement): HTMLElement {
    const dateContainer = parent.createDiv({
      cls: 'todoseq-task-date-container',
    });

    // Display scheduled date (only for non-completed tasks)
    if (task.scheduledDate && !task.completed) {
      const scheduledDiv = dateContainer.createDiv({
        cls: this.getDateStatusClasses(task.scheduledDate, false),
      });

      const dateRow = scheduledDiv.createDiv({
        cls: 'todoseq-task-date-row',
      });

      const dateLabel = dateRow.createSpan({
        cls: 'todoseq-task-date-label',
      });
      dateLabel.setText('Scheduled: ');

      const dateValue = dateRow.createSpan({
        cls: 'todoseq-task-date-value',
      });
      dateValue.setText(this.formatDateForDisplay(task.scheduledDate, true));

      // Add tooltip with full date info
      const renderSettings = this.keywordManager.getSettings();
      const scheduledArrow = getSharedWarningArrow(
        task,
        'scheduled',
        renderSettings,
      );
      const scheduledTooltip = this.buildDateTooltip(
        'Scheduled',
        task.scheduledDate,
      );
      setTooltip(dateValue, scheduledTooltip);

      // Add warning period arrow indicator if active
      if (scheduledArrow) {
        const arrow = dateRow.createSpan({
          cls: 'todoseq-task-date-warning-arrow',
          text: scheduledArrow,
        });
        const warningTooltip = buildSharedWarningPeriodTooltip(
          task,
          'scheduled',
          renderSettings,
          true,
        );
        if (warningTooltip) setTooltip(arrow, warningTooltip);
      }

      const repeatCell = dateRow.createSpan({
        cls: 'todoseq-task-date-repeat-cell',
      });

      if (task.scheduledDateRepeat) {
        const repeatIcon = repeatCell.createSpan({
          cls: 'todoseq-task-date-repeat-icon',
        });
        setIcon(repeatIcon, 'repeat-2');
        const svg = repeatIcon.querySelector('svg');
        if (svg) {
          svg.removeAttribute('width');
          svg.removeAttribute('height');
        }
        setTooltip(
          repeatIcon,
          `Repeats: ${formatRepeatDescription(task.scheduledDateRepeat)}`,
        );
      }
    }

    // Display deadline date (only for non-completed tasks)
    if (task.deadlineDate && !task.completed) {
      const deadlineDiv = dateContainer.createDiv({
        cls: this.getDateStatusClasses(task.deadlineDate, true),
      });

      const dateRow = deadlineDiv.createDiv({
        cls: 'todoseq-task-date-row',
      });

      const dateLabel = dateRow.createSpan({
        cls: 'todoseq-task-date-label',
      });
      dateLabel.setText('Deadline: ');

      const dateValue = dateRow.createSpan({
        cls: 'todoseq-task-date-value',
      });
      dateValue.setText(this.formatDateForDisplay(task.deadlineDate, true));

      // Add tooltip with full date info
      const deadlineRenderSettings = this.keywordManager.getSettings();
      const deadlineArrow = getSharedWarningArrow(
        task,
        'deadline',
        deadlineRenderSettings,
      );
      const deadlineTooltip = this.buildDateTooltip(
        'Deadline',
        task.deadlineDate,
      );
      setTooltip(dateValue, deadlineTooltip);

      // Add warning period arrow indicator if active
      if (deadlineArrow) {
        const arrow = dateRow.createSpan({
          cls: 'todoseq-task-date-warning-arrow',
          text: deadlineArrow,
        });
        const warningTooltip = buildSharedWarningPeriodTooltip(
          task,
          'deadline',
          deadlineRenderSettings,
          true,
        );
        if (warningTooltip) setTooltip(arrow, warningTooltip);
      }

      const repeatCell = dateRow.createSpan({
        cls: 'todoseq-task-date-repeat-cell',
      });

      if (task.deadlineDateRepeat) {
        const repeatIcon = repeatCell.createSpan({
          cls: 'todoseq-task-date-repeat-icon',
        });
        setIcon(repeatIcon, 'repeat-2');
        const svg = repeatIcon.querySelector('svg');
        if (svg) {
          svg.removeAttribute('width');
          svg.removeAttribute('height');
        }
        setTooltip(
          repeatIcon,
          `Repeats: ${formatRepeatDescription(task.deadlineDateRepeat)}`,
        );
      }
    }

    // Display closed date (only for completed tasks with closed date)
    if (task.closedDate && task.completed) {
      const closedDiv = dateContainer.createDiv({
        cls: ['todoseq-task-date', 'todoseq-task-date-closed'],
      });

      const dateRow = closedDiv.createDiv({
        cls: 'todoseq-task-date-row',
      });

      const dateLabel = dateRow.createSpan({
        cls: 'todoseq-task-date-label',
      });
      dateLabel.setText('Closed: ');

      const dateValue = dateRow.createSpan({
        cls: 'todoseq-task-date-value',
      });
      dateValue.setText(this.formatDateForDisplay(task.closedDate, true));

      // Add empty repeat cell to match scheduled/deadline layout
      dateRow.createSpan({
        cls: 'todoseq-task-date-repeat-cell',
      });
    }

    return dateContainer;
  }

  /**
   * Build description display element for a task
   */
  buildDescriptionDisplay(task: Task, parent: HTMLElement): HTMLElement {
    const [descEl, iconEl] = buildDescriptionDisplay(
      parent,
      task.description ?? '',
    );
    setIcon(iconEl, 'text');
    return descEl;
  }

  /**
   * Build subtask indicator element showing completed/total count
   */
  buildSubtaskIndicator(task: Task, parent: HTMLElement): void {
    buildSharedSubtaskIndicator(parent, task);
  }

  /**
   * Render task text with links, converting wiki links, markdown links, URLs, and tags
   * into clickable span elements.
   * @param task The task to render text for
   * @param parent The parent element to append rendered content to
   */
  renderTaskTextWithLinks(task: Task, parent: HTMLElement): void {
    renderSharedTaskTextWithLinks(parent, getTaskTextDisplay(task), {
      link: 'todoseq-task-link',
      tag: 'todoseq-task-tag',
    });
  }
}
