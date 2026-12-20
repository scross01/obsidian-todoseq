/**
 * @jest-environment jsdom
 */

import type { App } from 'obsidian';
import type { Task } from '../src/types/task';
import type { TaskDependencyManager } from '../src/services/task-dependency-manager';
import type { TaskStateManager } from '../src/services/task-state-manager';
import type { TaskUpdateCoordinator } from '../src/services/task-update-coordinator';
import type { TaskWriter } from '../src/services/task-writer';
import {
  addBlockerFromClipboard,
  copyTaskAnchor,
  copyTaskId,
  findClipboardDependency,
  type IdentityActionDeps,
} from '../src/services/task-identity-actions';
import { createBaseTask } from './helpers/test-helper';

describe('task identity actions', () => {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'clipboard',
  );

  const setClipboard = (clipboard: { readText: jest.Mock } | undefined) => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: clipboard,
    });
  };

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

  describe('copyTaskId', () => {
    it('copies the ensured ID', async () => {
      const writer = {
        ensureTaskId: jest
          .fn()
          .mockResolvedValue({ status: 'success', identity: 'dep-1' }),
      } as unknown as TaskWriter;
      const writeText = jest.fn().mockResolvedValue(undefined);
      setClipboard({ writeText, readText: jest.fn() } as never);

      await expect(copyTaskId(writer, createBaseTask())).resolves.toEqual({
        status: 'success',
        message: 'Task ID copied',
      });
      expect(writeText).toHaveBeenCalledWith('dep-1');
    });

    it('reports a clipboard rejection without losing the saved ID', async () => {
      const writer = {
        ensureTaskId: jest
          .fn()
          .mockResolvedValue({ status: 'success', identity: 'dep-1' }),
      } as unknown as TaskWriter;
      setClipboard({
        writeText: jest.fn().mockRejectedValue(new Error('denied')),
        readText: jest.fn(),
      } as never);

      await expect(copyTaskId(writer, createBaseTask())).resolves.toEqual({
        status: 'success',
        message: 'Task ID saved, but copying to the clipboard failed',
      });
    });

    it('fails when no ID could be created', async () => {
      const writer = {
        ensureTaskId: jest
          .fn()
          .mockResolvedValue({ status: 'failed', reason: 'read-only vault' }),
      } as unknown as TaskWriter;

      await expect(copyTaskId(writer, createBaseTask())).resolves.toEqual({
        status: 'failed',
        message: 'read-only vault',
      });
    });
  });

  describe('copyTaskAnchor', () => {
    it('copies the ensured anchor link', async () => {
      const writer = {
        ensureBlockAnchor: jest.fn().mockResolvedValue({
          status: 'success',
          link: '[[notes/source#^block]]',
        }),
      } as unknown as TaskWriter;
      const writeText = jest.fn().mockResolvedValue(undefined);
      setClipboard({ writeText, readText: jest.fn() } as never);

      await expect(
        copyTaskAnchor(writer, createBaseTask({ path: 'notes/source.md' })),
      ).resolves.toEqual({
        status: 'success',
        message: 'Task anchor link copied',
      });
      expect(writeText).toHaveBeenCalledWith('[[notes/source#^block]]');
    });

    it.each([
      ['table cells', { isTableTask: true }],
      ['Org files', { path: 'notes/tree.org' }],
      ['code comments', { sourceFormat: 'code-comment' as const }],
    ])('explains the Markdown-only limit for %s', async (_name, overrides) => {
      const ensureBlockAnchor = jest.fn();
      const writer = { ensureBlockAnchor } as unknown as TaskWriter;

      await expect(
        copyTaskAnchor(writer, createBaseTask(overrides)),
      ).resolves.toEqual({
        status: 'failed',
        message: 'Block anchors are available for Markdown tasks only',
      });
      expect(ensureBlockAnchor).not.toHaveBeenCalled();
    });
  });

  describe('findClipboardDependency', () => {
    const target = createBaseTask({
      path: 'notes/source.md',
      line: 1,
      id: 'dep-1',
    });
    const deps = (): IdentityActionDeps =>
      ({
        writer: {} as TaskWriter,
        app: {
          metadataCache: {
            getFirstLinkpathDest: jest.fn().mockReturnValue(null),
          },
        } as unknown as App,
        taskStateManager: {
          getTasks: () => [target],
        } as unknown as TaskStateManager,
      }) satisfies IdentityActionDeps;

    it('returns a copied ID that resolves to one task', async () => {
      setClipboard({
        readText: jest.fn().mockResolvedValue('dep-1'),
        writeText: jest.fn(),
      } as never);

      await expect(
        findClipboardDependency(deps(), createBaseTask()),
      ).resolves.toBe('dep-1');
    });

    it.each([
      ['an empty clipboard', ''],
      ['a bare anchor', '^block'],
      ['several references', 'dep-1 dep-2'],
      ['an ID that matches no task', 'missing-id'],
    ])('returns null for %s', async (_name, text) => {
      setClipboard({
        readText: jest.fn().mockResolvedValue(text),
        writeText: jest.fn(),
      } as never);

      await expect(
        findClipboardDependency(deps(), createBaseTask()),
      ).resolves.toBeNull();
    });

    it('returns null when the clipboard cannot be read', async () => {
      setClipboard({
        readText: jest.fn().mockRejectedValue(new Error('denied')),
        writeText: jest.fn(),
      } as never);

      await expect(
        findClipboardDependency(deps(), createBaseTask()),
      ).resolves.toBeNull();
    });
  });

  describe('addBlockerFromClipboard', () => {
    const target = createBaseTask({
      path: 'notes/source.md',
      line: 1,
      id: 'dep-1',
    });
    const makeDeps = (
      updateTaskDependency = jest.fn().mockResolvedValue({ status: 'applied' }),
    ): IdentityActionDeps => ({
      writer: {} as TaskWriter,
      app: {
        metadataCache: {
          getFirstLinkpathDest: jest.fn().mockReturnValue(null),
        },
      } as unknown as App,
      taskStateManager: {
        getTasks: () => [target],
      } as unknown as TaskStateManager,
      coordinator: { updateTaskDependency } as unknown as TaskUpdateCoordinator,
    });

    it('adds the captured reference', async () => {
      const updateTaskDependency = jest
        .fn()
        .mockResolvedValue({ status: 'applied' });
      const task = createBaseTask();

      await expect(
        addBlockerFromClipboard(makeDeps(updateTaskDependency), task, 'dep-1'),
      ).resolves.toEqual({ status: 'success', message: 'Blocker added' });
      expect(updateTaskDependency).toHaveBeenCalledWith(task, 'add', ['dep-1']);
    });

    it('fails when the dependency coordinator is unavailable', async () => {
      const deps = makeDeps();
      deps.coordinator = null;

      await expect(
        addBlockerFromClipboard(deps, createBaseTask(), 'dep-1'),
      ).resolves.toEqual({
        status: 'failed',
        message: 'Dependency updates are not ready yet',
      });
    });

    it('fails when the reference does not resolve to exactly one task', async () => {
      await expect(
        addBlockerFromClipboard(makeDeps(), createBaseTask(), 'missing-id'),
      ).resolves.toEqual({
        status: 'failed',
        message: 'Dependency does not resolve to exactly one task',
      });
    });

    it('surfaces the coordinator reason', async () => {
      const deps = makeDeps(
        jest.fn().mockResolvedValue({ status: 'failed', reason: 'cycle' }),
      );

      await expect(
        addBlockerFromClipboard(deps, createBaseTask(), 'dep-1'),
      ).resolves.toEqual({ status: 'failed', message: 'cycle' });
    });

    it('falls back when the coordinator gives no reason', async () => {
      const deps = makeDeps(jest.fn().mockResolvedValue({ status: 'failed' }));

      await expect(
        addBlockerFromClipboard(deps, createBaseTask(), 'dep-1'),
      ).resolves.toEqual({
        status: 'failed',
        message: 'Failed to add the blocker',
      });
    });
  });
});
