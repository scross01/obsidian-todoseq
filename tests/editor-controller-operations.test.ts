import { Notice } from 'obsidian';
import { EditorController } from '../src/services/editor-controller';
import { TaskParser } from '../src/parser/task-parser';
import { TodoTrackerSettings } from '../src/settings/settings-types';
import {
  createBaseSettings,
  createTestKeywordManager,
  createBaseTask,
  emulateEditorReplaceRange,
} from './helpers/test-helper';
import {
  isDailyNotesPluginEnabledSync,
  getTodayDailyNote,
  isTaskOnTodayDailyNote,
} from '../src/utils/daily-note-utils';
import { showReferenceRepairNotice } from '../src/view/components/reference-repair-notice';

type MockDatePickerCallbacks = {
  onDateSelected: (
    date: Date | null,
    repeat: unknown,
    mode: 'scheduled' | 'deadline',
    warningPeriod?: unknown,
  ) => void;
};
const mockDatePickerCallbacks: MockDatePickerCallbacks[] = [];
const mockDatePickerShows: unknown[][] = [];

jest.mock('obsidian', () => ({
  ...jest.requireActual('obsidian'),
  Notice: jest.fn(),
}));

jest.mock('../src/view/components/date-picker-menu', () => ({
  DatePicker: jest.fn().mockImplementation((callbacks) => {
    mockDatePickerCallbacks.push(callbacks);
    return {
      show: jest.fn().mockImplementation((...args: unknown[]) => {
        mockDatePickerShows.push(args);
        return Promise.resolve();
      }),
    };
  }),
}));

jest.mock('../src/utils/daily-note-utils', () => ({
  ...jest.requireActual('../src/utils/daily-note-utils'),
  isDailyNotesPluginEnabledSync: jest.fn().mockReturnValue(false),
  getTodayDailyNote: jest.fn(),
  isTaskOnTodayDailyNote: jest.fn(),
}));

jest.mock('../src/view/components/reference-repair-notice', () => ({
  showReferenceRepairNotice: jest.fn(),
}));

const mockIsDailyNotesPluginEnabledSync =
  isDailyNotesPluginEnabledSync as jest.Mock;
const mockGetTodayDailyNote = getTodayDailyNote as jest.Mock;
const mockIsTaskOnTodayDailyNote = isTaskOnTodayDailyNote as jest.Mock;
const mockShowReferenceRepairNotice = showReferenceRepairNotice as jest.Mock;

describe('Editor Controller - Operations (copy, move, migrate, context menu)', () => {
  let editorController: EditorController;
  let mockPlugin: any;
  let mockEditor: any;
  let mockView: any;
  let settings: TodoTrackerSettings;
  let keywordManager: ReturnType<typeof createTestKeywordManager>;

  beforeEach(() => {
    (Notice as unknown as jest.Mock).mockClear();
    mockDatePickerCallbacks.length = 0;
    mockDatePickerShows.length = 0;
    settings = createBaseSettings({
      languageCommentSupport: false,
      additionalInactiveKeywords: [],
      stateTransitions: {
        defaultInactive: 'TODO',
        defaultActive: 'DOING',
        defaultCompleted: 'DONE',
        transitionStatements: [],
      },
    });

    keywordManager = createTestKeywordManager(settings);

    mockPlugin = {
      app: {},
      getVaultScanner: () => ({
        getParser: () => {
          return TaskParser.create(keywordManager, null);
        },
      }),
      taskUpdateCoordinator: {
        updateTask: jest.fn().mockResolvedValue({}),
        updateTaskState: jest.fn().mockResolvedValue({}),
        updateTaskByPath: jest.fn().mockResolvedValue({}),
        updateTaskPriority: jest.fn().mockResolvedValue({}),
      },
      taskEditor: {
        updateTaskState: jest.fn().mockResolvedValue({}),
        updateTaskPriority: jest.fn().mockResolvedValue({}),
        transferTask: jest.fn().mockResolvedValue({ status: 'success' }),
      },
      taskStateManager: {
        findTaskByPathAndLine: jest.fn().mockReturnValue(null),
        optimisticUpdate: jest.fn(),
      },
      refreshVisibleEditorDecorations: jest.fn(),
      settings,
    };

    editorController = new EditorController(mockPlugin, keywordManager);

    mockEditor = {
      getLine: (lineNumber: number) => {
        const lines = ['TODO Test task'];
        return lines[lineNumber] || '';
      },
      lineCount: () => 1,
      getCursor: () => ({ line: 0, ch: 0 }),
      getValue: () => 'TODO Test task',
      setCursor: jest.fn(),
      setSelection: jest.fn(),
      replaceRange: jest.fn(),
      posToOffset: () => 0,
    };

    mockView = {
      file: { path: 'test.md' },
      editor: {},
    };
  });

  describe('cleanSlashCommandFromEditorLine', () => {
    it('should return null when there is no slash command', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 20 }),
        getLine: () => 'TODO Test task text',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBeNull();
      expect(mockReplaceRange).not.toHaveBeenCalled();
    });

    it('should remove slash word at end of line', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 24 }),
        getLine: () => 'TODO Test task text /high',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBe('TODO Test task text');
      expect(mockReplaceRange).toHaveBeenCalledWith(
        'TODO Test task text',
        { line: 0, ch: 0 },
        { line: 0, ch: 25 },
      );
    });

    it('should remove slash word with trailing space', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 24 }),
        getLine: () => 'TODO Test task text /high ',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBe('TODO Test task text');
      expect(mockReplaceRange).toHaveBeenCalled();
    });

    it('should remove slash word at the end of line', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 15 }),
        getLine: () => 'TODO Hello /high',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBe('TODO Hello');
      expect(mockReplaceRange).toHaveBeenCalled();
    });

    it('should remove slash word in middle of text', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 23 }),
        getLine: () => 'TODO Buy groceries /high and milk',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBe('TODO Buy groceries and milk');
      expect(mockReplaceRange).toHaveBeenCalled();
    });

    it('should only remove the slash word at cursor when multiple exist', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 21 }),
        getLine: () => 'TODO test 1 /test /low',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBe('TODO test 1 /test');
      expect(mockReplaceRange).toHaveBeenCalled();
    });

    it('should not remove other slash words when cursor is not on one', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 10 }),
        getLine: () => 'TODO test 1 /test /low',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBeNull();
      expect(mockReplaceRange).not.toHaveBeenCalled();
    });

    it('should handle bare trailing slash without text after it', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 12 }),
        getLine: () => 'TODO test 3 /',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBe('TODO test 3');
      expect(mockReplaceRange).toHaveBeenCalledWith(
        'TODO test 3',
        { line: 0, ch: 0 },
        { line: 0, ch: 13 },
      );
    });

    it('should return null when cursor is not on a slash word', () => {
      const mockReplaceRange = jest.fn();
      const editor = {
        getCursor: () => ({ line: 0, ch: 5 }),
        getLine: () => 'TODO No slash here',
        replaceRange: mockReplaceRange,
      };

      const result = editorController['cleanSlashCommandFromEditorLine'](
        editor as any,
        0,
      );

      expect(result).toBeNull();
      expect(mockReplaceRange).not.toHaveBeenCalled();
    });
  });

  describe('parseTaskFromLine', () => {
    it('should return null when parser is not available', () => {
      mockPlugin.getVaultScanner = () => ({
        getParser: () => null,
      });

      const result = editorController.parseTaskFromLine(
        'TODO Test task',
        0,
        'test.md',
      );

      expect(result).toBeNull();
    });

    it('should return existing task from taskStateManager when available', () => {
      const existingTask = createBaseTask({
        path: 'test.md',
        line: 0,
        state: 'DOING',
        text: 'Test task with dates',
        scheduledDate: new Date(2026, 0, 15),
        deadlineDate: new Date(2026, 1, 1),
      });
      mockPlugin.taskStateManager.findTaskByPathAndLine.mockReturnValue(
        existingTask,
      );

      const result = editorController.parseTaskFromLine(
        'DOING Test task with dates',
        0,
        'test.md',
      );

      expect(result).not.toBeNull();
      expect(result?.state).toBe('DOING');
      expect(result?.scheduledDate).toEqual(new Date(2026, 0, 15));
      expect(result?.deadlineDate).toEqual(new Date(2026, 1, 1));
      expect(
        mockPlugin.taskStateManager.findTaskByPathAndLine,
      ).toHaveBeenCalledWith('test.md', 0);
    });
  });

  describe('handleCopyTaskAtCursor', () => {
    beforeEach(() => {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        jest.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      }
    });

    it('should return false when vault scanner is not available', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleCopyTaskAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false for non-task lines', () => {
      mockEditor.getLine = () => 'This is not a task line';

      const result = editorController.handleCopyTaskAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return true when checking on valid task line', () => {
      const result = editorController.handleCopyTaskAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
    });

    it('should copy task text to clipboard', () => {
      mockEditor.getValue = () => 'TODO Test task';
      const originalNavigator = (globalThis as any).navigator;

      const mockWriteText = jest.fn().mockResolvedValue(undefined);
      (globalThis as any).navigator = {
        clipboard: { writeText: mockWriteText },
      };

      const result = editorController.handleCopyTaskAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(mockWriteText).toHaveBeenCalledWith('TODO Test task');

      (globalThis as any).navigator = originalNavigator;
    });

    it('should show notice when clipboard write fails', () => {
      mockEditor.getValue = () => 'TODO Test task';
      const originalNavigator = (globalThis as any).navigator;

      const mockWriteText = jest
        .fn()
        .mockRejectedValue(new Error('clipboard error'));
      (globalThis as any).navigator = {
        clipboard: { writeText: mockWriteText },
      };

      editorController.handleCopyTaskAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      (globalThis as any).navigator = originalNavigator;
    });
  });

  describe('handleCopyTaskToTodayAtCursor', () => {
    it('should return false when daily notes plugin is not enabled', () => {
      const result = editorController.handleCopyTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false when vault scanner is not available', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleCopyTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false for non-task lines', () => {
      mockEditor.getLine = () => 'This is not a task line';

      const result = editorController.handleCopyTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false when checking on valid task line because daily notes are disabled', () => {
      // Daily notes check happens before checking mode, so returns false
      const result = editorController.handleCopyTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });
  });

  describe('handleMoveTaskToTodayAtCursor', () => {
    it('should return false when daily notes plugin is not enabled', () => {
      const result = editorController.handleMoveTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false when vault scanner is not available', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleMoveTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false for non-task lines', () => {
      mockEditor.getLine = () => 'This is not a task line';

      const result = editorController.handleMoveTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false when checking on valid task line because daily notes are disabled', () => {
      const result = editorController.handleMoveTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });
  });

  describe('handleMigrateTaskToTodayAtCursor', () => {
    it('should return false when daily notes plugin is not enabled', () => {
      const result = editorController.handleMigrateTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false when migrateToTodayState is not configured', () => {
      settings.migrateToTodayState = '';

      const result = editorController.handleMigrateTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false when vault scanner is not available', () => {
      settings.migrateToTodayState = 'DONE';
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleMigrateTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false for non-task lines', () => {
      settings.migrateToTodayState = 'DONE';
      mockEditor.getLine = () => 'This is not a task line';

      const result = editorController.handleMigrateTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false when checking on valid task line because daily notes are disabled', () => {
      settings.migrateToTodayState = 'DONE';

      const result = editorController.handleMigrateTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });
  });

  describe('handleOpenContextMenuAtCursor', () => {
    it('should return false when vault scanner is not available', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleOpenContextMenuAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false for non-task lines', () => {
      mockEditor.getLine = () => 'This is not a task line';

      const result = editorController.handleOpenContextMenuAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return true when checking on valid task line', () => {
      const result = editorController.handleOpenContextMenuAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
    });

    it('should handle footnote task lines', () => {
      mockEditor.getLine = () => '[^1]: TODO Test footnote task';

      const result = editorController.handleOpenContextMenuAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
    });
  });

  describe('handleOpenDatePickerAtCursor', () => {
    it('should return false when vault scanner is not available (scheduled)', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleOpenScheduledDatePickerAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false when vault scanner is not available (deadline)', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleOpenDeadlineDatePickerAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false for non-task lines', () => {
      mockEditor.getLine = () => 'This is not a task line';

      const result = editorController.handleOpenScheduledDatePickerAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return true when checking on valid task line', () => {
      const result = editorController.handleOpenScheduledDatePickerAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
    });

    it('reports a returned failure from a table date update', async () => {
      mockEditor.getLine = () => '| TODO task<br>SCHEDULED: <2026-03-10 Tue> |';
      mockEditor.getCursor = () => ({ line: 0, ch: 5 });
      mockView.file = { path: 'test.md' };
      mockView.editor = {
        cm: { coordsAtPos: jest.fn().mockReturnValue({ left: 0, top: 0 }) },
      };
      mockPlugin.taskUpdateCoordinator.updateTask.mockResolvedValueOnce({
        status: 'failed',
        reason: 'Could not verify the task row before writing.',
      });

      const result = editorController.handleOpenScheduledDatePickerAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      const callbacks = mockDatePickerCallbacks.at(-1);
      expect(callbacks).toBeDefined();
      callbacks!.onDateSelected(new Date(2026, 2, 11), null, 'scheduled');
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(Notice).toHaveBeenCalledTimes(1);
      expect(Notice).toHaveBeenCalledWith(
        'Could not verify the task row before writing.',
      );
    });

    it('keeps a table warning period when the date picker opens and submits', async () => {
      mockEditor.getLine = () =>
        '| TODO task<br>SCHEDULED: <2026-03-10 Tue +1d -3d> |';
      mockEditor.getCursor = () => ({ line: 0, ch: 5 });
      mockView.file = { path: 'test.md' };
      mockView.editor = {
        cm: { coordsAtPos: jest.fn().mockReturnValue({ left: 0, top: 0 }) },
      };

      const result = editorController.handleOpenScheduledDatePickerAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(mockDatePickerShows.at(-1)?.[4]).toEqual({
        value: 3,
        unit: 'd',
        isFirstOnly: false,
      });

      const warning = { value: 2, unit: 'd', isFirstOnly: false };
      mockDatePickerCallbacks
        .at(-1)!
        .onDateSelected(new Date(2026, 2, 11), null, 'scheduled', warning);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mockPlugin.taskUpdateCoordinator.updateTask).toHaveBeenCalledWith(
        expect.objectContaining({ newWarningPeriod: warning }),
      );
    });

    it('keeps a warning period when the cursor date picker opens and submits', async () => {
      mockEditor.getLine = () => 'TODO task';
      mockEditor.getCursor = () => ({ line: 0, ch: 0 });
      mockView.file = { path: 'test.md' };
      mockView.editor = {
        cm: { coordsAtPos: jest.fn().mockReturnValue({ left: 0, top: 0 }) },
      };
      const warning = { value: 3, unit: 'd', isFirstOnly: false };
      mockPlugin.taskStateManager.findTaskByPathAndLine.mockReturnValueOnce({
        scheduledDate: new Date(2026, 2, 10),
        scheduledDateRepeat: null,
        scheduledWarningPeriod: warning,
      });

      const result = editorController.handleOpenScheduledDatePickerAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(mockDatePickerShows.at(-1)?.[4]).toEqual(warning);

      const chosen = { value: 2, unit: 'd', isFirstOnly: true };
      mockDatePickerCallbacks
        .at(-1)!
        .onDateSelected(new Date(2026, 2, 11), null, 'scheduled', chosen);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mockPlugin.taskUpdateCoordinator.updateTask).toHaveBeenCalledWith(
        expect.objectContaining({ newWarningPeriod: chosen }),
      );
    });
  });

  describe('anchor preservation in editor metadata inserts', () => {
    const makeEditableLines = (
      initial: string[],
    ): { lines: string[]; editor: any } => {
      const lines = [...initial];
      const editor = {
        lineCount: () => lines.length,
        getLine: (index: number) => lines[index] ?? '',
        replaceRange: (text: string, from: any, to: any) =>
          emulateEditorReplaceRange(lines, text, from, to),
        getCursor: () => ({ line: 0, ch: 0 }),
        setCursor: jest.fn(),
        setSelection: jest.fn(),
      };
      return { lines, editor };
    };

    it('moves a task-line anchor onto a newly inserted date line', () => {
      const { lines, editor } = makeEditableLines([
        '- [ ] TODO Test task ^legacy',
      ]);

      const result = editorController['handleAddDateAtLine'](
        false,
        0,
        editor,
        mockView as any,
        'SCHEDULED',
      );

      expect(result).toBe(true);
      expect(lines[0]).toBe('- [ ] TODO Test task');
      expect(lines[1]).toMatch(/^ {2}SCHEDULED: <\d{4}-\d{2}-\d{2}> \^legacy$/);
    });

    it('moves a task-line anchor below an inserted DESCRIPTION line', () => {
      const { lines, editor } = makeEditableLines([
        '- [ ] TODO Test task ^legacy',
      ]);

      const result = editorController['handleAddDescriptionAtLine'](
        false,
        0,
        editor,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(lines[0]).toBe('- [ ] TODO Test task');
      expect(lines[1]).toBe('  DESCRIPTION: ^legacy');
      expect(editor.setCursor).toHaveBeenLastCalledWith({
        line: 1,
        ch: '  DESCRIPTION: '.length,
      });
    });
  });

  describe('Add description ownership and cursor placement', () => {
    const makeEditableLines = (
      initial: string[],
    ): { lines: string[]; editor: any } => {
      const lines = [...initial];
      const editor = {
        lineCount: () => lines.length,
        getLine: (index: number) => lines[index] ?? '',
        replaceRange: jest.fn((text: string, from: any, to: any) =>
          emulateEditorReplaceRange(lines, text, from, to),
        ),
        getCursor: () => ({ line: 0, ch: 0 }),
        setCursor: jest.fn(),
        setSelection: jest.fn(),
      };
      return { lines, editor };
    };

    it.each([
      [
        'an unquoted task with a nested quoted description',
        ['> - [ ] TODO Test task', '> > DESCRIPTION: Nested desc'],
      ],
      [
        'an unquoted task with a quoted description',
        ['- [ ] TODO Test task', '> DESCRIPTION: Quoted desc'],
      ],
      [
        'a quoted task with an unquoted description',
        ['> - [ ] TODO Test task', 'DESCRIPTION: Plain desc'],
      ],
      [
        'a normal unquoted control',
        ['- [ ] TODO Test task', 'DESCRIPTION: Normal desc'],
      ],
    ])('reuses %s without writing', (_name, initial) => {
      const { lines, editor } = makeEditableLines(initial);

      const result = editorController['handleAddDescriptionAtLine'](
        false,
        0,
        editor,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(editor.replaceRange).not.toHaveBeenCalled();
      expect(lines).toEqual(initial);
      expect(editor.setCursor).toHaveBeenLastCalledWith({
        line: 1,
        ch: initial[1].length,
      });
    });

    it('finds an existing description beyond the old ten-line window', () => {
      const initial = [
        '- [ ] TODO Test task',
        ...Array(10).fill(''),
        'DESCRIPTION: Far away',
      ];
      const { lines, editor } = makeEditableLines(initial);

      const result = editorController['handleAddDescriptionAtLine'](
        false,
        0,
        editor,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(editor.replaceRange).not.toHaveBeenCalled();
      expect(lines).toEqual(initial);
      expect(editor.setCursor).toHaveBeenLastCalledWith({
        line: 11,
        ch: initial[11].length,
      });
    });

    it('leaves a legacy task anchor alone when an owned description exists', () => {
      const initial = [
        '- [ ] TODO Test task ^legacy',
        'DESCRIPTION: ^descanchor',
      ];
      const { lines, editor } = makeEditableLines(initial);

      const result = editorController['handleAddDescriptionAtLine'](
        false,
        0,
        editor,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(editor.replaceRange).not.toHaveBeenCalled();
      expect(lines).toEqual(initial);
      expect(editor.setCursor).toHaveBeenLastCalledWith({
        line: 1,
        ch: 'DESCRIPTION: '.length,
      });
    });
  });

  describe('handleAddDateAtLine', () => {
    it('should return false for non-task lines when not checking', () => {
      mockEditor.getLine = () => 'This is not a task line';

      const result = editorController['handleAddDateAtLine'](
        false,
        0,
        mockEditor as any,
        mockView as any,
        'SCHEDULED',
      );

      expect(result).toBe(false);
    });

    it('should return false for non-task lines when checking', () => {
      mockEditor.getLine = () => 'This is not a task line';

      const result = editorController['handleAddDateAtLine'](
        true,
        0,
        mockEditor as any,
        mockView as any,
        'SCHEDULED',
      );

      expect(result).toBe(false);
    });

    it('should return true when checking on valid task line', () => {
      const result = editorController['handleAddDateAtLine'](
        true,
        0,
        mockEditor as any,
        mockView as any,
        'SCHEDULED',
      );

      expect(result).toBe(true);
    });

    it('should insert date line when no existing date found', () => {
      const result = editorController['handleAddDateAtLine'](
        false,
        0,
        mockEditor as any,
        mockView as any,
        'SCHEDULED',
      );

      expect(result).toBe(true);
      expect(mockEditor.replaceRange).toHaveBeenCalled();
    });

    it('should insert deadline when no scheduled exists (covers default branch)', () => {
      mockEditor.lineCount = () => 1;

      const result = editorController['handleAddDateAtLine'](
        false,
        0,
        mockEditor as any,
        mockView as any,
        'DEADLINE',
      );

      expect(result).toBe(true);
      expect(mockEditor.replaceRange).toHaveBeenCalled();
    });
  });

  describe('handleUpdateTaskStateAtLine fallback', () => {
    it('should use taskEditor fallback when taskUpdateCoordinator is not available', () => {
      mockPlugin.taskUpdateCoordinator = null;

      const result = editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'DOING',
      );

      expect(result).toBe(true);
      expect(mockPlugin.taskEditor.updateTaskState).toHaveBeenCalled();
    });

    it('should use taskEditor fallback with cycle state when no newState provided', () => {
      mockPlugin.taskUpdateCoordinator = null;

      const result = editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(mockPlugin.taskEditor.updateTaskState).toHaveBeenCalled();
    });
  });

  describe('handleUpdateTaskCycleStateAtLine fallback', () => {
    it('should still refresh decorations even when taskUpdateCoordinator is not available', () => {
      mockPlugin.taskUpdateCoordinator = null;

      const result = editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(mockPlugin.refreshVisibleEditorDecorations).toHaveBeenCalled();
    });
  });

  describe('handleSetPriorityAtLine', () => {
    it('should return false when taskEditor is null', async () => {
      mockPlugin.taskEditor = null;

      const result = await editorController.handleSetPriorityAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'high',
      );

      expect(result).toBe(false);
    });

    it('should return false when vaultScanner is null', async () => {
      mockPlugin.getVaultScanner = () => null;

      const result = await editorController.handleSetPriorityAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'high',
      );

      expect(result).toBe(false);
    });

    it('should remove slash command from task text before updating priority', async () => {
      mockEditor.getLine = () => 'TODO Buy groceries /high';
      mockEditor.getCursor = () => ({ line: 0, ch: 28 });

      await editorController.handleSetPriorityAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'high',
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskPriority,
      ).toHaveBeenCalled();
      const updateCall =
        mockPlugin.taskUpdateCoordinator.updateTaskPriority.mock.calls[0];
      const cleanedTask = updateCall[0];
      expect(cleanedTask.text).not.toContain('/high');
      expect(cleanedTask.text).toContain('Buy groceries');
    });

    it('should remove slash word at cursor when setting priority', async () => {
      // Cursor is on /high → should be removed from task text
      mockEditor.getLine = () => 'TODO Task with slash /high in middle';
      mockEditor.getCursor = () => ({ line: 0, ch: 23 });

      await editorController.handleSetPriorityAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'high',
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskPriority,
      ).toHaveBeenCalled();
      const updateCall =
        mockPlugin.taskUpdateCoordinator.updateTaskPriority.mock.calls[0];
      const cleanedTask = updateCall[0];
      expect(cleanedTask.text).not.toContain('/high');
      expect(cleanedTask.text).toContain('Task with slash');
      expect(cleanedTask.text).toContain('in middle');
    });

    it('should use fallback taskEditor when taskUpdateCoordinator is null', async () => {
      mockPlugin.taskUpdateCoordinator = null;

      const result = await editorController.handleSetPriorityAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'high',
      );

      expect(result).toBe(true);
      expect(mockPlugin.taskEditor.updateTaskPriority).toHaveBeenCalled();
    });
  });

  describe('fallback error handlers', () => {
    it('should catch errors from taskEditor.updateTaskState in handleUpdateTaskStateAtLine', async () => {
      mockPlugin.taskUpdateCoordinator = null;
      mockPlugin.taskEditor.updateTaskState = jest
        .fn()
        .mockRejectedValue(new Error('test error'));
      const consoleSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'DOING',
      );

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('should catch errors from updateTaskPriority in handleSetPriorityAtLine fallback', async () => {
      mockPlugin.taskUpdateCoordinator = null;
      mockPlugin.taskEditor.updateTaskPriority = jest
        .fn()
        .mockRejectedValue(new Error('test error'));
      const consoleSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      await editorController.handleSetPriorityAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'high',
      );

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });

  describe('error handlers', () => {
    it('should catch errors from updateTaskByPath in handleUpdateTaskStateAtLine', async () => {
      const consoleSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      mockPlugin.taskUpdateCoordinator.updateTaskByPath = jest
        .fn()
        .mockRejectedValue(new Error('test error'));

      editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'DOING',
      );

      // Flush microtask queue to let .catch() handler execute
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('should catch errors from updateTaskState in handleUpdateTaskCycleStateAtLine', async () => {
      const consoleSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      mockPlugin.taskUpdateCoordinator.updateTaskState = jest
        .fn()
        .mockRejectedValue(new Error('test error'));

      editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('should catch errors from updateTaskState in handleUpdateTaskCycleStateAtLine for non-task lines', async () => {
      const consoleSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      mockEditor.getLine = () => '- Normal list item';
      mockPlugin.taskUpdateCoordinator.updateTaskState = jest
        .fn()
        .mockRejectedValue(new Error('test error'));

      editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });

  describe('getCurrentDateString', () => {
    it('should return date in YYYY-MM-DD format', () => {
      const now = new Date();
      const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      const result = editorController['getCurrentDateString']();

      expect(result).toBe(expected);
    });
  });

  describe('handleCycleTaskStateAtCursor', () => {
    it('should return true', () => {
      const result = editorController.handleCycleTaskStateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
    });

    it('should delegate to handleUpdateTaskCycleStateAtLine', () => {
      const spy = jest.spyOn(
        editorController,
        'handleUpdateTaskCycleStateAtLine' as any,
      );

      editorController.handleCycleTaskStateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(spy).toHaveBeenCalledWith(false, 0, mockEditor, mockView);
    });

    it('propagates availability from handleUpdateTaskCycleStateAtLine', () => {
      const spy = jest
        .spyOn(editorController, 'handleUpdateTaskCycleStateAtLine' as any)
        .mockReturnValue(false);

      const result = editorController.handleCycleTaskStateAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
      expect(spy).toHaveBeenCalledWith(true, 0, mockEditor, mockView);
    });
  });

  describe('handleToggleTaskStateAtCursor', () => {
    it('should return true on a task line', () => {
      const result = editorController.handleToggleTaskStateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
    });

    it('should delegate to handleUpdateTaskStateAtLine', () => {
      const spy = jest.spyOn(
        editorController,
        'handleUpdateTaskStateAtLine' as any,
      );

      editorController.handleToggleTaskStateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(spy).toHaveBeenCalledWith(false, 0, mockEditor, mockView);
    });

    it('propagates false from handleUpdateTaskStateAtLine on non-task lines', () => {
      const spy = jest
        .spyOn(editorController, 'handleUpdateTaskStateAtLine' as any)
        .mockReturnValue(false);

      const checking = editorController.handleToggleTaskStateAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      const executing = editorController.handleToggleTaskStateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(checking).toBe(false);
      expect(executing).toBe(false);
      expect(spy).toHaveBeenCalledWith(true, 0, mockEditor, mockView);
      expect(spy).toHaveBeenCalledWith(false, 0, mockEditor, mockView);
    });
  });

  describe('handleCopyTaskToTodayAtCursor - checking mode', () => {
    beforeEach(() => {
      mockIsDailyNotesPluginEnabledSync.mockReturnValue(true);
    });

    afterEach(() => {
      mockIsDailyNotesPluginEnabledSync.mockReturnValue(false);
    });

    it('should return false when vaultScanner is null', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleCopyTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(false);
    });

    it('should return false when line does not match task regex', () => {
      mockEditor.getLine = () => 'Just some text';

      const result = editorController.handleCopyTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(false);
    });

    it('should return true in checking mode when all preconditions pass', () => {
      const result = editorController.handleCopyTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(true);
    });
  });

  describe('handleMoveTaskToTodayAtCursor - checking mode', () => {
    beforeEach(() => {
      mockIsDailyNotesPluginEnabledSync.mockReturnValue(true);
    });

    afterEach(() => {
      mockIsDailyNotesPluginEnabledSync.mockReturnValue(false);
    });

    it('should return false when vaultScanner is null', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleMoveTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(false);
    });

    it('should return false when line does not match task regex', () => {
      mockEditor.getLine = () => 'Just some text';

      const result = editorController.handleMoveTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(false);
    });

    it('should return true in checking mode when all preconditions pass', () => {
      const result = editorController.handleMoveTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(true);
    });
  });

  describe('handleMigrateTaskToTodayAtCursor - checking mode', () => {
    beforeEach(() => {
      mockIsDailyNotesPluginEnabledSync.mockReturnValue(true);
    });

    afterEach(() => {
      mockIsDailyNotesPluginEnabledSync.mockReturnValue(false);
    });

    it('should return false when migrateToTodayState is not configured', () => {
      settings.migrateToTodayState = '';

      const result = editorController.handleMigrateTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(false);
    });

    it('should return false when vaultScanner is null', () => {
      settings.migrateToTodayState = 'DONE';
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleMigrateTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(false);
    });

    it('should return false when line does not match task regex', () => {
      settings.migrateToTodayState = 'DONE';
      mockEditor.getLine = () => 'Just some text';

      const result = editorController.handleMigrateTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(false);
    });

    it('should return true in checking mode when all preconditions pass', () => {
      settings.migrateToTodayState = 'DONE';

      const result = editorController.handleMigrateTaskToTodayAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(true);
    });
  });

  describe('transfer to today via TaskWriter.transferTask', () => {
    const mockTodayNote = {
      path: 'daily/2026-12-20.md',
      basename: '2026-12-20',
    };
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    beforeEach(() => {
      mockIsDailyNotesPluginEnabledSync.mockReturnValue(true);
      mockGetTodayDailyNote.mockClear();
      mockIsTaskOnTodayDailyNote.mockClear();
      mockShowReferenceRepairNotice.mockClear();
      mockGetTodayDailyNote.mockResolvedValue(mockTodayNote);
      mockIsTaskOnTodayDailyNote.mockReturnValue(false);
      settings.migrateToTodayState = 'DONE';
      mockEditor.setValue = jest.fn();
      mockPlugin.app.vault = {
        read: jest.fn().mockResolvedValue('Existing daily note.\n'),
        modify: jest.fn().mockResolvedValue(undefined),
        process: jest.fn().mockResolvedValue(undefined),
      };
    });

    afterEach(() => {
      mockIsDailyNotesPluginEnabledSync.mockReturnValue(false);
    });

    const getTransferMock = (): jest.Mock =>
      mockPlugin.taskEditor.transferTask as jest.Mock;

    it('copies to today through transferTask without vault.modify', async () => {
      const result = editorController.handleCopyTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(true);

      await flush();

      expect(mockGetTodayDailyNote).toHaveBeenCalledWith(mockPlugin.app);
      expect(mockIsTaskOnTodayDailyNote).toHaveBeenCalled();
      const transferTask = getTransferMock();
      expect(transferTask).toHaveBeenCalledTimes(1);
      expect(transferTask).toHaveBeenCalledWith(
        expect.objectContaining({ line: 0, path: 'test.md' }),
        mockTodayNote,
        'copy',
      );
      expect(Notice).toHaveBeenCalledWith('Task copied to today daily note');
      expect(mockPlugin.app.vault.modify).not.toHaveBeenCalled();
      expect(mockPlugin.app.vault.read).not.toHaveBeenCalled();
    });

    it('moves to today through transferTask without the deletion loop or setValue', async () => {
      const result = editorController.handleMoveTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(true);

      await flush();

      const transferTask = getTransferMock();
      expect(transferTask).toHaveBeenCalledTimes(1);
      expect(transferTask).toHaveBeenCalledWith(
        expect.objectContaining({ line: 0, path: 'test.md' }),
        mockTodayNote,
        'move',
      );
      expect(Notice).toHaveBeenCalledWith('Task moved to today daily note');
      expect(mockEditor.replaceRange).not.toHaveBeenCalled();
      expect(mockEditor.setValue).not.toHaveBeenCalled();
      expect(mockPlugin.app.vault.modify).not.toHaveBeenCalled();
    });

    it('migrates to today through transferTask without setValue', async () => {
      const result = editorController.handleMigrateTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(true);

      await flush();

      const transferTask = getTransferMock();
      expect(transferTask).toHaveBeenCalledTimes(1);
      expect(transferTask).toHaveBeenCalledWith(
        expect.objectContaining({ line: 0, path: 'test.md' }),
        mockTodayNote,
        'migrate',
      );
      expect(Notice).toHaveBeenCalledWith('Task migrated to today daily note');
      expect(mockEditor.setValue).not.toHaveBeenCalled();
      expect(mockPlugin.app.vault.modify).not.toHaveBeenCalled();
    });

    it('does not transfer when the task is already on the today note', async () => {
      mockIsTaskOnTodayDailyNote.mockReturnValue(true);

      const result = editorController.handleCopyTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );
      expect(result).toBe(true);

      await flush();

      const transferTask = getTransferMock();
      expect(transferTask).not.toHaveBeenCalled();
      expect(Notice).toHaveBeenCalledWith(
        'Task is already on today daily note',
      );
      expect(mockPlugin.app.vault.modify).not.toHaveBeenCalled();
    });

    it('cleans the slash command before transfer and re-parses the cleaned line', async () => {
      const lines = ['TODO Test task text /high'];
      const slashEditor: any = {
        getLine: (index: number) => lines[index] ?? '',
        lineCount: () => lines.length,
        getCursor: () => ({ line: 0, ch: 24 }),
        getValue: () => lines.join('\n'),
        replaceRange: jest.fn((text: string, from: any, to: any) =>
          emulateEditorReplaceRange(lines, text, from, to),
        ),
        setValue: jest.fn(),
        setCursor: jest.fn(),
        setSelection: jest.fn(),
      };

      const result = editorController.handleCopyTaskToTodayAtCursor(
        false,
        slashEditor,
        mockView as any,
      );
      expect(result).toBe(true);

      await flush();

      const transferTask = getTransferMock();
      expect(transferTask).toHaveBeenCalledTimes(1);
      expect(slashEditor.replaceRange.mock.invocationCallOrder[0]).toBeLessThan(
        transferTask.mock.invocationCallOrder[0],
      );

      expect(slashEditor.getLine(0)).toBe('TODO Test task text');
      const passedTask = transferTask.mock.calls[0][0];
      expect(passedTask.line).toBe(0);
      expect(passedTask.path).toBe('test.md');
      expect(passedTask.text).not.toContain('/high');
      expect(passedTask.text).toContain('Test task text');
      expect(transferTask).toHaveBeenCalledWith(
        expect.objectContaining({ line: 0 }),
        mockTodayNote,
        'copy',
      );
    });

    it('maps a destination-failed result to the per-action failure notice', async () => {
      const transferTask = getTransferMock();
      transferTask.mockResolvedValueOnce({
        status: 'destination-failed',
        reason: 'write failed',
      });

      editorController.handleCopyTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );
      await flush();

      expect(transferTask).toHaveBeenCalledTimes(1);
      expect(Notice).toHaveBeenCalledWith('Failed to copy task to today');
    });

    it('routes a partial-references result through the shared repair notice', async () => {
      const transferTask = getTransferMock();
      transferTask.mockResolvedValueOnce({
        status: 'partial-references',
        referenceRepairs: [
          { failed: ['link-a', 'link-b'] },
          { failed: ['link-c'] },
        ],
        unreadablePaths: ['notes/missing.md'],
      });

      editorController.handleMoveTaskToTodayAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );
      await flush();

      expect(transferTask).toHaveBeenCalledWith(
        expect.any(Object),
        mockTodayNote,
        'move',
      );
      expect(mockShowReferenceRepairNotice).toHaveBeenCalledTimes(1);
      const repairCall = mockShowReferenceRepairNotice.mock.calls[0];
      expect(repairCall[0]).toBe(mockPlugin.taskEditor);
      expect(repairCall[1]).toBe(3);
      expect(repairCall[2]).toEqual(['notes/missing.md']);
      expect(repairCall[3]).toBeFalsy();
      expect(Notice).not.toHaveBeenCalledWith('Task moved to today daily note');
    });

    it.each([
      [
        'already-there',
        { status: 'already-there' },
        'Task is already on today daily note',
      ],
      [
        'stale-source',
        { status: 'stale-source', reason: 'stale' },
        'Task has changed; please try again',
      ],
      [
        'partial',
        { status: 'partial', reason: 'partial' },
        'Task copied, but the original could not be updated',
      ],
    ])(
      'maps the %s transfer result to its notice',
      async (_label, result, expectedNotice) => {
        const transferTask = getTransferMock();
        transferTask.mockResolvedValueOnce(result);

        editorController.handleCopyTaskToTodayAtCursor(
          false,
          mockEditor as any,
          mockView as any,
        );
        await flush();

        expect(transferTask).toHaveBeenCalledTimes(1);
        expect(Notice).toHaveBeenCalledWith(expectedNotice);
      },
    );
  });
});
