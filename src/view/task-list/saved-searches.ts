import { ConfirmationModal, Notice, setTooltip } from 'obsidian';
import type { App } from 'obsidian';
import type TodoTracker from '../../main';
import type { SavedSearch } from '../../settings/settings-types';
import {
  createSavedSearch,
  addSavedSearch,
  updateSavedSearch,
  deleteSavedSearch as removeSavedSearch,
  findSavedSearchByQuery,
} from '../../services/saved-search-manager';
import { SavedSearchDialog } from '../components/saved-search-dialog';
import type { SortMethod, TaskListViewMode } from './task-list-filter';

export interface SavedSearchesDeps {
  app: App;
  getPlugin(): TodoTracker;
  getDialogHostDocument(): Document | undefined;
  /** Current text in the search input, when the toolbar exists. */
  getSearchInputValue(): string | undefined;
  getSearchQuery(): string;
  getSaveSearchBtn(): HTMLElement | null;
  getViewMode(): TaskListViewMode;
  getSortMethod(): SortMethod;
  getCaseSensitive(): boolean;
  setSavedSearchesInDropdown(savedSearches: SavedSearch[]): void;
}

/**
 * Saved-search dialogs and the bookmark button state on the Task List toolbar.
 */
export class SavedSearchesController {
  constructor(private readonly deps: SavedSearchesDeps) {}

  /** Save button click: edit the matching saved search or open the save dialog. */
  handleSaveButtonClick(query: string): void {
    const matchingSaved = query.trim()
      ? findSavedSearchByQuery(this.deps.getPlugin().settings, query)
      : undefined;
    if (matchingSaved) {
      this.openEditDialog(matchingSaved);
    } else {
      this.openSaveDialog();
    }
  }

  /**
   * Open save dialog for creating a new saved search
   */
  openSaveDialog(prefilledQuery?: string): void {
    const query =
      prefilledQuery ??
      this.deps.getSearchInputValue() ??
      this.deps.getSearchQuery();
    const plugin = this.deps.getPlugin();

    const dialog = new SavedSearchDialog({
      query,
      currentViewMode: this.deps.getViewMode(),
      currentSortMethod: this.deps.getSortMethod(),
      currentFutureTaskSorting: plugin.settings.futureTaskSorting,
      currentMatchCase: this.deps.getCaseSensitive(),
      onSave: (savedData) => {
        const newSearch = createSavedSearch(savedData.name, savedData.query, {
          viewMode: savedData.viewMode,
          sortMethod: savedData.sortMethod,
          futureTaskSorting: savedData.futureTaskSorting,
          matchCase: savedData.matchCase,
        });
        addSavedSearch(plugin.settings, newSearch);
        void plugin.saveSettings();
        // Refresh dropdown with updated saved searches
        this.refreshSavedSearchesInDropdown();
        new Notice(`Saved search "${newSearch.name}" created`);
      },
      onCancel: () => {
        // No-op
      },
    });
    dialog.open(this.deps.getDialogHostDocument());
  }

  /**
   * Open edit dialog for an existing saved search
   */
  openEditDialog(search: SavedSearch): void {
    const plugin = this.deps.getPlugin();
    const dialog = new SavedSearchDialog({
      existingSearch: search,
      currentViewMode: this.deps.getViewMode(),
      currentSortMethod: this.deps.getSortMethod(),
      currentFutureTaskSorting: plugin.settings.futureTaskSorting,
      currentMatchCase: this.deps.getCaseSensitive(),
      onSave: (savedData) => {
        updateSavedSearch(plugin.settings, search.id, {
          name: savedData.name,
          query: savedData.query,
          viewMode: savedData.viewMode,
          sortMethod: savedData.sortMethod,
          futureTaskSorting: savedData.futureTaskSorting,
          matchCase: savedData.matchCase,
        });
        void plugin.saveSettings();
        this.refreshSavedSearchesInDropdown();
        // If this saved search was active, update the indicator
        this.updateSaveBtnVisibility(this.deps.getSearchQuery());
        new Notice(`Saved search "${savedData.name}" updated`);
      },
      onDelete: () => {
        this.deleteSavedSearch(search, () => dialog.close());
      },
      onCancel: () => {
        // No-op
      },
    });
    dialog.open(this.deps.getDialogHostDocument());
  }

  /**
   * Delete a saved search after confirmation via Obsidian ConfirmationModal
   */
  deleteSavedSearch(search: SavedSearch, onDeleted?: () => void): void {
    const plugin = this.deps.getPlugin();
    const modal = new ConfirmationModal(this.deps.app);
    modal.setTitle('Delete saved search');
    modal.setContent(
      `Are you sure you want to delete the saved search "${search.name}"?`,
    );
    modal.addButton((btn) => {
      btn.setButtonText('Delete');
      btn.setDestructive();
      btn.onClick(() => {
        removeSavedSearch(plugin.settings, search.id);
        void plugin.saveSettings();
        this.refreshSavedSearchesInDropdown();
        this.updateSaveBtnVisibility(this.deps.getSearchQuery());
        new Notice(`Saved search "${search.name}" deleted`);
        onDeleted?.();
      });
    });
    modal.addCancelButton();
    modal.open();
  }

  /** Push the plugin's saved searches to the options dropdown. */
  refreshSavedSearchesInDropdown(): void {
    this.deps.setSavedSearchesInDropdown(
      this.deps.getPlugin().settings.savedSearches,
    );
  }

  /**
   * Update save button visibility and active saved search indicator.
   * Shows save button when search has content, highlights when matching a
   * saved search. The saved search name is shown as a tooltip on the icon.
   */
  updateSaveBtnVisibility(query: string): void {
    const saveSearchBtn = this.deps.getSaveSearchBtn();
    if (!saveSearchBtn) return;

    const hasContent = query.trim().length > 0;
    saveSearchBtn.toggleClass('todoseq-hidden', !hasContent);

    const matchingSaved = hasContent
      ? findSavedSearchByQuery(this.deps.getPlugin().settings, query)
      : undefined;

    saveSearchBtn.toggleClass(
      'todoseq-save-search-btn-active',
      !!matchingSaved,
    );

    // Show saved search name as tooltip; otherwise use default label
    if (matchingSaved) {
      saveSearchBtn.setAttr(
        'aria-label',
        `Saved search: ${matchingSaved.name}`,
      );
      setTooltip(saveSearchBtn, matchingSaved.name);
    } else {
      saveSearchBtn.setAttr('aria-label', 'Save search');
      setTooltip(saveSearchBtn, 'Save search');
    }
  }
}
