import { Task } from '../../types/task';
import { getEffectiveWarningDays } from '../../utils/date-utils';
import {
  getSubtaskDisplayText,
  hasSubtasks,
  getTaskTextDisplay,
  truncateMiddle,
  buildDescriptionDisplay,
  stripDescriptionMarkdown,
} from '../../utils/task-utils';
import type TodoTracker from '../../main';
import { TodoseqParameters } from './code-block-parser';
import {
  MarkdownView,
  WorkspaceLeaf,
  TFile,
  Platform,
  setIcon,
  Notice,
  setTooltip,
} from 'obsidian';
import {
  TAG_PATTERN,
  WIKI_LINK_REGEX,
  MD_LINK_REGEX,
  URL_REGEX,
} from '../../utils/patterns';
import { DateUtils } from '../../utils/date-utils';
import { formatRepeatDescription } from '../../utils/date-repeater';
import { getPriorityLevelName } from '../../utils/task-format';
import type { TaskUpdateOutcome } from '../../services/task-update-coordinator';
import { StateMenuBuilder } from '../components/state-menu-builder';
import { TaskContextMenu } from '../components/task-context-menu';
import { BaseDialog } from '../components/base-dialog';
import { getStateTransitionManager } from '../../services/task-update-coordinator';
import { resolveDependencyMarker } from '../components/dependency-marker';
import {
  getEffectiveUrgency,
  type UrgencyScoreContext,
} from '../../utils/task-urgency';

export class EmbeddedTaskItemRenderer {
  private urgencyContext?: UrgencyScoreContext;

  constructor(
    private plugin: TodoTracker,
    private menuBuilder: StateMenuBuilder,
    private taskContextMenu: TaskContextMenu,
  ) {}

  setUrgencyScoreContext(context?: UrgencyScoreContext): void {
    this.urgencyContext = context;
  }

  createTaskListItem(
    task: Task,
    index: number,
    params: TodoseqParameters,
  ): HTMLLIElement {
    const li = createEl('li', {
      cls: 'todoseq-embedded-task-item',
      attr: {
        'data-path': task.path,
        'data-line': String(task.line),
        'data-index': String(index),
      },
    });

    const dateCategory = this.getDateCategory(task);
    if (dateCategory !== 'none' && !task.completed) {
      li.addClass(`todoseq-embedded-task-item-date-${dateCategory}`);
    }

    const checkbox = li.createEl('input', {
      cls: 'todoseq-embedded-task-checkbox task-list-item-checkbox',
      attr: { type: 'checkbox' },
    });

    const settings = this.plugin.keywordManager.getSettings();

    let dataTaskChar: string;
    if (settings.useExtendedCheckboxStyles) {
      dataTaskChar = this.plugin.keywordManager.getCheckboxState(
        task.state,
        settings,
      );
      checkbox.checked = dataTaskChar !== ' ';
    } else {
      if (this.plugin.keywordManager.isActive(task.state)) {
        dataTaskChar = '/';
      } else if (this.plugin.keywordManager.isCompleted(task.state)) {
        dataTaskChar = 'x';
      } else {
        dataTaskChar = ' ';
      }
      checkbox.checked = task.completed;
    }

    checkbox.setAttribute('data-task', dataTaskChar);
    li.setAttribute('data-task', dataTaskChar);
    if (dataTaskChar === 'x' || dataTaskChar === '-') {
      li.classList.add('todoseq-embedded-task-completed');
    }
    checkbox.setAttribute(
      'aria-label',
      `Toggle task: ${task.text || task.state}`,
    );

    const dependencyManager = this.plugin.taskDependencyManager ?? null;
    const key = `${task.path}:${task.line}${
      task.isTableTask && task.tableCell ? `:${task.tableCell.cellIndex}` : ''
    }`;
    const marker = task.completed
      ? null
      : resolveDependencyMarker(dependencyManager, key);
    if (marker) {
      // Immediately after the checkbox, before the text container: the same
      // order the row already used for its lock, now extended to diagnostics.
      li.classList.add('todoseq-task-blocked');
      const icon = li.createSpan({
        cls:
          marker.kind === 'blocked'
            ? 'todoseq-task-blocked-icon'
            : 'todoseq-dependency-issue-icon',
      });
      if (marker.kind === 'issue') {
        setIcon(icon, 'alert-triangle');
        setTooltip(icon, marker.label);
        icon.setAttribute('aria-label', marker.label);
        icon.setAttribute('role', 'img');
      } else {
        setIcon(icon, 'lock');
        setTooltip(icon, marker.label);
        icon.setAttribute('aria-label', marker.label);
        icon.setAttribute('role', 'button');
        icon.setAttribute('tabindex', '0');
        const showDetails = (event: Event): void => {
          event.preventDefault();
          event.stopPropagation();
          new Notice(marker.details || marker.label, 8000);
        };
        icon.onclick = showDetails;
        icon.onkeydown = (event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') showDetails(event);
        };
      }
    }

    const wrapMode: 'dynamic' | boolean = params.wrapContent ?? 'dynamic';
    const isTrueWrapMode = wrapMode === true;
    const isDynamicMode = wrapMode === 'dynamic';

    const hasSubtask = hasSubtasks(task);
    const hasRepeat =
      !task.completed && (task.scheduledDateRepeat || task.deadlineDateRepeat);
    const hasStandaloneWarning = this.hasStandaloneWarning(task, params);
    const needsFloatingIndicators =
      (isTrueWrapMode || isDynamicMode) &&
      (hasSubtask || hasRepeat || hasStandaloneWarning);

    // Element that should host the row-level date tooltip. Hovering this
    // element reveals scheduled/deadline dates even when the date badges are
    // hidden by `show-scheduled-date` / `show-deadline-date` settings.
    let tooltipHost: HTMLElement = li;

    if (isTrueWrapMode) {
      li.classList.add('todoseq-embedded-task-item-wrap');

      const contentWrapper = li.createDiv({
        cls: 'todoseq-embedded-task-content-wrapper',
      });
      tooltipHost = contentWrapper;
      const textRow = contentWrapper.createDiv({
        cls: 'todoseq-embedded-task-text-row',
      });
      const textContainer = textRow.createDiv({
        cls: 'todoseq-embedded-task-text-container todoseq-embedded-task-text-wrap',
      });

      this.buildItemContents(textContainer, task, li, params);

      if (needsFloatingIndicators) {
        const floatingIndicators = textRow.createDiv({
          cls: 'todoseq-embedded-task-floating-indicators',
        });
        if (hasSubtask) {
          floatingIndicators.createSpan({
            cls: 'todoseq-subtask-indicator',
            text: getSubtaskDisplayText(task),
            attr: {
              title: `${task.subtaskCompletedCount} of ${task.subtaskCount} subtasks complete`,
            },
          });
        }
        this.buildWarningIndicators(task, params, floatingIndicators);
        if (hasRepeat) {
          this.buildRepeatIcon(task, floatingIndicators);
        }

        textRow.appendChild(floatingIndicators);
      }

      this.buildWrapDateInfoRows(task, params, contentWrapper);

      const urgencyValue = getEffectiveUrgency(task, this.urgencyContext);
      const showUrgency =
        params.showUrgency === true &&
        urgencyValue !== null &&
        urgencyValue !== undefined;
      const showFile = params.showFile !== false;

      if (showFile || showUrgency) {
        const fileInfoRow = contentWrapper.createDiv({
          cls: 'todoseq-embedded-task-file-info-row',
        });
        if (showFile) {
          const fileName = task.path.split('/').pop() || task.path;
          const displayName = fileName.replace(/\.md$/, '');
          const fileEl = fileInfoRow.createSpan({
            cls: 'todoseq-embedded-task-file-info-wrap',
            text: `${displayName}:${task.line + 1}`,
          });
          setTooltip(fileEl, task.path);
        }
        if (
          showUrgency &&
          urgencyValue !== null &&
          urgencyValue !== undefined
        ) {
          const urgEl = fileInfoRow.createSpan({
            cls: 'todoseq-embedded-task-urgency-wrap',
            text: `${urgencyValue.toFixed(2)}`,
          });
          setTooltip(urgEl, `Urgency: ${urgencyValue.toFixed(2)}`);
        }
      }
    } else if (isDynamicMode) {
      li.classList.add('todoseq-embedded-task-item-wrap-dynamic');

      const contentWrapper = li.createDiv({
        cls: 'todoseq-embedded-task-content-wrapper',
      });
      tooltipHost = contentWrapper;
      const textRow = contentWrapper.createDiv({
        cls: 'todoseq-embedded-task-text-row',
      });
      const textContainer = textRow.createDiv({
        cls: 'todoseq-embedded-task-text-container todoseq-embedded-task-text-wrap-dynamic',
      });

      this.buildItemContents(textContainer, task, li, params);

      if (needsFloatingIndicators) {
        const floatingIndicators = textRow.createDiv({
          cls: 'todoseq-embedded-task-floating-indicators',
        });
        if (hasSubtask) {
          const subtaskEl = floatingIndicators.createSpan({
            cls: 'todoseq-subtask-indicator',
            text: getSubtaskDisplayText(task),
          });
          setTooltip(
            subtaskEl,
            `${task.subtaskCompletedCount} of ${task.subtaskCount} subtasks complete`,
          );
        }
        this.buildWarningIndicators(task, params, floatingIndicators);
        if (hasRepeat) {
          this.buildRepeatIcon(task, floatingIndicators);
        }
      }

      this.buildInlineDateBadge(task, params, textContainer);
      this.buildWrapDateInfoRows(
        task,
        params,
        contentWrapper,
        'todoseq-embedded-task-date-info-dynamic-wrap',
      );

      const urgencyValue = getEffectiveUrgency(task, this.urgencyContext);
      const showUrgency =
        params.showUrgency === true &&
        urgencyValue !== null &&
        urgencyValue !== undefined;
      const showFile = params.showFile !== false;

      if (showFile || showUrgency) {
        const fileInfoRow = contentWrapper.createDiv({
          cls: 'todoseq-embedded-task-file-info-row',
        });
        if (showFile) {
          const fileName = task.path.split('/').pop() || task.path;
          const displayName = fileName.replace(/\.md$/, '');
          const fileEl = fileInfoRow.createSpan({
            cls: 'todoseq-embedded-task-file-info-wrap',
            text: `${displayName}:${task.line + 1}`,
          });
          setTooltip(fileEl, task.path);
        }
        if (
          showUrgency &&
          urgencyValue !== null &&
          urgencyValue !== undefined
        ) {
          const urgEl = fileInfoRow.createSpan({
            cls: 'todoseq-embedded-task-urgency-dynamic',
            text: `${urgencyValue.toFixed(2)}`,
          });
          setTooltip(urgEl, `Urgency: ${urgencyValue.toFixed(2)}`);
        }

        if (showFile) {
          const fileName = task.path.split('/').pop() || task.path;
          const displayName = fileName.replace(/\.md$/, '');
          const displayText = `${displayName}:${task.line + 1}`;
          const fileEl2 = contentWrapper.createDiv({
            cls: 'todoseq-embedded-task-file-info',
            text: truncateMiddle(displayText, 32),
          });
          setTooltip(fileEl2, task.path);
        }
        if (
          showUrgency &&
          urgencyValue !== null &&
          urgencyValue !== undefined
        ) {
          const urgEl2 = contentWrapper.createSpan({
            cls: 'todoseq-embedded-task-urgency',
            text: `${urgencyValue.toFixed(2)}`,
          });
          setTooltip(urgEl2, `Urgency: ${urgencyValue.toFixed(2)}`);
        }
      }
    } else {
      const textContainer = li.createDiv({
        cls: 'todoseq-embedded-task-text-container',
      });
      tooltipHost = textContainer;

      this.buildItemContents(textContainer, task, li, params);

      if (params.showFile !== false) {
        const fileName = task.path.split('/').pop() || task.path;
        const displayName = fileName.replace(/\.md$/, '');
        const displayText = `${displayName}:${task.line + 1}`;
        const fileEl = li.createDiv({
          cls: 'todoseq-embedded-task-file-info',
          text: truncateMiddle(displayText, 32),
        });
        setTooltip(fileEl, task.path);

        const urgencyValue = getEffectiveUrgency(task, this.urgencyContext);
        if (
          params.showUrgency === true &&
          urgencyValue !== null &&
          urgencyValue !== undefined
        ) {
          const urgEl = li.createSpan({
            cls: 'todoseq-embedded-task-urgency',
            text: `${urgencyValue.toFixed(2)}`,
          });
          setTooltip(urgEl, `Urgency: ${urgencyValue.toFixed(2)}`);
        }
      } else {
        const urgencyValue = getEffectiveUrgency(task, this.urgencyContext);
        if (
          params.showUrgency === true &&
          urgencyValue !== null &&
          urgencyValue !== undefined
        ) {
          const urgEl = li.createSpan({
            cls: 'todoseq-embedded-task-urgency',
            text: `${urgencyValue.toFixed(2)}`,
          });
          setTooltip(urgEl, `Urgency: ${urgencyValue.toFixed(2)}`);
        }
      }

      if (hasSubtask) {
        const subtaskEl = textContainer.createSpan({
          cls: 'todoseq-subtask-indicator',
          text: getSubtaskDisplayText(task),
        });
        setTooltip(
          subtaskEl,
          `${task.subtaskCompletedCount} of ${task.subtaskCount} subtasks complete`,
        );
      }

      this.buildInlineDateBadge(task, params, textContainer);

      if (!task.completed) {
        this.buildRepeatIcon(task, textContainer);
      }

      this.buildWarningIndicators(task, params, textContainer);
    }

    this.addTaskEventListeners(li, checkbox, task);

    // Always show scheduled/deadline dates via hover tooltip on a row-level
    // container, regardless of `show-scheduled-date` / `show-deadline-date`
    // settings. The container used (contentWrapper / textContainer / li)
    // mirrors the previous behaviour and avoids creating a duplicate
    // floating-tooltip UI on top of the <li> root that would overlap with
    // sibling element tooltips (file info, urgency, subtask, warning arrow,
    // priority badge, repeat icon).
    this.setRowDateTooltip(tooltipHost, task);

    return li;
  }

  private buildItemContents(
    textContainer: HTMLElement,
    task: Task,
    li: HTMLLIElement,
    params?: TodoseqParameters,
  ): void {
    const stateSpan = textContainer.createSpan({
      cls: 'todoseq-embedded-task-state',
      attr: {
        role: 'button',
        tabindex: '0',
        'aria-checked': String(task.completed),
      },
    });
    stateSpan.textContent = task.state;

    const liWithFlag = li as HTMLLIElement & {
      _stateSpanTouchActive?: boolean;
    };

    let stateTouchTimer: number | null = null;
    let stateInitialTouchX = 0;
    let stateInitialTouchY = 0;
    let lastStateMenuOpenTs = 0;
    const STATE_MENU_DEBOUNCE_MS = 350;

    const openStateMenuOnceAtPosition = (x: number, y: number) => {
      const now = Date.now();
      if (now - lastStateMenuOpenTs < STATE_MENU_DEBOUNCE_MS) return;
      lastStateMenuOpenTs = now;
      this.clearAllPressed();
      li.classList.add('todoseq-pressed');
      this.openStateMenuAtPosition(task, { x, y }, () =>
        li.classList.remove('todoseq-pressed'),
      );
    };

    const openStateMenuOnceAtMouseEvent = (evt: MouseEvent) => {
      const now = Date.now();
      if (now - lastStateMenuOpenTs < STATE_MENU_DEBOUNCE_MS) {
        evt.preventDefault();
        evt.stopPropagation();
        return;
      }
      lastStateMenuOpenTs = now;
      this.clearAllPressed();
      li.classList.add('todoseq-pressed');
      this.openStateMenuAtMouseEvent(task, evt, () =>
        li.classList.remove('todoseq-pressed'),
      );
    };

    let highlightTimer: number | null = null;

    stateSpan.addEventListener(
      'touchstart',
      (evt: TouchEvent) => {
        if (evt.touches.length !== 1) return;
        evt.stopPropagation();
        liWithFlag._stateSpanTouchActive = true;
        const touch = evt.touches[0];
        stateInitialTouchX = touch.clientX;
        stateInitialTouchY = touch.clientY;
        highlightTimer = window.setTimeout(() => {
          li.classList.add('todoseq-pressed');
          highlightTimer = null;
        }, 150);
        stateTouchTimer = window.setTimeout(() => {
          const x = touch.clientX;
          const y = touch.clientY;
          openStateMenuOnceAtPosition(x, y);
        }, 350);
      },
      { passive: true },
    );

    const clearStateTouch = () => {
      if (stateTouchTimer) {
        window.clearTimeout(stateTouchTimer);
        stateTouchTimer = null;
      }
      if (highlightTimer) {
        window.clearTimeout(highlightTimer);
        highlightTimer = null;
      }
      li.classList.remove('todoseq-pressed');
      window.setTimeout(() => {
        liWithFlag._stateSpanTouchActive = false;
      }, 500);
    };

    stateSpan.addEventListener('touchend', clearStateTouch, { passive: true });
    stateSpan.addEventListener('touchcancel', clearStateTouch, {
      passive: true,
    });

    stateSpan.addEventListener(
      'touchmove',
      (evt: TouchEvent) => {
        if (!stateTouchTimer) return;
        const touch = evt.touches[0];
        const deltaX = Math.abs(touch.clientX - stateInitialTouchX);
        const deltaY = Math.abs(touch.clientY - stateInitialTouchY);
        if (deltaX > 10 || deltaY > 10) {
          clearStateTouch();
        }
      },
      { passive: true },
    );

    stateSpan.addEventListener('contextmenu', (evt: MouseEvent) => {
      evt.preventDefault();
      evt.stopPropagation();
      if (liWithFlag._stateSpanTouchActive) return;
      openStateMenuOnceAtMouseEvent(evt);
    });

    if (task.priority) {
      const pri = task.priority;
      const letter = pri === 'high' ? 'A' : pri === 'med' ? 'B' : 'C';
      const badge = textContainer.createSpan({
        cls: `todoseq-priority-badge priority-${pri}`,
        text: letter,
        attr: { 'aria-label': `Priority ${pri}` },
      });
      setTooltip(badge, `Priority ${getPriorityLevelName(letter)}`);
    }

    if (task.text) {
      const textSpan = textContainer.createSpan({
        cls: 'todoseq-embedded-task-text',
      });
      if (textContainer.children.length > 1) {
        textSpan.appendText(' ');
      }
      this.renderTaskTextWithLinks(task, textSpan);
    }

    // Add description if enabled via code block parameter or global setting
    const descMode =
      params?.showDescription ??
      this.plugin.keywordManager.getSettings().taskDescriptionDisplay ??
      'hide';
    if (task.description) {
      const isWrapMode =
        textContainer.classList.contains('todoseq-embedded-task-text-wrap') ||
        textContainer.classList.contains(
          'todoseq-embedded-task-text-wrap-dynamic',
        );

      if (descMode === 'hide') {
        // Hide mode: icon only, inline on the task line
        const iconEl = textContainer.createSpan({
          cls: 'todoseq-task-description-icon',
        });
        setIcon(iconEl, 'text');
        setTooltip(iconEl, stripDescriptionMarkdown(task.description));
      } else {
        // Show mode: use shared helper (wrap mode uses div, no-wrap uses span)
        const tag = isWrapMode ? 'div' : 'span';
        const [, iconEl] = buildDescriptionDisplay(
          textContainer,
          task.description,
          tag,
        );
        setIcon(iconEl, 'text');
      }
    }
  }

  private addTaskEventListeners(
    li: HTMLLIElement,
    checkbox: HTMLInputElement,
    task: Task,
  ): void {
    checkbox.addEventListener('change', (e) => {
      void (async () => {
        e.stopPropagation();

        try {
          const freshTask = this.plugin.taskStateManager.findTaskByPathAndLine(
            task.path,
            task.line,
            task.tableCell?.cellIndex,
          );
          const currentTask = freshTask || task;
          const currentState = currentTask.state;

          const stateManager = getStateTransitionManager(
            this.plugin.taskUpdateCoordinator,
            this.plugin.keywordManager,
            this.plugin.settings?.stateTransitions,
          );

          let newState: string | null = null;
          if (checkbox.checked) {
            newState =
              stateManager.getNextCompletedOrArchivedState(currentState);
          } else {
            newState = stateManager.getNextState(currentState);
            if (newState === currentState) {
              checkbox.checked = true;
              return;
            }
          }

          if (newState === currentState) {
            return;
          }

          const outcome = await this.updateTaskState(currentTask, newState);
          if (outcome?.status === 'refused') {
            const revertedChar = this.plugin.keywordManager.getCheckboxState(
              currentTask.state,
              this.plugin.keywordManager.getSettings(),
            );
            checkbox.checked = currentTask.completed;
            checkbox.setAttribute('data-task', revertedChar);
            li.setAttribute('data-task', revertedChar);
            li.classList.toggle(
              'todoseq-embedded-task-completed',
              revertedChar === 'x' || revertedChar === '-',
            );
            return;
          }

          const newCheckboxChar = this.plugin.keywordManager.getCheckboxState(
            newState,
            this.plugin.keywordManager.getSettings(),
          );
          checkbox.setAttribute('data-task', newCheckboxChar);
          li.setAttribute('data-task', newCheckboxChar);
          li.classList.toggle(
            'todoseq-embedded-task-completed',
            newCheckboxChar === 'x' || newCheckboxChar === '-',
          );
        } catch (error) {
          console.error('Error updating task state:', error);
          checkbox.checked = !checkbox.checked;
          const revertedChar = this.plugin.keywordManager.getCheckboxState(
            task.state,
            this.plugin.keywordManager.getSettings(),
          );
          checkbox.setAttribute('data-task', revertedChar);
          li.setAttribute('data-task', revertedChar);
          li.classList.toggle(
            'todoseq-embedded-task-completed',
            revertedChar === 'x' || revertedChar === '-',
          );
        }
      })();
    });

    li.addEventListener('click', (e) => {
      if (e.target !== checkbox) {
        this.navigateToTask(task, e);
      }
    });

    let touchTimer: number | null = null;
    let suppressNextContextMenu = false;
    let initialTouchX = 0;
    let initialTouchY = 0;
    let liHighlightTimer: number | null = null;
    const LONG_PRESS_MS = 350;
    const TOUCH_MOVE_THRESHOLD = 10;

    li.addEventListener('contextmenu', (evt: MouseEvent) => {
      if (
        (li as HTMLLIElement & { _stateSpanTouchActive?: boolean })
          ._stateSpanTouchActive
      ) {
        evt.preventDefault();
        evt.stopPropagation();
        return;
      }

      const target = evt.target;
      if (
        target === checkbox ||
        (target instanceof HTMLElement &&
          (target.hasClass('todoseq-embedded-task-state') ||
            target.closest('.todoseq-embedded-task-state') !== null))
      ) {
        return;
      }

      if (suppressNextContextMenu) {
        evt.preventDefault();
        evt.stopPropagation();
        return;
      }

      evt.preventDefault();
      evt.stopPropagation();
      const prev = this.taskContextMenu.onHide;
      this.taskContextMenu.onHide = () => {
        prev?.();
        li.classList.remove('todoseq-pressed');
      };
      this.taskContextMenu
        .showAtMouseEvent(task, evt, li.ownerDocument)
        .then(() => {
          this.clearAllPressed();
          li.classList.add('todoseq-pressed');
        })
        .catch((error) => {
          console.error('Error showing context menu:', error);
        });
    });

    li.addEventListener(
      'touchstart',
      (evt: TouchEvent) => {
        if (evt.touches.length !== 1) return;

        const target = evt.target;
        if (
          target === checkbox ||
          (target instanceof HTMLElement &&
            (target.hasClass('todoseq-embedded-task-state') ||
              target.closest('.todoseq-embedded-task-state') !== null))
        ) {
          return;
        }

        liHighlightTimer = window.setTimeout(() => {
          li.classList.add('todoseq-pressed');
          liHighlightTimer = null;
        }, 150);
        const touch = evt.touches[0];
        initialTouchX = touch.clientX;
        initialTouchY = touch.clientY;
        suppressNextContextMenu = true;
        touchTimer = window.setTimeout(() => {
          const syntheticEvt = new MouseEvent('contextmenu', {
            clientX: touch.clientX,
            clientY: touch.clientY,
            bubbles: true,
          });
          this.taskContextMenu
            .showAtMouseEvent(task, syntheticEvt, li.ownerDocument)
            .catch((error) => {
              new Notice('Failed to show context menu');
              console.error('Error showing context menu:', error);
            });
        }, LONG_PRESS_MS);
      },
      { passive: true },
    );

    const clearTouch = () => {
      if (touchTimer) {
        window.clearTimeout(touchTimer);
        touchTimer = null;
      }
      if (liHighlightTimer) {
        window.clearTimeout(liHighlightTimer);
        liHighlightTimer = null;
      }
      li.classList.remove('todoseq-pressed');
      window.setTimeout(() => {
        suppressNextContextMenu = false;
      }, 250);
    };
    li.addEventListener('touchend', clearTouch, { passive: true });
    li.addEventListener('touchcancel', clearTouch, { passive: true });

    li.addEventListener(
      'touchmove',
      (evt: TouchEvent) => {
        if (!touchTimer) return;

        const touch = evt.touches[0];
        const deltaX = Math.abs(touch.clientX - initialTouchX);
        const deltaY = Math.abs(touch.clientY - initialTouchY);

        if (deltaX > TOUCH_MOVE_THRESHOLD || deltaY > TOUCH_MOVE_THRESHOLD) {
          clearTouch();
        }
      },
      { passive: true },
    );
  }

  private clearAllPressed(): void {
    activeDocument
      .querySelectorAll('.todoseq-embedded-task-item.todoseq-pressed')
      .forEach((el) => el.classList.remove('todoseq-pressed'));
  }

  private openStateMenuAtPosition(
    task: Task,
    pos: { x: number; y: number },
    onHide?: () => void,
  ): void {
    BaseDialog.closeAnyActiveDialog();
    this.clearAllPressed();
    const menu = this.menuBuilder.buildStateMenu(task.state, async (state) => {
      await this.updateTaskState(task, state);
    });
    if (onHide) menu.onHide(onHide);
    menu.showAtPosition({ x: pos.x, y: pos.y });
  }

  private openStateMenuAtMouseEvent(
    task: Task,
    evt: MouseEvent,
    onHide?: () => void,
  ): void {
    evt.preventDefault();
    evt.stopPropagation();

    BaseDialog.closeAnyActiveDialog();
    this.clearAllPressed();

    const menu = this.menuBuilder.buildStateMenu(task.state, async (state) => {
      await this.updateTaskState(task, state);
    });
    if (onHide) menu.onHide(onHide);

    const maybeShowAtMouseEvent = (
      menu as unknown as { showAtMouseEvent?: (e: MouseEvent) => void }
    ).showAtMouseEvent;
    if (typeof maybeShowAtMouseEvent === 'function') {
      maybeShowAtMouseEvent.call(menu, evt);
    } else {
      menu.showAtPosition({ x: evt.clientX, y: evt.clientY });
    }
  }

  private async updateTaskState(
    task: Task,
    newState: string,
  ): Promise<TaskUpdateOutcome | void> {
    try {
      if (this.plugin.taskUpdateCoordinator) {
        return await this.plugin.taskUpdateCoordinator.updateTaskByPath(
          task.path,
          task.line,
          newState,
          'embedded',
          task.tableCell?.cellIndex,
        );
      } else if (this.plugin.taskEditor) {
        await this.plugin.taskEditor.updateTaskState(task, newState, true);
      }
    } catch (error) {
      console.error('Error updating task state:', error);
    }
  }

  private renderTaskTextWithLinks(task: Task, parent: HTMLElement) {
    const textToProcess = getTaskTextDisplay(task);
    const patterns: { type: 'wiki' | 'md' | 'url' | 'tag'; regex: RegExp }[] = [
      { type: 'wiki', regex: new RegExp(WIKI_LINK_REGEX) },
      { type: 'md', regex: new RegExp(MD_LINK_REGEX) },
      { type: 'url', regex: new RegExp(URL_REGEX) },
      // A private copy: this scan advances lastIndex, and the exported pattern
      // is used by search filters, which must not depend on what was rendered.
      { type: 'tag', regex: new RegExp(TAG_PATTERN) },
    ];

    let i = 0;
    while (i < textToProcess.length) {
      let nextMatch: {
        type: 'wiki' | 'md' | 'url' | 'tag';
        match: RegExpExecArray;
      } | null = null;

      for (const p of patterns) {
        p.regex.lastIndex = i;
        const m = p.regex.exec(textToProcess);
        if (m) {
          if (!nextMatch || m.index < nextMatch.match.index) {
            nextMatch = { type: p.type, match: m };
          }
        }
      }

      if (!nextMatch) {
        parent.appendText(textToProcess.slice(i));
        break;
      }

      if (nextMatch.match.index > i) {
        parent.appendText(textToProcess.slice(i, nextMatch.match.index));
      }

      if (nextMatch.type === 'tag') {
        const span = parent.createSpan({
          cls: 'todoseq-embedded-task-tag',
        });
        const tagName = nextMatch.match[0];
        span.setText(tagName);
        setTooltip(span, tagName);
      } else {
        const span = parent.createSpan({
          cls: 'embedded-task-link-like',
        });

        if (nextMatch.type === 'wiki') {
          const target = nextMatch.match[1];
          const alias = nextMatch.match[2];
          span.setText(alias ?? target);
          setTooltip(span, target);
        } else if (nextMatch.type === 'md') {
          const label = nextMatch.match[1];
          const url = nextMatch.match[2];
          span.setText(label);
          setTooltip(span, url);
        } else {
          const url = nextMatch.match[0];
          span.setText(url);
          setTooltip(span, url);
        }
      }

      i = nextMatch.match.index + nextMatch.match[0].length;
    }
  }

  private getDateCategory(
    task: Task,
  ): 'overdue' | 'today' | 'soon' | 'later' | 'none' {
    const now = new Date();
    const today = this.getDateOnly(now);

    let targetDate: Date | null = null;

    if (task.scheduledDate && task.deadlineDate) {
      targetDate =
        task.scheduledDate < task.deadlineDate
          ? task.scheduledDate
          : task.deadlineDate;
    } else if (task.scheduledDate) {
      targetDate = task.scheduledDate;
    } else if (task.deadlineDate) {
      targetDate = task.deadlineDate;
    }

    if (!targetDate) {
      return 'none';
    }

    const target = this.getDateOnly(targetDate);

    if (target < today) {
      return 'overdue';
    }

    if (target.getTime() === today.getTime()) {
      return 'today';
    }

    const soonDate = this.getDateOnly(
      new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    );
    if (target <= soonDate) {
      return 'soon';
    }

    return 'later';
  }

  private getDateOnly(date: Date): Date {
    return DateUtils.getDateOnly(date);
  }

  private buildDateBadge(
    date: Date,
    iconName:
      | 'calendar'
      | 'calendar-clock'
      | 'calendar-range'
      | 'target'
      | 'check-circle',
    parent: HTMLElement,
    warningArrow?: string,
    warningTooltip?: string,
  ): void {
    const badge = parent.createSpan({
      cls: 'todoseq-embedded-task-date-badge',
    });
    setIcon(badge, iconName);
    const svg = badge.querySelector('svg');
    if (svg) {
      svg.removeAttribute('width');
      svg.removeAttribute('height');
    }
    badge.createSpan({
      text: DateUtils.formatDateForDisplay(date, true),
    });
    this.renderWarningArrow(badge, warningArrow, warningTooltip);
  }

  private buildDateInfoRow(
    label: string,
    date: Date,
    parent: HTMLElement,
    extraCls?: string,
    warningArrow?: string,
    warningTooltip?: string,
  ): void {
    const row = parent.createDiv({
      cls: 'todoseq-embedded-task-date-info' + (extraCls ? ` ${extraCls}` : ''),
    });
    row.createSpan({
      cls: 'todoseq-embedded-task-date-info-label',
      text: `${label}: `,
    });
    row.createSpan({
      cls: 'todoseq-embedded-task-date-info-value',
      text: DateUtils.formatDateForDisplay(date, true),
    });
    this.renderWarningArrow(row, warningArrow, warningTooltip);
  }

  private renderWarningArrow(
    parent: HTMLElement,
    warningArrow?: string,
    warningTooltip?: string,
  ): void {
    if (warningArrow) {
      const arrowEl = parent.createSpan({
        text: ` ${warningArrow}`,
      });
      if (warningTooltip) {
        setTooltip(arrowEl, warningTooltip);
      }
    }
  }

  private getWarningArrow(
    task: Task,
    type: 'scheduled' | 'deadline',
  ): string | undefined {
    const settings = this.plugin.keywordManager.getSettings();
    const warningDays = getEffectiveWarningDays(task, type, {
      defaultScheduledWarningPeriod:
        settings.defaultScheduledWarningPeriod ?? 0,
      defaultDeadlineWarningPeriod: settings.defaultDeadlineWarningPeriod ?? 0,
    });
    if (warningDays > 0) {
      return type === 'scheduled' ? '\u2192' : '\u2190';
    }
    return undefined;
  }

  /**
   * Determine whether a task has warning period arrow indicators that are
   * NOT rendered alongside their date (because the date is hidden by
   * `showScheduledDate`/`showDeadlineDate` settings) and should therefore be
   * surfaced as standalone indicators elsewhere on the row.
   */
  private hasStandaloneWarning(task: Task, params: TodoseqParameters): boolean {
    if (task.completed) return false;

    const showScheduled = params.showScheduledDate === true;
    const showDeadline = params.showDeadlineDate === true;

    const hasScheduledArrow =
      !!task.scheduledDate &&
      !showScheduled &&
      this.getWarningArrow(task, 'scheduled') !== undefined;
    const hasDeadlineArrow =
      !!task.deadlineDate &&
      !showDeadline &&
      this.getWarningArrow(task, 'deadline') !== undefined;

    return hasScheduledArrow || hasDeadlineArrow;
  }

  /**
   * Build standalone warning period arrow indicators for any dates whose
   * visibility is hidden by `showScheduledDate`/`showDeadlineDate` settings.
   * Each arrow includes a tooltip with the warning period details.
   */
  private buildWarningIndicators(
    task: Task,
    params: TodoseqParameters,
    parent: HTMLElement,
  ): void {
    if (task.completed) return;

    const showScheduled = params.showScheduledDate === true;
    const showDeadline = params.showDeadlineDate === true;

    if (!showScheduled && task.scheduledDate) {
      this.renderStandaloneWarningArrow(
        parent,
        this.getWarningArrow(task, 'scheduled'),
        this.buildWarningPeriodTooltip(task, 'scheduled'),
      );
    }

    if (!showDeadline && task.deadlineDate) {
      this.renderStandaloneWarningArrow(
        parent,
        this.getWarningArrow(task, 'deadline'),
        this.buildWarningPeriodTooltip(task, 'deadline'),
      );
    }
  }

  private renderStandaloneWarningArrow(
    parent: HTMLElement,
    arrow: string | undefined,
    tooltip: string | undefined,
  ): void {
    if (!arrow) return;
    const indicator = parent.createSpan({
      cls: 'todoseq-embedded-task-warning-arrow',
      text: arrow,
    });
    if (tooltip) {
      setTooltip(indicator, tooltip);
    }
  }

  /**
   * Build a combined tooltip string for scheduled and/or deadline dates.
   * Shows date info only (repeat and warning period are on their own icons).
   */
  private buildCombinedDateTooltip(task: Task): string | undefined {
    const hasScheduled = task.scheduledDate && !task.completed;
    const hasDeadline = task.deadlineDate && !task.completed;
    if (!hasScheduled && !hasDeadline) return undefined;

    const parts: string[] = [];

    if (hasScheduled) {
      parts.push(
        `Scheduled: ${DateUtils.formatDateTooltip(task.scheduledDate, true)}`,
      );
    }

    if (hasDeadline) {
      parts.push(
        `Deadline: ${DateUtils.formatDateTooltip(task.deadlineDate, true)}`,
      );
    }

    return parts.join('\n');
  }

  /**
   * Apply the combined date tooltip to a row-level container so the
   * scheduled/deadline dates are visible on hover regardless of the
   * `show-scheduled-date` / `show-deadline-date` settings. No-op when the
   * task has no usable dates (or is completed).
   *
   * The tooltip is attached to the main content container rather than the
   * `<li>` root so it doesn't add a duplicate floating UI that could overlap
   * with sibling tooltips (file info, urgency, subtask indicator, etc.).
   */
  private setRowDateTooltip(parent: HTMLElement, task: Task): void {
    const tooltip = this.buildCombinedDateTooltip(task);
    if (tooltip) {
      setTooltip(parent, tooltip);
    }
  }

  /**
   * Build a warning period tooltip string.
   */
  private buildWarningPeriodTooltip(
    task: Task,
    type: 'scheduled' | 'deadline',
  ): string | undefined {
    const settings = this.plugin.keywordManager.getSettings();
    const warningDays = getEffectiveWarningDays(task, type, {
      defaultScheduledWarningPeriod:
        settings.defaultScheduledWarningPeriod ?? 0,
      defaultDeadlineWarningPeriod: settings.defaultDeadlineWarningPeriod ?? 0,
    });
    if (warningDays <= 0) return undefined;

    const wp =
      type === 'scheduled'
        ? task.scheduledWarningPeriod
        : task.deadlineWarningPeriod;
    const date = type === 'scheduled' ? task.scheduledDate : task.deadlineDate;
    if (!date) return undefined;

    const tooltip = DateUtils.buildWarningPeriodTooltip(
      date,
      wp,
      warningDays,
      type === 'scheduled',
    );
    return tooltip || undefined;
  }

  private buildInlineDateBadge(
    task: Task,
    params: TodoseqParameters,
    parent: HTMLElement,
  ): void {
    const showScheduled = params.showScheduledDate === true;
    const showDeadline = params.showDeadlineDate === true;
    const showClosed = params.showClosedDate === true;
    if (!showScheduled && !showDeadline && !showClosed) return;

    if (showScheduled && task.scheduledDate && !task.completed) {
      this.buildDateBadge(
        task.scheduledDate,
        'calendar',
        parent,
        this.getWarningArrow(task, 'scheduled'),
        this.buildWarningPeriodTooltip(task, 'scheduled'),
      );
    }
    if (showDeadline && task.deadlineDate && !task.completed) {
      this.buildDateBadge(
        task.deadlineDate,
        'target',
        parent,
        this.getWarningArrow(task, 'deadline'),
        this.buildWarningPeriodTooltip(task, 'deadline'),
      );
    }
    if (showClosed && task.closedDate && task.completed) {
      this.buildDateBadge(task.closedDate, 'check-circle', parent);
    }
  }

  private buildWrapDateInfoRows(
    task: Task,
    params: TodoseqParameters,
    parent: HTMLElement,
    extraCls?: string,
  ): void {
    const showScheduled = params.showScheduledDate === true;
    const showDeadline = params.showDeadlineDate === true;
    const showClosed = params.showClosedDate === true;
    if (!showScheduled && !showDeadline && !showClosed) return;

    if (showScheduled && task.scheduledDate && !task.completed) {
      this.buildDateInfoRow(
        'Scheduled',
        task.scheduledDate,
        parent,
        extraCls,
        this.getWarningArrow(task, 'scheduled'),
        this.buildWarningPeriodTooltip(task, 'scheduled'),
      );
    }
    if (showDeadline && task.deadlineDate && !task.completed) {
      this.buildDateInfoRow(
        'Deadline',
        task.deadlineDate,
        parent,
        extraCls,
        this.getWarningArrow(task, 'deadline'),
        this.buildWarningPeriodTooltip(task, 'deadline'),
      );
    }
    if (showClosed && task.closedDate && task.completed) {
      this.buildDateInfoRow('Closed', task.closedDate, parent, extraCls);
    }
  }

  private buildRepeatIcon(task: Task, parent: HTMLElement): void {
    const scheduledRepeat = task.scheduledDateRepeat;
    const deadlineRepeat = task.deadlineDateRepeat;

    if (!scheduledRepeat && !deadlineRepeat) {
      return;
    }

    const hasBoth = scheduledRepeat && deadlineRepeat;
    const parts: string[] = [];
    if (scheduledRepeat) {
      parts.push(
        hasBoth
          ? `Scheduled: ${formatRepeatDescription(scheduledRepeat)}`
          : formatRepeatDescription(scheduledRepeat),
      );
    }
    if (deadlineRepeat) {
      parts.push(
        hasBoth
          ? `Deadline: ${formatRepeatDescription(deadlineRepeat)}`
          : formatRepeatDescription(deadlineRepeat),
      );
    }

    const icon = parent.createSpan({
      cls: 'todoseq-task-date-repeat-icon',
    });
    setIcon(icon, 'repeat-2');
    const svg = icon.querySelector('svg');
    if (svg) {
      svg.removeAttribute('width');
      svg.removeAttribute('height');
    }
    setTooltip(icon, parts.join('\n'));
  }

  navigateToTask(task: Task, evt?: MouseEvent): void {
    try {
      const { workspace } = this.plugin.app;
      const isMac = Platform.isMacOS;
      const isMiddle = evt?.button === 1;
      const metaOrCtrl = isMac ? evt?.metaKey : evt?.ctrlKey;

      const file = this.plugin.app.vault.getAbstractFileByPath(task.path);
      if (!(file instanceof TFile)) return;

      const isMarkdownLeaf = (
        leaf: WorkspaceLeaf | null | undefined,
      ): boolean => {
        if (!leaf) return false;
        if (leaf.view instanceof MarkdownView) return true;
        return leaf.view?.getViewType?.() === 'markdown';
      };

      const isTodoSeqLeaf = (
        leaf: WorkspaceLeaf | null | undefined,
      ): boolean => {
        if (!leaf) return false;
        return leaf.view?.getViewType() === 'todoseq';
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
      const doSplit = evt?.shiftKey;

      let targetLeaf: WorkspaceLeaf | null = null;

      if (doSplit) {
        targetLeaf = workspace.getLeaf('split');
      } else if (forceNewTab) {
        targetLeaf = workspace.getLeaf('tab');
      } else {
        const currentActiveLeaf =
          workspace.getActiveViewOfType(MarkdownView)?.leaf ??
          workspace.getLeaf();
        const isCurrentActiveMarkdown =
          currentActiveLeaf && isMarkdownLeaf(currentActiveLeaf);

        const existingLeafForFile = findExistingLeafForFile();
        if (existingLeafForFile) {
          targetLeaf = existingLeafForFile;
        } else {
          const allLeaves = workspace.getLeavesOfType('markdown');
          for (const leaf of allLeaves) {
            if (isMarkdownLeaf(leaf) && !isTodoSeqLeaf(leaf)) {
              targetLeaf = leaf;
              break;
            }
          }
          if (!targetLeaf && isCurrentActiveMarkdown) {
            targetLeaf = currentActiveLeaf;
          }
          if (!targetLeaf) {
            targetLeaf = workspace.getLeaf('tab');
            if (isTodoSeqLeaf(targetLeaf)) {
              const allLeaves = workspace.getLeavesOfType('markdown');
              for (const leaf of allLeaves) {
                if (isMarkdownLeaf(leaf) && !isTodoSeqLeaf(leaf)) {
                  targetLeaf = leaf;
                  break;
                }
              }
              if (isTodoSeqLeaf(targetLeaf) || !isMarkdownLeaf(targetLeaf)) {
                targetLeaf = workspace.getLeaf('tab');
              }
            }
          }
        }
      }

      targetLeaf
        .openFile(file)
        .then(() => {
          window.setTimeout(() => {
            const leafView = targetLeaf?.view;
            if (
              !leafView ||
              !(leafView instanceof MarkdownView) ||
              !leafView.editor
            ) {
              console.debug(
                `TaskListRenderer: No valid MarkdownView in leaf - leafView: ${leafView?.getViewType?.() || 'unknown'}, is MarkdownView: ${leafView instanceof MarkdownView}, has editor: ${(leafView as MarkdownView).editor ? 'yes' : 'no'}`,
              );
              return;
            }

            const isFileOpenSuccessfully =
              leafView.file && leafView.file.path === task.path;

            if (!isFileOpenSuccessfully) {
              console.debug(
                `TODOseq: File '${task.path}' was not successfully opened. The file type may not be supported by Obsidian.`,
              );
              return;
            }

            const lineContent = leafView.editor.getLine(task.line);
            const pos = { line: task.line, ch: lineContent.length };
            leafView.editor.setCursor(pos);

            try {
              (
                leafView as {
                  setEphemeralState?: (state: {
                    line: number;
                    col: number;
                  }) => void;
                }
              ).setEphemeralState?.({
                line: task.line,
                col: lineContent.length,
              });
            } catch {
              // Ignore if ephemeral state is not available
            }

            leafView.editor.scrollIntoView({ from: pos, to: pos }, true);
            leafView.editor.focus();

            if (targetLeaf) {
              void workspace.revealLeaf(targetLeaf);
            }
          }, 100);
        })
        .catch((error) => {
          console.error('Error opening file:', error);
        });
    } catch (error) {
      console.error('Error navigating to task:', error);
    }
  }
}
