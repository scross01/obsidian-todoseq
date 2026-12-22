/**
 * @jest-environment jsdom
 */

import {
  TaskContextMenu,
  TaskContextMenuCallbacks,
  TaskContextMenuConfig,
} from '../src/view/components/task-context-menu';
import { createBaseTask } from './helpers/test-helper';
import { Task } from '../src/types/task';
import { App, Notice, Platform } from 'obsidian';
import type { TaskWriter } from '../src/services/task-writer';
import { DateUtils } from '../src/utils/date-utils';
import { isDailyNotesPluginEnabled } from '../src/utils/daily-note-utils';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';

// Install Obsidian-style DOM extensions on HTMLElement prototype
beforeAll(() => {
  installObsidianDomMocks();
  if (!HTMLElement.prototype.setCssProps) {
    HTMLElement.prototype.setCssProps = function (
      props: Record<string, string>,
    ): void {
      for (const [key, value] of Object.entries(props)) {
        this.style.setProperty(
          key.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`),
          value,
        );
      }
    };
  }
});

// Mock obsidian module
jest.mock('obsidian', () => ({
  setIcon: jest.fn(),
  setTooltip: jest.fn((el: HTMLElement, tooltip: string) => {
    el.setAttribute('title', tooltip);
  }),
  Notice: jest.fn(),
  Platform: {
    isMobile: false,
  },
  App: jest.fn().mockImplementation(() => ({
    vault: {
      adapter: {
        read: jest.fn(),
      },
    },
  })),
}));

// Mock isPhoneDevice to control phone detection in tests
let mockIsPhoneDevice = false;
jest.mock('../src/utils/mobile-utils', () => ({
  isPhoneDevice: () => mockIsPhoneDevice,
}));

let mockDailyNotesEnabled = false;
jest.mock('../src/utils/daily-note-utils', () => ({
  isDailyNotesPluginEnabled: jest.fn(() =>
    Promise.resolve(mockDailyNotesEnabled),
  ),
}));

let capturedDatePickerCallbacks: any = null;
jest.mock('../src/view/components/date-picker-menu', () => ({
  DatePicker: jest.fn().mockImplementation((cb: any) => {
    capturedDatePickerCallbacks = cb;
    return {
      show: jest.fn().mockResolvedValue(undefined),
      hide: jest.fn(),
      isVisible: jest.fn().mockReturnValue(false),
      cleanup: jest.fn(),
    };
  }),
}));

let capturedPageModalOptions: {
  action: string;
  onChoose: (file: unknown) => void;
} | null = null;
const pageModalOpen = jest.fn();
jest.mock('../src/view/components/task-page-picker-modal', () => ({
  TaskPagePickerModal: jest
    .fn()
    .mockImplementation(
      (
        _app: unknown,
        opts: { action: string; onChoose: (file: unknown) => void },
      ) => {
        capturedPageModalOptions = opts;
        return { open: pageModalOpen, close: jest.fn() };
      },
    ),
}));

describe('TaskContextMenu', () => {
  let menu: TaskContextMenu;
  let callbacks: TaskContextMenuCallbacks;
  let config: TaskContextMenuConfig;
  let task: Task;
  let app: any;

  beforeEach(() => {
    // Clean up DOM
    activeDocument.body.innerHTML = '';

    // Create mock app
    app = new App();

    callbacks = {
      onGoToTask: jest.fn(),
      onCopyTask: jest.fn(),
      onCopyTaskToToday: jest.fn(),
      onMoveTaskToToday: jest.fn(),
      onMigrateTaskToToday: jest.fn(),
      onPriorityChange: jest.fn(),
      onScheduledDateChange: jest.fn(),
      onDeadlineDateChange: jest.fn(),
    };

    config = {
      weekStartsOn: 'Monday',
    };

    menu = new TaskContextMenu(callbacks, config, app);

    task = createBaseTask({
      rawText: 'TODO Task text',
      priority: null,
      scheduledDate: null,
    });

    mockDailyNotesEnabled = false;
    (isDailyNotesPluginEnabled as jest.Mock).mockClear();
  });

  afterEach(() => {
    menu.cleanup();
    jest.restoreAllMocks();
  });

  const openTransferSubmenu = (): HTMLElement => {
    const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
    const parent = Array.from(rows).find(
      (row) =>
        row.querySelector('.todoseq-context-menu-row-label')?.textContent ===
        'Copy/Move to...',
    ) as HTMLElement | undefined;
    expect(parent).toBeDefined();
    parent!.click();
    return parent!;
  };

  describe('show/hide lifecycle', () => {
    it('should not be visible initially', () => {
      expect(menu.isVisible()).toBe(false);
    });

    it('should be visible after show()', async () => {
      await menu.show(task, { x: 100, y: 100 });
      expect(menu.isVisible()).toBe(true);
    });

    it('should not be visible after hide()', async () => {
      await menu.show(task, { x: 100, y: 100 });
      menu.hide();
      expect(menu.isVisible()).toBe(false);
    });

    it('should create a container element in the DOM', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      );
      expect(container).not.toBeNull();
    });

    it('should remove container element from DOM on hide', async () => {
      await menu.show(task, { x: 100, y: 100 });
      menu.hide();
      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      );
      expect(container).toBeNull();
    });

    it('should hide previous menu when showing a new one', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const task2 = createBaseTask({ rawText: 'DOING Another task' });
      await menu.show(task2, { x: 200, y: 200 });

      // Should only have one menu in the DOM
      const containers = activeDocument.querySelectorAll(
        '.todoseq-task-context-menu',
      );
      expect(containers.length).toBe(1);
    });

    it('should set role=menu on container', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      );
      expect(container?.getAttribute('role')).toBe('menu');
    });
  });

  describe('menu sections', () => {
    beforeEach(async () => {
      await menu.show(task, { x: 100, y: 100 });
    });

    it('should render Go to task row', () => {
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      expect(rows.length).toBeGreaterThanOrEqual(1);
      const goToRow = rows[0];
      const label = goToRow.querySelector('.todoseq-context-menu-row-label');
      expect(label?.textContent).toBe('Go to task');
    });

    it('should render Scheduled section header', () => {
      const headers = activeDocument.querySelectorAll(
        '.todoseq-context-menu-header',
      );
      const scheduledHeader = Array.from(headers).find(
        (h) => h.textContent === 'Scheduled',
      );
      expect(scheduledHeader).not.toBeUndefined();
    });

    it('should render 6 scheduled date icons', () => {
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      expect(iconRows.length).toBeGreaterThanOrEqual(2);
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      expect(buttons.length).toBe(6);
    });

    it('should render Priority section header', () => {
      const headers = activeDocument.querySelectorAll(
        '.todoseq-context-menu-header',
      );
      const priorityHeader = Array.from(headers).find(
        (h) => h.textContent === 'Priority',
      );
      expect(priorityHeader).not.toBeUndefined();
    });

    it('should render 4 priority icons', () => {
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      expect(iconRows.length).toBeGreaterThanOrEqual(2);
      const priorityRow = iconRows[0];
      const buttons = priorityRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      expect(buttons.length).toBe(4);
    });

    it('should render Deadline row', () => {
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const deadlineRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Deadline';
      });
      expect(deadlineRow).not.toBeUndefined();
    });

    it('should render separators between sections', () => {
      const separators = activeDocument.querySelectorAll('.menu-separator');
      expect(separators.length).toBe(4);
    });
  });

  describe('Go to task action', () => {
    it('should call onGoToTask callback when clicked', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const goToRow = rows[0] as HTMLElement;
      goToRow.click();

      expect(callbacks.onGoToTask).toHaveBeenCalledWith(task);
    });

    it('should hide menu after Go to task click', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const goToRow = rows[0] as HTMLElement;
      goToRow.click();

      expect(menu.isVisible()).toBe(false);
    });
  });

  describe('Priority actions', () => {
    it('should call onPriorityChange with high when first flag clicked', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const priorityRow = iconRows[0];
      const buttons = priorityRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[0] as HTMLElement).click();

      expect(callbacks.onPriorityChange).toHaveBeenCalledWith(task, 'high');
    });

    it('should call onPriorityChange with med when second flag clicked', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const priorityRow = iconRows[0];
      const buttons = priorityRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[1] as HTMLElement).click();

      expect(callbacks.onPriorityChange).toHaveBeenCalledWith(task, 'med');
    });

    it('should call onPriorityChange with low when third flag clicked', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const priorityRow = iconRows[0];
      const buttons = priorityRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[2] as HTMLElement).click();

      expect(callbacks.onPriorityChange).toHaveBeenCalledWith(task, 'low');
    });

    it('should call onPriorityChange with null when flag-off clicked', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const priorityRow = iconRows[0];
      const buttons = priorityRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[3] as HTMLElement).click();

      expect(callbacks.onPriorityChange).toHaveBeenCalledWith(task, null);
    });

    it('should highlight current priority with is-active class', async () => {
      const highPriorityTask = createBaseTask({ priority: 'high' });
      await menu.show(highPriorityTask, { x: 100, y: 100 });

      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const priorityRow = iconRows[0];
      const buttons = priorityRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );

      // No priority should be highlighted (user preference: no highlighting)
      expect(buttons[0].classList.contains('is-active')).toBe(false);
      expect(buttons[1].classList.contains('is-active')).toBe(false);
      expect(buttons[2].classList.contains('is-active')).toBe(false);
      expect(buttons[3].classList.contains('is-active')).toBe(false);
    });

    it('should highlight no-priority when task has no priority', async () => {
      const noPriorityTask = createBaseTask({ priority: null });
      await menu.show(noPriorityTask, { x: 100, y: 100 });

      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const priorityRow = iconRows[0];
      const buttons = priorityRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );

      // No priority should be highlighted (user preference: no highlighting)
      expect(buttons[0].classList.contains('is-active')).toBe(false);
      expect(buttons[1].classList.contains('is-active')).toBe(false);
      expect(buttons[2].classList.contains('is-active')).toBe(false);
      expect(buttons[3].classList.contains('is-active')).toBe(false);
    });
  });

  describe('Scheduled date actions', () => {
    it('should call onScheduledDateChange with today date', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[0] as HTMLElement).click(); // Today

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const callArgs = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0];
      expect(callArgs[0]).toBe(task);
      expect(callArgs[1]).toBeInstanceOf(Date);
    });

    it('should call onScheduledDateChange with null for No date', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[4] as HTMLElement).click(); // No date

      expect(callbacks.onScheduledDateChange).toHaveBeenCalledWith(
        task,
        null,
        undefined,
        null,
      );
    });

    it('should preserve existing time when choosing Tomorrow', async () => {
      jest
        .spyOn(DateUtils, 'getDateOnly')
        .mockImplementation(() => new Date(2026, 2, 8));

      const taskWithTime = createBaseTask({
        rawText: 'TODO Task text',
        priority: null,
        scheduledDate: new Date(2026, 2, 8, 9, 30, 0, 0),
      });

      await menu.show(taskWithTime, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[1] as HTMLElement).click(); // Tomorrow

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const callArgs = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0];
      expect(callArgs[0]).toBe(taskWithTime);
      expect(callArgs[1]).toBeInstanceOf(Date);

      const newDate = callArgs[1] as Date;
      expect(newDate.getHours()).toBe(9);
      expect(newDate.getMinutes()).toBe(30);
      expect(newDate.getDate()).toBe(9);
    });

    it('should preserve existing time when choosing Today', async () => {
      const taskWithTime = createBaseTask({
        rawText: 'TODO Task text',
        priority: null,
        scheduledDate: new Date(2026, 2, 8, 14, 45, 0, 0),
      });

      await menu.show(taskWithTime, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[0] as HTMLElement).click(); // Today

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const callArgs = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0];
      expect(callArgs[0]).toBe(taskWithTime);
      expect(callArgs[1]).toBeInstanceOf(Date);

      const newDate = callArgs[1] as Date;
      expect(newDate.getHours()).toBe(14);
      expect(newDate.getMinutes()).toBe(45);
    });

    it('should not preserve time when task has no existing scheduled date', async () => {
      // Task with no scheduled date
      const taskNoDate = createBaseTask({
        rawText: 'TODO Task text',
        priority: null,
        scheduledDate: null,
      });

      await menu.show(taskNoDate, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[0] as HTMLElement).click(); // Today

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const callArgs = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0];
      expect(callArgs[0]).toBe(taskNoDate);
      expect(callArgs[1]).toBeInstanceOf(Date);

      const newDate = callArgs[1] as Date;
      // Should be midnight (no time component)
      expect(newDate.getHours()).toBe(0);
      expect(newDate.getMinutes()).toBe(0);
    });

    it('should not preserve time when existing scheduled date is at midnight', async () => {
      jest
        .spyOn(DateUtils, 'getDateOnly')
        .mockImplementation(() => new Date(2026, 2, 8));

      const taskMidnight = createBaseTask({
        rawText: 'TODO Task text',
        priority: null,
        scheduledDate: new Date(2026, 2, 8, 0, 0, 0, 0),
      });

      await menu.show(taskMidnight, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[1] as HTMLElement).click(); // Tomorrow

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const callArgs = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0];
      expect(callArgs[0]).toBe(taskMidnight);
      expect(callArgs[1]).toBeInstanceOf(Date);

      const newDate = callArgs[1] as Date;
      expect(newDate.getDate()).toBe(9);
    });

    it('should preserve existing repeat when choosing Today', async () => {
      const taskWithRepeat = createBaseTask({
        rawText: 'TODO Task text',
        priority: null,
        scheduledDate: new Date(2026, 2, 8, 10, 30, 0, 0),
        scheduledDateRepeat: {
          type: '.+',
          unit: 'd',
          value: 1,
          raw: '.+1d',
        },
      });

      await menu.show(taskWithRepeat, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[0] as HTMLElement).click(); // Today

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const callArgs = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0];
      expect(callArgs[0]).toBe(taskWithRepeat);
      expect(callArgs[1]).toBeInstanceOf(Date);
      expect(callArgs[2]).toEqual({
        type: '.+',
        unit: 'd',
        value: 1,
        raw: '.+1d',
      });

      const newDate = callArgs[1] as Date;
      expect(newDate.getHours()).toBe(10);
      expect(newDate.getMinutes()).toBe(30);
    });

    it('should preserve existing repeat when choosing Tomorrow', async () => {
      jest
        .spyOn(DateUtils, 'getDateOnly')
        .mockImplementation(() => new Date(2026, 2, 8));

      const taskWithRepeat = createBaseTask({
        rawText: 'TODO Task text',
        priority: null,
        scheduledDate: new Date(2026, 2, 8, 14, 0, 0, 0),
        scheduledDateRepeat: {
          type: '.+',
          unit: 'w',
          value: 1,
          raw: '.+1w',
        },
      });

      await menu.show(taskWithRepeat, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const scheduledRow = iconRows[1];
      const buttons = scheduledRow.querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[1] as HTMLElement).click(); // Tomorrow

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const callArgs = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0];
      expect(callArgs[0]).toBe(taskWithRepeat);
      expect(callArgs[1]).toBeInstanceOf(Date);
      expect(callArgs[2]).toEqual({
        type: '.+',
        unit: 'w',
        value: 1,
        raw: '.+1w',
      });

      const newDate = callArgs[1] as Date;
      expect(newDate.getHours()).toBe(14);
      expect(newDate.getMinutes()).toBe(0);
      expect(newDate.getDate()).toBe(9);
    });
  });

  describe('Deadline action', () => {
    it('should hide menu and show date picker when Deadline row clicked', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const deadlineRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Deadline';
      }) as HTMLElement;
      deadlineRow.click();

      expect(menu.isVisible()).toBe(false);
      const datePicker = (menu as any).datePicker;
      expect(datePicker).not.toBeNull();
      expect(datePicker.show).toHaveBeenCalledWith(
        expect.objectContaining({
          x: expect.any(Number),
          y: expect.any(Number),
        }),
        'deadline',
        null,
        null,
        null,
        expect.any(Document),
      );
    });
  });

  describe('keyboard navigation', () => {
    it('should close on Escape key', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
      });
      activeDocument.dispatchEvent(event);

      expect(menu.isVisible()).toBe(false);
    });
  });

  describe('showAtMouseEvent', () => {
    it('should show menu at mouse event position', async () => {
      const evt = new MouseEvent('contextmenu', {
        clientX: 150,
        clientY: 250,
        bubbles: true,
      });
      await menu.showAtMouseEvent(task, evt);

      expect(menu.isVisible()).toBe(true);
    });
  });

  describe('cleanup', () => {
    it('should remove menu from DOM on cleanup', async () => {
      await menu.show(task, { x: 100, y: 100 });
      menu.cleanup();

      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      );
      expect(container).toBeNull();
      expect(menu.isVisible()).toBe(false);
    });
  });

  describe('date picker interaction', () => {
    it('should close date picker when showing a new context menu', async () => {
      // Create a mock DatePicker with hide, isVisible, and cleanup methods
      const mockDatePicker = {
        hide: jest.fn(),
        isVisible: jest.fn().mockReturnValue(true),
        cleanup: jest.fn(),
      };

      // Set the datePicker property on the menu instance
      (menu as any).datePicker = mockDatePicker;

      // Show a new context menu - this should close the date picker
      await menu.show(task, { x: 100, y: 100 });

      // Verify that the date picker's hide method was called
      expect(mockDatePicker.hide).toHaveBeenCalled();
    });

    it('should not call hide on date picker if it is not visible', async () => {
      // Create a mock DatePicker that is not visible
      const mockDatePicker = {
        hide: jest.fn(),
        isVisible: jest.fn().mockReturnValue(false),
        cleanup: jest.fn(),
      };

      // Set the datePicker property on the menu instance
      (menu as any).datePicker = mockDatePicker;

      // Show a new context menu
      await menu.show(task, { x: 100, y: 100 });

      // Verify that the date picker's hide method was NOT called
      expect(mockDatePicker.hide).not.toHaveBeenCalled();
    });

    it('should handle null date picker gracefully when showing context menu', async () => {
      // Ensure datePicker is null
      (menu as any).datePicker = null;

      // Show a new context menu - should not throw
      await expect(menu.show(task, { x: 100, y: 100 })).resolves.not.toThrow();

      // Verify menu is shown
      expect(menu.isVisible()).toBe(true);
    });
  });

  describe('phone-centered positioning', () => {
    let originalInnerWidth: number;
    let originalInnerHeight: number;

    beforeEach(() => {
      // Store original values
      originalInnerWidth = window.innerWidth;
      originalInnerHeight = window.innerHeight;
    });

    afterEach(() => {
      // Restore original values
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: originalInnerWidth,
      });
      Object.defineProperty(window, 'innerHeight', {
        writable: true,
        configurable: true,
        value: originalInnerHeight,
      });
      // Reset isPhoneDevice mock to default (desktop)
      mockIsPhoneDevice = false;
    });

    it('should position at cursor on desktop (not mobile)', async () => {
      // Simulate desktop environment
      mockIsPhoneDevice = false;
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: 1920,
      });
      Object.defineProperty(window, 'innerHeight', {
        writable: true,
        configurable: true,
        value: 1080,
      });

      await menu.show(task, { x: 100, y: 100 });
      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      ) as HTMLElement;

      // Menu should be at cursor position
      expect(parseFloat(container.style.left)).toBe(100);
      expect(parseFloat(container.style.top)).toBe(100);
    });

    it('should position at cursor on tablet (mobile + large viewport)', async () => {
      // Simulate tablet environment
      mockIsPhoneDevice = false;
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: 768, // iPad Mini width (at breakpoint)
      });
      Object.defineProperty(window, 'innerHeight', {
        writable: true,
        configurable: true,
        value: 1024,
      });

      await menu.show(task, { x: 100, y: 100 });
      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      ) as HTMLElement;

      // Menu should be at cursor position (not centered, as viewport > 768px)
      expect(parseFloat(container.style.left)).toBe(100);
      expect(parseFloat(container.style.top)).toBe(100);
    });

    it('should handle viewport bounds on desktop when menu would overflow right', async () => {
      mockIsPhoneDevice = false;
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: 300,
      });
      Object.defineProperty(window, 'innerHeight', {
        writable: true,
        configurable: true,
        value: 500,
      });

      // Position near right edge
      await menu.show(task, { x: 250, y: 100 });
      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      ) as HTMLElement;

      // Menu should be adjusted to stay within viewport: 300 - 220 - 8 = 72
      expect(parseFloat(container.style.left)).toBe(72);
    });

    it('should handle viewport bounds on desktop when menu would overflow bottom', async () => {
      mockIsPhoneDevice = false;
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: 500,
      });
      Object.defineProperty(window, 'innerHeight', {
        writable: true,
        configurable: true,
        value: 300,
      });

      // Position near bottom edge
      await menu.show(task, { x: 100, y: 250 });
      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      ) as HTMLElement;

      // Menu should be adjusted to stay within viewport with minimum 8px margin
      const top = parseFloat(container.style.top);
      expect(top).toBeGreaterThanOrEqual(8);
      const rect = container.getBoundingClientRect();
      expect(top + rect.height).toBeLessThanOrEqual(300 - 8);
    });
  });

  describe('updateConfig', () => {
    it('should apply updated config on next menu build', async () => {
      menu.updateConfig({
        weekStartsOn: 'Sunday',
        migrateToTodayState: 'DONE',
      });
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();

      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const migrateRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Migrate to today';
      });
      expect(migrateRow).not.toBeUndefined();
    });
  });

  describe('Copy task action', () => {
    it('should call onCopyTask callback and hide menu', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const copyRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Copy';
      }) as HTMLElement;
      copyRow.click();

      expect(callbacks.onCopyTask).toHaveBeenCalledWith(task);
      expect(menu.isVisible()).toBe(false);
    });
  });

  describe('daily notes rows', () => {
    it('should not show Copy to today when daily notes disabled', async () => {
      mockDailyNotesEnabled = false;
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const copyRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Copy to today';
      });
      expect(copyRow).toBeUndefined();
    });

    it('should show Copy to today and invoke callback when daily notes enabled', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const copyRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Copy to today';
      }) as HTMLElement;
      expect(copyRow).not.toBeUndefined();

      copyRow.click();
      expect(callbacks.onCopyTaskToToday).toHaveBeenCalledWith(task);
      expect(menu.isVisible()).toBe(false);
    });

    it('should not show Move to today when daily notes disabled', async () => {
      mockDailyNotesEnabled = false;
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const moveRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Move to today';
      });
      expect(moveRow).toBeUndefined();
    });

    it('should show Move to today and invoke callback when daily notes enabled', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const moveRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Move to today';
      }) as HTMLElement;
      expect(moveRow).not.toBeUndefined();

      moveRow.click();
      expect(callbacks.onMoveTaskToToday).toHaveBeenCalledWith(task);
      expect(menu.isVisible()).toBe(false);
    });

    it('should not show Migrate to today when daily notes disabled', async () => {
      menu.updateConfig({
        weekStartsOn: 'Monday',
        migrateToTodayState: 'DONE',
      });
      mockDailyNotesEnabled = false;
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const migrateRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Migrate to today';
      });
      expect(migrateRow).toBeUndefined();
    });

    it('should not show Migrate to today when config migrateToTodayState not set', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const migrateRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Migrate to today';
      });
      expect(migrateRow).toBeUndefined();
    });

    it('should show Migrate to today and invoke callback when both conditions met', async () => {
      menu.updateConfig({
        weekStartsOn: 'Monday',
        migrateToTodayState: 'DONE',
      });
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const migrateRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Migrate to today';
      }) as HTMLElement;
      expect(migrateRow).not.toBeUndefined();

      migrateRow.click();
      expect(callbacks.onMigrateTaskToToday).toHaveBeenCalledWith(task);
      expect(menu.isVisible()).toBe(false);
    });
  });

  describe('transfer submenu', () => {
    const submenu = (): HTMLElement | null =>
      activeDocument.querySelector('.todoseq-context-menu-submenu');

    it('keeps Copy and the identity actions at the top level', async () => {
      const writer = {
        ensureTaskId: jest.fn(),
        ensureBlockAnchor: jest.fn(),
      } as unknown as TaskWriter;
      const writerMenu = new TaskContextMenu(
        callbacks,
        { ...config, taskWriter: writer },
        app,
      );
      mockDailyNotesEnabled = true;
      try {
        await writerMenu.show(task, { x: 100, y: 100 });
        const topLevel = Array.from(
          activeDocument.querySelectorAll(
            '.todoseq-task-context-menu > .todoseq-context-menu-row',
          ),
        ).map(
          (row) =>
            row.querySelector('.todoseq-context-menu-row-label')?.textContent,
        );
        expect(topLevel).toEqual([
          'Go to task',
          'Deadline',
          'Copy',
          'Copy/Move to...',
          'Copy ID',
          'Copy anchor',
        ]);
        expect(
          activeDocument.querySelectorAll(
            '.todoseq-context-menu-submenu-parent',
          ).length,
        ).toBe(1);
      } finally {
        writerMenu.cleanup();
      }
    });

    it('hides the submenu when no transfer row would render', async () => {
      mockDailyNotesEnabled = false;
      await menu.show(task, { x: 100, y: 100 });

      expect(
        activeDocument.querySelector('.todoseq-context-menu-submenu-parent'),
      ).toBeNull();
    });

    it('marks the parent as a submenu and toggles aria-expanded', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      const parent = openTransferSubmenu();

      expect(parent.getAttribute('aria-haspopup')).toBe('menu');
      expect(parent.getAttribute('aria-expanded')).toBe('true');
      expect(
        activeDocument.querySelectorAll('.todoseq-context-menu-submenu').length,
      ).toBe(1);

      parent.click();
      expect(parent.getAttribute('aria-expanded')).toBe('false');
      expect(submenu()).toBeNull();
    });

    it('closes the submenu when the pointer moves to another menu item', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      const parent = activeDocument.querySelector(
        '.todoseq-context-menu-submenu-parent',
      ) as HTMLElement;
      parent.dispatchEvent(new MouseEvent('mouseenter'));
      expect(submenu()).not.toBeNull();

      const otherRow = Array.from(
        activeDocument.querySelectorAll<HTMLElement>(
          '.todoseq-task-context-menu > .todoseq-context-menu-row',
        ),
      ).find((row) => row !== parent);
      expect(otherRow).toBeDefined();
      otherRow!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(submenu()).toBeNull();
      expect(parent.getAttribute('aria-expanded')).toBe('false');
    });

    it('keeps the submenu open while the pointer is over it', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      const parent = activeDocument.querySelector(
        '.todoseq-context-menu-submenu-parent',
      ) as HTMLElement;
      parent.dispatchEvent(new MouseEvent('mouseenter'));
      const child = submenu()!.querySelector(
        '.todoseq-context-menu-row',
      ) as HTMLElement;

      child.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(submenu()).not.toBeNull();
    });

    it('opens the submenu on the first tap on mobile', async () => {
      mockDailyNotesEnabled = true;
      (Platform as unknown as { isMobile: boolean }).isMobile = true;
      try {
        await menu.show(task, { x: 100, y: 100 });
        const parent = activeDocument.querySelector(
          '.todoseq-context-menu-submenu-parent',
        ) as HTMLElement;

        // A touch tap arrives as a synthesized mouseenter followed by click.
        parent.dispatchEvent(new MouseEvent('mouseenter'));
        parent.click();

        expect(submenu()).not.toBeNull();
        expect((menu as any).focusedIndex).toBe(0);
        expect(parent.getAttribute('aria-expanded')).toBe('true');
      } finally {
        (Platform as unknown as { isMobile: boolean }).isMobile = false;
      }
    });

    it('groups Copy, Move and Migrate with separators between non-empty groups', async () => {
      menu.updateConfig({
        weekStartsOn: 'Monday',
        migrateToTodayState: 'DONE',
      });
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();

      const labels = Array.from(
        submenu()!.querySelectorAll('.todoseq-context-menu-row-label'),
      ).map((label) => label.textContent);
      expect(labels).toEqual([
        'Copy to today',
        'Move to today',
        'Migrate to today',
      ]);
      expect(submenu()!.querySelectorAll('.menu-separator').length).toBe(2);
    });

    it('omits the Migrate group and its separator without the migrate keyword', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();

      const labels = Array.from(
        submenu()!.querySelectorAll('.todoseq-context-menu-row-label'),
      ).map((label) => label.textContent);
      expect(labels).toEqual(['Copy to today', 'Move to today']);
      expect(submenu()!.querySelectorAll('.menu-separator').length).toBe(1);
    });

    it('resolves daily notes once per menu build', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });

      expect(isDailyNotesPluginEnabled).toHaveBeenCalledTimes(1);
    });

    it('opens with ArrowRight and focuses the first child', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      const parent = activeDocument.querySelector(
        '.todoseq-context-menu-submenu-parent',
      ) as HTMLElement;
      (menu as any).focusedIndex = (menu as any).focusableItems.indexOf(parent);

      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      );

      expect(submenu()).not.toBeNull();
      expect((menu as any).focusedIndex).toBe(0);
      expect(
        (menu as any).focusableItems[0].classList.contains('is-focused'),
      ).toBe(true);
    });

    it('closes with ArrowLeft and returns focus to the parent', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      const parent = activeDocument.querySelector(
        '.todoseq-context-menu-submenu-parent',
      ) as HTMLElement;
      const parentIndex = (menu as any).focusableItems.indexOf(parent);
      (menu as any).focusedIndex = parentIndex;
      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      );

      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      );

      expect(submenu()).toBeNull();
      expect((menu as any).focusedIndex).toBe(parentIndex);
      expect(parent.classList.contains('is-focused')).toBe(true);
    });

    it('keeps arrow navigation inside the active level', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();

      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );

      expect((menu as any).focusedIndex).toBe(1);
      expect((menu as any).focusableItems).toHaveLength(2);
    });

    it('closes the submenu on Escape before hiding the menu', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();

      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      expect(submenu()).toBeNull();
      expect(menu.isVisible()).toBe(true);

      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      expect(menu.isVisible()).toBe(false);
    });

    it('opens the submenu inline on phones', async () => {
      mockIsPhoneDevice = true;
      mockDailyNotesEnabled = true;
      try {
        await menu.show(task, { x: 100, y: 100 });
        openTransferSubmenu();

        expect(
          activeDocument.querySelector(
            '.todoseq-context-menu-submenu.is-inline',
          ),
        ).not.toBeNull();
      } finally {
        mockIsPhoneDevice = false;
      }
    });
  });

  describe('Move to... row', () => {
    const movePage = jest.fn();

    const submenuLabels = (): Array<string | null> =>
      Array.from(
        activeDocument.querySelectorAll(
          '.todoseq-context-menu-submenu .todoseq-context-menu-row-label',
        ),
      ).map((label) => label.textContent);

    beforeEach(() => {
      pageModalOpen.mockClear();
      movePage.mockClear();
      capturedPageModalOptions = null;
    });

    it('is hidden without the callback', async () => {
      mockDailyNotesEnabled = true;
      await menu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();

      expect(submenuLabels()).not.toContain('Move to...');
    });

    it('sits after Move to today in the Move group', async () => {
      mockDailyNotesEnabled = true;
      const pageMenu = new TaskContextMenu(
        { ...callbacks, onMoveTaskToPage: movePage },
        config,
        app,
      );
      try {
        await pageMenu.show(task, { x: 100, y: 100 });
        openTransferSubmenu();

        const labels = submenuLabels();
        expect(labels.indexOf('Move to...')).toBe(
          labels.indexOf('Move to today') + 1,
        );
        expect(labels).not.toContain('Migrate to...');
      } finally {
        pageMenu.cleanup();
      }
    });

    it('opens the picker, hides the menu and routes the chosen file', async () => {
      mockDailyNotesEnabled = true;
      const pageMenu = new TaskContextMenu(
        { ...callbacks, onMoveTaskToPage: movePage },
        config,
        app,
      );
      try {
        await pageMenu.show(task, { x: 100, y: 100 });
        openTransferSubmenu();
        const row = Array.from(
          activeDocument.querySelectorAll<HTMLElement>(
            '.todoseq-context-menu-row',
          ),
        ).find(
          (candidate) =>
            candidate.querySelector('.todoseq-context-menu-row-label')
              ?.textContent === 'Move to...',
        );
        expect(row).toBeDefined();
        row!.click();
        await Promise.resolve();
        await Promise.resolve();

        expect(pageMenu.isVisible()).toBe(false);
        expect(pageModalOpen).toHaveBeenCalled();
        expect(capturedPageModalOptions).not.toBeNull();
        expect(capturedPageModalOptions!.action).toBe('move');

        const fakeFile = { path: 'notes/target.md' };
        capturedPageModalOptions!.onChoose(fakeFile);
        expect(movePage).toHaveBeenCalledWith(task, fakeFile);
      } finally {
        pageMenu.cleanup();
      }
    });

    it('renders alone in the Move group when daily notes is disabled', async () => {
      mockDailyNotesEnabled = false;
      const pageMenu = new TaskContextMenu(
        { ...callbacks, onMoveTaskToPage: movePage },
        config,
        app,
      );
      try {
        await pageMenu.show(task, { x: 100, y: 100 });
        openTransferSubmenu();

        expect(submenuLabels()).toEqual(['Move to...']);
        expect(
          activeDocument
            .querySelector('.todoseq-context-menu-submenu')!
            .querySelectorAll('.menu-separator').length,
        ).toBe(0);
      } finally {
        pageMenu.cleanup();
      }
    });
  });

  describe('Copy to... and Migrate to... rows', () => {
    const copyPage = jest.fn();
    const migratePage = jest.fn();

    const submenuLabels = (): Array<string | null> =>
      Array.from(
        activeDocument.querySelectorAll(
          '.todoseq-context-menu-submenu .todoseq-context-menu-row-label',
        ),
      ).map((label) => label.textContent);

    const findRow = (label: string): HTMLElement | undefined =>
      Array.from(
        activeDocument.querySelectorAll<HTMLElement>(
          '.todoseq-context-menu-row',
        ),
      ).find(
        (candidate) =>
          candidate.querySelector('.todoseq-context-menu-row-label')
            ?.textContent === label,
      );

    const openMenuWith = async (
      extra: Partial<TaskContextMenuCallbacks> = {},
      migrateState?: string,
    ): Promise<TaskContextMenu> => {
      const pageMenu = new TaskContextMenu(
        { ...callbacks, ...extra },
        { ...config, migrateToTodayState: migrateState },
        app,
      );
      await pageMenu.show(task, { x: 100, y: 100 });
      openTransferSubmenu();
      return pageMenu;
    };

    beforeEach(() => {
      pageModalOpen.mockClear();
      copyPage.mockClear();
      migratePage.mockClear();
      capturedPageModalOptions = null;
    });

    it('is hidden without the callbacks', async () => {
      mockDailyNotesEnabled = true;
      const pageMenu = await openMenuWith();
      try {
        expect(submenuLabels()).not.toContain('Copy to...');
        expect(submenuLabels()).not.toContain('Migrate to...');
      } finally {
        pageMenu.cleanup();
      }
    });

    it('opens the copy picker from the Copy group', async () => {
      mockDailyNotesEnabled = true;
      const pageMenu = await openMenuWith({ onCopyTaskToPage: copyPage });
      try {
        const labels = submenuLabels();
        expect(labels.indexOf('Copy to...')).toBe(
          labels.indexOf('Copy to today') + 1,
        );

        findRow('Copy to...')!.click();
        await Promise.resolve();
        await Promise.resolve();

        expect(pageMenu.isVisible()).toBe(false);
        expect(capturedPageModalOptions!.action).toBe('copy');
        const fakeFile = { path: 'notes/target.md' };
        capturedPageModalOptions!.onChoose(fakeFile);
        expect(copyPage).toHaveBeenCalledWith(task, fakeFile);
      } finally {
        pageMenu.cleanup();
      }
    });

    it('hides Migrate to... without the migrate keyword', async () => {
      mockDailyNotesEnabled = true;
      const pageMenu = await openMenuWith({
        onMigrateTaskToPage: migratePage,
      });
      try {
        expect(submenuLabels()).not.toContain('Migrate to...');
      } finally {
        pageMenu.cleanup();
      }
    });

    it('opens the migrate picker from the Migrate group', async () => {
      mockDailyNotesEnabled = true;
      const pageMenu = await openMenuWith(
        { onMigrateTaskToPage: migratePage },
        'DONE',
      );
      try {
        const labels = submenuLabels();
        expect(labels.indexOf('Migrate to...')).toBe(
          labels.indexOf('Migrate to today') + 1,
        );

        findRow('Migrate to...')!.click();
        await Promise.resolve();
        await Promise.resolve();

        expect(capturedPageModalOptions!.action).toBe('migrate');
        const fakeFile = { path: 'notes/target.md' };
        capturedPageModalOptions!.onChoose(fakeFile);
        expect(migratePage).toHaveBeenCalledWith(task, fakeFile);
      } finally {
        pageMenu.cleanup();
      }
    });

    it('shows Migrate to... without daily notes when the keyword is set', async () => {
      mockDailyNotesEnabled = false;
      const pageMenu = await openMenuWith(
        { onMigrateTaskToPage: migratePage },
        'DONE',
      );
      try {
        expect(submenuLabels()).toEqual(['Migrate to...']);
      } finally {
        pageMenu.cleanup();
      }
    });
  });

  describe('Next week scheduled action', () => {
    it('should produce next Monday when weekStartsOn is Monday', async () => {
      jest
        .spyOn(DateUtils, 'getDateOnly')
        .mockImplementation(() => new Date(2026, 2, 8));

      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[2] as HTMLElement).click();

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const date = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0][1] as Date;
      expect(date.getDate()).toBe(9);
      expect(date.getMonth()).toBe(2);
    });

    it('should produce next Sunday when weekStartsOn is Sunday', async () => {
      const sundayMenu = new TaskContextMenu(
        callbacks,
        { weekStartsOn: 'Sunday' },
        app,
      );
      jest
        .spyOn(DateUtils, 'getDateOnly')
        .mockImplementation(() => new Date(2026, 2, 9));

      await sundayMenu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[2] as HTMLElement).click();

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const date = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0][1] as Date;
      expect(date.getDate()).toBe(15);
      expect(date.getMonth()).toBe(2);
      sundayMenu.cleanup();
    });
  });

  describe('Next weekend scheduled action', () => {
    it('should produce next Saturday', async () => {
      jest
        .spyOn(DateUtils, 'getDateOnly')
        .mockImplementation(() => new Date(2026, 2, 8));

      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[3] as HTMLElement).click();

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const date = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0][1] as Date;
      expect(date.getDate()).toBe(14);
      expect(date.getMonth()).toBe(2);
    });

    it('should produce next Saturday when today is Saturday', async () => {
      jest
        .spyOn(DateUtils, 'getDateOnly')
        .mockImplementation(() => new Date(2026, 2, 14));

      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[3] as HTMLElement).click();

      expect(callbacks.onScheduledDateChange).toHaveBeenCalled();
      const date = (callbacks.onScheduledDateChange as jest.Mock).mock
        .calls[0][1] as Date;
      expect(date.getDate()).toBe(21);
      expect(date.getMonth()).toBe(2);
    });
  });

  describe('Pick date action', () => {
    it('should show date picker and hide menu', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[5] as HTMLElement).click();

      expect(menu.isVisible()).toBe(false);
      const datePicker = (menu as any).datePicker;
      expect(datePicker).not.toBeNull();
      expect(datePicker.show).toHaveBeenCalledWith(
        expect.objectContaining({
          x: expect.any(Number),
          y: expect.any(Number),
        }),
        'scheduled',
        null,
        null,
        null,
        expect.any(Document),
      );
    });
  });

  describe('onHide callback', () => {
    it('should invoke onHide when menu hides', async () => {
      const onHide = jest.fn();
      await menu.show(task, { x: 100, y: 100 });
      menu.onHide = onHide;
      menu.hide();

      expect(onHide).toHaveBeenCalled();
    });

    it('should clear onHide reference after invocation', async () => {
      const onHide = jest.fn();
      await menu.show(task, { x: 100, y: 100 });
      menu.onHide = onHide;
      menu.hide();

      expect(menu.onHide).toBeNull();
    });
  });

  describe('keyboard arrow and enter navigation', () => {
    it('should move focus forward with ArrowDown', async () => {
      await menu.show(task, { x: 100, y: 100 });
      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );

      expect((menu as any).focusedIndex).toBe(0);
      const item = (menu as any).focusableItems[0];
      expect(item.classList.contains('is-focused')).toBe(true);
    });

    it('should cycle from last to first with ArrowDown', async () => {
      await menu.show(task, { x: 100, y: 100 });
      (menu as any).focusedIndex = (menu as any).focusableItems.length - 1;
      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );

      expect((menu as any).focusedIndex).toBe(0);
    });

    it('should cycle from first to last with ArrowUp', async () => {
      await menu.show(task, { x: 100, y: 100 });
      (menu as any).focusedIndex = 0;
      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
      );

      expect((menu as any).focusedIndex).toBe(
        (menu as any).focusableItems.length - 1,
      );
    });

    it('should trigger click on focused item with Enter', async () => {
      await menu.show(task, { x: 100, y: 100 });
      (menu as any).focusedIndex = 0;
      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );

      expect(callbacks.onGoToTask).toHaveBeenCalled();
    });
  });

  describe('createMenuRow keydown handler', () => {
    it('should trigger click on Enter key', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      (rows[0] as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );

      expect(callbacks.onGoToTask).toHaveBeenCalledWith(task);
    });

    it('should trigger click on Space key', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      (rows[0] as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', bubbles: true }),
      );

      expect(callbacks.onGoToTask).toHaveBeenCalledWith(task);
    });
  });

  describe('Copy anchor availability', () => {
    const unsupported: Array<{ name: string; overrides: Partial<Task> }> = [
      {
        name: 'table cells',
        overrides: {
          path: 'notes/table.md',
          isTableTask: true,
          tableCell: { cellIndex: 1 },
        },
      },
      {
        name: 'Org files',
        overrides: { path: 'notes/tree.org', sourceFormat: 'org' },
      },
      {
        name: 'code comments',
        overrides: { path: 'src/tasks.ts', sourceFormat: 'code-comment' },
      },
    ];

    it.each(unsupported)(
      'explains why Copy anchor is unavailable for $name',
      async ({ overrides }) => {
        const ensureBlockAnchor = jest.fn();
        const writer = { ensureBlockAnchor } as unknown as TaskWriter;
        const writerMenu = new TaskContextMenu(
          callbacks,
          { ...config, taskWriter: writer },
          app,
        );
        const notice = Notice as unknown as jest.Mock;
        notice.mockClear();

        try {
          await writerMenu.show(createBaseTask(overrides), { x: 100, y: 100 });
          const rows = Array.from(
            activeDocument.querySelectorAll<HTMLElement>(
              '.todoseq-context-menu-row',
            ),
          );
          const row = rows.find(
            (candidate) =>
              candidate.querySelector('.todoseq-context-menu-row-label')
                ?.textContent === 'Copy anchor',
          );

          expect(row).toBeDefined();
          row?.click();
          await Promise.resolve();

          expect(ensureBlockAnchor).not.toHaveBeenCalled();
          expect(notice).toHaveBeenCalledWith(
            'Block anchors are available for Markdown tasks only',
          );
        } finally {
          writerMenu.cleanup();
        }
      },
    );
  });

  describe('TaskStateManager integration', () => {
    it('should use fresh task for priority change when available', async () => {
      const freshTask = createBaseTask({ priority: 'med' });
      const tsm = {
        findTaskByPathAndLine: jest.fn().mockReturnValue(freshTask),
      };
      const menuWithState = new TaskContextMenu(
        callbacks,
        config,
        app,
        tsm as any,
      );

      await menuWithState.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[0].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[0] as HTMLElement).click();

      expect(tsm.findTaskByPathAndLine).toHaveBeenCalledWith(
        task.path,
        task.line,
        undefined,
      );
      expect(callbacks.onPriorityChange).toHaveBeenCalledWith(
        freshTask,
        'high',
      );
      menuWithState.cleanup();
    });

    it('should use fresh task for scheduled date change when available', async () => {
      const freshTask = createBaseTask({
        scheduledDate: new Date(2026, 2, 8, 10, 0),
      });
      const tsm = {
        findTaskByPathAndLine: jest.fn().mockReturnValue(freshTask),
      };
      const menuWithState = new TaskContextMenu(
        callbacks,
        config,
        app,
        tsm as any,
      );

      await menuWithState.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[0] as HTMLElement).click();

      expect(tsm.findTaskByPathAndLine).toHaveBeenCalledWith(
        task.path,
        task.line,
        undefined,
      );
      expect(callbacks.onScheduledDateChange).toHaveBeenCalledWith(
        freshTask,
        expect.any(Date),
        undefined,
        null,
      );
      menuWithState.cleanup();
    });

    it('should fall back to stored task when TaskStateManager returns null', async () => {
      const tsm = {
        findTaskByPathAndLine: jest.fn().mockReturnValue(null),
      };
      const menuWithState = new TaskContextMenu(
        callbacks,
        config,
        app,
        tsm as any,
      );

      await menuWithState.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[0].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[0] as HTMLElement).click();

      expect(callbacks.onPriorityChange).toHaveBeenCalledWith(task, 'high');
      menuWithState.cleanup();
    });
  });

  describe('phone backdrop', () => {
    afterEach(() => {
      mockIsPhoneDevice = false;
    });

    it('should add backdrop when showing on phone device', async () => {
      mockIsPhoneDevice = true;
      await menu.show(task, { x: 100, y: 100 });

      expect(activeDocument.querySelector('.todoseq-backdrop')).not.toBeNull();
    });

    it('should remove backdrop on hide', async () => {
      mockIsPhoneDevice = true;
      await menu.show(task, { x: 100, y: 100 });
      menu.hide();

      expect(activeDocument.querySelector('.todoseq-backdrop')).toBeNull();
    });
  });

  describe('cleanup with date picker', () => {
    it('should cleanup date picker when it exists', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const deadlineRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Deadline';
      }) as HTMLElement;
      deadlineRow.click();

      const datePicker = (menu as any).datePicker;
      expect(datePicker).not.toBeNull();

      menu.cleanup();
      expect(datePicker.cleanup).toHaveBeenCalled();
      expect((menu as any).datePicker).toBeNull();
    });
  });

  describe('showDatePicker with TaskStateManager', () => {
    it('should look up fresh task when showing date picker', async () => {
      const freshTask = createBaseTask({
        scheduledDate: new Date(2026, 2, 10),
        deadlineDate: new Date(2026, 2, 15),
      });
      const tsm = {
        findTaskByPathAndLine: jest.fn().mockReturnValue(freshTask),
      };
      const menuWithState = new TaskContextMenu(
        callbacks,
        config,
        app,
        tsm as any,
      );

      await menuWithState.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const deadlineRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Deadline';
      }) as HTMLElement;
      deadlineRow.click();

      expect(tsm.findTaskByPathAndLine).toHaveBeenCalledWith(
        task.path,
        task.line,
        undefined,
      );
      menuWithState.cleanup();
    });
  });

  describe('DatePicker callback integration', () => {
    it('should invoke onDeadlineDateChange when date picker selects deadline date', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const rows = activeDocument.querySelectorAll('.todoseq-context-menu-row');
      const deadlineRow = Array.from(rows).find((r) => {
        const label = r.querySelector('.todoseq-context-menu-row-label');
        return label?.textContent === 'Deadline';
      }) as HTMLElement;
      deadlineRow.click();

      const selectedDate = new Date(2026, 3, 1);
      capturedDatePickerCallbacks.onDateSelected(
        selectedDate,
        null,
        'deadline',
      );

      expect(callbacks.onDeadlineDateChange).toHaveBeenCalledWith(
        task,
        selectedDate,
        null,
        null,
      );
    });

    it('should invoke onScheduledDateChange when date picker selects scheduled date', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );
      (buttons[5] as HTMLElement).click();

      const selectedDate = new Date(2026, 3, 5);
      capturedDatePickerCallbacks.onDateSelected(
        selectedDate,
        null,
        'scheduled',
      );

      expect(callbacks.onScheduledDateChange).toHaveBeenCalledWith(
        task,
        selectedDate,
        null,
        null,
      );
    });
  });

  describe('scheduled option tooltips', () => {
    it('should set aria-labels on all scheduled buttons', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );

      expect(buttons[0].getAttribute('aria-label')).toBe('Today');
      expect(buttons[1].getAttribute('aria-label')).toBe('Tomorrow');
      expect(buttons[2].getAttribute('aria-label')).toBe('Next week');
      expect(buttons[3].getAttribute('aria-label')).toBe('Next weekend');
      expect(buttons[4].getAttribute('aria-label')).toBe('No date');
      expect(buttons[5].getAttribute('aria-label')).toBe('Pick date...');
    });

    it('should use plain label as title for No date and Pick date', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );

      expect(buttons[4].getAttribute('title')).toBe('No date');
      expect(buttons[5].getAttribute('title')).toBe('Pick date...');
    });

    it('should include formatted date in title for date options', async () => {
      await menu.show(task, { x: 100, y: 100 });
      const iconRows = activeDocument.querySelectorAll(
        '.todoseq-context-menu-icon-row',
      );
      const buttons = iconRows[1].querySelectorAll(
        '.todoseq-context-menu-icon-btn',
      );

      expect(buttons[0].getAttribute('title')).toContain('Today');
      expect(buttons[0].getAttribute('title')).toContain('—');
      expect(buttons[1].getAttribute('title')).toContain('Tomorrow');
      expect(buttons[1].getAttribute('title')).toContain('—');
    });
  });
});

describe('blocker context-menu routing', () => {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'clipboard',
  );

  afterEach(() => {
    if (originalClipboardDescriptor) {
      Object.defineProperty(
        navigator,
        'clipboard',
        originalClipboardDescriptor,
      );
    } else {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it.each([
    {
      name: 'a copied ID',
      clipboard: 'dep-1',
      target: createBaseTask({
        path: 'notes/source.md',
        line: 1,
        id: 'dep-1',
        text: 'Dependency',
      }),
      destination: null,
    },
    {
      name: 'a copied block-anchor link',
      clipboard: '[[notes/source#^block]]',
      target: createBaseTask({
        path: 'notes/source.md',
        line: 1,
        embedReference: '^block',
        text: 'Dependency',
      }),
      destination: { path: 'notes/source.md' },
    },
  ])(
    'routes $name through the update coordinator',
    async ({ clipboard, target, destination }) => {
      activeDocument.body.innerHTML = '';
      const app: any = new App();
      app.metadataCache = {
        getFirstLinkpathDest: jest.fn().mockReturnValue(destination),
      };
      const task = createBaseTask({
        path: 'notes/source.md',
        line: 0,
        text: 'Dependent',
        state: 'TODO',
      });
      const updateTaskDependency = jest
        .fn()
        .mockResolvedValue({ status: 'applied' });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { readText: jest.fn().mockResolvedValue(clipboard) },
      });
      const menu = new TaskContextMenu(
        {
          onGoToTask: jest.fn(),
          onCopyTask: jest.fn(),
          onCopyTaskToToday: jest.fn(),
          onMoveTaskToToday: jest.fn(),
          onMigrateTaskToToday: jest.fn(),
          onPriorityChange: jest.fn(),
          onScheduledDateChange: jest.fn(),
          onDeadlineDateChange: jest.fn(),
        },
        {
          weekStartsOn: 'Monday',
          taskWriter: {} as never,
          taskUpdateCoordinator: { updateTaskDependency } as never,
        },
        app,
        { getTasks: () => [task, target] } as never,
      );

      try {
        await menu.show(task, { x: 100, y: 100 });
        const row = Array.from(
          activeDocument.querySelectorAll<HTMLElement>(
            '.todoseq-context-menu-row',
          ),
        ).find(
          (candidate) =>
            candidate.querySelector('.todoseq-context-menu-row-label')
              ?.textContent === 'Add copied link as blocker',
        );
        expect(row).toBeDefined();
        row?.click();
        await Promise.resolve();

        expect(updateTaskDependency).toHaveBeenCalledWith(task, 'add', [
          clipboard,
        ]);
      } finally {
        menu.cleanup();
      }
    },
  );
});

describe('blocker context-menu visibility', () => {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'clipboard',
  );
  const openMenus: TaskContextMenu[] = [];

  const setClipboard = (clipboard: { readText: jest.Mock } | undefined) => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: clipboard,
    });
  };

  const findBlockerRow = (): HTMLElement | undefined =>
    Array.from(
      activeDocument.querySelectorAll<HTMLElement>('.todoseq-context-menu-row'),
    ).find(
      (row) =>
        row.querySelector('.todoseq-context-menu-row-label')?.textContent ===
        'Add copied link as blocker',
    );

  const openMenu = async (
    options: {
      extraTasks?: Task[];
      destination?: { path: string } | null;
    } = {},
  ): Promise<void> => {
    activeDocument.body.innerHTML = '';
    const task = createBaseTask({ path: 'notes/source.md', line: 0 });
    const app: any = new App();
    app.metadataCache = {
      getFirstLinkpathDest: jest
        .fn()
        .mockReturnValue(options.destination ?? null),
    };
    const menu = new TaskContextMenu(
      {
        onGoToTask: jest.fn(),
        onCopyTask: jest.fn(),
        onCopyTaskToToday: jest.fn(),
        onMoveTaskToToday: jest.fn(),
        onMigrateTaskToToday: jest.fn(),
        onPriorityChange: jest.fn(),
        onScheduledDateChange: jest.fn(),
        onDeadlineDateChange: jest.fn(),
      },
      {
        weekStartsOn: 'Monday',
        taskWriter: {} as TaskWriter,
        taskUpdateCoordinator: {
          updateTaskDependency: jest.fn(),
        } as never,
      },
      app,
      { getTasks: () => [task, ...(options.extraTasks ?? [])] } as never,
    );
    openMenus.push(menu);
    await menu.show(task, { x: 100, y: 100 });
  };

  afterEach(() => {
    openMenus.splice(0).forEach((menu) => menu.cleanup());
    if (originalClipboardDescriptor) {
      Object.defineProperty(
        navigator,
        'clipboard',
        originalClipboardDescriptor,
      );
    } else {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it.each([
    {
      name: 'a copied task ID',
      text: 'dep-1',
      extraTasks: [
        createBaseTask({ path: 'notes/other.md', line: 1, id: 'dep-1' }),
      ],
      destination: null,
    },
    {
      name: 'a copied block-anchor link',
      text: '[[notes/source#^block]]',
      extraTasks: [
        createBaseTask({
          path: 'notes/source.md',
          line: 1,
          embedReference: '^block',
        }),
      ],
      destination: { path: 'notes/source.md' },
    },
  ])(
    'shows the row when the clipboard holds $name',
    async ({ text, extraTasks, destination }) => {
      setClipboard({ readText: jest.fn().mockResolvedValue(text) });

      await openMenu({ extraTasks, destination });

      expect(findBlockerRow()).toBeDefined();
    },
  );

  it.each([
    ['an empty clipboard', ''],
    ['only whitespace', '   '],
    ['a bare block anchor', '^block'],
    ['a link without an anchor', '[[notes/source]]'],
    ['several references', 'dep-1 dep-2'],
    ['the previous-sibling keyword', 'previous-sibling'],
    ['an ID that matches no task', 'missing-id'],
  ])('hides the row for %s', async (_name, text) => {
    setClipboard({ readText: jest.fn().mockResolvedValue(text) });

    await openMenu();

    expect(findBlockerRow()).toBeUndefined();
  });

  it('hides an anchor that matches no task', async () => {
    setClipboard({
      readText: jest.fn().mockResolvedValue('[[notes/source#^missing]]'),
    });

    await openMenu({ destination: { path: 'notes/source.md' } });

    expect(findBlockerRow()).toBeUndefined();
  });

  it('hides an ID that matches more than one task', async () => {
    setClipboard({ readText: jest.fn().mockResolvedValue('dep-1') });

    await openMenu({
      extraTasks: [
        createBaseTask({ path: 'notes/a.md', line: 1, id: 'dep-1' }),
        createBaseTask({ path: 'notes/b.md', line: 1, id: 'dep-1' }),
      ],
    });

    expect(findBlockerRow()).toBeUndefined();
  });

  it('hides the row when the clipboard cannot be read', async () => {
    setClipboard({
      readText: jest.fn().mockRejectedValue(new Error('denied')),
    });

    await openMenu();

    expect(findBlockerRow()).toBeUndefined();
  });

  it('hides the row when the clipboard API is unavailable', async () => {
    setClipboard(undefined);

    await openMenu();

    expect(findBlockerRow()).toBeUndefined();
  });

  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  const flush = async (): Promise<void> => {
    for (let i = 0; i < 25; i++) await Promise.resolve();
  };

  const findRow = (
    label: string,
    root: ParentNode = activeDocument,
  ): HTMLElement | undefined =>
    Array.from(
      root.querySelectorAll<HTMLElement>('.todoseq-context-menu-row'),
    ).find(
      (row) =>
        row.querySelector('.todoseq-context-menu-row-label')?.textContent ===
        label,
    );

  const makeMenu = (
    options: {
      blockedKey?: string;
      extraTasks?: Task[];
      destination?: { path: string } | null;
    } = {},
  ): { menu: TaskContextMenu; callbacks: Record<string, jest.Mock> } => {
    const app: any = new App();
    app.metadataCache = {
      getFirstLinkpathDest: jest
        .fn()
        .mockReturnValue(options.destination ?? null),
    };
    const callbacks = {
      onGoToTask: jest.fn(),
      onCopyTask: jest.fn(),
      onCopyTaskToToday: jest.fn(),
      onMoveTaskToToday: jest.fn(),
      onMigrateTaskToToday: jest.fn(),
      onPriorityChange: jest.fn(),
      onScheduledDateChange: jest.fn(),
      onDeadlineDateChange: jest.fn(),
      onCompleteAnyway: jest.fn(),
    };
    const menu = new TaskContextMenu(
      callbacks,
      {
        weekStartsOn: 'Monday',
        taskWriter: {} as TaskWriter,
        taskUpdateCoordinator: {
          updateTaskDependency: jest.fn(),
        } as never,
        dependencyManager: {
          isBlocked: jest.fn((key: string) => key === options.blockedKey),
        } as never,
        enforceBlockedTasks: true,
      },
      app,
      { getTasks: () => [...(options.extraTasks ?? [])] } as never,
    );
    openMenus.push(menu);
    return { menu, callbacks };
  };

  const menuTask = (text: string, line: number): Task =>
    createBaseTask({
      path: 'notes/source.md',
      line,
      text,
      rawText: `TODO ${text}`,
    });

  it.each(['newest settles first', 'oldest settles first'])(
    'binds the surviving menu to the latest task (%s)',
    async (order) => {
      const taskA = menuTask('Task A', 0);
      const taskB = menuTask('Task B', 1);
      const dependency = createBaseTask({
        path: 'notes/dep.md',
        line: 0,
        id: 'dep-1',
      });
      const readA = deferred<string>();
      const readB = deferred<string>();
      const readText = jest
        .fn()
        .mockReturnValueOnce(readA.promise)
        .mockReturnValueOnce(readB.promise);
      setClipboard({ readText });
      const { menu, callbacks } = makeMenu({
        blockedKey: 'notes/source.md:0',
        extraTasks: [taskA, taskB, dependency],
      });

      const showA = menu.show(taskA, { x: 10, y: 10 });
      await flush();
      expect(readText).toHaveBeenCalledTimes(1);
      const showB = menu.show(taskB, { x: 20, y: 20 });
      await flush();
      expect(readText).toHaveBeenCalledTimes(2);

      if (order === 'newest settles first') {
        readB.resolve('');
        await flush();
        readA.resolve('dep-1');
        await flush();
      } else {
        readA.resolve('dep-1');
        await flush();
        readB.resolve('');
        await flush();
      }
      await Promise.all([showA, showB]);

      const containers = activeDocument.querySelectorAll(
        '.todoseq-task-context-menu',
      );
      expect(containers).toHaveLength(1);
      // A-only rows: its blocker reference and its blocked escape hatch.
      expect(findRow('Add copied link as blocker')).toBeUndefined();
      expect(findRow('Complete anyway')).toBeUndefined();
      expect(
        activeDocument.querySelectorAll('.todoseq-context-menu-row'),
      ).toHaveLength(
        containers[0].querySelectorAll('.todoseq-context-menu-row').length,
      );

      findRow('Copy')!.click();
      expect(callbacks.onCopyTask).toHaveBeenCalledTimes(1);
      expect(callbacks.onCopyTask).toHaveBeenCalledWith(taskB);
    },
  );

  it.each(['hide', 'cleanup'] as const)(
    'drops a pending open when %s runs during the clipboard read',
    async (method) => {
      const taskA = menuTask('Task A', 0);
      const readA = deferred<string>();
      const readText = jest.fn().mockReturnValueOnce(readA.promise);
      setClipboard({ readText });
      const { menu } = makeMenu({ extraTasks: [taskA] });

      const showA = menu.show(taskA, { x: 10, y: 10 });
      await flush();
      expect(readText).toHaveBeenCalledTimes(1);

      if (method === 'hide') menu.hide();
      else menu.cleanup();
      readA.resolve('dep-1');
      await flush();
      await showA;

      expect(menu.isVisible()).toBe(false);
      expect(
        activeDocument.querySelectorAll('.todoseq-task-context-menu'),
      ).toHaveLength(0);
      expect(activeDocument.querySelectorAll('.todoseq-backdrop')).toHaveLength(
        0,
      );
    },
  );

  it('keeps only the latest menu when daily-note detection settles out of order', async () => {
    const taskA = menuTask('Task A', 0);
    const taskB = menuTask('Task B', 1);
    const dailyA = deferred<boolean>();
    const dailyB = deferred<boolean>();
    (isDailyNotesPluginEnabled as jest.Mock)
      .mockReturnValueOnce(dailyA.promise)
      .mockReturnValueOnce(dailyB.promise);
    setClipboard({ readText: jest.fn().mockResolvedValue('') });
    const { menu, callbacks } = makeMenu({ extraTasks: [taskA, taskB] });

    const showA = menu.show(taskA, { x: 10, y: 10 });
    await flush();
    const showB = menu.show(taskB, { x: 20, y: 20 });
    await flush();

    dailyB.resolve(true);
    await flush();
    dailyA.resolve(true);
    await flush();
    await Promise.all([showA, showB]);

    expect(
      activeDocument.querySelectorAll('.todoseq-task-context-menu'),
    ).toHaveLength(1);
    const goToRows = Array.from(
      activeDocument.querySelectorAll<HTMLElement>('.todoseq-context-menu-row'),
    ).filter(
      (row) =>
        row.querySelector('.todoseq-context-menu-row-label')?.textContent ===
        'Go to task',
    );
    expect(goToRows).toHaveLength(1);
    goToRows[0].click();
    expect(callbacks.onGoToTask).toHaveBeenCalledWith(taskB);
  });

  it('ignores a clipboard denial from a superseded open', async () => {
    const taskA = menuTask('Task A', 0);
    const taskB = menuTask('Task B', 1);
    const readA = deferred<string>();
    const readB = deferred<string>();
    setClipboard({
      readText: jest
        .fn()
        .mockReturnValueOnce(readA.promise)
        .mockReturnValueOnce(readB.promise),
    });
    const { menu } = makeMenu({ extraTasks: [taskA, taskB] });

    const showA = menu.show(taskA, { x: 10, y: 10 });
    await flush();
    const showB = menu.show(taskB, { x: 20, y: 20 });
    await flush();

    readA.reject(new Error('denied'));
    await flush();
    readB.resolve('');
    await flush();
    await Promise.all([showA, showB]);

    expect(
      activeDocument.querySelectorAll('.todoseq-task-context-menu'),
    ).toHaveLength(1);
    expect(menu.isVisible()).toBe(true);
  });

  it('reopening the same task leaves one menu, one backdrop and one key listener', async () => {
    mockIsPhoneDevice = true;
    try {
      const taskA = menuTask('Task A', 0);
      const first = deferred<string>();
      const second = deferred<string>();
      setClipboard({
        readText: jest
          .fn()
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(second.promise),
      });
      const add = jest.spyOn(activeDocument, 'addEventListener');
      const remove = jest.spyOn(activeDocument, 'removeEventListener');
      const { menu } = makeMenu({ extraTasks: [taskA] });

      const show1 = menu.show(taskA, { x: 10, y: 10 });
      await flush();
      const show2 = menu.show(taskA, { x: 20, y: 20 });
      await flush();
      second.resolve('');
      await flush();
      first.resolve('');
      await flush();
      await Promise.all([show1, show2]);

      expect(
        activeDocument.querySelectorAll('.todoseq-task-context-menu'),
      ).toHaveLength(1);
      expect(activeDocument.querySelectorAll('.todoseq-backdrop')).toHaveLength(
        1,
      );
      const keydownAdds = add.mock.calls.filter(
        ([type]) => type === 'keydown',
      ).length;
      const keydownRemoves = remove.mock.calls.filter(
        ([type]) => type === 'keydown',
      ).length;
      expect(keydownAdds - keydownRemoves).toBe(1);

      activeDocument.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown' }),
      );
      const container = activeDocument.querySelector(
        '.todoseq-task-context-menu',
      );
      expect(container?.querySelector('.is-focused')).not.toBeNull();

      menu.hide();
      expect(
        activeDocument.querySelectorAll('.todoseq-task-context-menu'),
      ).toHaveLength(0);
      expect(activeDocument.querySelectorAll('.todoseq-backdrop')).toHaveLength(
        0,
      );
      expect(
        remove.mock.calls.filter(([type]) => type === 'keydown').length,
      ).toBe(keydownAdds);
    } finally {
      mockIsPhoneDevice = false;
    }
  });
});
