import type { Task } from '../../types/task';
import { DateUtils, getEffectiveWarningDays } from '../../utils/date-utils';

/**
 * The warning-period settings the row helpers read. Both `KeywordSettings`
 * (what a renderer gets from `KeywordManager.getSettings()`) and
 * `TodoTrackerSettings` satisfy this subset, so a caller never has to cast.
 */
export interface WarningPeriodSettings {
  defaultScheduledWarningPeriod?: number;
  defaultDeadlineWarningPeriod?: number;
}

/** Effective warning period in days for one of a task's dates. */
export function getWarningDays(
  task: Task,
  type: 'scheduled' | 'deadline',
  settings: WarningPeriodSettings,
): number {
  return getEffectiveWarningDays(task, type, {
    defaultScheduledWarningPeriod: settings.defaultScheduledWarningPeriod ?? 0,
    defaultDeadlineWarningPeriod: settings.defaultDeadlineWarningPeriod ?? 0,
  });
}

/**
 * Warning arrow for a date, or undefined when it is outside its warning
 * period. Scheduled points forward (the notice is delayed), deadline
 * backward (the notice is advanced).
 */
export function getWarningArrow(
  task: Task,
  type: 'scheduled' | 'deadline',
  settings: WarningPeriodSettings,
): string | undefined {
  if (getWarningDays(task, type, settings) > 0) {
    return type === 'scheduled' ? '\u2192' : '\u2190';
  }
  return undefined;
}

/**
 * Warning-period tooltip for a date, or undefined when there is nothing to
 * say. `includeTime` is a surface choice: the Task List shows the time, the
 * embedded list does not.
 */
export function buildWarningPeriodTooltip(
  task: Task,
  type: 'scheduled' | 'deadline',
  settings: WarningPeriodSettings,
  includeTime: boolean,
): string | undefined {
  const warningDays = getWarningDays(task, type, settings);
  if (warningDays <= 0) return undefined;

  const warningPeriod =
    type === 'scheduled'
      ? task.scheduledWarningPeriod
      : task.deadlineWarningPeriod;
  const date = type === 'scheduled' ? task.scheduledDate : task.deadlineDate;
  if (!date) return undefined;

  const tooltip = DateUtils.buildWarningPeriodTooltip(
    date,
    warningPeriod,
    warningDays,
    type === 'scheduled',
    includeTime,
  );
  return tooltip || undefined;
}
