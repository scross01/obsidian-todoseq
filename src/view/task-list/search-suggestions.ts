import type { App } from 'obsidian';
import type TodoTracker from '../../main';
import type { Task } from '../../types/task';
import type { SavedSearch } from '../../settings/settings-types';
import type { SavedSearchCallbacks } from '../components/search-options-dropdown';
import type { SearchOptionsDropdown } from '../components/search-options-dropdown';
import type { SearchSuggestionDropdown } from '../components/search-suggestion-dropdown';
import type { TaskListViewMode } from './task-list-filter';

export interface SearchSuggestionsDeps {
  app: App;
  getPlugin(): TodoTracker;
  getInput(): HTMLInputElement | null;
  getContentEl(): HTMLElement;
  getTasks(): Task[];
  getViewMode(): TaskListViewMode;
  getCaseSensitive(): boolean;
  setCaseSensitive(value: boolean): void;
  getSearchQuery(): string;
  setSearchQuery(q: string): void;
  refreshVisibleList(): Promise<void>;
  applySavedSearch(search: SavedSearch): Promise<void>;
  openEditSavedSearch(search: SavedSearch): void;
  deleteSavedSearch(search: SavedSearch): void;
  openSaveSearch(query: string): void;
}

/**
 * Search suggestion dropdowns, search history capture and the debounced
 * settings save that the Task List toolbar relies on.
 */
export class SearchSuggestionsController {
  optionsDropdown: SearchOptionsDropdown | null = null;
  suggestionDropdown: SearchSuggestionDropdown | null = null;
  searchHistoryDebounceTimer: number | null = null;
  private readonly SEARCH_HISTORY_DEBOUNCE_MS = 3000; // 3 seconds idle timeout
  private settingsDebounceTimer: number | null = null;
  private readonly SETTINGS_DEBOUNCE_MS = 150;
  private historySelectHandler: ((e: Event) => void) | null = null;

  constructor(private readonly deps: SearchSuggestionsDeps) {}

  /** Setup search suggestion dropdowns for prefix filter autocomplete. */
  setup(): void {
    const inputEl = this.deps.getInput();
    if (!inputEl) return;

    // Clean up any existing dropdowns before creating new ones
    if (this.optionsDropdown) {
      this.optionsDropdown.cleanup();
      this.optionsDropdown = null;
    }
    if (this.suggestionDropdown) {
      this.suggestionDropdown.cleanup();
      this.suggestionDropdown = null;
    }

    // Import both dropdown classes dynamically to avoid circular dependencies
    Promise.all([
      import('../components/search-options-dropdown'),
      import('../components/search-suggestion-dropdown'),
    ])
      .then(([optionsModule, suggestionsModule]) => {
        this.suggestionDropdown =
          new suggestionsModule.SearchSuggestionDropdown(
            inputEl,
            this.deps.app.vault,
            this.deps.app,
            this.deps.getTasks(),
            this.deps.getPlugin().settings,
            this.deps.getViewMode(),
          );

        this.optionsDropdown = new optionsModule.SearchOptionsDropdown(
          inputEl,
          this.deps.app.vault,
          this.deps.getTasks(),
          this.deps.getPlugin().settings,
          this.suggestionDropdown,
        );

        // Set up visibility change callbacks to manage debounce timer
        this.suggestionDropdown.setOnVisibilityChange((isVisible) => {
          this.handleDropdownVisibilityChange(isVisible);
        });
        this.optionsDropdown.setOnVisibilityChange((isVisible) => {
          this.handleDropdownVisibilityChange(isVisible);
        });

        // Wire up saved search support
        this.optionsDropdown.setSavedSearches(
          this.deps.getPlugin().settings.savedSearches,
        );
        const savedSearchCallbacks: SavedSearchCallbacks = {
          onApply: (search) => {
            void this.deps.applySavedSearch(search);
          },
          onEdit: (search) => {
            this.deps.openEditSavedSearch(search);
          },
          onDelete: (search) => {
            this.deps.deleteSavedSearch(search);
          },
          onSaveFromHistory: (query) => {
            this.deps.openSaveSearch(query);
          },
        };
        this.optionsDropdown.setSavedSearchCallbacks(savedSearchCallbacks);

        // Input event handler for dropdown triggering
        inputEl.addEventListener('input', () => {
          this.handleSearchInputForSuggestions();
        });

        // Focus event handler
        inputEl.addEventListener('focus', () => {
          this.handleSearchFocus();
        });

        // Listen for history selection to restore match case state
        this.historySelectHandler = (e: Event) => {
          const detail = (e as CustomEvent).detail as {
            query: string;
            matchCase: boolean;
          };
          // Guard: if the user typed a different query before this
          // setTimeout(0) fired, skip to avoid overwriting their input
          const currentInput = this.deps.getInput()?.value ?? '';
          if (currentInput !== detail.query) return;
          this.deps.setCaseSensitive(detail.matchCase);
          this.deps.setSearchQuery(detail.query);
          const matchCaseBtn = this.deps
            .getContentEl()
            .querySelector('.input-right-decorator[aria-label="Match case"]');
          if (matchCaseBtn) {
            matchCaseBtn.toggleClass('is-active', this.deps.getCaseSensitive());
          }
          void this.deps.refreshVisibleList();
        };
        window.addEventListener(
          'todoseq:history-select',
          this.historySelectHandler,
        );

        // Keydown event handler
        inputEl.addEventListener('keydown', (e) => {
          if (this.optionsDropdown && this.optionsDropdown.handleKeyDown(e)) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            this.suggestionDropdown &&
            this.suggestionDropdown.handleKeyDown(e)
          ) {
            e.preventDefault();
            e.stopPropagation();
          }
        });
      })
      .catch((error) => {
        console.error('Failed to load search suggestion dropdowns:', error);
      });
  }

  handleSearchInputForSuggestions(): void {
    const searchInputEl = this.deps.getInput();
    if (!searchInputEl || !this.optionsDropdown || !this.suggestionDropdown)
      return;

    const value = searchInputEl.value;
    const cursorPos = searchInputEl.selectionStart ?? 0;

    // Check if we should show suggestions
    if (value.length === 0) {
      // Empty input - show options dropdown
      this.optionsDropdown.showOptionsDropdown(value).catch((error) => {
        console.error('Error showing options dropdown:', error);
      });
      this.suggestionDropdown.hide();
      return;
    }

    // Check if cursor is at end of a prefix or typing after a prefix
    const textBeforeCursor = value.substring(0, cursorPos);

    // Match either:
    // 1. Complete prefix with colon and optional search term: path:search
    // 2. Incomplete prefix being typed: path
    const prefixMatch = textBeforeCursor.match(/(\w+)(:([^\s]*))?$/);

    if (prefixMatch) {
      const prefixBase = prefixMatch[1];
      const hasColon = prefixMatch[2] !== undefined;
      const searchTerm = prefixMatch[3] || ''; // Text typed after the colon

      // Check if this is a valid prefix
      const validPrefixes = [
        'path',
        'file',
        'tag',
        'state',
        'priority',
        'content',
        'description',
        'heading',
        'scheduled',
        'deadline',
        'closed',
        'started',
        'blocked',
      ];
      if (
        validPrefixes.includes(prefixBase) ||
        validPrefixes.some((p) => p.startsWith(prefixBase))
      ) {
        if (hasColon) {
          // Complete prefix with colon - show filtered suggestions
          const prefix = prefixBase + ':';
          void this.suggestionDropdown
            .showPrefixDropdown(prefix, searchTerm)
            .catch((error) => {
              console.error('Error showing suggestion dropdown:', error);
            });
          this.optionsDropdown.hide();
        } else {
          // Incomplete prefix being typed - show options dropdown if it matches the start of any prefix
          void this.optionsDropdown
            .showOptionsDropdown(prefixBase)
            .catch((error) => {
              console.error('Error showing options dropdown:', error);
            });
          this.suggestionDropdown.hide();
        }
        return;
      }
    }

    // Check if cursor is at end of text that ends with space
    if (cursorPos === value.length && value.endsWith(' ')) {
      // Show options dropdown
      void this.optionsDropdown.showOptionsDropdown().catch((error) => {
        console.error('Error showing options dropdown:', error);
      });
      this.suggestionDropdown.hide();
      return;
    }

    // No suggestions to show, but check if we're handling a prefix selection
    if (
      !this.optionsDropdown.isHandlingPrefixSelection &&
      !this.suggestionDropdown.isHandlingPrefixSelection
    ) {
      this.optionsDropdown.hide();
      this.suggestionDropdown.hide();
    }
  }

  handleSearchFocus(): void {
    const searchInputEl = this.deps.getInput();
    if (!searchInputEl || !this.optionsDropdown || !this.suggestionDropdown)
      return;

    const value = searchInputEl.value;

    if (value.length === 0) {
      // Show options dropdown when focusing empty input
      void this.optionsDropdown.showOptionsDropdown().catch((error) => {
        console.error('Error showing options dropdown:', error);
      });
      this.suggestionDropdown.hide();
    }
  }

  /**
   * Handle dropdown visibility changes
   * Clears debounce timer when dropdown opens, restarts when both close
   */
  handleDropdownVisibilityChange(_isVisible: boolean): void {
    const suggestionVisible = this.suggestionDropdown?.isVisible() ?? false;
    const optionsVisible = this.optionsDropdown?.isVisible() ?? false;

    if (suggestionVisible || optionsVisible) {
      // A dropdown is visible - clear the debounce timer
      if (this.searchHistoryDebounceTimer) {
        window.clearTimeout(this.searchHistoryDebounceTimer);
        this.searchHistoryDebounceTimer = null;
      }
    } else {
      // Both dropdowns are closed - restart debounce timer with current query
      const query = this.deps.getSearchQuery();
      if (query.trim()) {
        this.handleSearchHistoryDebounce(query);
      }
    }
  }

  /**
   * Handle search history debounce - starts/restarts idle timeout
   * Captures search query after user stops typing
   */
  handleSearchHistoryDebounce(query: string): void {
    // Don't start debounce if either dropdown is visible
    const suggestionVisible = this.suggestionDropdown?.isVisible() ?? false;
    const optionsVisible = this.optionsDropdown?.isVisible() ?? false;
    if (suggestionVisible || optionsVisible) {
      return;
    }

    // Clear any existing timer
    if (this.searchHistoryDebounceTimer) {
      window.clearTimeout(this.searchHistoryDebounceTimer);
      this.searchHistoryDebounceTimer = null;
    }

    // Start new timer
    this.searchHistoryDebounceTimer = window.setTimeout(() => {
      this.captureSearchToHistory(query);
      this.searchHistoryDebounceTimer = null;
    }, this.SEARCH_HISTORY_DEBOUNCE_MS);
  }

  /**
   * Capture a search query to history
   * Called after debounce timeout or immediately on Enter key
   */
  captureSearchToHistory(query: string): void {
    if (!this.optionsDropdown) return;
    this.optionsDropdown.addToHistory(query, this.deps.getCaseSensitive());
  }

  /** True when either suggestion dropdown is currently visible. */
  isAnyDropdownVisible(): boolean {
    const suggestionVisible = this.suggestionDropdown?.isVisible() ?? false;
    const optionsVisible = this.optionsDropdown?.isVisible() ?? false;
    return suggestionVisible || optionsVisible;
  }

  /**
   * Debounced save for settings changes from dropdown handlers.
   */
  debouncedSaveSettings(): void {
    if (this.settingsDebounceTimer) {
      window.clearTimeout(this.settingsDebounceTimer);
    }
    this.settingsDebounceTimer = window.setTimeout(() => {
      this.settingsDebounceTimer = null;
      void this.deps.getPlugin().saveSettings();
    }, this.SETTINGS_DEBOUNCE_MS);
  }

  /** Keep the dropdowns' task reference in sync with the view. */
  updateTasks(tasks: Task[]): void {
    if (this.optionsDropdown) {
      this.optionsDropdown.updateTasks(tasks);
    }
    if (this.suggestionDropdown) {
      this.suggestionDropdown.updateTasks(tasks);
    }
  }

  /** Push the latest saved searches to the options dropdown. */
  refreshSavedSearches(savedSearches: SavedSearch[]): void {
    if (this.optionsDropdown) {
      this.optionsDropdown.setSavedSearches(savedSearches);
    }
  }

  /** Clear timers, dropdowns and the history-selection listener. */
  cleanup(): void {
    if (this.searchHistoryDebounceTimer) {
      window.clearTimeout(this.searchHistoryDebounceTimer);
      this.searchHistoryDebounceTimer = null;
    }

    if (this.settingsDebounceTimer) {
      window.clearTimeout(this.settingsDebounceTimer);
      this.settingsDebounceTimer = null;
    }

    if (this.optionsDropdown) {
      this.optionsDropdown.cleanup();
      this.optionsDropdown = null;
    }
    if (this.suggestionDropdown) {
      this.suggestionDropdown.cleanup();
      this.suggestionDropdown = null;
    }

    if (this.historySelectHandler) {
      window.removeEventListener(
        'todoseq:history-select',
        this.historySelectHandler,
      );
      this.historySelectHandler = null;
    }
  }
}
