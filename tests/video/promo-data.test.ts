import {
  CAPTURE_TEXT,
  DATE_LINE,
  DATE_LINE_RELATIVE,
  FOCUS_TASK_ID,
  NOTE_COUNT,
  PROMO_NOTES,
  PROMO_TASKS,
  dateLine,
  isoDay,
} from '../../video/videos/promo-01/tasks';

const KEYWORDS = ['TODO', 'DOING', 'DONE', 'LATER', 'WAIT', 'NOW'];
const DATE_LABELS = ['SCHEDULED', 'DEADLINE', 'CLOSED', 'STARTED'];

/**
 * TODOseq's date-line syntax: `<…>` for scheduling, `[…]` for the timestamps.
 * A relative phrase in either position is text the plugin never parses, so it
 * would look like a date on screen while proving nothing.
 */
const DATE_LINE_PATTERN =
  /^(SCHEDULED|DEADLINE): <\d{4}-\d{2}-\d{2}>$|^(STARTED|CLOSED): \[\d{4}-\d{2}-\d{2}\]$/;

/** The relative wording the Task List panel prints, and the day it means. */
const RELATIVE_OFFSETS: Record<string, number> = {
  Today: 0,
  Tomorrow: 1,
  Yesterday: -1,
  '2 days from now': 2,
  '4 days from now': 4,
  '2 days ago': -2,
};

const META_AXES: Record<string, 'SCHEDULED' | 'DEADLINE' | 'CLOSED'> = {
  Scheduled: 'SCHEDULED',
  Deadline: 'DEADLINE',
  Closed: 'CLOSED',
};

/** The first word of a note line: a keyword, a date label, or prose. */
function head(line: string): string {
  return line.split(' ')[0];
}

function isDateLine(line: string): boolean {
  const first = head(line);
  return first.endsWith(':') && DATE_LABELS.includes(first.slice(0, -1));
}

describe('promo vault data', () => {
  it('captures tasks in more than one note', () => {
    expect(NOTE_COUNT).toBeGreaterThan(3);
    expect(PROMO_NOTES.length).toBe(NOTE_COUNT);
  });

  it('never uses checkbox syntax', () => {
    for (const note of PROMO_NOTES) {
      for (const line of note.lines) {
        expect(line).not.toMatch(/^\s*[-*] \[[ x]\]/);
      }
    }
  });

  it('writes task and date lines in TODOseq form', () => {
    for (const note of PROMO_NOTES) {
      for (const line of note.lines) {
        const first = head(line);
        if (KEYWORDS.includes(first) && !first.endsWith(':')) {
          expect(line.slice(first.length)).toMatch(/^ \S/);
        }
        if (first.endsWith(':')) {
          expect(DATE_LABELS).toContain(first.slice(0, -1));
          expect(line.slice(first.length)).toMatch(/^ \S/);
        }
      }
    }
  });

  it('writes date lines as dates the plugin reads, not relative words', () => {
    for (const note of PROMO_NOTES) {
      for (const line of note.lines) {
        if (!isDateLine(line)) {
          continue;
        }
        expect(line).toMatch(DATE_LINE_PATTERN);
        expect(line).not.toMatch(
          /today|tomorrow|yesterday|from now|days? ago/i,
        );
      }
    }
  });

  it('keeps every note date line equal to the list date it produces', () => {
    for (const task of PROMO_TASKS) {
      const note = PROMO_NOTES.find((entry) => entry.file === task.file);
      expect(note).toBeDefined();
      for (const meta of task.meta ?? []) {
        const axis = META_AXES[meta.label];
        const offset = RELATIVE_OFFSETS[meta.value];
        expect(axis).toBeDefined();
        expect(offset).toBeDefined();
        expect(note?.lines).toContain(dateLine(axis, offset));
      }
    }
  });

  it('derives note dates from the render day', () => {
    expect(isoDay(0)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dateLine('SCHEDULED', 0)).toBe(`SCHEDULED: <${isoDay(0)}>`);
    expect(dateLine('CLOSED', -1)).toBe(`CLOSED: [${isoDay(-1)}]`);
  });

  it('never puts a date inline in a task line', () => {
    for (const note of PROMO_NOTES) {
      for (const line of note.lines) {
        if (KEYWORDS.includes(head(line))) {
          expect(line).not.toMatch(/<[^>]+>|\[\[\d{4}-\d{2}-\d{2}\]\]/);
        }
      }
    }
  });

  it('keeps every date line in the block under its task', () => {
    for (const note of PROMO_NOTES) {
      note.lines.forEach((line, index) => {
        if (!isDateLine(line)) {
          return;
        }
        let above = index - 1;
        while (above >= 0 && isDateLine(note.lines[above])) {
          above -= 1;
        }
        expect(above).toBeGreaterThanOrEqual(0);
        expect(KEYWORDS).toContain(head(note.lines[above]));
      });
    }
  });

  it('has every task in a note that exists', () => {
    const files = new Set(PROMO_NOTES.map((note) => note.file));
    for (const task of PROMO_TASKS) {
      expect(files.has(task.file)).toBe(true);
      expect(task.line).toBeGreaterThan(0);
    }
  });

  it('has every note hold at least one task line', () => {
    for (const note of PROMO_NOTES) {
      const tasks = note.lines.filter((line) => KEYWORDS.includes(head(line)));
      expect(tasks.length).toBeGreaterThan(0);
    }
  });

  it('keeps the capture and date lines valid TODOseq', () => {
    expect(CAPTURE_TEXT.startsWith('TODO ')).toBe(true);
    expect(DATE_LINE).toMatch(DATE_LINE_PATTERN);
    expect(DATE_LINE).toBe(
      dateLine('SCHEDULED', RELATIVE_OFFSETS[DATE_LINE_RELATIVE]),
    );
  });

  it('captures a line that carries the task the list shows', () => {
    const focus = PROMO_TASKS.find((task) => task.id === FOCUS_TASK_ID);
    expect(focus).toBeDefined();
    expect(CAPTURE_TEXT).toContain(focus?.text ?? '');
    expect(CAPTURE_TEXT.endsWith(` ${focus?.tag}`)).toBe(true);
  });

  it('acts on a task that is in the list', () => {
    expect(PROMO_TASKS.some((task) => task.id === FOCUS_TASK_ID)).toBe(true);
  });

  it('keeps the list dates relative so a render does not go stale', () => {
    for (const task of PROMO_TASKS) {
      for (const meta of task.meta ?? []) {
        expect(meta.value).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      }
    }
  });
});
