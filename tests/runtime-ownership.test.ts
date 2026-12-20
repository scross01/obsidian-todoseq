/**
 * Runtime ownership: settings carry only persisted configuration, and one
 * replacement point installs a new KeywordManager into every holder.
 */

import TodoTracker from '../src/main';
import { TaskStateManager } from '../src/services/task-state-manager';
import { KeywordManager } from '../src/utils/keyword-manager';
import { Search } from '../src/search/search';
import { TFile } from 'obsidian';
import {
  createBaseSettings,
  createBaseTask,
  createTestKeywordManager,
} from './helpers/test-helper';

function createPlugin(): TodoTracker {
  return new TodoTracker({} as never, {} as never);
}

describe('runtime ownership', () => {
  it('installs a replaced KeywordManager into every holder by identity', () => {
    const plugin = createPlugin();
    const initial = createTestKeywordManager();
    plugin.keywordManager = initial;
    plugin.taskStateManager = new TaskStateManager(initial);
    const coordinator = { setKeywordManager: jest.fn() };
    const writer = { updateKeywordManager: jest.fn() };
    const archive = { updateKeywordManager: jest.fn() };
    plugin.taskUpdateCoordinator = coordinator as never;
    plugin.taskEditor = writer as never;
    plugin.archiveService = archive as never;

    const next = new KeywordManager(createBaseSettings());
    plugin.replaceKeywordManager(next);

    expect(plugin.keywordManager).toBe(next);
    expect(plugin.taskStateManager.getKeywordManager()).toBe(next);
    expect(coordinator.setKeywordManager).toHaveBeenCalledWith(next);
    expect(writer.updateKeywordManager).toHaveBeenCalledWith(next);
    expect(archive.updateKeywordManager).toHaveBeenCalledWith(next);
  });

  it('keeps the app out of settings after load and save', async () => {
    const plugin = createPlugin();
    plugin.loadData = jest.fn().mockResolvedValue({}) as never;
    plugin.saveData = jest.fn().mockResolvedValue(undefined) as never;

    await plugin.loadSettings();
    expect('app' in plugin.settings).toBe(false);

    await plugin.saveSettings();
    expect('app' in plugin.settings).toBe(false);
    expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings);
  });

  it('passes the app to a property filter that needs a file lookup', async () => {
    const settings = createBaseSettings();
    const task = createBaseTask({ path: 'notes/task.md' });
    const file = Object.assign(new TFile(), {
      path: 'notes/task.md',
      extension: 'md',
    });
    const app = {
      vault: {
        getAbstractFileByPath: jest.fn(() => file),
      },
      metadataCache: {
        getFileCache: jest.fn(() => ({ frontmatter: { type: 'Project' } })),
      },
    };

    const matched = await Search.filterTasks(
      [task],
      '[type:Project]',
      false,
      settings,
      undefined,
      undefined,
      app as never,
    );

    expect(matched).toEqual([task]);
  });

  it('does not resolve a property filter when no app is supplied', async () => {
    const settings = createBaseSettings();
    const task = createBaseTask({ path: 'notes/task.md' });

    const matched = await Search.filterTasks(
      [task],
      '[type:Project]',
      false,
      settings,
    );

    expect(matched).toEqual([]);
  });
});
