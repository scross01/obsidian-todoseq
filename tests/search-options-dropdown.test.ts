/**
 * @jest-environment jsdom
 */

/**
 * Unit tests for SearchOptionsDropdown - comprehensive coverage
 * Tests all major functionality of the SearchOptionsDropdown class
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
  setTooltip: jest.fn(),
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

import {
  TodoTrackerSettings,
  DefaultSettings,
} from '../src/settings/settings-types';

// Helper to create mock settings (based on DefaultSettings)
function createMockSettings(): TodoTrackerSettings {
  return {
    ...DefaultSettings,
  };
}

// Helper to create mock tasks array
function createMockTasks(): Task[] {
  return [];
}

describe('SearchOptionsDropdown - Comprehensive Tests', () => {
  let dropdown: SearchOptionsDropdown;
  let mockInput: HTMLInputElement;
  let mockVault: Record<string, unknown>;
  let mockTasks: Task[];
  let mockSettings: TodoTrackerSettings;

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
      mockSettings as unknown as import('../src/settings/settings-types').TodoTrackerSettings,
    );
  });

  afterEach(() => {
    // Clean up the dropdown container from the DOM
    const containers = activeDocument.querySelectorAll('.todoseq-dropdown');
    containers.forEach((container) => container.remove());
  });

  describe('Initialization', () => {
    it('should initialize with default state', () => {
      expect(dropdown.isVisible()).toBe(false);
      expect(dropdown.getHistory()).toEqual([]);
    });

    it('should create container element in DOM', () => {
      const container = activeDocument.querySelector('.todoseq-dropdown');
      expect(container).not.toBeNull();
    });
  });

  describe('Visibility Methods', () => {
    it('should show and hide the dropdown', () => {
      dropdown.show();
      expect(dropdown.isVisible()).toBe(true);

      dropdown.hide();
      expect(dropdown.isVisible()).toBe(false);
    });

    it('should notify callback on visibility change', () => {
      const callback = jest.fn();
      dropdown.setOnVisibilityChange(callback);

      dropdown.show();
      expect(callback).toHaveBeenCalledWith(true);

      dropdown.hide();
      expect(callback).toHaveBeenCalledWith(false);
      expect(callback).toHaveBeenCalledTimes(2);
    });
  });

  describe('Positioning Methods', () => {
    it('should update width to match input', () => {
      const container = activeDocument.querySelector('.todoseq-dropdown');
      expect(container).not.toBeNull();
      if (container) {
        // Mock getBoundingClientRect to return known width
        const mockRect = {
          width: 400,
          height: 30,
          top: 100,
          left: 50,
          bottom: 130,
          right: 450,
          x: 50,
          y: 100,
          toJSON: () => ({}),
        };
        mockInput.getBoundingClientRect = jest.fn().mockReturnValue(mockRect);

        // Call updateWidth directly
        // @ts-ignore - accessing private method for testing
        dropdown.updateWidth();

        expect((container as HTMLElement).style.width).toBe('400px');
      }
    });

    it('should update position below input', () => {
      const container = activeDocument.querySelector('.todoseq-dropdown');
      expect(container).not.toBeNull();
      if (container) {
        // Mock scroll positions
        const originalScrollX = window.scrollX;
        const originalScrollY = window.scrollY;
        Object.defineProperty(window, 'scrollX', {
          value: 100,
          writable: true,
        });
        Object.defineProperty(window, 'scrollY', {
          value: 200,
          writable: true,
        });

        // Call updatePosition directly
        dropdown.updatePosition();

        expect((container as HTMLElement).style.left).toBe('150px'); // 100 (scrollX) + 50 (input left)
        expect((container as HTMLElement).style.top).toBe('330px'); // 200 (scrollY) + 130 (input bottom)

        // Restore original values
        Object.defineProperty(window, 'scrollX', {
          value: originalScrollX,
          writable: true,
        });
        Object.defineProperty(window, 'scrollY', {
          value: originalScrollY,
          writable: true,
        });
      }
    });
  });

  describe('Rendering Methods', () => {
    it('should render options dropdown with suggestions', async () => {
      await dropdown.showOptionsDropdown();

      const container = activeDocument.querySelector('.todoseq-dropdown');
      expect(container).not.toBeNull();

      const suggestionItems = container?.querySelectorAll(
        '.search-suggest-item:not(.mod-group)',
      );
      expect(suggestionItems?.length).toBeGreaterThan(0);
    });

    it('filters prefix options through the shared matcher', async () => {
      await dropdown.showOptionsDropdown('TAG:');

      // @ts-ignore - inspecting the filtered state
      expect(dropdown.currentSuggestions).toEqual(['tag:']);
    });

    it('should render search options with descriptions', async () => {
      await dropdown.showOptionsDropdown();

      const container = activeDocument.querySelector('.todoseq-dropdown');
      const infoTexts = container?.querySelectorAll(
        '.search-suggest-info-text',
      );
      expect(infoTexts?.length).toBeGreaterThan(0);
    });

    it('should render history section when history exists', async () => {
      dropdown.addToHistory('test query');
      await dropdown.showOptionsDropdown();

      const container = activeDocument.querySelector('.todoseq-dropdown');
      const historyItems = container?.querySelectorAll(
        '.search-suggest-history-item',
      );
      expect(historyItems?.length).toBe(1);
    });
  });

  describe('Search History Methods', () => {
    it('should render history items with correct text', async () => {
      dropdown.addToHistory('test query');
      await dropdown.showOptionsDropdown();

      const container = activeDocument.querySelector('.todoseq-dropdown');
      const historyItem = container?.querySelector(
        '.search-suggest-history-item',
      );
      expect(historyItem?.textContent?.includes('test query')).toBe(true);
    });
  });

  describe('Prefix Description', () => {
    it('should return correct descriptions for known prefixes', () => {
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('path:')).toBe(
        'match path of the file',
      );
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('file:')).toBe('match file name');
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('tag:')).toBe('search for tags');
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('state:')).toBe('match task state');
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('priority:')).toBe(
        'match task priority',
      );
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('content:')).toBe(
        'match task content',
      );
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('scheduled:')).toBe(
        'filter by scheduled date',
      );
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('deadline:')).toBe(
        'filter by deadline date',
      );
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('description:')).toBe(
        'match task description',
      );
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('heading:')).toBe(
        'match enclosing heading',
      );
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('started:')).toBe(
        'filter by started date',
      );
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('[]')).toBe('match page property');
    });

    it('should return empty string for unknown prefix', () => {
      // @ts-ignore - accessing private method for testing
      expect(dropdown.getPrefixDescription('unknown:')).toBe('');
    });
  });

  describe('Event Listeners', () => {
    it('should setup and cleanup event listeners', () => {
      // Test that cleanup removes container from DOM
      const container = activeDocument.querySelector('.todoseq-dropdown');
      expect(container).not.toBeNull();

      dropdown.cleanup();

      const removedContainer =
        activeDocument.querySelector('.todoseq-dropdown');
      expect(removedContainer).toBeNull();
    });
  });

  describe('Selection Handling', () => {
    it('should handle selection of search options', async () => {
      await dropdown.showOptionsDropdown();

      // Simulate selection of "path:" option
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('path:');

      expect(mockInput.value).toBe('path:');
      expect(mockInput.selectionStart).toBe(5);
      expect(mockInput.selectionEnd).toBe(5);
    });

    it('should handle property search selection with cursor positioning', async () => {
      await dropdown.showOptionsDropdown();

      // Simulate selection of property search option
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('[]');

      expect(mockInput.value).toBe('[]');
      expect(mockInput.selectionStart).toBe(1);
      expect(mockInput.selectionEnd).toBe(1);
    });
  });

  describe('Keyboard Navigation', () => {
    it('should handle ArrowDown key to move selection', async () => {
      await dropdown.showOptionsDropdown();

      const initialIndex = dropdown['selectedIndex'];
      expect(initialIndex).toBe(-1);

      const event = new KeyboardEvent('keydown', { key: 'ArrowDown' });
      dropdown.handleKeyDown(event);

      expect(dropdown['selectedIndex']).toBe(0);
    });

    it('should handle ArrowUp key to move selection', async () => {
      await dropdown.showOptionsDropdown();

      // Move to first item
      const eventDown = new KeyboardEvent('keydown', { key: 'ArrowDown' });
      dropdown.handleKeyDown(eventDown);
      expect(dropdown['selectedIndex']).toBe(0);

      // Move up from first item should go to -1
      const eventUp = new KeyboardEvent('keydown', { key: 'ArrowUp' });
      dropdown.handleKeyDown(eventUp);
      expect(dropdown['selectedIndex']).toBe(-1);
    });

    it('should handle Escape key to hide dropdown', async () => {
      await dropdown.showOptionsDropdown();
      dropdown.show();
      expect(dropdown.isVisible()).toBe(true);

      const event = new KeyboardEvent('keydown', { key: 'Escape' });
      dropdown.handleKeyDown(event);

      expect(dropdown.isVisible()).toBe(false);
    });
  });

  describe('Focus Management', () => {
    it('should get focusable elements from dropdown', async () => {
      await dropdown.showOptionsDropdown();

      // @ts-ignore - accessing private method for testing
      const focusableElements = dropdown.getFocusableElements();
      expect(Array.isArray(focusableElements)).toBe(true);
    });
  });

  describe('Integration Tests', () => {
    it('should handle complete flow: show -> select -> hide', async () => {
      await dropdown.showOptionsDropdown();
      dropdown.show();
      expect(dropdown.isVisible()).toBe(true);

      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('tag:');

      expect(mockInput.value).toBe('tag:');
    });
  });
});

describe('SearchOptionsDropdown - interaction flows', () => {
  let dropdown: SearchOptionsDropdown;
  let mockInput: HTMLInputElement;
  let mockVault: Record<string, unknown>;
  let mockTasks: Task[];
  let mockSettings: TodoTrackerSettings;

  const getContainer = (): HTMLElement =>
    activeDocument.querySelector('.todoseq-dropdown') as HTMLElement;

  const createDropdown = (
    suggestionDropdown?: unknown,
  ): SearchOptionsDropdown => {
    if (suggestionDropdown === undefined) {
      return new SearchOptionsDropdown(
        mockInput,
        mockVault as unknown as import('obsidian').Vault,
        mockTasks,
        mockSettings as unknown as import('../src/settings/settings-types').TodoTrackerSettings,
      );
    }
    return new SearchOptionsDropdown(
      mockInput,
      mockVault as unknown as import('obsidian').Vault,
      mockTasks,
      mockSettings as unknown as import('../src/settings/settings-types').TodoTrackerSettings,
      suggestionDropdown as never,
    );
  };

  beforeEach(() => {
    activeDocument.body.innerHTML = '';
    mockInput = createMockInput();
    mockVault = createMockVault();
    mockTasks = createMockTasks();
    mockSettings = createMockSettings();
    dropdown = createDropdown();
  });

  afterEach(() => {
    activeDocument
      .querySelectorAll('.todoseq-dropdown')
      .forEach((container) => container.remove());
    jest.useRealTimers();
  });

  describe('suggestion filtering', () => {
    it('filters suggestions when a search term is provided', async () => {
      await dropdown.showOptionsDropdown('pat');
      const items = getContainer().querySelectorAll(
        '.search-suggest-item:not(.mod-group)',
      );
      expect(items.length).toBeLessThan(10);
      expect(
        Array.from(items).some((item) => item.textContent?.includes('path:')),
      ).toBe(true);
    });

    it('returns all options when the search term is empty', async () => {
      await dropdown.showOptionsDropdown('');
      expect(
        getContainer().querySelectorAll('.search-suggest-item:not(.mod-group)')
          .length,
      ).toBe(14);
    });

    it('renders no suggestion items for a non-matching search term', async () => {
      await dropdown.showOptionsDropdown('zzzznonexistent');
      expect(
        getContainer().querySelectorAll('.search-suggest-item:not(.mod-group)')
          .length,
      ).toBe(0);
    });
  });

  describe('header title and info icon events', () => {
    it('stops propagation and prevents default on title item click', async () => {
      await dropdown.showOptionsDropdown();
      const titleItem = getContainer().querySelector('.mod-group');
      expect(titleItem).not.toBeNull();
      const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      });
      const stopSpy = jest.spyOn(event, 'stopPropagation');
      const preventSpy = jest.spyOn(event, 'preventDefault');
      titleItem!.dispatchEvent(event);
      expect(preventSpy).toHaveBeenCalled();
      expect(stopSpy).toHaveBeenCalled();
    });

    it('opens docs URL on info icon click and stops propagation', async () => {
      await dropdown.showOptionsDropdown();
      const iconContainer = getContainer().querySelector(
        '.search-suggest-icon',
      ) as HTMLElement;
      expect(iconContainer).not.toBeNull();
      const mockOpen = jest.fn();
      const openSpy = jest
        .spyOn(window, 'open')
        .mockImplementation(mockOpen as never);
      const clickEvent = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      });
      const stopSpy = jest.spyOn(clickEvent, 'stopPropagation');
      const preventSpy = jest.spyOn(clickEvent, 'preventDefault');
      iconContainer.dispatchEvent(clickEvent);
      expect(mockOpen).toHaveBeenCalled();
      expect(stopSpy).toHaveBeenCalled();
      expect(preventSpy).toHaveBeenCalled();
      openSpy.mockRestore();
    });

    it('prevents default and stops propagation on icon mousedown', async () => {
      await dropdown.showOptionsDropdown();
      const iconContainer = getContainer().querySelector(
        '.search-suggest-icon',
      ) as HTMLElement;
      const mousedownEvent = new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
      });
      const preventSpy = jest.spyOn(mousedownEvent, 'preventDefault');
      const stopSpy = jest.spyOn(mousedownEvent, 'stopPropagation');
      iconContainer.dispatchEvent(mousedownEvent);
      expect(preventSpy).toHaveBeenCalled();
      expect(stopSpy).toHaveBeenCalled();
    });
  });

  describe('suggestion item events', () => {
    it('sets isHandlingPrefixSelection for prefix mousedown', async () => {
      await dropdown.showOptionsDropdown();
      const items = getContainer().querySelectorAll(
        '.search-suggest-item:not(.mod-group)',
      );
      const mousedownEvent = new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
      });
      jest.spyOn(mousedownEvent, 'preventDefault');
      items[0].dispatchEvent(mousedownEvent);
      expect(dropdown.isHandlingPrefixSelection).toBe(true);
      expect(mockInput.value).toBe('path:');
    });

    it('stops propagation on suggestion click', async () => {
      await dropdown.showOptionsDropdown();
      const items = getContainer().querySelectorAll(
        '.search-suggest-item:not(.mod-group)',
      );
      const clickEvent = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      });
      const stopSpy = jest.spyOn(clickEvent, 'stopPropagation');
      const preventSpy = jest.spyOn(clickEvent, 'preventDefault');
      items[0].dispatchEvent(clickEvent);
      expect(stopSpy).toHaveBeenCalled();
      expect(preventSpy).toHaveBeenCalled();
    });

    it('marks hovered suggestion as selected', async () => {
      await dropdown.showOptionsDropdown();
      const items = getContainer().querySelectorAll(
        '.search-suggest-item:not(.mod-group)',
      );
      items[2].dispatchEvent(new MouseEvent('mouseover'));
      const selectedItems = getContainer().querySelectorAll('.is-selected');
      expect(selectedItems.length).toBe(1);
      expect(items[2].classList.contains('is-selected')).toBe(true);
    });
  });

  describe('handleKeyDown Enter and Tab selection', () => {
    it('selects suggestion with Enter key', async () => {
      await dropdown.showOptionsDropdown();
      dropdown.handleKeyDown(
        new KeyboardEvent('keydown', { key: 'ArrowDown' }),
      );
      const enterEvent = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      });
      const preventSpy = jest.spyOn(enterEvent, 'preventDefault');
      const result = dropdown.handleKeyDown(enterEvent);
      expect(result).toBe(true);
      expect(preventSpy).toHaveBeenCalled();
      expect(mockInput.value).toBeTruthy();
    });

    it('selects history item with Enter key', async () => {
      dropdown.addToHistory('history query');
      await dropdown.showOptionsDropdown();
      const optionCount = getContainer().querySelectorAll(
        '.search-suggest-item:not(.mod-group):not(.search-suggest-history-item)',
      ).length;
      for (let i = 0; i <= optionCount; i++) {
        dropdown.handleKeyDown(
          new KeyboardEvent('keydown', { key: 'ArrowDown' }),
        );
      }
      const enterEvent = new KeyboardEvent('keydown', {
        key: 'Enter',
        cancelable: true,
      });
      const result = dropdown.handleKeyDown(enterEvent);
      expect(result).toBe(true);
      expect(mockInput.value).toBe('history query');
    });

    it('returns false for Enter with no selection', async () => {
      await dropdown.showOptionsDropdown();
      const result = dropdown.handleKeyDown(
        new KeyboardEvent('keydown', { key: 'Enter' }),
      );
      expect(result).toBe(false);
    });

    it('returns false for Enter when not showing', () => {
      const result = dropdown.handleKeyDown(
        new KeyboardEvent('keydown', { key: 'Enter' }),
      );
      expect(result).toBe(false);
    });

    it('selects suggestion with Tab key', async () => {
      await dropdown.showOptionsDropdown();
      dropdown.handleKeyDown(
        new KeyboardEvent('keydown', { key: 'ArrowDown' }),
      );
      const tabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        cancelable: true,
      });
      const preventSpy = jest.spyOn(tabEvent, 'preventDefault');
      const result = dropdown.handleKeyDown(tabEvent);
      expect(result).toBe(true);
      expect(preventSpy).toHaveBeenCalled();
    });

    it('selects history item with Tab key', async () => {
      dropdown.addToHistory('tab history');
      await dropdown.showOptionsDropdown();
      const optionCount = getContainer().querySelectorAll(
        '.search-suggest-item:not(.mod-group):not(.search-suggest-history-item)',
      ).length;
      for (let i = 0; i <= optionCount; i++) {
        dropdown.handleKeyDown(
          new KeyboardEvent('keydown', { key: 'ArrowDown' }),
        );
      }
      const tabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        cancelable: true,
      });
      const result = dropdown.handleKeyDown(tabEvent);
      expect(result).toBe(true);
      expect(mockInput.value).toBe('tab history');
    });

    it('returns false for Tab with no selection', async () => {
      await dropdown.showOptionsDropdown();
      const result = dropdown.handleKeyDown(
        new KeyboardEvent('keydown', { key: 'Tab' }),
      );
      expect(result).toBe(false);
    });
  });

  describe('handleSelection edge cases', () => {
    it('replaces the word at cursor position', async () => {
      await dropdown.showOptionsDropdown();
      mockInput.value = 'hello path:old';
      mockInput.selectionStart = 15;
      mockInput.selectionEnd = 15;
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('tag:');
      expect(mockInput.value).toBe('hello tag:');
      expect(mockInput.selectionStart).toBe(10);
    });

    it('replaces from start when cursor is at beginning of word', async () => {
      await dropdown.showOptionsDropdown();
      mockInput.value = 'tag:old rest';
      mockInput.selectionStart = 7;
      mockInput.selectionEnd = 7;
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('path:');
      expect(mockInput.value).toBe('path: rest');
    });

    it('dispatches input event after selection', async () => {
      jest.useFakeTimers();
      await dropdown.showOptionsDropdown();
      const inputListener = jest.fn();
      mockInput.addEventListener('input', inputListener);
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('path:');
      jest.advanceTimersByTime(200);
      expect(inputListener).toHaveBeenCalled();
    });

    it('hides dropdown for prefix selections and shows suggestion dropdown', async () => {
      const mockSuggestionDropdown = {
        isHandlingPrefixSelection: false,
        showPrefixDropdown: jest.fn().mockResolvedValue(undefined),
      };
      dropdown = createDropdown(mockSuggestionDropdown);
      await dropdown.showOptionsDropdown();
      dropdown.show();
      expect(dropdown.isVisible()).toBe(true);
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('path:');
      expect(dropdown.isVisible()).toBe(false);
      expect(dropdown.isHandlingPrefixSelection).toBe(true);
      expect(mockSuggestionDropdown.isHandlingPrefixSelection).toBe(true);
      expect(mockSuggestionDropdown.showPrefixDropdown).toHaveBeenCalledWith(
        'path:',
        '',
      );
    });

    it('shows property prefix for [] selection', async () => {
      const mockSuggestionDropdown = {
        isHandlingPrefixSelection: false,
        showPrefixDropdown: jest.fn().mockResolvedValue(undefined),
      };
      dropdown = createDropdown(mockSuggestionDropdown);
      await dropdown.showOptionsDropdown();
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('[]');
      expect(mockSuggestionDropdown.showPrefixDropdown).toHaveBeenCalledWith(
        'property:',
        '',
      );
    });

    it('resets isHandlingPrefixSelection on next keydown', async () => {
      const mockSuggestionDropdown = {
        isHandlingPrefixSelection: false,
        showPrefixDropdown: jest.fn().mockResolvedValue(undefined),
      };
      dropdown = createDropdown(mockSuggestionDropdown);
      await dropdown.showOptionsDropdown();
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('path:');
      expect(dropdown.isHandlingPrefixSelection).toBe(true);
      mockInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      expect(dropdown.isHandlingPrefixSelection).toBe(false);
    });

    it('resets flag immediately for non-prefix selection', async () => {
      await dropdown.showOptionsDropdown();
      dropdown.isHandlingPrefixSelection = true;
      // @ts-ignore - accessing private method for testing
      dropdown.handleSelection('tag:with space');
      expect(dropdown.isHandlingPrefixSelection).toBe(false);
    });
  });

  describe('container keyboard navigation', () => {
    it('traps Tab focus by wrapping from last to first element', async () => {
      await dropdown.showOptionsDropdown();
      const container = getContainer();
      const el1 = activeDocument.createElement('button');
      const el2 = activeDocument.createElement('button');
      container.appendChild(el1);
      container.appendChild(el2);
      Object.defineProperty(activeDocument, 'activeElement', {
        value: el2,
        configurable: true,
      });
      const tabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      const preventSpy = jest.spyOn(tabEvent, 'preventDefault');
      const focusSpy = jest.spyOn(el1, 'focus');
      container.dispatchEvent(tabEvent);
      expect(preventSpy).toHaveBeenCalled();
      expect(focusSpy).toHaveBeenCalled();
    });

    it('traps Shift+Tab focus by wrapping from first to last element', async () => {
      await dropdown.showOptionsDropdown();
      const container = getContainer();
      const el1 = activeDocument.createElement('button');
      const el2 = activeDocument.createElement('button');
      container.appendChild(el1);
      container.appendChild(el2);
      Object.defineProperty(activeDocument, 'activeElement', {
        value: el1,
        configurable: true,
      });
      const shiftTabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      const preventSpy = jest.spyOn(shiftTabEvent, 'preventDefault');
      const focusSpy = jest.spyOn(el2, 'focus');
      container.dispatchEvent(shiftTabEvent);
      expect(preventSpy).toHaveBeenCalled();
      expect(focusSpy).toHaveBeenCalled();
    });

    it('navigates focus with ArrowDown in container', async () => {
      await dropdown.showOptionsDropdown();
      const container = getContainer();
      const el1 = activeDocument.createElement('button');
      container.appendChild(el1);
      Object.defineProperty(activeDocument, 'activeElement', {
        value: null,
        configurable: true,
      });
      const focusSpy = jest.spyOn(el1, 'focus');
      const arrowDown = new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true,
        cancelable: true,
      });
      container.dispatchEvent(arrowDown);
      expect(focusSpy).toHaveBeenCalled();
    });

    it('navigates focus with ArrowUp in container', async () => {
      await dropdown.showOptionsDropdown();
      const container = getContainer();
      const el1 = activeDocument.createElement('button');
      const el2 = activeDocument.createElement('button');
      container.appendChild(el1);
      container.appendChild(el2);
      Object.defineProperty(activeDocument, 'activeElement', {
        value: el2,
        configurable: true,
      });
      const focusSpy = jest.spyOn(el1, 'focus');
      const arrowUp = new KeyboardEvent('keydown', {
        key: 'ArrowUp',
        bubbles: true,
        cancelable: true,
      });
      container.dispatchEvent(arrowUp);
      expect(focusSpy).toHaveBeenCalled();
    });

    it('hides dropdown on Escape from container', async () => {
      await dropdown.showOptionsDropdown();
      dropdown.show();
      expect(dropdown.isVisible()).toBe(true);
      const container = getContainer();
      const escapeEvent = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      container.dispatchEvent(escapeEvent);
      expect(dropdown.isVisible()).toBe(false);
    });
  });
});
