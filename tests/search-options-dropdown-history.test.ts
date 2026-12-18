/**
 * @jest-environment jsdom
 */

/**
 * Unit tests for SearchOptionsDropdown history functionality
 * Tests the actual SearchOptionsDropdown class with mocked dependencies
 */
import { SearchOptionsDropdown } from '../src/view/components/search-options-dropdown';
import { Task } from '../src/types/task';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';

// Install Obsidian-style DOM extensions on HTMLElement prototype
beforeAll(() => {
  installObsidianDomMocks();
});

// Mock setIcon since it's called in the constructor
jest.mock('obsidian', () => ({
  Vault: jest.fn(),
  App: jest.fn(),
  setIcon: jest.fn(),
  setTooltip: jest.fn((el: HTMLElement, tooltip: string) => {
    el.setAttribute('title', tooltip);
  }),
}));

// Helper to create a mock input element with proper bounding rect
function createMockInput(): HTMLInputElement {
  const input = activeDocument.createElement('input');
  input.type = 'text';
  activeDocument.body.appendChild(input);
  // Mock getBoundingClientRect since jsdom doesn't implement layout
  input.getBoundingClientRect = () => ({
    width: 300,
    height: 30,
    top: 100,
    left: 50,
    bottom: 130,
    right: 350,
    x: 50,
    y: 100,
    toJSON: () => ({}),
  });
  return input;
}

// Helper to create mock vault
function createMockVault(): Record<string, unknown> {
  return {};
}

// Minimal mock settings interface (avoids importing from settings.ts which has circular deps)
interface MockSettings {
  additionalInactiveKeywords: string[];
  includeCodeBlocks: boolean;
  includeCalloutBlocks: boolean;
  includeCommentBlocks: boolean;
  taskListViewMode: 'showAll' | 'sortCompletedLast' | 'hideCompleted';
  futureTaskSorting: 'showAll' | 'showUpcoming' | 'sortToEnd' | 'hideFuture';
  defaultSortMethod:
    | 'default'
    | 'sortByScheduled'
    | 'sortByDeadline'
    | 'sortByPriority'
    | 'sortByUrgency';
  languageCommentSupport: { enabled: boolean };
  weekStartsOn: 'Monday' | 'Sunday';
  formatTaskKeywords: boolean;
}

// Helper to create mock settings
function createMockSettings(): MockSettings {
  return {
    additionalInactiveKeywords: [],
    includeCodeBlocks: false,
    includeCalloutBlocks: true,
    includeCommentBlocks: false,
    taskListViewMode: 'showAll',
    futureTaskSorting: 'showAll',
    defaultSortMethod: 'default',
    languageCommentSupport: { enabled: true },
    weekStartsOn: 'Monday',
    formatTaskKeywords: true,
  };
}

// Helper to create mock tasks array
function createMockTasks(): Task[] {
  return [];
}

describe('SearchOptionsDropdown - History Functionality', () => {
  let dropdown: SearchOptionsDropdown;
  let mockInput: HTMLInputElement;
  let mockVault: Record<string, unknown>;
  let mockTasks: Task[];
  let mockSettings: MockSettings;

  beforeEach(() => {
    // Clean up any existing dropdown containers from previous tests
    activeDocument.body.innerHTML = '';

    mockInput = createMockInput();
    mockVault = createMockVault();
    mockTasks = createMockTasks();
    mockSettings = createMockSettings();

    dropdown = new SearchOptionsDropdown(
      mockInput,
      mockVault as unknown as import('obsidian').Vault,
      mockTasks,
      mockSettings as unknown as import('../src/settings/settings').TodoTrackerSettings,
    );
  });

  afterEach(() => {
    // Clean up the dropdown container from the DOM
    const containers = activeDocument.querySelectorAll('.todoseq-dropdown');
    containers.forEach((container) => container.remove());
  });

  describe('addToHistory', () => {
    it('should add a search query to history', () => {
      dropdown.addToHistory('test query');
      expect(dropdown.getHistory()).toEqual([
        { query: 'test query', matchCase: false },
      ]);
    });

    it('should add most recent query at the top', () => {
      dropdown.addToHistory('first query');
      dropdown.addToHistory('second query');
      expect(dropdown.getHistory()).toEqual([
        { query: 'second query', matchCase: false },
        { query: 'first query', matchCase: false },
      ]);
    });

    it('should trim whitespace from queries', () => {
      dropdown.addToHistory('  padded query  ');
      expect(dropdown.getHistory()).toEqual([
        { query: 'padded query', matchCase: false },
      ]);
    });

    it('should not add empty queries', () => {
      dropdown.addToHistory('');
      dropdown.addToHistory('   ');
      expect(dropdown.getHistory()).toEqual([]);
    });

    it('should move existing query to top when re-added', () => {
      dropdown.addToHistory('first');
      dropdown.addToHistory('second');
      dropdown.addToHistory('third');
      dropdown.addToHistory('first');
      expect(dropdown.getHistory()).toEqual([
        { query: 'first', matchCase: false },
        { query: 'third', matchCase: false },
        { query: 'second', matchCase: false },
      ]);
    });

    it('should enforce maximum history size of 10', () => {
      for (let i = 1; i <= 15; i++) {
        dropdown.addToHistory(`query ${i}`);
      }
      const history = dropdown.getHistory();
      expect(history.length).toBe(10);
      expect(history[0]).toEqual({ query: 'query 15', matchCase: false });
      expect(history[9]).toEqual({ query: 'query 6', matchCase: false });
    });

    it('should not duplicate queries', () => {
      dropdown.addToHistory('duplicate');
      dropdown.addToHistory('duplicate');
      dropdown.addToHistory('duplicate');
      expect(dropdown.getHistory()).toEqual([
        { query: 'duplicate', matchCase: false },
      ]);
    });

    it('should store matchCase parameter', () => {
      dropdown.addToHistory('case query', true);
      expect(dropdown.getHistory()).toEqual([
        { query: 'case query', matchCase: true },
      ]);
    });
  });

  describe('clearHistory', () => {
    it('should clear all history', () => {
      dropdown.addToHistory('query 1');
      dropdown.addToHistory('query 2');
      dropdown.addToHistory('query 3');
      dropdown.clearHistory();
      expect(dropdown.getHistory()).toEqual([]);
    });

    it('should be safe to call when history is empty', () => {
      expect(() => dropdown.clearHistory()).not.toThrow();
      expect(dropdown.getHistory()).toEqual([]);
    });
  });

  describe('getHistory', () => {
    it('should return a copy of history array', () => {
      dropdown.addToHistory('query');
      const history1 = dropdown.getHistory();
      const history2 = dropdown.getHistory();
      expect(history1).not.toBe(history2); // Different references
      expect(history1).toEqual(history2); // Same content
    });

    it('should return empty array when no history', () => {
      expect(dropdown.getHistory()).toEqual([]);
    });
  });
});

describe('SearchOptionsDropdown - history interactions', () => {
  let dropdown: SearchOptionsDropdown;
  let mockInput: HTMLInputElement;
  let mockVault: Record<string, unknown>;
  let mockTasks: Task[];
  let mockSettings: MockSettings;

  const getContainer = (): HTMLElement =>
    activeDocument.querySelector('.todoseq-dropdown') as HTMLElement;

  beforeEach(() => {
    activeDocument.body.innerHTML = '';
    mockInput = createMockInput();
    mockVault = createMockVault();
    mockTasks = createMockTasks();
    mockSettings = createMockSettings();
    dropdown = new SearchOptionsDropdown(
      mockInput,
      mockVault as unknown as import('obsidian').Vault,
      mockTasks,
      mockSettings as unknown as import('../src/settings/settings').TodoTrackerSettings,
    );
  });

  afterEach(() => {
    activeDocument
      .querySelectorAll('.todoseq-dropdown')
      .forEach((container) => container.remove());
    jest.useRealTimers();
  });

  it('stops propagation and prevents default on history header click', async () => {
    dropdown.addToHistory('test query');
    await dropdown.showOptionsDropdown();
    const headers = getContainer().querySelectorAll('.mod-group');
    const historyHeader = headers[1];
    expect(historyHeader).not.toBeNull();
    const clickEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    });
    const stopSpy = jest.spyOn(clickEvent, 'stopPropagation');
    const preventSpy = jest.spyOn(clickEvent, 'preventDefault');
    historyHeader!.dispatchEvent(clickEvent);
    expect(stopSpy).toHaveBeenCalled();
    expect(preventSpy).toHaveBeenCalled();
  });

  it('clears history on clear button click', async () => {
    dropdown.addToHistory('query1');
    dropdown.addToHistory('query2');
    await dropdown.showOptionsDropdown();
    expect(dropdown.getHistory().length).toBe(2);
    const clearBtn = getContainer().querySelector(
      '[aria-label="Clear history"]',
    ) as HTMLElement;
    const mousedownEvent = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    jest.spyOn(mousedownEvent, 'preventDefault');
    jest.spyOn(mousedownEvent, 'stopPropagation');
    clearBtn.dispatchEvent(mousedownEvent);
    const clickEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    });
    const stopSpy = jest.spyOn(clickEvent, 'stopPropagation');
    const preventSpy = jest.spyOn(clickEvent, 'preventDefault');
    clearBtn.dispatchEvent(clickEvent);
    expect(preventSpy).toHaveBeenCalled();
    expect(stopSpy).toHaveBeenCalled();
    expect(dropdown.getHistory()).toEqual([]);
  });

  it('handles history item mousedown to select query', async () => {
    dropdown.addToHistory('path:foo bar');
    await dropdown.showOptionsDropdown();
    const historyItems = getContainer().querySelectorAll(
      '.search-suggest-history-item',
    );
    expect(historyItems.length).toBe(1);
    const mousedownEvent = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    jest.spyOn(mousedownEvent, 'preventDefault');
    historyItems[0].dispatchEvent(mousedownEvent);
    expect(mockInput.value).toBe('path:foo bar');
    expect(mockInput.selectionStart).toBe('path:foo bar'.length);
    expect(dropdown.isVisible()).toBe(false);
  });

  it('dispatches history-select event after history selection', async () => {
    dropdown.addToHistory('tag:work');
    await dropdown.showOptionsDropdown();
    const historyItems = getContainer().querySelectorAll(
      '.search-suggest-history-item',
    );
    const historySelectListener = jest.fn();
    window.addEventListener('todoseq:history-select', historySelectListener);
    historyItems[0].dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
    );
    expect(historySelectListener).toHaveBeenCalled();
    window.removeEventListener('todoseq:history-select', historySelectListener);
  });

  it('stops propagation on history item click', async () => {
    dropdown.addToHistory('test');
    await dropdown.showOptionsDropdown();
    const historyItems = getContainer().querySelectorAll(
      '.search-suggest-history-item',
    );
    const clickEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    });
    const stopSpy = jest.spyOn(clickEvent, 'stopPropagation');
    const preventSpy = jest.spyOn(clickEvent, 'preventDefault');
    historyItems[0].dispatchEvent(clickEvent);
    expect(stopSpy).toHaveBeenCalled();
    expect(preventSpy).toHaveBeenCalled();
  });

  it('marks hovered history item as selected', async () => {
    dropdown.addToHistory('query1');
    dropdown.addToHistory('query2');
    await dropdown.showOptionsDropdown();
    const historyItems = getContainer().querySelectorAll(
      '.search-suggest-history-item',
    );
    historyItems[0].dispatchEvent(new MouseEvent('mouseover'));
    const selectedAfter = getContainer().querySelectorAll(
      '.search-suggest-item:not(.mod-group).is-selected',
    );
    expect(selectedAfter.length).toBe(1);
    expect(historyItems[0].classList.contains('is-selected')).toBe(true);
  });

  it('re-renders dropdown when clearHistory is called while visible', async () => {
    dropdown.addToHistory('query1');
    await dropdown.showOptionsDropdown();
    dropdown.show();
    const historyBefore = getContainer().querySelectorAll(
      '.search-suggest-history-item',
    );
    expect(historyBefore.length).toBe(1);
    dropdown.clearHistory();
    await Promise.resolve();
    const historyAfter = getContainer().querySelectorAll(
      '.search-suggest-history-item',
    );
    expect(historyAfter.length).toBe(0);
  });
});
