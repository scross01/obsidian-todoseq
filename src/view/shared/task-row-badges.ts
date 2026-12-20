import type { Task } from '../../types/task';
import { setTooltip } from 'obsidian';
import { getPriorityLevelName } from '../../utils/task-format';
import { getSubtaskDisplayText, hasSubtasks } from '../../utils/task-utils';

const PRIORITY_LETTERS: Record<string, string> = {
  high: 'A',
  med: 'B',
  low: 'C',
};

/**
 * The keyword/state span shell shared by both surfaces. The class name is the
 * caller's: `todo-task-keyword` in the Task List and
 * `todoseq-embedded-task-state` in embedded lists, and styles.css treats them
 * differently. Listeners stay in the renderer that owns the interaction.
 */
export function buildKeywordButton(
  container: HTMLElement,
  task: Task,
  className: string,
): HTMLSpanElement {
  const span = container.createSpan({ cls: className });
  span.setText(task.state);
  span.setAttr('role', 'button');
  span.setAttr('tabindex', '0');
  span.setAttr('aria-checked', String(task.completed));
  return span;
}

/** Priority badge, identical on both surfaces. Placement is the caller's. */
export function buildPriorityBadge(
  container: HTMLElement,
  priority: NonNullable<Task['priority']>,
): HTMLElement | null {
  if (!priority) return null;
  const letter = PRIORITY_LETTERS[priority];
  if (!letter) return null;
  const badge = container.createSpan({
    cls: ['todoseq-priority-badge', `priority-${priority}`],
  });
  badge.setText(letter);
  badge.setAttribute('aria-label', `Priority ${priority}`);
  setTooltip(badge, `Priority ${getPriorityLevelName(letter)}`);
  return badge;
}

/**
 * Subtask progress indicator. Returns null when there is nothing to show, so
 * a caller may invoke it unconditionally.
 */
export function buildSubtaskIndicator(
  container: HTMLElement,
  task: Task,
): HTMLElement | null {
  if (!hasSubtasks(task)) return null;
  const indicator = container.createSpan({
    cls: 'todoseq-subtask-indicator',
  });
  indicator.setText(getSubtaskDisplayText(task));
  setTooltip(
    indicator,
    `${task.subtaskCompletedCount} of ${task.subtaskCount} subtasks complete`,
  );
  return indicator;
}
