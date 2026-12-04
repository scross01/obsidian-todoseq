import { Notice } from 'obsidian';
import { EditorController } from '../src/services/editor-controller';
import { TaskParser } from '../src/parser/task-parser';

jest.mock('obsidian', () => ({
  ...jest.requireActual('obsidian'),
  Notice: jest.fn(),
}));
import { TodoTrackerSettings } from '../src/settings/settings-types';
import {
  createBaseSettings,
  createTestKeywordManager,
} from './helpers/test-helper';

describe('Editor Controller - Task State Methods', () => {
  let editorController: EditorController;
  let mockPlugin: any;
  let mockEditor: any;
  let mockView: any;
  let settings: TodoTrackerSettings;

  beforeEach(() => {
    (Notice as unknown as jest.Mock).mockClear();
    settings = createBaseSettings({
      languageCommentSupport: false,
      additionalInactiveKeywords: [],
      // Add transition settings to ensure proper state transitions
      stateTransitions: {
        defaultInactive: 'TODO',
        defaultActive: 'DOING',
        defaultCompleted: 'DONE',
        transitionStatements: ['WAIT -> IN-PROGRESS'],
      },
    });

    const keywordManager = createTestKeywordManager(settings);

    mockPlugin = {
      getVaultScanner: () => ({
        getParser: () => {
          const parser = TaskParser.create(keywordManager, null);
          return parser;
        },
      }),
      taskUpdateCoordinator: {
        updateTask: jest.fn().mockResolvedValue({}),
        updateTaskState: jest.fn().mockResolvedValue({}),
        updateTaskByPath: jest.fn().mockResolvedValue({}),
      },
      taskEditor: {
        updateTaskState: jest.fn().mockResolvedValue({}),
      },
      refreshVisibleEditorDecorations: jest.fn(),
      settings,
    };

    editorController = new EditorController(mockPlugin, keywordManager);

    mockEditor = {
      getLine: (lineNumber: number) => {
        const lines = [
          'TODO Test task',
          'DOING Test task',
          'WAIT Test task',
          'DONE Test task',
        ];
        return lines[lineNumber] || '';
      },
      getCursor: () => ({ line: 0, ch: 0 }),
      setCursor: jest.fn(),
      setSelection: jest.fn(),
      replaceRange: jest.fn(),
    };

    mockView = {
      file: { path: 'test.md' },
    };
  });

  describe('parseTaskFromLine', () => {
    it('should parse a valid task from line', () => {
      const task = editorController.parseTaskFromLine(
        'TODO Test task',
        0,
        'test.md',
      );

      expect(task).not.toBeNull();
      if (task) {
        expect(task.state).toBe('TODO');
        expect(task.text).toContain('Test task');
      }
    });

    it('should return null when parser is not available', () => {
      mockPlugin.getVaultScanner = () => null;

      const task = editorController.parseTaskFromLine(
        'TODO Test task',
        0,
        'test.md',
      );

      expect(task).toBeNull();
    });
  });

  describe('handleUpdateTaskStateAtLine', () => {
    it('should return false when vault scanner is not available', async () => {
      mockPlugin.getVaultScanner = () => null;

      const result = await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return false for non-task lines', async () => {
      mockEditor.getLine = () => 'This is not a task line';

      const result = await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should return true when checking on valid task line', async () => {
      const result = await editorController.handleUpdateTaskStateAtLine(
        true,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(mockPlugin.taskEditor.updateTaskState).not.toHaveBeenCalled();
    });

    it('should cycle task state using NEXT_STATE when no new state provided', () => {
      editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      // With unified architecture, all updates go through coordinator
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalled();
    });

    it('should set specific task state when newState is provided', () => {
      editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'DOING',
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalledWith(
        expect.any(String), // path
        expect.any(Number), // line
        'DOING',
        'editor',
        undefined,
      );
    });

    it('should handle footnote tasks correctly', async () => {
      mockEditor.getLine = () => '[^1]: TODO Test footnote task';

      await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalled();
    });

    it('should call taskUpdateCoordinator.updateTaskByPath to handle all updates', async () => {
      await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalled();
    });

    it('strips a trailing /toggle token before parsing for update', async () => {
      mockEditor.getLine = () => 'TODO AAA /toggle';
      mockEditor.getCursor = () => ({ line: 0, ch: 0 });

      await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalledWith('test.md', 0, 'DOING', 'editor', undefined);
      // replaceRange was asked to rewrite the line without the slash token
      expect(mockEditor.replaceRange).toHaveBeenCalledWith(
        'TODO AAA',
        { line: 0, ch: 0 },
        { line: 0, ch: 16 },
      );
    });

    it('strips a partial /tog token even when the cursor is not on it', async () => {
      mockEditor.getLine = () => 'TODO AAA /tog';
      // Cursor stays at start of line — trailing strip still applies
      mockEditor.getCursor = () => ({ line: 0, ch: 0 });

      await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(mockEditor.replaceRange).toHaveBeenCalledWith(
        'TODO AAA',
        { line: 0, ch: 0 },
        { line: 0, ch: 13 },
      );
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalled();
    });

    it('does not cursor-clean a mid-line slash when the cursor is on another line', async () => {
      // Date-line resolution can point lineNumber at the parent task while the
      // cursor stays on the SCHEDULED line below. A coincidental /-word at the
      // cursor column on the task line must not be deleted.
      mockEditor.getLine = (n: number) =>
        n === 0 ? 'TODO keep /this mid-line' : 'SCHEDULED: <2026-01-01>';
      mockEditor.getCursor = () => ({ line: 1, ch: 10 });

      await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      // No cursor-based rewrite of line 0 (only possible trailing strip is a no-op)
      expect(mockEditor.replaceRange).not.toHaveBeenCalled();
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalled();
    });

    it('removes a slash word under the cursor before update', async () => {
      mockEditor.getLine = () => 'TODO AAA /toggle';
      // Cursor inside /toggle
      mockEditor.getCursor = () => ({ line: 0, ch: 12 });

      await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(mockEditor.replaceRange).toHaveBeenCalledWith(
        'TODO AAA',
        { line: 0, ch: 0 },
        { line: 0, ch: 16 },
      );
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalled();
    });

    it('surfaces a failed toggle write as a Notice', async () => {
      mockPlugin.taskUpdateCoordinator.updateTaskByPath.mockResolvedValueOnce({
        status: 'failed',
        reason: 'Could not verify the task row before writing.',
      });

      await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(Notice).toHaveBeenCalledWith(
        'Could not verify the task row before writing.',
      );
    });

    it('surfaces a not-found toggle write as a Notice', async () => {
      mockPlugin.taskUpdateCoordinator.updateTaskByPath.mockResolvedValueOnce({
        status: 'not-found',
      });

      await editorController.handleUpdateTaskStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(Notice).toHaveBeenCalledWith('Failed to update task');
    });
  });

  describe('handleUpdateTaskCycleStateAtLine', () => {
    it('should return false when vault scanner is not available', async () => {
      mockPlugin.getVaultScanner = () => null;

      const result = await editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('should always be available when checking', async () => {
      const result = await editorController.handleUpdateTaskCycleStateAtLine(
        true,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
    });

    it('should use CYCLE_TASK_STATE for existing tasks', async () => {
      await editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskState,
      ).toHaveBeenCalled();
    });

    it('should create new task with TODO state for non-task lines', async () => {
      mockEditor.getLine = () => '- This is a normal line';

      await editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskState,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          state: '',
          text: 'This is a normal line',
          listMarker: '- ',
          rawText: '- This is a normal line',
        }),
        'TODO',
        'editor',
      );
    });

    it('strips a trailing /cycle token before cycling a non-task line', async () => {
      mockEditor.getLine = () => '- plain item /cycle';
      mockEditor.getCursor = () => ({ line: 0, ch: 0 });

      await editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(mockEditor.replaceRange).toHaveBeenCalledWith(
        '- plain item',
        { line: 0, ch: 0 },
        { line: 0, ch: 19 },
      );
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskState,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          state: '',
          rawText: '- plain item',
          text: 'plain item',
        }),
        'TODO',
        'editor',
      );
    });

    it('strips a partial /cycl token before cycling an existing task', async () => {
      mockEditor.getLine = () => 'TODO Test task /cycl';
      mockEditor.getCursor = () => ({ line: 0, ch: 0 });

      await editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      expect(mockEditor.replaceRange).toHaveBeenCalledWith(
        'TODO Test task',
        { line: 0, ch: 0 },
        { line: 0, ch: 20 },
      );
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskState,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          state: 'TODO',
          rawText: 'TODO Test task',
          text: 'Test task',
        }),
        'DOING',
        'editor',
      );
    });

    it('surfaces a failed keywordless cycle write as a Notice', async () => {
      mockEditor.getLine = () => '- This is a normal line';
      mockPlugin.taskUpdateCoordinator.updateTaskState.mockResolvedValueOnce({
        status: 'failed',
        reason: 'Could not verify the task row before writing.',
      });

      await editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(Notice).toHaveBeenCalledWith(
        'Could not verify the task row before writing.',
      );
    });

    it('should set specific state when newState parameter is provided', async () => {
      await editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
        'WAIT',
      );

      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskState,
      ).toHaveBeenCalledWith(expect.anything(), 'WAIT', 'editor');
    });

    it('should handle WAIT keyword by cycling to IN-PROGRESS', async () => {
      mockEditor.getLine = () => 'WAIT Test waiting task';

      await editorController.handleUpdateTaskCycleStateAtLine(
        false,
        0,
        mockEditor as any,
        mockView as any,
      );

      // WAIT -> IN-PROGRESS according to CYCLE_TASK_STATE
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskState,
      ).toHaveBeenCalledWith(expect.anything(), 'IN-PROGRESS', 'editor');
    });
  });

  describe('cursor handler methods', () => {
    it('handleCycleTaskStateAtCursor should return true', () => {
      const result = editorController.handleCycleTaskStateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
    });

    it('handleCycleTaskStateAtCursor stays available on non-task lines', () => {
      mockEditor.getLine = () => '- This is a normal line';

      const checking = editorController.handleCycleTaskStateAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );
      const executing = editorController.handleCycleTaskStateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(checking).toBe(true);
      expect(executing).toBe(true);
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskState,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ state: '', text: 'This is a normal line' }),
        'TODO',
        'editor',
      );
    });

    it('handleCycleTaskStateAtCursor returns false when vault scanner is missing', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleCycleTaskStateAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('handleToggleTaskStateAtCursor should return true on a task line', () => {
      const result = editorController.handleToggleTaskStateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalled();
    });

    it('handleToggleTaskStateAtCursor returns false on non-task lines', () => {
      mockEditor.getLine = () => '- This is a normal line';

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
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).not.toHaveBeenCalled();
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskState,
      ).not.toHaveBeenCalled();
    });

    it('handleToggleTaskStateAtCursor returns false when vault scanner is missing', () => {
      mockPlugin.getVaultScanner = () => null;

      const result = editorController.handleToggleTaskStateAtCursor(
        true,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(false);
    });

    it('handleAddScheduledDateAtCursor should delegate to handleAddDateAtLine', () => {
      const mockHandleAddDateAtLine = jest.spyOn(
        editorController as any,
        'handleAddDateAtLine',
      );
      mockHandleAddDateAtLine.mockReturnValue(true);

      const result = editorController.handleAddScheduledDateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(mockHandleAddDateAtLine).toHaveBeenCalled();
    });

    it('handleAddDeadlineDateAtCursor should delegate to handleAddDateAtLine', () => {
      const mockHandleAddDateAtLine = jest.spyOn(
        editorController as any,
        'handleAddDateAtLine',
      );
      mockHandleAddDateAtLine.mockReturnValue(true);

      const result = editorController.handleAddDeadlineDateAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(result).toBe(true);
      expect(mockHandleAddDateAtLine).toHaveBeenCalled();
    });

    it('priority cursor handlers should delegate to handleSetPriorityAtCursor', async () => {
      const mockHandleSetPriorityAtCursor = jest.spyOn(
        editorController as any,
        'handleSetPriorityAtCursor',
      );
      mockHandleSetPriorityAtCursor.mockResolvedValue(true);

      const resultHigh = await editorController.handleSetPriorityHighAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      const resultMed = await editorController.handleSetPriorityMediumAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      const resultLow = await editorController.handleSetPriorityLowAtCursor(
        false,
        mockEditor as any,
        mockView as any,
      );

      expect(resultHigh).toBe(true);
      expect(resultMed).toBe(true);
      expect(resultLow).toBe(true);
      expect(mockHandleSetPriorityAtCursor).toHaveBeenCalledTimes(3);
    });
  });

  describe('date handling methods', () => {
    describe('findExistingDateLine', () => {
      it('should find existing date line after task', () => {
        mockEditor = {
          getLine: (lineNumber: number) => {
            const lines = [
              'TODO Test task',
              'SCHEDULED: <2023-12-31>',
              'DEADLINE: <2024-01-15>',
            ];
            return lines[lineNumber] || '';
          },
          lineCount: () => 3,
        };

        const result = editorController['findExistingDateLine'](
          mockEditor as any,
          0,
          'SCHEDULED',
        );

        expect(result).toBe(1);
      });

      it('should return null when date line not found', () => {
        mockEditor = {
          getLine: (lineNumber: number) => {
            const lines = ['TODO Test task', 'Some other content'];
            return lines[lineNumber] || '';
          },
          lineCount: () => 2,
        };

        const result = editorController['findExistingDateLine'](
          mockEditor as any,
          0,
          'SCHEDULED',
        );

        expect(result).toBeNull();
      });

      it('should skip empty lines when searching for date', () => {
        mockEditor = {
          getLine: (lineNumber: number) => {
            const lines = ['TODO Test task', '', '', 'SCHEDULED: <2023-12-31>'];
            return lines[lineNumber] || '';
          },
          lineCount: () => 4,
        };

        const result = editorController['findExistingDateLine'](
          mockEditor as any,
          0,
          'SCHEDULED',
        );

        expect(result).toBe(3);
      });
    });

    describe('moveCursorToDateLine', () => {
      it('should move cursor to date line and select date', () => {
        mockEditor = {
          getLine: (lineNumber: number) => 'SCHEDULED: <2023-12-31>',
          setCursor: jest.fn(),
          setSelection: jest.fn(),
        };

        editorController['moveCursorToDateLine'](mockEditor as any, 1);

        expect(mockEditor.setCursor).toHaveBeenCalled();
        expect(mockEditor.setSelection).toHaveBeenCalled();
      });
    });

    describe('handleUpdateTaskStateAtLine - table cell tasks', () => {
      it('should use provided cellIndex to find the correct table cell', async () => {
        mockEditor.getLine = () => '| TODO task one | TODO task two |';
        mockEditor.getCursor = () => ({ line: 0, ch: 0 });
        mockView.file = { path: 'test.md' };

        await editorController.handleUpdateTaskStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
          'DOING',
          1,
        );

        expect(
          mockPlugin.taskUpdateCoordinator.updateTask,
        ).toHaveBeenCalledWith(
          expect.objectContaining({
            task: expect.objectContaining({
              path: expect.any(String),
              line: expect.any(Number),
              isTableTask: true,
              tableCell: { cellIndex: 1 },
            }),
            type: 'state',
            source: 'editor',
            newState: 'DOING',
          }),
        );
      });

      it('should return true for table row when checking with cellIndex', async () => {
        mockEditor.getLine = () => '| TODO task |';
        mockView.file = { path: 'test.md' };

        const result = await editorController.handleUpdateTaskStateAtLine(
          true,
          0,
          mockEditor as any,
          mockView as any,
          'DOING',
          0,
        );

        expect(result).toBe(true);
      });

      it('shows the reason when a table state update returns failed', async () => {
        mockEditor.getLine = () => '| TODO task |';
        mockView.file = { path: 'test.md' };
        mockPlugin.taskUpdateCoordinator.updateTask.mockResolvedValueOnce({
          status: 'failed',
          reason: 'Could not verify the task row before writing.',
        });

        await editorController.handleUpdateTaskStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
          'DOING',
          0,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(Notice).toHaveBeenCalledWith(
          'Could not verify the task row before writing.',
        );
      });

      it('does not duplicate coordinator refusal feedback for table state updates', async () => {
        mockEditor.getLine = () => '| TODO task |';
        mockView.file = { path: 'test.md' };
        mockPlugin.taskUpdateCoordinator.updateTask.mockResolvedValueOnce({
          status: 'refused',
          reasons: [],
        });

        await editorController.handleUpdateTaskStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
          'DONE',
          0,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(Notice).not.toHaveBeenCalled();
      });
    });

    describe('handleUpdateTaskCycleStateAtLine - table cell tasks', () => {
      it('should handle table cell tasks with cursor in correct cell', async () => {
        mockEditor.getLine = () => '| TODO task |';
        mockEditor.getCursor = () => ({ line: 0, ch: 5 });
        mockView.file = { path: 'test.md' };

        await editorController.handleUpdateTaskCycleStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
        );

        expect(
          mockPlugin.taskUpdateCoordinator.updateTaskState,
        ).toHaveBeenCalled();
      });

      it('should handle table cell tasks when cursor is not in any cell', async () => {
        mockEditor.getLine = () => '| TODO task one | TODO task two |';
        mockEditor.getCursor = () => ({ line: 0, ch: 0 });
        mockView.file = { path: 'test.md' };

        await editorController.handleUpdateTaskCycleStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
        );

        expect(
          mockPlugin.taskUpdateCoordinator.updateTaskState,
        ).toHaveBeenCalled();
      });

      it('shows a returned failure from a table cycle', async () => {
        mockEditor.getLine = () => '| TODO task |';
        mockEditor.getCursor = () => ({ line: 0, ch: 5 });
        mockView.file = { path: 'test.md' };
        mockPlugin.taskUpdateCoordinator.updateTaskState.mockResolvedValueOnce({
          status: 'failed',
          reason: 'Could not verify the task row before writing.',
        });

        await editorController.handleUpdateTaskCycleStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(Notice).toHaveBeenCalledWith(
          'Could not verify the task row before writing.',
        );
      });

      it('stays quiet for an applied table cycle', async () => {
        mockEditor.getLine = () => '| TODO task |';
        mockEditor.getCursor = () => ({ line: 0, ch: 5 });
        mockView.file = { path: 'test.md' };
        mockPlugin.taskUpdateCoordinator.updateTaskState.mockResolvedValueOnce({
          status: 'applied',
        });

        await editorController.handleUpdateTaskCycleStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(Notice).not.toHaveBeenCalled();
      });

      it('shows the fallback when a table cycle rejects', async () => {
        mockEditor.getLine = () => '| TODO task |';
        mockEditor.getCursor = () => ({ line: 0, ch: 5 });
        mockView.file = { path: 'test.md' };
        mockPlugin.taskUpdateCoordinator.updateTaskState.mockRejectedValueOnce(
          new Error('write failed'),
        );

        await editorController.handleUpdateTaskCycleStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(Notice).toHaveBeenCalledWith('Failed to update task');
      });

      it('should preserve inline recurrence metadata from the cell', async () => {
        mockEditor.getLine = () =>
          '| TODO task<br>SCHEDULED: <2026-03-10 Tue .+1d -3d> | keep |';
        mockEditor.getCursor = () => ({ line: 0, ch: 5 });
        mockView.file = { path: 'test.md' };

        await editorController.handleUpdateTaskCycleStateAtLine(
          false,
          0,
          mockEditor as any,
          mockView as any,
        );

        const [task] =
          mockPlugin.taskUpdateCoordinator.updateTaskState.mock.calls[0];
        expect(task.text).toBe('task');
        expect(task.scheduledDateRepeat).toEqual({
          type: '.+',
          unit: 'd',
          value: 1,
          raw: '.+1d',
        });
        expect(task.scheduledWarningPeriod).toEqual({
          value: 3,
          unit: 'd',
          isFirstOnly: false,
        });
      });
    });
  });
});
