/**
 * View-state types shared by the task list UI and the modules that feed it
 * (search suggestions, saved searches). Kept in the types layer so lower
 * layers never need to import from `src/view/`.
 */

/** How the task list panel displays completed and future-dated tasks. */
export type TaskListViewMode =
  'showAll' | 'sortCompletedLast' | 'hideCompleted';
