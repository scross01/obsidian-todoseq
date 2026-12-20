/**
 * @jest-environment jsdom
 */

import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';
import {
  renderTaskTextWithLinks,
  type TaskTextLinkClasses,
} from '../src/view/shared/task-row-text';
import {
  getWarningDays,
  getWarningArrow,
  buildWarningPeriodTooltip,
} from '../src/view/shared/task-row-dates';
import {
  getCheckboxPresentation,
  buildTaskCheckbox,
  runCheckboxToggle,
} from '../src/view/shared/task-row-checkbox';
import {
  buildKeywordButton,
  buildPriorityBadge,
  buildSubtaskIndicator,
} from '../src/view/shared/task-row-badges';
import { buildDependencyMarkerIcon } from '../src/view/shared/task-row-dependency';
import { showMenuAtMouseEvent } from '../src/view/shared/menu-position';
import { attachLongPressGesture } from '../src/view/shared/long-press';
import type { Task } from '../src/types/task';
import { TAG_PATTERN } from '../src/utils/patterns';
import {
  createBaseTask,
  createTestKeywordManager,
} from './helpers/test-helper';
import { Notice } from 'obsidian';

const MAIN_CLASSES: TaskTextLinkClasses = {
  link: 'todoseq-task-link',
  tag: 'todoseq-task-tag',
};

const EMBEDDED_CLASSES: TaskTextLinkClasses = {
  link: 'embedded-task-link-like',
  tag: 'todoseq-embedded-task-tag',
};

function render(text: string, classes: TaskTextLinkClasses): HTMLElement {
  const parent = document.createElement('span');
  renderTaskTextWithLinks(parent, text, classes);
  return parent;
}

describe('renderTaskTextWithLinks', () => {
  beforeAll(() => {
    installObsidianDomMocks();
  });

  it('appends plain text unchanged', () => {
    const parent = render('Plain task text', MAIN_CLASSES);
    expect(parent.textContent).toBe('Plain task text');
    expect(parent.children).toHaveLength(0);
  });

  it('renders a wiki link without alias as the target', () => {
    const parent = render('See [[Some Page]] for details', MAIN_CLASSES);
    const link = parent.querySelector('.todoseq-task-link');
    expect(link?.textContent).toBe('Some Page');
    expect(link?.getAttribute('title')).toBe('Some Page');
    expect(parent.textContent).toBe('See Some Page for details');
  });

  it('renders a wiki link with an alias', () => {
    const parent = render('[[Some Page|Alias]]', MAIN_CLASSES);
    const link = parent.querySelector('.todoseq-task-link');
    expect(link?.textContent).toBe('Alias');
    expect(link?.getAttribute('title')).toBe('Some Page');
  });

  it('renders a markdown link with its label and URL tooltip', () => {
    const parent = render('Check [label](https://example.com)', MAIN_CLASSES);
    const link = parent.querySelector('.todoseq-task-link');
    expect(link?.textContent).toBe('label');
    expect(link?.getAttribute('title')).toBe('https://example.com');
  });

  it('renders a bare URL as its own text', () => {
    const parent = render('Visit https://example.com today', MAIN_CLASSES);
    const link = parent.querySelector('.todoseq-task-link');
    expect(link?.textContent).toBe('https://example.com');
    expect(link?.getAttribute('title')).toBe('https://example.com');
  });

  it('renders tags with the tag class and tooltip', () => {
    const parent = render('Task with #tag', MAIN_CLASSES);
    const tag = parent.querySelector('.todoseq-task-tag');
    expect(tag?.textContent).toBe('#tag');
    expect(tag?.getAttribute('title')).toBe('#tag');
  });

  it.each([
    ['main', MAIN_CLASSES],
    ['embedded', EMBEDDED_CLASSES],
  ])('emits exactly the %s class set', (_surface, classes) => {
    const parent = render(
      '[[Page]] [label](https://example.com) https://example.org #tag',
      classes,
    );
    const links = parent.querySelectorAll(`.${classes.link}`);
    expect(links).toHaveLength(3);
    const tags = parent.querySelectorAll(`.${classes.tag}`);
    expect(tags).toHaveLength(1);
    // Exactly two span kinds are emitted: no class from another surface leaks
    // in through a default.
    expect(parent.querySelectorAll('span')).toHaveLength(4);
  });

  it('keeps matches in source order with the text between them', () => {
    const parent = render('a [[P1]] b #t1 c https://e.com d', MAIN_CLASSES);
    const kinds = Array.from(parent.childNodes).map((node) =>
      node instanceof HTMLElement
        ? node.classList.contains('todoseq-task-tag')
          ? 'tag'
          : 'link'
        : 'text',
    );
    expect(kinds).toEqual([
      'text',
      'link',
      'text',
      'tag',
      'text',
      'link',
      'text',
    ]);
    expect(parent.textContent).toBe('a P1 b #t1 c https://e.com d');
  });

  it('does not advance the exported tag pattern', () => {
    TAG_PATTERN.lastIndex = 0;
    render('Task with #tag', MAIN_CLASSES);
    expect(TAG_PATTERN.lastIndex).toBe(0);
  });

  it('produces the same output on repeated scans', () => {
    const first = render('[[Page]] and #tag', MAIN_CLASSES);
    const second = render('[[Page]] and #tag', MAIN_CLASSES);
    expect(second.innerHTML).toBe(first.innerHTML);
  });
});

describe('task-row-dates', () => {
  const settings = {
    defaultScheduledWarningPeriod: 2,
    defaultDeadlineWarningPeriod: 4,
  };

  it('uses the per-task warning period before the default', () => {
    const task = createBaseTask({
      scheduledWarningPeriod: { value: 3, unit: 'd', isFirstOnly: false },
      deadlineWarningPeriod: { value: 1, unit: 'w', isFirstOnly: false },
    });
    expect(getWarningDays(task, 'scheduled', settings)).toBe(3);
    expect(getWarningDays(task, 'deadline', settings)).toBe(7);
  });

  it('falls back to the matching global default', () => {
    const task = createBaseTask({
      scheduledWarningPeriod: null,
      deadlineWarningPeriod: null,
    });
    expect(getWarningDays(task, 'scheduled', settings)).toBe(2);
    expect(getWarningDays(task, 'deadline', settings)).toBe(4);
    expect(getWarningDays(task, 'scheduled', {})).toBe(0);
    expect(getWarningDays(task, 'deadline', {})).toBe(0);
  });

  it('points scheduled forward and deadline backward', () => {
    const task = createBaseTask({
      scheduledWarningPeriod: { value: 3, unit: 'd', isFirstOnly: false },
      deadlineWarningPeriod: { value: 3, unit: 'd', isFirstOnly: false },
    });
    expect(getWarningArrow(task, 'scheduled', settings)).toBe('\u2192');
    expect(getWarningArrow(task, 'deadline', settings)).toBe('\u2190');
  });

  it('has no arrow without a warning period', () => {
    const task = createBaseTask({
      scheduledWarningPeriod: null,
      deadlineWarningPeriod: null,
    });
    expect(getWarningArrow(task, 'scheduled', {})).toBeUndefined();
    expect(getWarningArrow(task, 'deadline', {})).toBeUndefined();
  });

  it('builds a delayed-notice tooltip for scheduled dates', () => {
    const task = createBaseTask({
      scheduledDate: new Date(2026, 3, 1, 10, 30),
      scheduledWarningPeriod: { value: 3, unit: 'd', isFirstOnly: false },
    });
    const tooltip = buildWarningPeriodTooltip(task, 'scheduled', {}, true);
    expect(tooltip).toContain('Delayed notice');
    expect(tooltip).toContain('-3d');
    expect(tooltip).toContain('(appears');
  });

  it('builds an advanced-notice tooltip for deadline dates', () => {
    const task = createBaseTask({
      deadlineDate: new Date(2026, 3, 15, 14, 0),
      deadlineWarningPeriod: { value: 3, unit: 'd', isFirstOnly: false },
    });
    const tooltip = buildWarningPeriodTooltip(task, 'deadline', {}, false);
    expect(tooltip).toContain('Advanced notice');
    expect(tooltip).toContain('-3d');
  });

  it('includeTime only changes the appears-at detail', () => {
    const future = new Date();
    future.setDate(future.getDate() + 10);
    future.setHours(10, 30, 0, 0);
    const task = createBaseTask({
      scheduledDate: future,
      scheduledWarningPeriod: { value: 3, unit: 'd', isFirstOnly: false },
    });
    const withTime = buildWarningPeriodTooltip(task, 'scheduled', {}, true);
    const withoutTime = buildWarningPeriodTooltip(task, 'scheduled', {}, false);
    expect(withTime).toContain('Delayed notice');
    expect(withoutTime).toContain('Delayed notice');
    expect(withTime).toContain('10:30');
    expect(withoutTime).not.toContain('10:30');
  });

  it('returns undefined without a warning period or date', () => {
    expect(
      buildWarningPeriodTooltip(createBaseTask(), 'scheduled', {}, true),
    ).toBeUndefined();
    const noDate = createBaseTask({
      scheduledWarningPeriod: { value: 3, unit: 'd', isFirstOnly: false },
    });
    expect(
      buildWarningPeriodTooltip(noDate, 'scheduled', {}, true),
    ).toBeUndefined();
  });
});

describe('task-row-checkbox', () => {
  beforeAll(() => {
    installObsidianDomMocks();
  });

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  describe('getCheckboxPresentation', () => {
    it('maps inactive, active and completed keywords in default mode', () => {
      const km = createTestKeywordManager();
      expect(
        getCheckboxPresentation(
          createBaseTask({ state: 'TODO', completed: false }),
          km,
        ),
      ).toEqual({ char: ' ', checked: false });
      expect(
        getCheckboxPresentation(
          createBaseTask({ state: 'DOING', completed: false }),
          km,
        ),
      ).toEqual({ char: '/', checked: false });
      expect(
        getCheckboxPresentation(
          createBaseTask({ state: 'DONE', completed: true }),
          km,
        ),
      ).toEqual({ char: 'x', checked: true });
    });

    it('uses the keyword manager char in extended mode', () => {
      const km = createTestKeywordManager({ useExtendedCheckboxStyles: true });
      expect(
        getCheckboxPresentation(
          createBaseTask({ state: 'DOING', completed: false }),
          km,
        ),
      ).toEqual({ char: '/', checked: true });
      expect(
        getCheckboxPresentation(
          createBaseTask({ state: 'CANCELLED', completed: true }),
          km,
        ),
      ).toEqual({ char: '-', checked: true });
      expect(
        getCheckboxPresentation(
          createBaseTask({ state: 'TODO', completed: false }),
          km,
        ),
      ).toEqual({ char: ' ', checked: false });
    });
  });

  describe('buildTaskCheckbox', () => {
    it('emits the surface class plus the common class and presentation', () => {
      const container = document.createElement('div');
      const onToggle = jest.fn();
      const checkbox = buildTaskCheckbox(
        container,
        createBaseTask(),
        { char: 'x', checked: true },
        onToggle,
        'todoseq-task-checkbox',
      );

      expect(checkbox.type).toBe('checkbox');
      expect(checkbox.classList.contains('todoseq-task-checkbox')).toBe(true);
      expect(checkbox.classList.contains('task-list-item-checkbox')).toBe(true);
      expect(checkbox.checked).toBe(true);
      expect(checkbox.getAttribute('data-task')).toBe('x');
    });

    it('calls onToggle with the checkbox on change', () => {
      const container = document.createElement('div');
      const onToggle = jest.fn();
      const checkbox = buildTaskCheckbox(
        container,
        createBaseTask(),
        { char: ' ', checked: false },
        onToggle,
        'todoseq-embedded-task-checkbox',
      );

      checkbox.dispatchEvent(new Event('change'));
      expect(onToggle).toHaveBeenCalledWith(checkbox);
    });
  });

  describe('runCheckboxToggle', () => {
    function setup(overrides: Record<string, unknown> = {}) {
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      const task = createBaseTask({ state: 'TODO', completed: false });
      const stateManager = {
        getNextState: jest.fn().mockReturnValue('DOING'),
        getNextCompletedOrArchivedState: jest.fn().mockReturnValue('DONE'),
      };
      const options = {
        checkbox,
        task,
        findFreshTask: jest.fn().mockReturnValue(null),
        getStateManager: () => stateManager,
        applyStateChange: jest.fn().mockResolvedValue({ status: 'applied' }),
        ...overrides,
      };
      return { checkbox, task, stateManager, options };
    }

    it('transitions a checked box to the completed state', async () => {
      const { checkbox, task, stateManager, options } = setup();
      checkbox.checked = true;
      runCheckboxToggle(options);
      await flush();

      expect(stateManager.getNextCompletedOrArchivedState).toHaveBeenCalledWith(
        'TODO',
      );
      expect(options.applyStateChange).toHaveBeenCalledWith(task, 'DONE');
    });

    it('prefers the fresh task when one is found', async () => {
      const fresh = createBaseTask({ state: 'DOING', completed: false });
      const { checkbox, options } = setup({
        findFreshTask: jest.fn().mockReturnValue(fresh),
      });
      checkbox.checked = true;
      runCheckboxToggle(options);
      await flush();

      expect(options.applyStateChange).toHaveBeenCalledWith(fresh, 'DONE');
    });

    it('re-checks the box when there is no next state', async () => {
      const { checkbox, stateManager, options } = setup();
      stateManager.getNextState.mockReturnValue('TODO');
      checkbox.checked = false;
      runCheckboxToggle(options);
      await flush();

      expect(checkbox.checked).toBe(true);
      expect(options.applyStateChange).not.toHaveBeenCalled();
    });

    it('calls onRefused when the update is refused', async () => {
      const onRefused = jest.fn();
      const { checkbox, task, options } = setup({
        applyStateChange: jest.fn().mockResolvedValue({ status: 'refused' }),
        onRefused,
      });
      checkbox.checked = true;
      runCheckboxToggle(options);
      await flush();

      expect(onRefused).toHaveBeenCalledWith(task);
    });

    it('calls onApplied after a successful update', async () => {
      const onApplied = jest.fn();
      const { checkbox, task, options } = setup({ onApplied });
      checkbox.checked = true;
      runCheckboxToggle(options);
      await flush();

      expect(onApplied).toHaveBeenCalledWith(task, 'DONE');
    });

    it('routes a thrown update to onError', async () => {
      const error = new Error('boom');
      const onError = jest.fn();
      const { checkbox, options } = setup({
        applyStateChange: jest.fn().mockRejectedValue(error),
        onError,
      });
      checkbox.checked = true;
      runCheckboxToggle(options);
      await flush();

      expect(onError).toHaveBeenCalledWith(error);
    });
  });
});

describe('task-row-badges', () => {
  it('builds the keyword shell with no hardcoded surface class', () => {
    const parent = document.createElement('div');
    const task = createBaseTask({ state: 'DOING', completed: false });
    const span = buildKeywordButton(parent, task, 'todo-task-keyword');

    expect(span.className).toBe('todo-task-keyword');
    expect(span.textContent).toBe('DOING');
    expect(span.getAttribute('role')).toBe('button');
    expect(span.getAttribute('tabindex')).toBe('0');
    expect(span.getAttribute('aria-checked')).toBe('false');
  });

  it('builds the keyword shell for the embedded surface', () => {
    const parent = document.createElement('div');
    const task = createBaseTask({ state: 'DONE', completed: true });
    const span = buildKeywordButton(
      parent,
      task,
      'todoseq-embedded-task-state',
    );

    expect(span.className).toBe('todoseq-embedded-task-state');
    expect(span.getAttribute('aria-checked')).toBe('true');
    expect(parent.firstChild).toBe(span);
  });

  it.each([
    ['high', 'A', 'Priority high'],
    ['med', 'B', 'Priority medium'],
    ['low', 'C', 'Priority low'],
  ] as const)('builds the %s priority badge', (priority, letter, label) => {
    const parent = document.createElement('div');
    const badge = buildPriorityBadge(parent, priority);

    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe(letter);
    expect(badge?.classList.contains('todoseq-priority-badge')).toBe(true);
    expect(badge?.classList.contains(`priority-${priority}`)).toBe(true);
    expect(badge?.getAttribute('aria-label')).toBe(`Priority ${priority}`);
    expect(badge?.getAttribute('title')).toBe(label);
  });

  it('returns null for a null priority', () => {
    const parent = document.createElement('div');
    expect(
      buildPriorityBadge(
        parent,
        null as unknown as NonNullable<Task['priority']>,
      ),
    ).toBeNull();
    expect(parent.children).toHaveLength(0);
  });

  it('builds the subtask indicator with text and tooltip', () => {
    const parent = document.createElement('div');
    const task = createBaseTask({
      subtaskCount: 5,
      subtaskCompletedCount: 2,
    });
    const indicator = buildSubtaskIndicator(parent, task);

    expect(indicator).not.toBeNull();
    expect(indicator?.classList.contains('todoseq-subtask-indicator')).toBe(
      true,
    );
    expect(indicator?.textContent).toBe('2/5');
    expect(indicator?.getAttribute('title')).toBe('2 of 5 subtasks complete');
  });

  it('does not build a subtask indicator without subtasks', () => {
    const parent = document.createElement('div');
    expect(
      buildSubtaskIndicator(parent, createBaseTask({ subtaskCount: 0 })),
    ).toBeNull();
    expect(parent.children).toHaveLength(0);
  });
});

describe('task-row-dependency', () => {
  beforeAll(() => {
    installObsidianDomMocks();
  });

  afterEach(() => {
    (Notice as unknown as { instances?: unknown[] }).instances = undefined;
  });

  it('builds an issue marker as a non-interactive diagnostic', () => {
    const icon = buildDependencyMarkerIcon({
      kind: 'issue',
      label: 'Broken link',
      details: 'Missing target',
    });

    expect(icon.classList.contains('todoseq-dependency-issue-icon')).toBe(true);
    expect(icon.getAttribute('data-icon')).toBe('alert-triangle');
    expect(icon.getAttribute('aria-label')).toBe('Broken link');
    expect(icon.getAttribute('role')).toBe('img');
    expect(icon.getAttribute('tabindex')).toBeNull();
  });

  it('builds a blocked marker as a button that explains itself on activation', () => {
    const instances: Array<{ message: string; timeout?: number }> = [];
    (Notice as unknown as { instances: typeof instances }).instances =
      instances;
    const icon = buildDependencyMarkerIcon({
      kind: 'blocked',
      label: 'Blocked',
      details: 'Waiting on #12',
    });

    expect(icon.classList.contains('todoseq-task-blocked-icon')).toBe(true);
    expect(icon.getAttribute('data-icon')).toBe('lock');
    expect(icon.getAttribute('role')).toBe('button');
    expect(icon.getAttribute('tabindex')).toBe('0');

    icon.dispatchEvent(new MouseEvent('click'));
    expect(instances).toHaveLength(1);
    expect(instances[0].message).toBe('Waiting on #12');
    expect(instances[0].timeout).toBe(8000);
  });
});

describe('showMenuAtMouseEvent', () => {
  it('prefers the menu showAtMouseEvent method', () => {
    const evt = new MouseEvent('contextmenu', { clientX: 3, clientY: 4 });
    const showAtMouseEvent = jest.fn();
    const showAtPosition = jest.fn();
    showMenuAtMouseEvent({ showAtMouseEvent, showAtPosition } as never, evt);
    expect(showAtMouseEvent).toHaveBeenCalledWith(evt);
    expect(showAtPosition).not.toHaveBeenCalled();
  });

  it('falls back to showAtPosition with the event coordinates', () => {
    const evt = new MouseEvent('contextmenu', { clientX: 3, clientY: 4 });
    const showAtPosition = jest.fn();
    showMenuAtMouseEvent({ showAtPosition } as never, evt);
    expect(showAtPosition).toHaveBeenCalledWith({ x: 3, y: 4 });
  });
});

describe('attachLongPressGesture', () => {
  function touchEvent(
    type: string,
    touches: Array<{ clientX: number; clientY: number }>,
  ): Event {
    const evt = new Event(type, { bubbles: true });
    Object.defineProperty(evt, 'touches', { value: touches });
    return evt;
  }

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('fires onLongPress with the touch position after the hold', () => {
    const element = document.createElement('div');
    const onLongPress = jest.fn();
    const gesture = attachLongPressGesture(element, {
      shouldIgnoreTarget: () => false,
      onLongPress,
    });

    element.dispatchEvent(
      touchEvent('touchstart', [{ clientX: 10, clientY: 20 }]),
    );
    expect(gesture.isSuppressed()).toBe(true);
    jest.advanceTimersByTime(350);

    expect(onLongPress).toHaveBeenCalledWith({ x: 10, y: 20 });

    element.dispatchEvent(touchEvent('touchend', []));
    jest.advanceTimersByTime(250);
    expect(gesture.isSuppressed()).toBe(false);
  });

  it('ignores excluded targets', () => {
    const element = document.createElement('div');
    const onLongPress = jest.fn();
    attachLongPressGesture(element, {
      shouldIgnoreTarget: () => true,
      onLongPress,
    });

    element.dispatchEvent(
      touchEvent('touchstart', [{ clientX: 1, clientY: 2 }]),
    );
    jest.advanceTimersByTime(500);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('cancels the hold when the touch moves past the threshold', () => {
    const element = document.createElement('div');
    const onLongPress = jest.fn();
    attachLongPressGesture(element, {
      shouldIgnoreTarget: () => false,
      onLongPress,
    });

    element.dispatchEvent(
      touchEvent('touchstart', [{ clientX: 10, clientY: 20 }]),
    );
    element.dispatchEvent(
      touchEvent('touchmove', [{ clientX: 40, clientY: 20 }]),
    );
    jest.advanceTimersByTime(500);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('toggles the press class while the touch is held', () => {
    const element = document.createElement('div');
    const row = document.createElement('div');
    attachLongPressGesture(element, {
      shouldIgnoreTarget: () => false,
      onLongPress: jest.fn(),
      pressClass: { element: row, className: 'todoseq-pressed' },
    });

    element.dispatchEvent(
      touchEvent('touchstart', [{ clientX: 1, clientY: 2 }]),
    );
    expect(row.classList.contains('todoseq-pressed')).toBe(false);
    jest.advanceTimersByTime(150);
    expect(row.classList.contains('todoseq-pressed')).toBe(true);
    element.dispatchEvent(touchEvent('touchend', []));
    expect(row.classList.contains('todoseq-pressed')).toBe(false);
  });
});
