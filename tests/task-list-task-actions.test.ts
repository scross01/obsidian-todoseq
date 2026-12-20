/** @jest-environment jsdom */
jest.mock('../src/view/components/task-context-menu', () => ({
  TaskContextMenu: class {},
}));
jest.mock('../src/utils/daily-note-utils', () => ({
  getTodayDailyNote: jest.fn(),
  isTaskOnTodayDailyNote: jest.fn(),
}));

import { Notice } from 'obsidian';
import { TaskListTaskActions } from '../src/view/task-list/task-list-task-actions';
import {
  getTodayDailyNote,
  isTaskOnTodayDailyNote,
} from '../src/utils/daily-note-utils';
import { createBaseTask } from './helpers/test-helper';
import type { Task } from '../src/types/task';
import type { TFile } from 'obsidian';
import type TodoTracker from '../src/main';

describe('TaskListTaskActions page transfer', () => {
  let transferTask: jest.Mock;
  let actions: TaskListTaskActions;
  let task: Task;
  let target: TFile;

  beforeEach(() => {
    (Notice as unknown as { instances?: unknown[] }).instances = [];
    transferTask = jest.fn().mockResolvedValue({ status: 'success' });
    const plugin = {
      taskEditor: { transferTask },
      app: {},
    } as unknown as TodoTracker;
    actions = new TaskListTaskActions({
      getPlugin: () => plugin,
      getCoordinator: () => null,
      getStateManager: () => ({}) as never,
      getTaskStateManager: () =>
        ({ findTaskByPathAndLine: () => undefined }) as never,
    });
    task = createBaseTask({
      path: 'notes/source.md',
      line: 2,
      rawText: '- [ ] TODO Water the plants',
    });
    target = { path: 'notes/other.md', basename: 'Other' } as unknown as TFile;
  });

  const messages = (): string[] =>
    (
      (Notice as unknown as { instances?: Array<{ message: string }> })
        .instances ?? []
    ).map((instance) => instance.message);

  it('moves a task to the chosen page', async () => {
    await actions.moveTaskToPage(task, target);

    expect(transferTask).toHaveBeenCalledWith(task, target, 'move');
    expect(messages()).toContain('Task moved to Other');
  });

  it('reports a task that is already in the chosen note', async () => {
    transferTask.mockResolvedValue({ status: 'already-there' });

    await actions.moveTaskToPage(task, target);

    expect(messages()).toContain('Task is already in this note');
  });

  it('reports a destination that could not be written', async () => {
    transferTask.mockResolvedValue({ status: 'destination-failed' });

    await actions.moveTaskToPage(task, target);

    expect(messages()).toContain('Failed to write to Other');
  });

  it('keeps the today wording unchanged', async () => {
    (getTodayDailyNote as jest.Mock).mockResolvedValue({
      path: 'notes/today.md',
      basename: 'today',
    });
    (isTaskOnTodayDailyNote as jest.Mock).mockReturnValue(false);
    transferTask.mockResolvedValue({ status: 'success' });

    await actions.moveTaskToToday(task);

    expect(transferTask).toHaveBeenCalledWith(
      task,
      expect.objectContaining({ path: 'notes/today.md' }),
      'move',
    );
    expect(messages()).toContain('Task moved to today daily note');
  });

  it('copies a task to the chosen page', async () => {
    await actions.copyTaskToPage(task, target);

    expect(transferTask).toHaveBeenCalledWith(task, target, 'copy');
    expect(messages()).toContain('Task copied to Other');
  });

  it('migrates a task to the chosen page', async () => {
    await actions.migrateTaskToPage(task, target);

    expect(transferTask).toHaveBeenCalledWith(task, target, 'migrate');
    expect(messages()).toContain('Task migrated to Other');
  });

  it('reports a copied task that is already in the chosen note', async () => {
    transferTask.mockResolvedValue({ status: 'already-there' });

    await actions.copyTaskToPage(task, target);

    expect(messages()).toContain('Task is already in this note');
  });

  it('reports a migrate destination that could not be written', async () => {
    transferTask.mockResolvedValue({ status: 'destination-failed' });

    await actions.migrateTaskToPage(task, target);

    expect(messages()).toContain('Failed to write to Other');
  });

  it('reports a missing writer', async () => {
    const plugin = { taskEditor: null, app: {} } as unknown as TodoTracker;
    const noWriter = new TaskListTaskActions({
      getPlugin: () => plugin,
      getCoordinator: () => null,
      getStateManager: () => ({}) as never,
      getTaskStateManager: () => ({}) as never,
    });

    await noWriter.moveTaskToPage(task, target);

    expect(messages()).toContain('Failed to write task');
  });
});
