import { Notice, Platform, setIcon, setTooltip } from 'obsidian';
import type TodoTracker from '../../main';
import type { SortMethod, TaskListViewMode } from './task-list-filter';

export interface TaskListToolbarDeps {
  getPlugin(): TodoTracker;
  getViewMode(): TaskListViewMode;
  setViewMode(mode: TaskListViewMode): void;
  getSortMethod(): SortMethod;
  setSortMethod(method: SortMethod): void;
  getSearchQuery(): string;
  setSearchQuery(q: string): void;
  getCaseSensitive(): boolean;
  setCaseSensitive(value: boolean): void;
  refreshVisibleList(resetScroll?: boolean): Promise<void>;
  updateSettings(): void;
  handleSearchHistoryDebounce(query: string): void;
  captureSearchToHistory(query: string): void;
  isAnyDropdownVisible(): boolean;
  debouncedSaveSettings(): void;
  onSaveSearchClick(query: string): void;
  updateSaveSearchBtnVisibility(query: string): void;
  mountIssuesSurface(toolbar: HTMLElement, indicatorHost: HTMLElement): void;
}

/**
 * Builds and owns the Task List toolbar: the search row, the settings section
 * dropdowns, the results/sort row and the issues indicator mount point.
 */
export class TaskListToolbar {
  private searchInputEl: HTMLInputElement | null = null;
  private saveSearchBtn: HTMLElement | null = null;
  private searchRefreshDebounceTimer: number | null = null;
  private readonly SEARCH_REFRESH_DEBOUNCE_MS = 250; // 250ms debounce for search refresh

  constructor(private readonly deps: TaskListToolbarDeps) {}

  getSearchInput(): HTMLInputElement | null {
    return this.searchInputEl;
  }

  getSaveSearchBtn(): HTMLElement | null {
    return this.saveSearchBtn;
  }

  /** Clear timers and element references when the view closes. */
  cleanup(): void {
    if (this.searchRefreshDebounceTimer) {
      window.clearTimeout(this.searchRefreshDebounceTimer);
      this.searchRefreshDebounceTimer = null;
    }
    this.searchInputEl = null;
    this.saveSearchBtn = null;
  }

  /** Build toolbar with icon-only mode buttons plus right-aligned search; dispatch event for persistence */
  build(container: HTMLElement): void {
    const toolbar = container.createDiv({ cls: 'todoseq-toolbar' });

    // First row: search input with mode icons on the right
    const firstRow = toolbar.createDiv({ cls: 'search-row' });

    // Right-aligned search input with icon
    const searchId = `todoseq-search-${Math.random().toString(36).slice(2, 8)}`;
    const searchLabel = firstRow.createEl('label', { attr: { for: searchId } });
    searchLabel.setText('Search');
    searchLabel.addClass('sr-only');
    const searchInputWrap = firstRow.createDiv({
      cls: 'search-input-container global-search-input-container',
    });
    const inputEl = searchInputWrap.createEl('input', {
      attr: {
        id: searchId,
        type: 'search',
        placeholder: 'Search tasks…',
        'aria-label': 'Search tasks',
      },
    });
    const clearSearch = searchInputWrap.createDiv({
      cls: 'search-input-clear-button',
      attr: { 'aria-label': 'Clear search' },
    });
    clearSearch.addEventListener('click', () => {
      void (async () => {
        inputEl.value = '';
        this.deps.setSearchQuery('');
        this.deps.updateSaveSearchBtnVisibility('');
        await this.deps.refreshVisibleList();
      })();
    });
    const matchCase = searchInputWrap.createDiv({
      cls: 'input-right-decorator clickable-icon',
      attr: { 'aria-label': 'Match case' },
    });
    setIcon(matchCase, 'uppercase-lowercase-a');

    // Toggle case sensitivity
    matchCase.addEventListener('click', () => {
      void (async () => {
        const next = !this.deps.getCaseSensitive();
        this.deps.setCaseSensitive(next);
        matchCase.toggleClass('is-active', next);
        await this.deps.refreshVisibleList();
      })();
    });
    // Narrow to HTMLInputElement via runtime guard
    if (!(inputEl instanceof HTMLInputElement)) {
      throw new Error('Failed to create search input element');
    }
    inputEl.value = this.deps.getSearchQuery();
    inputEl.addEventListener('input', () => {
      // Debounce search refresh to avoid excessive re-renders
      if (this.searchRefreshDebounceTimer) {
        window.clearTimeout(this.searchRefreshDebounceTimer);
      }
      this.searchRefreshDebounceTimer = window.setTimeout(() => {
        this.searchRefreshDebounceTimer = null;
        // Update attribute and re-render list only, preserving focus
        this.deps.setSearchQuery(inputEl.value);
        this.deps.updateSaveSearchBtnVisibility(inputEl.value);
        void this.deps.refreshVisibleList();
        // Start debounce timer for history capture
        this.deps.handleSearchHistoryDebounce(inputEl.value);
      }, this.SEARCH_REFRESH_DEBOUNCE_MS);
    });

    // Capture search on Enter key (immediate) - only when both dropdowns are closed
    inputEl.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      // Only capture to history if both dropdowns are not visible
      // This prevents capturing when Enter is used to select from a dropdown
      if (!this.deps.isAnyDropdownVisible()) {
        this.deps.captureSearchToHistory(inputEl.value);
        // Android's "Search" key is an Enter variant: dismiss the keyboard
        // so the search is confirmed and the results are visible.
        if (Platform.isMobile) inputEl.blur();
      }
    });

    // Also handle 'search' event for mobile keyboards (Android magnifying glass button)
    // The search event fires when user presses the search button on mobile
    inputEl.addEventListener('search', () => {
      // Only capture if there's a non-empty query and both dropdowns are closed
      const query = inputEl.value.trim();
      if (query) {
        if (!this.deps.isAnyDropdownVisible()) {
          this.deps.captureSearchToHistory(query);
          if (Platform.isMobile) inputEl.blur();
        }
      }
    });

    // Save/bookmark button for saving current search (outside input, left of settings)
    this.saveSearchBtn = firstRow.createDiv({
      cls: 'clickable-icon todoseq-save-search-btn',
      attr: { 'aria-label': 'Save search' },
    });
    setIcon(this.saveSearchBtn, 'lucide-bookmark');
    this.saveSearchBtn.addEventListener('click', () => {
      this.deps.onSaveSearchClick(this.deps.getSearchQuery());
    });
    // Initially hidden - shown when search has content
    this.saveSearchBtn.addClass('todoseq-hidden');

    // Add Settings button to the right side of the first row
    const settingsPanelId = `todoseq-tasklist-settings-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const settingsBtn = firstRow.createDiv({ cls: 'clickable-icon' });
    setTooltip(settingsBtn, 'Task List settings');
    settingsBtn.setAttr('aria-label', 'Task List settings');
    settingsBtn.setAttr('aria-controls', settingsPanelId);
    settingsBtn.setAttr('aria-expanded', String(false));
    settingsBtn.setAttr('tabindex', '0');
    setIcon(settingsBtn, 'lucide-sliders-horizontal');

    // Create expandable settings section below the first row
    const settingsSection = toolbar.createDiv({
      cls: 'todoseq-tasklist-settings',
    });
    settingsSection.setAttr('id', settingsPanelId);
    settingsSection.addClass('todoseq-settings-section-hidden'); // Start hidden

    // Add "Show completed tasks" dropdown
    const completedTasksSetting = settingsSection.createDiv({
      cls: 'setting-item',
    });
    const completedTasksSettingInfo = completedTasksSetting.createDiv({
      cls: 'setting-item-info',
    });
    completedTasksSettingInfo.createDiv({
      cls: 'setting-item-name',
      text: 'Completed tasks:',
      attr: { for: 'completed-tasks-dropdown' },
    });

    const completedTasksSettingControl = completedTasksSetting.createDiv({
      cls: 'setting-item-control',
    });
    const dropdown = completedTasksSettingControl.createEl('select', {
      cls: 'mod-small ',
      attr: {
        id: 'completed-tasks-dropdown',
        'aria-label': 'Show completed tasks',
      },
    });

    // Add dropdown options
    const options = [
      { value: 'showAll', label: 'Show' },
      { value: 'sortCompletedLast', label: 'Sort to end' },
      { value: 'hideCompleted', label: 'Hide' },
    ];

    for (const option of options) {
      dropdown.createEl('option', {
        attr: { value: option.value },
        text: option.label,
      });
    }

    // Set current view mode
    const currentMode = this.deps.getViewMode();
    dropdown.value = currentMode;

    // Toggle settings section visibility
    const toggleSettings = () => {
      const isNowVisible = settingsSection.hasClass(
        'todoseq-settings-section-visible',
      );
      if (isNowVisible) {
        settingsSection.removeClass('todoseq-settings-section-visible');
        settingsSection.addClass('todoseq-settings-section-hidden');
      } else {
        settingsSection.removeClass('todoseq-settings-section-hidden');
        settingsSection.addClass('todoseq-settings-section-visible');
      }
      settingsBtn.setAttr('aria-expanded', String(!isNowVisible));
      settingsBtn.toggleClass('is-active', !isNowVisible);
    };

    settingsBtn.addEventListener('click', toggleSettings);

    // Keyboard support for settings button
    settingsBtn.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleSettings();
      }
    });

    // Handle dropdown changes
    dropdown.addEventListener('change', () => {
      const selectedValue = dropdown.value as TaskListViewMode;
      this.deps.setViewMode(selectedValue);

      // Persist settings directly
      this.deps.getPlugin().settings.taskListViewMode = selectedValue;
      this.deps.debouncedSaveSettings();

      // Refresh the visible list - preserve scroll position
      this.deps.refreshVisibleList(false).catch((error) => {
        new Notice('Failed to refresh task list');
        console.error('Error refreshing task list:', error);
      });
    });

    // Add Future Task Sorting dropdown
    const futureTasksSetting = settingsSection.createDiv({
      cls: 'setting-item',
    });
    const futureTasksSettingInfo = futureTasksSetting.createDiv({
      cls: 'setting-item-info',
    });
    futureTasksSettingInfo.createDiv({
      cls: 'setting-item-name',
      text: 'Future dated tasks:',
      attr: { for: 'future-tasks-dropdown' },
    });
    //  futureTasksSettingInfo.createEl('div', {
    //    cls: 'setting-item-description',
    //    text: 'Control how tasks with future dates are displayed',
    //  });

    const futureTasksSettingControl = futureTasksSetting.createDiv({
      cls: 'setting-item-control',
    });
    const futureDropdown = futureTasksSettingControl.createEl('select', {
      cls: 'mod-small',
      attr: {
        id: 'future-tasks-dropdown',
        'aria-label': 'Future task sorting',
      },
    });

    // Add future task sorting options
    const futureOptions = [
      { value: 'showAll', label: 'Show' },
      { value: 'showUpcoming', label: 'Show upcoming' },
      { value: 'sortToEnd', label: 'Sort to end' },
      { value: 'hideFuture', label: 'Hide' },
    ];

    for (const option of futureOptions) {
      futureDropdown.createEl('option', {
        attr: { value: option.value },
        text: option.label,
      });
    }

    // Set current future task sorting mode
    futureDropdown.value = this.deps.getPlugin().settings.futureTaskSorting;

    // Handle future task sorting changes
    futureDropdown.addEventListener('change', () => {
      void (async () => {
        const selectedValue = futureDropdown.value as
          'showAll' | 'showUpcoming' | 'sortToEnd' | 'hideFuture';

        // Update settings and re-render
        this.deps.getPlugin().settings.futureTaskSorting = selectedValue;
        this.deps.debouncedSaveSettings();

        // Re-render with new future task sorting - preserve scroll position
        await this.deps.refreshVisibleList(false);
      })();
    });

    // Add "Task descriptions" dropdown
    const descriptionsSetting = settingsSection.createDiv({
      cls: 'setting-item',
    });
    const descriptionsSettingInfo = descriptionsSetting.createDiv({
      cls: 'setting-item-info',
    });
    descriptionsSettingInfo.createDiv({
      cls: 'setting-item-name',
      text: 'Task descriptions:',
    });

    const descriptionsSettingControl = descriptionsSetting.createDiv({
      cls: 'setting-item-control',
    });
    const descriptionsDropdown = descriptionsSettingControl.createEl('select', {
      cls: 'mod-small',
      attr: {
        id: 'task-descriptions-dropdown',
        'aria-label': 'Task description display',
      },
    });

    // Add description display options
    const descriptionOptions = [
      { value: 'hide', label: 'Hide' },
      { value: 'show', label: 'Show' },
    ];

    for (const option of descriptionOptions) {
      descriptionsDropdown.createEl('option', {
        attr: { value: option.value },
        text: option.label,
      });
    }

    // Set current description display mode
    descriptionsDropdown.value =
      this.deps.getPlugin().settings.taskDescriptionDisplay;

    // Handle description display changes
    descriptionsDropdown.addEventListener('change', () => {
      void (async () => {
        const selectedValue = descriptionsDropdown.value as 'hide' | 'show';

        // Update settings and re-render
        const plugin = this.deps.getPlugin();
        plugin.settings.taskDescriptionDisplay = selectedValue;
        this.deps.debouncedSaveSettings();

        // Refresh vault scanner's keyword manager so renderer sees fresh settings
        if (plugin.vaultScanner) {
          await plugin.vaultScanner.updateSettings(plugin.settings);
          // Sync main.ts keywordManager reference
          plugin.keywordManager = plugin.vaultScanner.getKeywordManager();
        }
        this.deps.updateSettings();

        // Re-render with new setting
        await this.deps.refreshVisibleList(false);
      })();
    });

    // Add search results info bar (second row)
    const searchResultsInfo = toolbar.createDiv({
      cls: 'search-results-info',
    });

    // Left side: task count
    const searchResultsWarp = searchResultsInfo.createDiv({
      cls: 'search-results-result-count',
    });
    const searchResultsCount = searchResultsWarp.createSpan();
    searchResultsCount.setText('0 of 0 tasks');

    this.deps.mountIssuesSurface(toolbar, searchResultsInfo);

    // Right side: sort dropdown
    // const sortDropdown = searchResultsInfo.createEl('div');
    const select = searchResultsInfo.createEl('select', {
      cls: 'dropdown',
      attr: {
        'aria-label': 'Sort tasks by',
        'data-sort-mode': 'default',
      },
    });

    const sortOptions = [
      { value: 'default', label: 'Default (file path)' },
      { value: 'sortByScheduled', label: 'Scheduled date' },
      { value: 'sortByDeadline', label: 'Deadline date' },
      { value: 'sortByClosedDate', label: 'Closed date' },
      { value: 'sortByStarted', label: 'Started date' },
      { value: 'sortByPriority', label: 'Priority' },
      { value: 'sortByUrgency', label: 'Urgency' },
      { value: 'sortByKeyword', label: 'Keyword' },
    ];

    for (const option of sortOptions) {
      const optionEl = select.createEl('option', {
        attr: { value: option.value },
      });
      optionEl.setText(option.label);
    }

    // Set current sort mode
    const currentSortMethod = this.deps.getSortMethod();
    select.value = currentSortMethod;

    // Add change handler for dropdown
    select.addEventListener('change', () => {
      const selectedValue = select.value;
      let sortMethod: SortMethod = 'default';

      if (selectedValue === 'sortByScheduled') {
        sortMethod = 'sortByScheduled';
      } else if (selectedValue === 'sortByDeadline') {
        sortMethod = 'sortByDeadline';
      } else if (selectedValue === 'sortByPriority') {
        sortMethod = 'sortByPriority';
      } else if (selectedValue === 'sortByUrgency') {
        sortMethod = 'sortByUrgency';
      } else if (selectedValue === 'sortByKeyword') {
        sortMethod = 'sortByKeyword';
      } else if (selectedValue === 'sortByClosedDate') {
        sortMethod = 'sortByClosedDate';
      } else if (selectedValue === 'sortByStarted') {
        sortMethod = 'sortByStarted';
      }

      // Update the sort method (keep the current view mode)
      this.deps.setSortMethod(sortMethod);

      // Update the dropdown to reflect the current sort method
      select.value = sortMethod;

      // Refresh the visible list (transformForView will handle the sorting)
      // Reset to top since sort order changed fundamentally
      void this.deps.refreshVisibleList(true);
    });

    // Keep a reference for keyboard handlers to focus later
    this.searchInputEl = inputEl;
  }
}
