import { Search } from '../src/search/search';
import { Task } from '../src/types/task';
import { TodoTrackerSettings } from '../src/settings/settings-types';
import { PropertySearchEngine } from '../src/services/property-search-engine';
import { createBaseTask, createBaseSettings } from './helpers/test-helper';

describe('Search functionality', () => {
  const testTasks: Task[] = [
    createBaseTask({
      path: 'notes/meeting.md',
      line: 1,
      rawText: 'TODO meeting about project planning',
      listMarker: '-',
      text: 'meeting about project planning',
    }),
    createBaseTask({
      path: 'notes/work.md',
      line: 2,
      rawText: 'DOING work on urgent task',
      listMarker: '-',
      text: 'work on urgent task',
      state: 'DOING',
      priority: 'high',
    }),
    createBaseTask({
      path: 'notes/personal.md',
      line: 3,
      rawText: 'TODO personal meetup with friends',
      listMarker: '-',
      text: 'personal meetup with friends',
    }),
    createBaseTask({
      path: 'notes/star-wars.md',
      line: 4,
      rawText: 'TODO watch "star wars" movie',
      listMarker: '-',
      text: 'watch "star wars" movie',
    }),
  ];

  describe('Basic term search', () => {
    it('should find tasks containing single term', async () => {
      const results = await Promise.all(
        testTasks.map(async (task) => {
          return await Search.evaluate('meeting', task, false);
        }),
      );
      const result = testTasks.filter((_, index) => results[index]);
      expect(result.length).toBe(1);
      expect(result[0].path).toBe('notes/meeting.md');
    });

    it('should find tasks containing multiple terms (AND)', async () => {
      const results = await Promise.all(
        testTasks.map(async (task) => {
          return await Search.evaluate('work urgent', task, false);
        }),
      );
      const result = testTasks.filter((_, index) => results[index]);
      expect(result.length).toBe(1);
      expect(result[0].path).toBe('notes/work.md');
    });
  });

  describe('OR logic', () => {
    it('should find tasks matching either term', async () => {
      const results = await Promise.all(
        testTasks.map(async (task) => {
          return await Search.evaluate('meeting OR personal', task, false);
        }),
      );
      const result = testTasks.filter((_, index) => results[index]);
      expect(result.length).toBe(2);
      expect(result.map((t) => t.path)).toContain('notes/meeting.md');
      expect(result.map((t) => t.path)).toContain('notes/personal.md');
    });

    it('treats lowercase or as the OR operator', async () => {
      const a = createBaseTask({
        path: 'a.md',
        rawText: 'TODO alpha task',
        text: 'alpha task',
      });
      const b = createBaseTask({
        path: 'b.md',
        rawText: 'TODO beta task',
        text: 'beta task',
      });

      expect(await Search.evaluate('alpha or beta', a, false)).toBe(true);
      expect(await Search.evaluate('alpha or beta', b, false)).toBe(true);
    });

    it('treats lowercase and as the AND operator', async () => {
      const both = createBaseTask({
        path: 'a.md',
        rawText: 'TODO alpha beta task',
        text: 'alpha beta task',
      });
      const onlyAlpha = createBaseTask({
        path: 'b.md',
        rawText: 'TODO alpha task',
        text: 'alpha task',
      });

      expect(await Search.evaluate('alpha and beta', both, false)).toBe(true);
      expect(await Search.evaluate('alpha and beta', onlyAlpha, false)).toBe(
        false,
      );
    });

    it('finds the literal word or through the quoted escape hatch', async () => {
      const task = createBaseTask({
        path: 'c.md',
        rawText: 'TODO this or that',
        text: 'this or that',
      });

      expect(await Search.evaluate('"or"', task, false)).toBe(true);
      expect(await Search.evaluate('this "or" that', task, false)).toBe(true);
    });
  });

  describe('Exact phrase search', () => {
    it('should find exact phrase matches', async () => {
      const results = await Promise.all(
        testTasks.map(async (task) => {
          return await Search.evaluate('"star wars"', task, false);
        }),
      );
      const result = testTasks.filter((_, index) => results[index]);
      expect(result.length).toBe(1);
      expect(result[0].path).toBe('notes/star-wars.md');
    });

    it('should not match partial word in phrase', async () => {
      // Create a task with "starfish" to test partial word matching
      const starfishTask: Task = createBaseTask({
        path: 'notes/test.md',
        line: 1,
        rawText: 'TODO find starfish in ocean',
        listMarker: '-',
        text: 'find starfish in ocean',
      });

      const result = await Search.evaluate('"star"', starfishTask, false);
      expect(result).toBe(false); // "star" should not match "starfish"
    });

    it('should handle escaped quotes in phrase', async () => {
      const escapedTask = createBaseTask({
        path: 'notes/test.md',
        line: 1,
        rawText: 'TODO say hello world',
        listMarker: '-',
        text: 'say hello world',
      });
      const result = await Search.evaluate('"say hello"', escapedTask, false);
      expect(result).toBe(true);
    });
  });

  describe('NOT logic', () => {
    it('should exclude tasks containing term', async () => {
      const results = await Promise.all(
        testTasks.map(async (task) => {
          return await Search.evaluate('work -urgent', task, false);
        }),
      );
      const result = testTasks.filter((_, index) => results[index]);
      expect(result.length).toBe(0); // The work task contains "urgent"
    });
  });

  describe('Case sensitivity', () => {
    it('should be case insensitive by default', async () => {
      const results = await Promise.all(
        testTasks.map(async (task) => {
          return await Search.evaluate('MEETING', task, false);
        }),
      );
      const result = testTasks.filter((_, index) => results[index]);
      expect(result.length).toBe(1);
      expect(result[0].path).toBe('notes/meeting.md');
    });

    it('should be case sensitive when enabled', async () => {
      const results = await Promise.all(
        testTasks.map(async (task) => {
          return await Search.evaluate('MEETING', task, true);
        }),
      );
      const result = testTasks.filter((_, index) => results[index]);
      expect(result.length).toBe(0); // No task has "MEETING" in uppercase
    });
  });

  describe('Error handling', () => {
    it('should handle invalid queries gracefully', async () => {
      const results = await Promise.all(
        testTasks.map(async (task) => {
          return await Search.evaluate('meeting OR', task, false);
        }),
      );
      const result = testTasks.filter((_, index) => results[index]);
      // Should return false for all tasks when query is invalid
      expect(result.length).toBe(0);
    });
  });

  describe('evaluate() method with settings', () => {
    const testTask: Task = createBaseTask({
      path: 'notes/test.md',
      line: 1,
      rawText: 'TODO test task with content',
      listMarker: '-',
      text: 'test task with content',
    });

    const mockSettings: TodoTrackerSettings = createBaseSettings();

    it('should evaluate with settings parameter', async () => {
      const result = await Search.evaluate(
        'content',
        testTask,
        false,
        mockSettings,
      );
      expect(result).toBe(true);
    });
  });

  describe('Cache management', () => {
    const task = createBaseTask({
      path: 'notes/meeting.md',
      line: 1,
      rawText: 'TODO meeting about project planning',
      listMarker: '-',
      text: 'meeting about project planning',
    });

    it('should use cached AST for repeated evaluate calls', async () => {
      const result1 = await Search.evaluate('meeting', task, false);
      expect(result1).toBe(true);

      const result2 = await Search.evaluate('meeting', task, false);
      expect(result2).toBe(true);
    });
  });

  describe('evaluate with PropertySearchEngine', () => {
    it('should evaluate property filter query with PropertySearchEngine', async () => {
      const mockEngine = {
        searchProperties: jest.fn(
          async (_query: string, _caseSensitive?: boolean) => {
            return new Set(['notes/meeting.md']);
          },
        ),
      } as unknown as PropertySearchEngine;

      const task = createBaseTask({
        path: 'notes/meeting.md',
        line: 1,
        rawText: 'TODO meeting about project planning',
        listMarker: '-',
        text: 'meeting about project planning',
      });

      const result = await Search.evaluate(
        '[type:Project]',
        task,
        false,
        undefined,
        mockEngine,
      );
      expect(result).toBe(true);
      expect(mockEngine.searchProperties).toHaveBeenCalledWith(
        '[type:Project]',
        false,
      );
    });
  });
});
