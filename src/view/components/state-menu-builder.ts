import { Menu, Platform } from 'obsidian';
import type TodoTracker from '../../main';
import { KeywordManager } from '../../utils/keyword-manager';
import { VaultScanner } from '../../services/vault-scanner';

/**
 * Keyword group definition for the state menu
 */
interface KeywordGroupDefinition {
  name: string;
  states: string[];
}

/**
 * Centralized state menu builder for task keyword selection.
 *
 * This class provides a single source of truth for building state selection
 * menus across all views (Editor, Task List, Reader View, Embedded Task Lists).
 *
 * It always reads from the plugin's current settings, ensuring custom keywords
 * are always up-to-date even after settings changes.
 */
export class StateMenuBuilder {
  constructor(private plugin: TodoTracker) {}

  /**
   * Get the current keyword manager from the plugin
   */
  private get keywordManager(): KeywordManager {
    return (
      this.plugin as TodoTracker & { vaultScanner: VaultScanner }
    ).vaultScanner.getKeywordManager();
  }

  /**
   * Get the list of selectable states for the context menu, organized by group
   * Each group shows built-in keywords first, then custom keywords
   */
  public getSelectableStatesForMenu(
    current: string,
  ): { group: string; states: string[] }[] {
    const groups = this.getKeywordGroups();
    const result: { group: string; states: string[] }[] = [];

    for (const group of groups) {
      // Deduplicate while preserving effective keyword order
      const uniqueKeywords = Array.from(new Set(group.states));

      // Filter out empty strings and the current state
      const filteredStates = uniqueKeywords.filter((s) => s && s !== current);

      // Only add the group if it has states
      if (filteredStates.length > 0) {
        result.push({
          group: group.name,
          states: filteredStates,
        });
      }
    }

    return result;
  }

  /**
   * Get keyword groups with built-in and custom keywords
   * Returns groups in order: Active, Inactive, Waiting, Completed, Archived
   */
  private getKeywordGroups(): KeywordGroupDefinition[] {
    return [
      {
        name: 'Active',
        states: this.keywordManager.getKeywordsForGroup('activeKeywords'),
      },
      {
        name: 'Inactive',
        states: this.keywordManager.getKeywordsForGroup('inactiveKeywords'),
      },
      {
        name: 'Waiting',
        states: this.keywordManager.getKeywordsForGroup('waitingKeywords'),
      },
      {
        name: 'Completed',
        states: this.keywordManager.getKeywordsForGroup('completedKeywords'),
      },
      {
        name: 'Archived',
        states: this.keywordManager.getKeywordsForGroup('archivedKeywords'),
      },
    ];
  }

  /**
   * Build a state menu and return it
   */
  public buildStateMenu(
    currentState: string,
    onStateSelected: (state: string) => void | Promise<void>,
  ): Menu {
    const menu = new Menu();

    // Desktop only: on macOS Obsidian defaults the `nativeMenus` vault config to
    // true, which makes showAtPosition render a native menu (and no `.menu`
    // element in the DOM, breaking the menu's DOM-based integration coverage).
    // On mobile, Obsidian 1.16 shows `Menu` natively by default; keep that, so the
    // state menu matches every other menu on a phone and Obsidian owns placement
    // inside the sidebar document.
    if (!Platform.isMobile) {
      menu.setUseNativeMenu(false);
    }

    const groups = this.getSelectableStatesForMenu(currentState);

    for (const g of groups) {
      // Section header (disabled item)
      // menu.addItem((item) => {
      //   item.setTitle(g.group);
      //   item.setDisabled(true);
      // });

      for (const state of g.states) {
        menu.addItem((item) => {
          item.setTitle(state);
          item.onClick(() => {
            void onStateSelected(state);
          });
        });
      }

      // Divider between groups
      menu.addSeparator();
    }

    return menu;
  }
}
