/**
 * The vault the promo shows.
 *
 * The point of this film is capture in context, so the data is organised the
 * way a real vault is: separate notes, each with prose and the odd task line,
 * not one note full of tasks. The consolidated list reads from the same tasks,
 * which is why every row can name its file and line.
 *
 * Same vault fiction as the docs demo seeds (`scripts/screenshots/scenarios/
 * seeds/`): Project Phoenix, `#phoenix`, dates relative to the render day.
 *
 * Date lines carry real TODOseq dates — `SCHEDULED: <2026-12-06>` — never words
 * like "Tomorrow". TODOseq reads a date from `<…>` on its own `SCHEDULED:` /
 * `DEADLINE:` line only, so a relative phrase there is dead text dressed as a
 * date. `dateLine()` derives them from the render day, which keeps the syntax
 * valid and stops the film going stale. The Task List panel still speaks in the
 * plugin's own relative wording (`Scheduled: Today`); that is display, not
 * source.
 */

export type TaskState = 'TODO' | 'DOING' | 'DONE';

export interface TaskMeta {
  label: string;
  value: string;
}

export interface VideoTask {
  id: string;
  state: TaskState;
  priority?: 'A' | 'B' | 'C';
  text: string;
  tag?: string;
  meta?: TaskMeta[];
  /** Vault-relative note path, shown as provenance in the Task List. */
  file: string;
  line: number;
}

export interface VideoNote {
  id: string;
  /** Vault-relative path, as the note's title line. */
  file: string;
  /** Raw note lines. Tasks and dates are written exactly as TODOseq reads them. */
  lines: readonly string[];
}

export type DateAxis = 'SCHEDULED' | 'DEADLINE' | 'STARTED' | 'CLOSED';

/**
 * Midnight on the day of the render, resolved once so every frame of a render
 * agrees on "today" even when a render crosses midnight.
 */
const RENDER_DAY = new Date().setHours(0, 0, 0, 0);

/** `YYYY-MM-DD`, `offsetDays` away from the render day. */
export function isoDay(offsetDays = 0): string {
  const day = new Date(RENDER_DAY);
  day.setDate(day.getDate() + offsetDays);
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');
}

/**
 * A date line exactly as TODOseq writes it: `SCHEDULED: <2026-12-06>`, with
 * square brackets for the timestamps (`CLOSED: [2026-12-05]`).
 */
export function dateLine(axis: DateAxis, offsetDays = 0): string {
  const day = isoDay(offsetDays);
  return axis === 'CLOSED' || axis === 'STARTED'
    ? `${axis}: [${day}]`
    : `${axis}: <${day}>`;
}

export const PROMO_TASKS: readonly VideoTask[] = [
  {
    id: 'launch',
    state: 'TODO',
    priority: 'A',
    text: 'Finalize launch checklist',
    tag: '#phoenix',
    meta: [{ label: 'Scheduled', value: 'Today' }],
    file: 'Projects/Launch plan.md',
    line: 2,
  },
  {
    id: 'search',
    state: 'DOING',
    priority: 'A',
    text: 'Implement search filters',
    tag: '#phoenix',
    meta: [
      { label: 'Scheduled', value: 'Today' },
      { label: 'Deadline', value: '2 days from now' },
    ],
    file: 'Projects/Phoenix.md',
    line: 2,
  },
  {
    id: 'tests',
    state: 'DONE',
    text: 'Write integration test suite',
    tag: '#phoenix',
    meta: [{ label: 'Closed', value: 'Yesterday' }],
    file: 'Projects/Phoenix.md',
    line: 5,
  },
  {
    id: 'announce',
    state: 'TODO',
    text: 'Draft the launch post',
    tag: '#phoenix',
    meta: [{ label: 'Scheduled', value: 'Tomorrow' }],
    file: 'Meetings/Standup.md',
    line: 2,
  },
  {
    id: 'export',
    state: 'DOING',
    text: 'Fix the export bug',
    tag: '#phoenix',
    meta: [],
    file: 'Meetings/Standup.md',
    line: 5,
  },
  {
    id: 'essay',
    state: 'TODO',
    text: 'Outline essay on tooling',
    tag: '#personal',
    meta: [{ label: 'Scheduled', value: '4 days from now' }],
    file: 'Reading list.md',
    line: 2,
  },
  {
    id: 'invoice',
    state: 'TODO',
    priority: 'B',
    text: 'Send the November invoice',
    tag: '#admin',
    meta: [{ label: 'Deadline', value: '2 days ago' }],
    file: 'Admin/Invoices.md',
    line: 2,
  },
  {
    id: 'docs',
    state: 'TODO',
    priority: 'C',
    text: 'Update the install guide',
    tag: '#docs',
    meta: [{ label: 'Scheduled', value: 'Today' }],
    file: 'Docs/Install guide.md',
    line: 2,
  },
];

/**
 * Six notes. The first is the one the hook, capture, token, context and dates
 * beats all work inside, so the film can show a line being written and then
 * still sitting there.
 */
export const PROMO_NOTES: readonly VideoNote[] = [
  {
    id: 'standup',
    file: 'Meetings/Standup.md',
    lines: [
      'Release is Friday if the filters land.',
      'TODO Draft the launch post #phoenix',
      dateLine('SCHEDULED', 1),
      'Stephen takes the docs pass.',
    ],
  },
  {
    id: 'phoenix',
    file: 'Projects/Phoenix.md',
    lines: [
      'Filters are the long pole this week.',
      'DOING Implement search filters #phoenix',
      dateLine('SCHEDULED', 0),
      dateLine('DEADLINE', 2),
      'DONE Write integration test suite #phoenix',
      dateLine('CLOSED', -1),
    ],
  },
  {
    id: 'launch',
    file: 'Projects/Launch plan.md',
    lines: [
      'Four things left before the tag.',
      'TODO Finalize launch checklist #phoenix',
      dateLine('SCHEDULED', 0),
    ],
  },
  {
    id: 'reading',
    file: 'Reading list.md',
    lines: [
      'Books that keep coming up.',
      'TODO Outline essay on tooling #personal',
      dateLine('SCHEDULED', 4),
    ],
  },
  {
    id: 'admin',
    file: 'Admin/Invoices.md',
    lines: [
      'November is still open.',
      'TODO Send the November invoice #admin',
      dateLine('DEADLINE', -2),
    ],
  },
  {
    id: 'docs',
    file: 'Docs/Install guide.md',
    lines: [
      'Cover the mobile path again.',
      'TODO Update the install guide #docs',
      dateLine('SCHEDULED', 0),
    ],
  },
];

/** The note every capture beat happens in. */
export const CAPTURE_NOTE_ID = 'standup';

export function noteById(id: string): VideoNote {
  const note = PROMO_NOTES.find((entry) => entry.id === id);
  if (!note) {
    throw new Error(`No note with id "${id}"`);
  }
  return note;
}

/**
 * The line typed into the standup note in the capture beat. It carries the same
 * tag as the task the list shows, so the two beats are the same task.
 */
export const CAPTURE_TEXT = 'TODO Fix the export bug #phoenix';

/** The relative wording the Task List panel uses for the typed date. */
export const DATE_LINE_RELATIVE = 'Tomorrow';

/** The date line typed under the captured task in the dates beat. */
export const DATE_LINE = dateLine('SCHEDULED', 1);

/** The task the token, context and dates beats act on. */
export const FOCUS_TASK_ID = 'export';

/** What the narrowing beat types into the Task List search field. */
export const SEARCH_QUERY = 'launch';

/** Distinct notes represented in the list. */
export const NOTE_COUNT = new Set(PROMO_TASKS.map((task) => task.file)).size;
