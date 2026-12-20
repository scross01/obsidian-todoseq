import type { Task } from '../../types/task';
import type { KeywordManager } from '../../utils/keyword-manager';
import type { TaskUpdateOutcome } from '../../services/task-update-coordinator';

/** Checkbox character and checked state for a task, used for render and rollback. */
export interface CheckboxPresentation {
  char: string;
  checked: boolean;
}

/** The transition decision both surfaces need from their state manager. */
export interface CheckboxStateManager {
  getNextState(current: string): string;
  getNextCompletedOrArchivedState(current: string): string;
}

export interface CheckboxToggleOptions {
  checkbox: HTMLInputElement;
  task: Task;
  /** Look the row up again: the task captured at render time may be stale. */
  findFreshTask: () => Task | null | undefined;
  getStateManager: () => CheckboxStateManager;
  applyStateChange: (
    task: Task,
    targetState: string,
  ) => Promise<TaskUpdateOutcome | void>;
  /** Surface-specific rollback after the update is refused. */
  onRefused?: (task: Task) => void;
  /** Surface-specific sync after the update is not refused. */
  onApplied?: (task: Task, newState: string) => void;
  /** When present, errors are routed here instead of rejecting. */
  onError?: (error: unknown) => void;
}

export function getCheckboxPresentation(
  task: Task,
  keywordManager: KeywordManager,
): CheckboxPresentation {
  const settings = keywordManager.getSettings();
  if (settings.useExtendedCheckboxStyles) {
    const char = keywordManager.getCheckboxState(task.state, settings);
    return { char, checked: char !== ' ' };
  }
  const char = keywordManager.isActive(task.state)
    ? '/'
    : keywordManager.isCompleted(task.state)
      ? 'x'
      : ' ';
  return { char, checked: task.completed };
}

/** Stamp a presentation onto a checkbox (initial render and rollback). */
export function applyCheckboxPresentation(
  checkbox: HTMLInputElement,
  presentation: CheckboxPresentation,
): void {
  checkbox.checked = presentation.checked;
  checkbox.setAttribute('data-task', presentation.char);
}

/**
 * Build the row checkbox. `surfaceClass` is the surface-specific class; the
 * common `task-list-item-checkbox` class is added here. `onToggle` owns the
 * surface's update flow (see `runCheckboxToggle` for the shared skeleton).
 */
export function buildTaskCheckbox(
  container: HTMLElement,
  task: Task,
  presentation: CheckboxPresentation,
  onToggle: (checkbox: HTMLInputElement) => void,
  surfaceClass: string,
): HTMLInputElement {
  void task;
  const checkbox = container.createEl('input', {
    type: 'checkbox',
    cls: surfaceClass,
  });
  checkbox.addClass('task-list-item-checkbox');
  applyCheckboxPresentation(checkbox, presentation);
  checkbox.addEventListener('change', () => onToggle(checkbox));
  return checkbox;
}

/**
 * The shared change-handler skeleton: re-read the task, pick the next state,
 * apply it and hand the outcome back to the surface for its own rollback or
 * sync. The two renderers differ only in those callbacks.
 */
export function runCheckboxToggle(options: CheckboxToggleOptions): void {
  const run = async (): Promise<void> => {
    try {
      const freshTask = options.findFreshTask();
      const currentTask = freshTask || options.task;
      const currentState = currentTask.state;
      const stateManager = options.getStateManager();

      let targetState: string;
      if (options.checkbox.checked) {
        targetState =
          stateManager.getNextCompletedOrArchivedState(currentState);
      } else {
        targetState = stateManager.getNextState(currentState);
        if (targetState === currentState) {
          options.checkbox.checked = true;
          return;
        }
      }

      if (targetState === currentState) return;

      const outcome = await options.applyStateChange(currentTask, targetState);
      if (outcome?.status === 'refused') {
        options.onRefused?.(currentTask);
        return;
      }
      options.onApplied?.(currentTask, targetState);
    } catch (error) {
      if (options.onError) {
        options.onError(error);
        return;
      }
      throw error;
    }
  };
  void run();
}
