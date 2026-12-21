import {
  PluginSettingTab,
  App,
  Setting,
  Notice,
  DropdownComponent,
  requireApiVersion,
  type SettingControl,
  SettingDefinitionItem,
  SettingDefinitionGroup,
  SettingGroupItem,
} from 'obsidian';
import type TodoTracker from '../main';
import { TaskParser } from '../parser/task-parser';
import {
  parseKeywordInput,
  formatKeywordsForInput,
  validateKeywordGroupsDetailed,
} from '../utils/settings-utils';
import { TodoTrackerSettings } from './settings-types';
import { SUPPORTED_EXTENSIONS } from '../parser/code-comment-task-parser';
import { TaskListView } from '../view/task-list/task-list-view';
import { KeywordGroup } from '../types/task';
import { TransitionParser } from '../services/transition-parser';
import { KeywordManager } from '../utils/keyword-manager';

function hideSettingNameAndControl(setting: Setting): void {
  setting.nameEl.classList.add('todoseq-hidden');
  setting.controlEl.classList.add('todoseq-hidden');
}

type KeywordSettingKey = keyof Pick<
  TodoTrackerSettings,
  | 'additionalActiveKeywords'
  | 'additionalInactiveKeywords'
  | 'additionalWaitingKeywords'
  | 'additionalCompletedKeywords'
  | 'additionalArchivedKeywords'
>;

interface KeywordFieldBinding {
  settingKey: KeywordSettingKey;
  inputEl: HTMLInputElement;
  settingEl: HTMLElement;
}

/**
 * The `stepper` control type, `Setting.addStepper`, and `StepperComponent`
 * ship in Obsidian 1.16.2 but are missing from the pinned 1.16.0 typings.
 * Keep these shapes local and minimal; delete them when the typings
 * declare the real API.
 */
type StepperControl = {
  type: 'stepper';
  key: string;
  min: number;
  max: number;
  step: number;
  defaultValue?: number;
};

type StepperComponentLike = {
  setLimits(min: number, max: number, step: number): StepperComponentLike;
  setValue(value: number): StepperComponentLike;
  onChange(callback: (value: number) => unknown): StepperComponentLike;
};

type SettingWithStepper = Setting & {
  addStepper?(callback: (stepper: StepperComponentLike) => unknown): Setting;
};

/**
 * Numeric setting control: the 1.16.2 stepper when the running app supports
 * it, otherwise the numeric input with the range-warning `validate` hook.
 * The cast is only for the control type the 1.16.0 typings do not know.
 */
function numericControl(options: {
  key: string;
  min: number;
  max: number;
  defaultValue: number;
}): SettingControl {
  if (requireApiVersion('1.16.2')) {
    const stepper: StepperControl = { type: 'stepper', step: 1, ...options };
    return stepper as unknown as SettingControl;
  }
  return {
    type: 'number',
    ...options,
    validate: () => undefined,
  };
}

export class TodoTrackerSettingTab extends PluginSettingTab {
  plugin: TodoTracker;
  // Separate debounce timers for each keyword group input
  private keywordGroupDebounceTimers: Map<string, number> = new Map();
  private fileExtensionsDebounceTimer: number | null = null;
  private transitionValidationDebounceTimer: number | null = null;
  private readonly KEYWORD_DEBOUNCE_MS = 1500;
  private readonly FILE_EXTENSIONS_DEBOUNCE_MS = 500;
  private readonly TRANSITION_VALIDATION_DEBOUNCE_MS = 500;
  private readonly keywordFieldBindings = new Map<
    KeywordSettingKey,
    KeywordFieldBinding
  >();
  // Store dropdown components for default state settings to update when keywords change
  private defaultStateDropdowns: {
    inactive?: DropdownComponent;
    active?: DropdownComponent;
    completed?: DropdownComponent;
  } = {};

  // Store Setting instances for transition settings to attach validation errors
  private transitionSettings: {
    inactive?: Setting;
    active?: Setting;
    completed?: Setting;
    transitions?: Setting;
  } = {};

  private readonly keywordSettingToGroup: Record<
    KeywordSettingKey,
    KeywordGroup
  > = {
    additionalActiveKeywords: 'activeKeywords',
    additionalInactiveKeywords: 'inactiveKeywords',
    additionalWaitingKeywords: 'waitingKeywords',
    additionalCompletedKeywords: 'completedKeywords',
    additionalArchivedKeywords: 'archivedKeywords',
  };

  private readonly sideEffectHandlers: Record<
    string,
    (value: unknown) => Promise<void> | void
  > = {
    formatTaskKeywords: () => this.plugin.updateTaskFormatting(),
    hideTaskPropertiesInReadingView: () =>
      this.plugin.refreshReaderViewFormatter(),
    includeCalloutBlocks: () => this.rescanAndRefresh(),
    includeCommentBlocks: () => this.rescanAndRefresh(),
    includeCodeBlocks: (value) => {
      if (!value) this.plugin.settings.languageCommentSupport = false;
      this.refreshDomState();
      return this.rescanAndRefresh();
    },
    languageCommentSupport: () => this.rescanAndRefresh(),
    enableSmartDateRecognition: (value) => {
      if (!value) this.plugin.settings.smartDateRemoveKeywords = false;
      this.plugin.smartDateProcessor?.setEnabled(Boolean(value));
      this.refreshDomState();
    },
    weekStartsOn: () => {
      // Dashboards render the heatmap's first column from this setting via
      // renderOptions; refreshAllTaskListViews does not reach them.
      this.plugin.dashboardProcessor?.updateSettings();
      return this.refreshViews();
    },
    taskListViewMode: () => this.refreshViews(),
    futureTaskSorting: () => this.refreshViews(),
    taskDescriptionDisplay: () => this.refreshViews(),
    upcomingPeriod: () => this.refreshViews(),
    defaultDeadlineWarningPeriod: () => this.refreshViews(),
    defaultScheduledWarningPeriod: () => this.refreshViews(),
    skipScheduledWarningPeriodIfDeadline: () => this.refreshViews(),
    skipDeadlinePrewarningIfScheduled: () => this.refreshViews(),
    enforceTaskHierarchyDependencies: () => this.refreshDependencySurfaces(),
    enforceCheckboxDependencies: () => this.refreshDependencySurfaces(),
    migrateToTodayState: () => {
      this.plugin.embeddedTaskListProcessor?.updateSettings();
      return this.refreshViews();
    },
    detectOrgModeFiles: (value) => {
      // Sync .org extension with additionalFileExtensions
      const currentExtensions = [
        ...(this.plugin.settings.additionalFileExtensions ?? []),
      ];
      const orgExtension = '.org';

      if (value) {
        // Add .org if not already present
        if (!currentExtensions.includes(orgExtension)) {
          currentExtensions.push(orgExtension);
        }
      } else {
        // Remove .org if present
        const orgIndex = currentExtensions.indexOf(orgExtension);
        if (orgIndex !== -1) {
          currentExtensions.splice(orgIndex, 1);
        }
      }

      this.plugin.settings.additionalFileExtensions = currentExtensions;
      return this.rescanAndRefresh();
    },
    scanCodeFiles: (value) => {
      // Sync code file extensions with additionalFileExtensions
      const codeExtensions = SUPPORTED_EXTENSIONS;
      const currentExtensions = [
        ...(this.plugin.settings.additionalFileExtensions ?? []),
      ];

      if (value) {
        // Snapshot pre-existing extensions before adding code extensions
        if (!this.codeExtensionsSnapshot) {
          this.codeExtensionsSnapshot = [...currentExtensions];
        }
        // Add code extensions not already present
        for (const ext of codeExtensions) {
          if (!currentExtensions.includes(ext)) {
            currentExtensions.push(ext);
          }
        }
      } else {
        // Only remove extensions that were added by this feature,
        // preserving any that the user had manually configured before
        const snapshot = this.codeExtensionsSnapshot ?? [];
        for (const ext of codeExtensions) {
          if (!snapshot.includes(ext)) {
            const idx = currentExtensions.indexOf(ext);
            if (idx !== -1) {
              currentExtensions.splice(idx, 1);
            }
          }
        }
      }

      this.plugin.settings.additionalFileExtensions = currentExtensions;
      return this.rescanAndRefresh();
    },
    useExtendedCheckboxStyles: async () => {
      // Re-create parser to update KeywordManager with new settings; the
      // replacement point installs it into every holder.
      await this.plugin.recreateParser();
    },
  };

  private codeExtensionsSnapshot: string[] | null = null;

  private readonly controlsRequiringTabUpdate = new Set<string>([
    'includeCodeBlocks',
    'enableSmartDateRecognition',
  ]);

  constructor(app: App, plugin: TodoTracker) {
    super(app, plugin);
    this.plugin = plugin;
  }

  private refreshAllTaskListViews = async () => {
    // Ensure the vault scanner's keyword manager has fresh settings
    // (keyword manager is a snapshot; it must be recreated when settings change)
    if (this.plugin.vaultScanner) {
      await this.plugin.vaultScanner.updateSettings(this.plugin.settings);
      // Sync main.ts keywordManager reference so embedded task lists see fresh settings
      this.plugin.keywordManager = this.plugin.vaultScanner.getKeywordManager();
    }

    const leaves = this.app.workspace.getLeavesOfType('todoseq-view');
    const tasks = this.plugin.getTasks();
    for (const leaf of leaves) {
      if (leaf.view instanceof TaskListView) {
        const taskListView = leaf.view;
        // Update keyword manager with new settings before rendering
        taskListView.updateSettings();
        taskListView.updateTasks(tasks);
        // Sync each view's mode from settings before render
        const mode = this.plugin.settings.taskListViewMode;
        taskListView.setViewMode(mode);
        // Update context menu config for settings changes
        taskListView.updateContextMenuConfig();
        // Use lighter refresh instead of full onOpen rebuild
        taskListView.refreshVisibleList().catch((error) => {
          new Notice('Failed to refresh task list');
          console.error('Error refreshing task list:', error);
        });
      }
    }
  };

  private async rescanAndRefresh(): Promise<void> {
    try {
      await this.plugin.recreateParser();
      await this.plugin.scanVault();
      await this.refreshAllTaskListViews();
      this.plugin.refreshVisibleEditorDecorations();
      this.plugin.refreshReaderViewFormatter();
    } catch (parseError) {
      console.error('Failed to rescan vault:', parseError);
    }
  }

  private refreshViews(): Promise<void> {
    return this.refreshAllTaskListViews();
  }

  /** Structural gates change the graph without changing any task revision. */
  private refreshDependencySurfaces(): void {
    this.plugin.taskDependencyManager?.clearCache();
    this.plugin.lifecycleManager?.scheduleDependencySurfaceRefresh();
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    (this.plugin.settings as unknown as Record<string, unknown>)[key] = value;
    await this.sideEffectHandlers[key]?.(value);
    await this.plugin.saveSettings();
    if (this.controlsRequiringTabUpdate.has(key)) {
      this.update();
    }
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    // Compute default values for each state
    const keywordManager = new KeywordManager(this.plugin.settings);
    const defaultInactive = this.getDefaultForGroup(
      keywordManager,
      'inactiveKeywords',
      'TODO',
    );
    const defaultActive = this.getDefaultForGroup(
      keywordManager,
      'activeKeywords',
      'DOING',
    );
    const defaultCompleted = this.getDefaultForGroup(
      keywordManager,
      'completedKeywords',
      'DONE',
    );

    return [
      {
        name: 'Format task keywords',
        desc: 'Highlight task keywords (todo, doing, etc.) in bold with accent color in the editor.',
        control: { type: 'toggle', key: 'formatTaskKeywords' },
      },
      {
        name: 'Hide task properties in Reading view',
        desc: 'When enabled, task property drawers are hidden in Reading view. The note and its properties are unchanged.',
        control: {
          type: 'toggle',
          key: 'hideTaskPropertiesInReadingView',
        },
      },
      {
        type: 'group',
        heading: 'Task detection',
        items: [
          {
            name: 'Include tasks inside quote and callout blocks',
            desc: 'When enabled, include tasks inside quote and callout blocks (>, >[!info], >[!todo], etc.).',
            control: { type: 'toggle', key: 'includeCalloutBlocks' },
          },
          {
            name: 'Include tasks inside comments',
            desc: 'When enabled, include tasks inside comments (%%).',
            control: { type: 'toggle', key: 'includeCommentBlocks' },
          },
          {
            name: 'Include tasks inside code blocks',
            desc: 'When enabled, tasks inside fenced code blocks (``` or ~~~) will be included.',
            control: { type: 'toggle', key: 'includeCodeBlocks' },
          },
          {
            name: 'Enable language comment support',
            desc: 'When enabled, tasks inside code blocks will be detected using language-specific comment patterns e.g. `// TODO`',
            control: {
              type: 'toggle',
              key: 'languageCommentSupport',
              disabled: () => !this.plugin.settings.includeCodeBlocks,
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'Smart date recognition',
        items: [
          {
            name: 'Enable smart date recognition',
            desc: 'Automatically convert natural language dates like "today", "tomorrow", "due next week".',
            control: { type: 'toggle', key: 'enableSmartDateRecognition' },
          },
          {
            name: 'Remove date keywords',
            desc: 'Remove natural language text (e.g., "today", "tomorrow") after conversion to structured dates.',
            control: {
              type: 'toggle',
              key: 'smartDateRemoveKeywords',
              disabled: () => !this.plugin.settings.enableSmartDateRecognition,
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'Task list search and filter',
        items: [
          {
            name: 'Week starts on',
            desc: 'Choose which day the week starts on for date filtering.',
            control: {
              type: 'dropdown',
              key: 'weekStartsOn',
              options: { Monday: 'Monday', Sunday: 'Sunday' },
              defaultValue: 'Monday',
            },
          },
          {
            name: 'Completed tasks',
            desc: 'Choose how completed items are shown in the task list.',
            control: {
              type: 'dropdown',
              key: 'taskListViewMode',
              options: {
                showAll: 'Show all tasks',
                sortCompletedLast: 'Sort completed to end',
                hideCompleted: 'Hide completed',
              },
              defaultValue: 'showAll',
            },
          },
          {
            name: 'Future dated tasks',
            desc: 'Choose how tasks with future dates are displayed in the task list.',
            control: {
              type: 'dropdown',
              key: 'futureTaskSorting',
              options: {
                showAll: 'Show all tasks',
                showUpcoming: 'Show upcoming',
                sortToEnd: 'Sort future to end',
                hideFuture: 'Hide future',
              },
              defaultValue: 'showAll',
            },
          },
          {
            name: 'Task descriptions',
            desc: 'Controls how task descriptions (description: lines) are displayed in the task list.',
            control: {
              type: 'dropdown',
              key: 'taskDescriptionDisplay',
              options: { hide: 'Hide', show: 'Show' },
              defaultValue: 'show',
            },
          },
          {
            name: 'Upcoming period (days)',
            desc: 'Tasks within this many days are shown as "upcoming" when using the show upcoming option.',
            control: numericControl({
              key: 'upcomingPeriod',
              min: 0,
              max: 30,
              defaultValue: 7,
            }),
          },
          {
            name: 'Default sort method',
            desc: 'Choose the default sort method for the task list.',
            control: {
              type: 'dropdown',
              key: 'defaultSortMethod',
              options: {
                default: 'Default (file path)',
                sortByScheduled: 'Scheduled date',
                sortByDeadline: 'Deadline date',
                sortByClosedDate: 'Closed date',
                sortByStarted: 'Started date',
                sortByPriority: 'Priority',
                sortByUrgency: 'Urgency',
                sortByKeyword: 'Keyword',
              },
              defaultValue: 'default',
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'Task keywords',
        items: [
          {
            name: 'Inactive keywords',
            desc: 'Keywords for tasks not yet started (e.g. FIXME, HACK). Built-in: TODO, LATER.',
            render: (setting) => {
              this.configureKeywordGroupSetting(
                setting,
                'additionalInactiveKeywords',
                'Inactive keywords',
                'Keywords for tasks not yet started (e.g. FIXME, HACK). Built-in: TODO, LATER.',
                this.plugin.settings.additionalInactiveKeywords,
              );
              // Run initial validation on open so existing warnings/errors are visible
              // for all keyword groups, not just archived keywords
              window.setTimeout(() => {
                const parsed = this.parseKeywordInputsFromUI();
                const regex = this.validateKeywordRegexForAllGroups(parsed);
                const groups = this.toGroupKeywordInput(regex.validBySetting);
                const validation = validateKeywordGroupsDetailed(groups);
                this.renderKeywordValidationState(
                  regex.errorsByGroup,
                  validation.errors,
                  validation.warnings,
                );
              }, 0);
            },
          },
          {
            name: 'Active keywords',
            desc: 'Keywords for tasks currently being worked on (e.g. STARTED). Built-in: DOING, NOW, IN-PROGRESS.',
            render: (setting) =>
              this.configureKeywordGroupSetting(
                setting,
                'additionalActiveKeywords',
                'Active keywords',
                'Keywords for tasks currently being worked on (e.g. STARTED). Built-in: DOING, NOW, IN-PROGRESS.',
                this.plugin.settings.additionalActiveKeywords,
              ),
          },
          {
            name: 'Waiting keywords',
            desc: 'Keywords for blocked or paused tasks (e.g. ON-HOLD). Built-in: WAIT, WAITING.',
            render: (setting) =>
              this.configureKeywordGroupSetting(
                setting,
                'additionalWaitingKeywords',
                'Waiting keywords',
                'Keywords for blocked or paused tasks (e.g. ON-HOLD). Built-in: WAIT, WAITING.',
                this.plugin.settings.additionalWaitingKeywords,
              ),
          },
          {
            name: 'Completed keywords',
            desc: 'Keywords for finished or abandoned tasks (e.g. NEVER). Built-in: DONE, CANCELLED, CANCELED.',
            render: (setting) =>
              this.configureKeywordGroupSetting(
                setting,
                'additionalCompletedKeywords',
                'Completed keywords',
                'Keywords for finished or abandoned tasks (e.g. NEVER). Built-in: DONE, CANCELLED, CANCELED.',
                this.plugin.settings.additionalCompletedKeywords,
              ),
          },
          {
            name: 'Archived keywords',
            desc: 'Keywords for archived tasks (e.g. OLD). These tasks are styled but NOT collected during vault scans. Built-in: ARCHIVED.',
            render: (setting) =>
              this.configureKeywordGroupSetting(
                setting,
                'additionalArchivedKeywords',
                'Archived keywords',
                'Keywords for archived tasks (e.g. OLD). These tasks are styled but NOT collected during vault scans. Built-in: ARCHIVED.',
                this.plugin.settings.additionalArchivedKeywords,
              ),
          },
          {
            name: 'Migrated state keyword',
            desc: 'Keyword or text to set on the source task after migrating to daily note. Leave empty to disable.',
            control: {
              type: 'text',
              key: 'migrateToTodayState',
              placeholder: '(disabled)',
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'Task state transitions',
        items: [
          {
            name: 'State transitions',
            desc: 'Define how states transition. Each line: STATE -> next_state. Use (a | b) to define multiple initial states.',
            render: (setting) => {
              this.transitionSettings.transitions = setting;
              setting
                .setName('State transitions')
                .setDesc(
                  'Define how states transition. Each line: STATE -> next_state. Use (a | b) to define multiple initial states.',
                )
                .addTextArea((textArea) => {
                  // Set the size of the textarea directly on the underlying element
                  textArea.inputEl.cols = 48;
                  textArea.inputEl.rows = 4;
                  textArea
                    .setValue(
                      this.plugin.settings.stateTransitions.transitionStatements.join(
                        '\n',
                      ),
                    )
                    .setPlaceholder(
                      // workaround agressive obsidianmd/ui/sentence-case lint rule -- states are capitalized
                      'TODO -> DOING -> DONE' +
                        '\n' +
                        '(WAIT | WAITING) -> IN-PROGRESS' +
                        '\n' +
                        'LATER -> NOW -> DONE',
                    )
                    .onChange(async (value: string) => {
                      const statements = value
                        .split('\n')
                        .map((s: string) => s.trim())
                        .filter((s: string) => s.length > 0);
                      this.plugin.settings.stateTransitions.transitionStatements =
                        statements;
                      await this.plugin.saveSettings();

                      // Debounce validation to allow user to finish typing
                      if (this.transitionValidationDebounceTimer) {
                        window.clearTimeout(
                          this.transitionValidationDebounceTimer,
                        );
                      }
                      this.transitionValidationDebounceTimer =
                        window.setTimeout(() => {
                          this.transitionValidationDebounceTimer = null;
                          this.validateTransitionSettings();
                          // Update task list views with new state transition settings
                          this.plugin.updateTaskListViewSettings();
                          // Update task update coordinator with new settings
                          this.plugin.updateTaskUpdateCoordinatorSettings();
                        }, this.TRANSITION_VALIDATION_DEBOUNCE_MS);
                    });
                });
            },
          },
          {
            name: 'Default inactive state',
            desc: 'The default state for inactive tasks when no explicit transition is defined.',
            render: (setting) => {
              this.transitionSettings.inactive = setting;
              setting
                .setName('Default inactive state')
                .setDesc(
                  'The default state for inactive tasks when no explicit transition is defined.',
                )
                .addDropdown((dropdown) => {
                  this.defaultStateDropdowns.inactive = dropdown;
                  this.populateDefaultStateDropdown(
                    dropdown,
                    keywordManager.getInactiveSet(),
                  );
                  dropdown.setValue(
                    this.plugin.settings.stateTransitions.defaultInactive ||
                      defaultInactive,
                  );
                  dropdown.onChange(async (value) => {
                    this.plugin.settings.stateTransitions.defaultInactive =
                      value;
                    await this.plugin.saveSettings();
                    this.validateTransitionSettings();
                    // Update task list views with new state transition settings
                    this.plugin.updateTaskListViewSettings();
                    // Update task update coordinator with new settings
                    this.plugin.updateTaskUpdateCoordinatorSettings();
                  });
                });
            },
          },
          {
            name: 'Default active state',
            desc: 'The default state for active tasks when no explicit transition is defined.',
            render: (setting) => {
              this.transitionSettings.active = setting;
              setting
                .setName('Default active state')
                .setDesc(
                  'The default state for active tasks when no explicit transition is defined.',
                )
                .addDropdown((dropdown) => {
                  this.defaultStateDropdowns.active = dropdown;
                  this.populateDefaultStateDropdown(
                    dropdown,
                    keywordManager.getActiveSet(),
                  );
                  dropdown.setValue(
                    this.plugin.settings.stateTransitions.defaultActive ||
                      defaultActive,
                  );
                  dropdown.onChange(async (value) => {
                    this.plugin.settings.stateTransitions.defaultActive = value;
                    await this.plugin.saveSettings();
                    this.validateTransitionSettings();
                    // Update task list views with new state transition settings
                    this.plugin.updateTaskListViewSettings();
                    // Update task update coordinator with new settings
                    this.plugin.updateTaskUpdateCoordinatorSettings();
                  });
                });
            },
          },
          {
            name: 'Default completed state',
            desc: 'The default state for completed tasks when no explicit transition is defined.',
            render: (setting) => {
              this.transitionSettings.completed = setting;
              setting
                .setName('Default completed state')
                .setDesc(
                  'The default state for completed tasks when no explicit transition is defined.',
                )
                .addDropdown((dropdown) => {
                  this.defaultStateDropdowns.completed = dropdown;
                  this.populateDefaultStateDropdown(
                    dropdown,
                    keywordManager.getCompletedSet(),
                  );
                  dropdown.setValue(
                    this.plugin.settings.stateTransitions.defaultCompleted ||
                      defaultCompleted,
                  );
                  dropdown.onChange(async (value) => {
                    this.plugin.settings.stateTransitions.defaultCompleted =
                      value;
                    await this.plugin.saveSettings();
                    this.validateTransitionSettings();
                    // Update task list views with new state transition settings
                    this.plugin.updateTaskListViewSettings();
                    // Update task update coordinator with new settings
                    this.plugin.updateTaskUpdateCoordinatorSettings();
                  });
                });

              // Initial validation
              window.setTimeout(() => this.validateTransitionSettings(), 0);
            },
          },
          {
            name: 'Track closed date',
            desc: 'Add closed: timestamp when tasks are marked as completed.',
            control: { type: 'toggle', key: 'trackClosedDate' },
          },
          {
            name: 'Enforce blocked tasks',
            desc: 'Block completion while a BLOCKER dependency is incomplete or unresolved. To override, use Complete anyway in the task menu or the command palette.',
            control: { type: 'toggle', key: 'enforceBlockedTasks' },
          },
          {
            name: 'Respect parent and ordered task dependencies',
            desc: 'When enabled, an incomplete child task blocks its parent, and an ORDERED task blocks later siblings. Explicit BLOCKER references always apply.',
            control: {
              type: 'toggle',
              key: 'enforceTaskHierarchyDependencies',
            },
          },
          {
            name: 'Require checkboxes to be complete',
            desc: 'When enabled, unchecked descendant checkboxes block an incomplete parent. This is independent of parent and ORDERED dependencies.',
            control: {
              type: 'toggle',
              key: 'enforceCheckboxDependencies',
            },
          },
          {
            name: 'Track started date',
            desc: 'Add started: timestamp when tasks enter an active state. Manual state changes never remove it.',
            control: { type: 'toggle', key: 'trackStartedDate' },
          },
          {
            name: 'STARTED date records',
            desc: 'Choose whether the started timestamp records the first time a task entered an active state, or the most recent time it did. Only applies while "Track started date" is enabled.',
            control: {
              type: 'dropdown',
              key: 'startedDateMode',
              options: {
                first: 'First activation',
                last: 'Most recent activation',
              },
              defaultValue: 'first',
              disabled: () => !this.plugin.settings.trackStartedDate,
            },
          },
        ],
      },
      this.buildAutoArchiveGroup(),
      {
        type: 'group',
        heading: 'Warning period',
        items: [
          {
            name: 'Deadline advance notice (days)',
            desc: 'Tasks appear this many days before their deadline. Set to 0 to disable.',
            control: numericControl({
              key: 'defaultDeadlineWarningPeriod',
              min: 0,
              max: 30,
              defaultValue: 0,
            }),
          },
          {
            name: 'Scheduled delay (days)',
            desc: 'Tasks appear this many days after their scheduled date. Set to 0 to disable.',
            control: numericControl({
              key: 'defaultScheduledWarningPeriod',
              min: 0,
              max: 30,
              defaultValue: 0,
            }),
          },
          {
            name: 'Ignore scheduled delay when deadline is set',
            desc: 'If a task has both a scheduled date and a deadline, the scheduled delay is ignored.',
            control: {
              type: 'toggle',
              key: 'skipScheduledWarningPeriodIfDeadline',
            },
          },
          {
            name: 'Ignore deadline advance notice when scheduled is set',
            desc: 'If a task has both a scheduled date and a deadline, the deadline advance notice is ignored.',
            control: {
              type: 'toggle',
              key: 'skipDeadlinePrewarningIfScheduled',
            },
          },
        ],
      },
      {
        type: 'group',
        heading: '⚠︎ Experimental features',
        items: [
          {
            name: 'Experimental features',
            render: (setting) => {
              setting.setDesc(
                'Experimental features may be changed significantly or removed entirely in future versions.',
              );
              hideSettingNameAndControl(setting);
            },
          },
          {
            name: 'Detect org-mode files',
            desc: 'When enabled, scans for .org files in vault and detects tasks using org-mode syntax.',
            control: { type: 'toggle', key: 'detectOrgModeFiles' },
          },
          {
            name: 'Scan code files for comments',
            desc: 'When enabled, scans code files (.js, .ts, .py, .rb, .java, .rs, .go, .c, .cpp, .cs, .swift, .kt, .sh, .YAML, .yml, .toml, .SQL, .ini, .r, .dockerfile, .ps1) for todo-style comments and detects them as tasks. Supports multi-line comments and skips keywords inside string literals.',
            control: { type: 'toggle', key: 'scanCodeFiles' },
          },
          {
            name: 'Use extended Markdown checkbox styles',
            desc: 'When enabled, uses themed checkbox styles ([/], [-]) for active and cancelled tasks.',
            control: { type: 'toggle', key: 'useExtendedCheckboxStyles' },
          },
        ],
      },
    ];
  }

  /**
   * Build the Auto-archive settings group. One real, interactive item per
   * concern: the auto-run toggle, the days threshold, one mapping row per
   * completed keyword (toggle + target dropdown), and the dialog entry
   * point. Mapping rows are ordinary items — the nested group.addSetting
   * path did not render in Obsidian's declarative pipeline (verified via
   * CDP probe) — and are regenerated by the dialog on open.
   */
  private buildAutoArchiveGroup(): SettingDefinitionGroup {
    const archive = () => this.plugin.settings.taskArchive;

    const persist = async (mutate: () => void) => {
      mutate();
      await this.plugin.saveSettings();
    };

    return {
      type: 'group',
      heading: 'Auto-archive completed tasks',
      items: [
        {
          name: 'Enable automatic archiving',
          desc: 'When enabled, tasks whose closed date is older than the threshold below are moved to their mapped archived state every time the vault is scanned (including at startup). Off by default.',
          render: (setting) => {
            setting.addToggle((toggle) => {
              toggle.setValue(archive().autoArchiveEnabled).onChange(
                (value) =>
                  void persist(() => {
                    archive().autoArchiveEnabled = value;
                  }),
              );
            });
          },
        },
        {
          name: 'Archive threshold (days)',
          desc: 'Tasks closed at least this many days ago match. Drives automatic runs and the dialog default.',
          render: (setting) => {
            const stepperSetting = setting as SettingWithStepper;
            if (requireApiVersion('1.16.2') && stepperSetting.addStepper) {
              stepperSetting.addStepper((stepper) => {
                stepper
                  .setLimits(1, 3650, 1)
                  .setValue(archive().criterionDays)
                  .onChange((value) => {
                    const parsed = Math.trunc(value);
                    if (parsed >= 1 && parsed <= 3650) {
                      void persist(() => {
                        archive().criterionDays = parsed;
                      });
                    }
                  });
              });
              return;
            }
            setting.addText((text) => {
              text.inputEl.type = 'number';
              text.inputEl.min = '1';
              text.inputEl.max = '3650';
              text
                .setValue(String(archive().criterionDays))
                .onChange((value) => {
                  const parsed = Number.parseInt(value, 10);
                  if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 3650) {
                    void persist(() => {
                      archive().criterionDays = parsed;
                    });
                  }
                });
            });
          },
        },
        // Derived at call time from the current keyword sets (plan 014):
        // every tab render rebuilds the mapping rows, so keyword edits made
        // while the tab is open appear on the next refresh.
        ...this.buildArchiveMappingItems(persist),
        {
          name: 'Preview and archive',
          desc: 'Open the archive dialog to preview matching tasks, exclude specific ones, and run the archive now. Tasks without a closed date are never archived.',
          render: (setting) => {
            setting.addButton((button) =>
              button
                .setButtonText('Preview and archive\u2026')
                .setCta()
                .onClick(() => {
                  this.plugin.lifecycleManager.openArchiveDialog();
                }),
            );
          },
        },
      ],
    };
  }

  /**
   * Build one mapping item per completed keyword (toggle + target dropdown),
   * reading the keyword sets at CALL time — not captured at construction —
   * so a tab re-render always reflects the live keyword vocabulary (plan
   * 014). Persistence writes through to settings.taskArchive.stateMappings.
   */
  private buildArchiveMappingItems(
    persist: (mutate: () => void) => Promise<void>,
  ): SettingGroupItem[] {
    const archive = () => this.plugin.settings.taskArchive;

    const archivedKeywords =
      this.plugin.keywordManager.getKeywordsForGroup('archivedKeywords');
    const defaultTarget = archivedKeywords[0] ?? 'ARCHIVED';

    return this.plugin.keywordManager
      .getKeywordsForGroup('completedKeywords')
      .map((source) => {
        const stored = archive().stateMappings.find((m) => m.source === source);
        const target = stored?.target ?? defaultTarget;
        const targetInvalid =
          stored !== undefined && !archivedKeywords.includes(stored.target);
        return {
          name: `${source} \u2192`,
          desc: targetInvalid
            ? `Target "${target}" is not a valid archived keyword. Add it under Archived keywords (General) or pick another.`
            : `Archive ${source} tasks as ${target}.`,
          render: (setting: Setting) => {
            // Mobile layout hook: Obsidian's phone rules only stack setting
            // rows whose class list does NOT include mod-toggle, and
            // addToggle() stamps exactly that class. This explicit hook lets
            // styles.css re-layout the controls on narrow screens (the name
            // column otherwise crushes the target dropdown to a stub that
            // truncates ARCHIVED → "ARC…").
            setting.settingEl.addClass('todoseq-archive-mapping-item');
            setting.addToggle((toggle) => {
              toggle.setValue(stored?.enabled ?? false).onChange(
                (value) =>
                  void persist(() => {
                    const mappings = archive().stateMappings;
                    const existing = mappings.find((m) => m.source === source);
                    if (existing) {
                      existing.enabled = value;
                    } else {
                      mappings.push({ source, enabled: value, target });
                    }
                  }),
              );
            });
            setting.addDropdown((dropdown) => {
              for (const t of archivedKeywords) {
                dropdown.addOption(t, t);
              }
              if (targetInvalid) {
                dropdown.addOption(target, `${target} (invalid)`);
              }
              dropdown.setValue(target).onChange(
                (value) =>
                  void persist(() => {
                    const mappings = archive().stateMappings;
                    const existing = mappings.find((m) => m.source === source);
                    if (existing) {
                      existing.target = value;
                    } else {
                      mappings.push({ source, enabled: false, target: value });
                    }
                    // Keep the visible row description in sync with the
                    // stored target instead of waiting for a tab re-render
                    // (clarify pass: descriptions describe the live state).
                    const nowInvalid = !archivedKeywords.includes(value);
                    setting.setDesc(
                      nowInvalid
                        ? `Target "${value}" is not a valid archived keyword. Add it under Archived keywords (General) or pick another.`
                        : `Archive ${source} tasks as ${value}.`,
                    );
                  }),
              );
            });
          },
        };
      });
  }

  /**
   * Re-render the whole tab while preserving the user's editing state
   * (plan 014 Step 2). Triggered by the debounced keyword commit: keyword
   * edits change the archive mapping rows, and the rows derive at render
   * time, so only a tab update surfaces them.
   *
   * Guard: record the focused keyword input (via keywordFieldBindings) plus
   * caret position and the settings scroll position, call update(), then
   * restore focus/caret/scroll on the next frame against the REBUILT DOM.
   * If the focused element is not a bound keyword input, skip focus
   * restoration for that case (acceptable degradation per plan).
   */
  private async refreshPreservingEditingState(): Promise<void> {
    const active =
      typeof activeDocument !== 'undefined'
        ? activeDocument.activeElement
        : null;
    // Identity match against the bindings map — NOT instanceof: the settings
    // modal can live in a separate window (Obsidian 1.13+), whose elements
    // belong to a different JS realm, so a main-realm `instanceof
    // HTMLInputElement` would be false for the very input we need to match.
    const focusedBinding = active
      ? Array.from(this.keywordFieldBindings.values()).find(
          (binding) => binding.inputEl === active,
        )
      : undefined;
    const caret =
      focusedBinding && active
        ? {
            start: (active as HTMLInputElement).selectionStart,
            end: (active as HTMLInputElement).selectionEnd,
          }
        : null;

    const scroller = this.getSettingsScrollContainer();
    const scrollTop = scroller?.scrollTop ?? null;

    this.update();

    await new Promise<void>((resolve) => {
      window.setTimeout(() => resolve(), 0);
    });

    if (focusedBinding && caret) {
      const fresh = Array.from(this.keywordFieldBindings.values()).find(
        (binding) => binding.settingKey === focusedBinding.settingKey,
      );
      const inputEl = fresh?.inputEl;
      if (inputEl) {
        inputEl.focus();
        try {
          inputEl.setSelectionRange(caret.start, caret.end);
        } catch {
          // setSelectionRange can throw on non-text inputs; focus is enough.
        }
      }
    }
    if (scroller && scrollTop !== null) {
      scroller.scrollTop = scrollTop;
    }
  }

  /**
   * Find the settings tab's scrollable ancestor (the element the user is
   * actually scrolling). Walks up from containerEl to the first ancestor
   * that can scroll vertically.
   */
  private getSettingsScrollContainer(): HTMLElement | null {
    let el: HTMLElement | null = this.containerEl;
    while (el) {
      const style =
        typeof activeWindow !== 'undefined'
          ? activeWindow.getComputedStyle(el)
          : null;
      if (
        style &&
        style.overflowY === 'auto' &&
        el.scrollHeight > el.clientHeight
      ) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  /**
   * Validate and parse file extensions from user input
   * @param input The raw user input string
   * @returns Object with valid extensions and invalid extensions
   */
  private validateFileExtensions(input: string): {
    valid: string[];
    invalid: string[];
  } {
    const valid: string[] = [];
    const invalid: string[] = [];

    // Parse CSV, trim whitespace
    const parsed = input
      .split(',')
      .map((ext) => ext.trim().toLowerCase())
      .filter((ext) => ext.length > 0);

    for (const ext of parsed) {
      // Must start with a dot
      if (!ext.startsWith('.')) {
        invalid.push(ext);
        continue;
      }

      // Must have at least one character after the dot
      if (ext.length < 2) {
        invalid.push(ext);
        continue;
      }

      // Must contain only valid characters (letters, numbers, dots, hyphens, underscores)
      // Allow multi-level extensions like .txt.bak
      if (!/^\.[a-zA-Z0-9._-]+$/.test(ext)) {
        invalid.push(ext);
        continue;
      }

      valid.push(ext);
    }

    return { valid, invalid };
  }

  /**
   * Configure a keyword group setting with validation
   * Uses flat settings properties: additionalActiveKeywords, additionalInactiveKeywords,
   * additionalWaitingKeywords, additionalCompletedKeywords, additionalArchivedKeywords
   */
  private configureKeywordGroupSetting(
    setting: Setting,
    settingKey: KeywordSettingKey,
    name: string,
    description: string,
    currentValue: string[],
  ): void {
    setting.setName(name).setDesc(description);

    setting.addText((text) => {
      text
        .setValue(formatKeywordsForInput(currentValue))
        .setPlaceholder('KEYWORD')
        .onChange((value) => {
          this.keywordFieldBindings.set(settingKey, {
            settingKey,
            inputEl: text.inputEl,
            settingEl: setting.settingEl,
          });

          // Force uppercase in the UI field immediately
          const forced = value.toUpperCase();
          if (forced !== value) {
            try {
              text.setValue(forced);
            } catch {
              // no-op if API surface changes
            }
          }

          this.scheduleKeywordCommit(settingKey);
        });

      // Commit immediately when the field loses focus so the user never
      // waits out the debounce after finishing an edit.
      text.inputEl.addEventListener('blur', () => {
        this.flushKeywordCommit(settingKey);
      });

      this.keywordFieldBindings.set(settingKey, {
        settingKey,
        inputEl: text.inputEl,
        settingEl: setting.settingEl,
      });
    });
  }

  /**
   * Debounce keyword commits for a longer idle period so typing a keyword
   * (including spaces and commas) does not trigger cleanup or a vault rescan.
   */
  private scheduleKeywordCommit(settingKey: KeywordSettingKey): void {
    const existingTimer = this.keywordGroupDebounceTimers.get(settingKey);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
    }

    const newTimer = window.setTimeout(() => {
      void this.commitKeywordSettings(settingKey);
    }, this.KEYWORD_DEBOUNCE_MS);

    this.keywordGroupDebounceTimers.set(settingKey, newTimer);
  }

  /**
   * Commit a pending keyword edit immediately (called when the field loses
   * focus). Does nothing when no edit is pending.
   */
  private flushKeywordCommit(settingKey: KeywordSettingKey): void {
    const existingTimer = this.keywordGroupDebounceTimers.get(settingKey);
    if (!existingTimer) {
      return;
    }
    window.clearTimeout(existingTimer);
    this.keywordGroupDebounceTimers.delete(settingKey);
    void this.commitKeywordSettings(settingKey);
  }

  /**
   * Parse, validate, persist and apply all keyword fields, then rescan the
   * vault and refresh open views. Runs after the idle debounce or on blur.
   */
  private async commitKeywordSettings(
    settingKey: KeywordSettingKey,
  ): Promise<void> {
    // Clear the timer from the map when it executes
    this.keywordGroupDebounceTimers.delete(settingKey);

    // Parse and validate all keyword fields so all groups get updated warnings/errors
    const parsedBySetting = this.parseKeywordInputsFromUI();
    const regexValidation =
      this.validateKeywordRegexForAllGroups(parsedBySetting);
    const groupsForValidation = this.toGroupKeywordInput(
      regexValidation.validBySetting,
    );
    const keywordValidation =
      validateKeywordGroupsDetailed(groupsForValidation);

    this.renderKeywordValidationState(
      regexValidation.errorsByGroup,
      keywordValidation.errors,
      keywordValidation.warnings,
    );

    // Persist parsed values that pass regex safety. KeywordManager handles
    // semantic validation for duplicates/group placement conflicts.
    for (const [key, values] of Object.entries(
      regexValidation.validBySetting,
    )) {
      this.plugin.settings[key as KeywordSettingKey] = values;
    }
    await this.plugin.saveSettings();

    // Update default state dropdowns when keywords change
    await this.updateDefaultStateDropdowns();

    // Re-validate transition settings when keywords change
    this.validateTransitionSettings();

    // Recreate parser and rescan
    try {
      await this.plugin.recreateParser();
      await this.plugin.scanVault();
      await this.refreshAllTaskListViews();
      this.plugin.refreshVisibleEditorDecorations();
      this.plugin.refreshReaderViewFormatter();
    } catch (parseError) {
      console.error('Failed to recreate parser with keywords:', parseError);
    }

    // Keyword sets changed → the archive mapping rows (derived at
    // render time) are stale. Re-render the tab once, guarded to
    // preserve focus/caret/scroll (plan 014 Step 2). Runs after
    // recreateParser so plugin.keywordManager is already fresh.
    try {
      await this.refreshPreservingEditingState();
    } catch (refreshError) {
      console.debug('TODOseq: archive mapping refresh skipped:', refreshError);
    }
  }

  private parseKeywordInputsFromUI(): Record<KeywordSettingKey, string[]> {
    const fallback: Record<KeywordSettingKey, string[]> = {
      additionalActiveKeywords: [
        ...(this.plugin.settings.additionalActiveKeywords ?? []),
      ],
      additionalInactiveKeywords: [
        ...(this.plugin.settings.additionalInactiveKeywords ?? []),
      ],
      additionalWaitingKeywords: [
        ...(this.plugin.settings.additionalWaitingKeywords ?? []),
      ],
      additionalCompletedKeywords: [
        ...(this.plugin.settings.additionalCompletedKeywords ?? []),
      ],
      additionalArchivedKeywords: [
        ...(this.plugin.settings.additionalArchivedKeywords ?? []),
      ],
    };

    for (const [settingKey, binding] of this.keywordFieldBindings.entries()) {
      fallback[settingKey] = parseKeywordInput(
        binding.inputEl.value.toUpperCase(),
      );
    }

    return fallback;
  }

  private validateKeywordRegexForAllGroups(
    parsedBySetting: Record<KeywordSettingKey, string[]>,
  ): {
    validBySetting: Record<KeywordSettingKey, string[]>;
    errorsByGroup: Record<KeywordGroup, string[]>;
  } {
    const validBySetting: Record<KeywordSettingKey, string[]> = {
      additionalActiveKeywords: [],
      additionalInactiveKeywords: [],
      additionalWaitingKeywords: [],
      additionalCompletedKeywords: [],
      additionalArchivedKeywords: [],
    };

    const errorsByGroup: Record<KeywordGroup, string[]> = {
      activeKeywords: [],
      inactiveKeywords: [],
      waitingKeywords: [],
      completedKeywords: [],
      archivedKeywords: [],
    };

    for (const settingKey of Object.keys(
      parsedBySetting,
    ) as KeywordSettingKey[]) {
      const group = this.keywordSettingToGroup[settingKey];
      for (const token of parsedBySetting[settingKey]) {
        const keywordToValidate = token.startsWith('-')
          ? token.slice(1)
          : token;
        try {
          TaskParser.validateKeywords([keywordToValidate]);
          validBySetting[settingKey].push(token);
        } catch {
          errorsByGroup[group].push(`Invalid keyword syntax: ${token}`);
        }
      }
    }

    return { validBySetting, errorsByGroup };
  }

  private toGroupKeywordInput(bySetting: Record<KeywordSettingKey, string[]>): {
    activeKeywords: string[];
    inactiveKeywords: string[];
    waitingKeywords: string[];
    completedKeywords: string[];
    archivedKeywords: string[];
  } {
    return {
      activeKeywords: bySetting.additionalActiveKeywords,
      inactiveKeywords: bySetting.additionalInactiveKeywords,
      waitingKeywords: bySetting.additionalWaitingKeywords,
      completedKeywords: bySetting.additionalCompletedKeywords,
      archivedKeywords: bySetting.additionalArchivedKeywords,
    };
  }

  private renderKeywordValidationState(
    regexErrorsByGroup: Record<KeywordGroup, string[]>,
    keywordErrors: Array<{ group: KeywordGroup; message: string }>,
    keywordWarnings: Array<{ group: KeywordGroup; message: string }>,
  ): void {
    const errorsByGroup: Record<KeywordGroup, string[]> = {
      activeKeywords: [...regexErrorsByGroup.activeKeywords],
      inactiveKeywords: [...regexErrorsByGroup.inactiveKeywords],
      waitingKeywords: [...regexErrorsByGroup.waitingKeywords],
      completedKeywords: [...regexErrorsByGroup.completedKeywords],
      archivedKeywords: [...regexErrorsByGroup.archivedKeywords],
    };
    const warningsByGroup: Record<KeywordGroup, string[]> = {
      activeKeywords: [],
      inactiveKeywords: [],
      waitingKeywords: [],
      completedKeywords: [],
      archivedKeywords: [],
    };

    for (const issue of keywordErrors) {
      errorsByGroup[issue.group].push(issue.message);
    }

    for (const issue of keywordWarnings) {
      warningsByGroup[issue.group].push(issue.message);
    }

    for (const binding of this.keywordFieldBindings.values()) {
      binding.inputEl.classList.remove('todoseq-invalid-input');

      const existingErrors = binding.settingEl.querySelectorAll(
        '.todoseq-setting-item-error',
      );
      for (const el of Array.from(existingErrors)) {
        el.remove();
      }

      const existingWarnings = binding.settingEl.querySelectorAll(
        '.todoseq-setting-item-warning',
      );
      for (const el of Array.from(existingWarnings)) {
        el.remove();
      }

      const group = this.keywordSettingToGroup[binding.settingKey];
      const groupErrors = Array.from(new Set(errorsByGroup[group]));
      const groupWarnings = Array.from(new Set(warningsByGroup[group]));
      const settingInfo = binding.settingEl.querySelector('.setting-item-info');
      if (!settingInfo) {
        continue;
      }

      if (groupErrors.length > 0) {
        const errorDiv = settingInfo.createDiv({
          cls: 'todoseq-setting-item-error',
        });
        for (const message of groupErrors) {
          errorDiv.createDiv({ text: message });
        }
        binding.inputEl.classList.add('todoseq-invalid-input');
      }

      if (groupWarnings.length > 0) {
        const warningDiv = settingInfo.createDiv({
          cls: 'todoseq-setting-item-warning',
        });
        for (const message of groupWarnings) {
          warningDiv.createDiv({ text: message });
        }
      }
    }
  }

  /**
   * Populate a default state dropdown with keywords from the specified group.
   */
  private populateDefaultStateDropdown(
    dropdown: DropdownComponent,
    keywords: Set<string>,
  ): void {
    // Clear existing options
    dropdown.selectEl.empty();

    // Add keywords in sorted order
    const sortedKeywords = Array.from(keywords).sort();
    for (const keyword of sortedKeywords) {
      dropdown.selectEl.createEl('option', {
        text: keyword,
        attr: { value: keyword },
      });
    }
  }

  /**
   * Get the default value for a keyword group.
   * Uses the preferred default (TODO/DOING/DONE) if it exists in the keyword set,
   * otherwise uses the first keyword from the ordered list for that group.
   */
  private getDefaultForGroup(
    keywordManager: KeywordManager,
    group: 'inactiveKeywords' | 'activeKeywords' | 'completedKeywords',
    preferredDefault: string,
  ): string {
    const keywordSet = keywordManager.getKeywordsForGroup(group);
    if (keywordSet.length === 0) {
      return preferredDefault;
    }
    if (keywordSet.includes(preferredDefault)) {
      return preferredDefault;
    }
    return keywordSet[0];
  }

  /**
   * Update all default state dropdowns when keywords change.
   */
  private async updateDefaultStateDropdowns(): Promise<void> {
    const keywordManager = new KeywordManager(this.plugin.settings);
    let needsSave = false;

    if (this.defaultStateDropdowns.inactive) {
      const currentValue = this.defaultStateDropdowns.inactive.getValue();
      this.populateDefaultStateDropdown(
        this.defaultStateDropdowns.inactive,
        keywordManager.getInactiveSet(),
      );
      // Restore current value if it still exists, otherwise use computed default
      if (currentValue && keywordManager.getInactiveSet().has(currentValue)) {
        this.defaultStateDropdowns.inactive.setValue(currentValue);
      } else {
        const defaultInactive = this.getDefaultForGroup(
          keywordManager,
          'inactiveKeywords',
          'TODO',
        );
        this.defaultStateDropdowns.inactive.setValue(defaultInactive);
        this.plugin.settings.stateTransitions.defaultInactive = defaultInactive;
        needsSave = true;
      }
    }

    if (this.defaultStateDropdowns.active) {
      const currentValue = this.defaultStateDropdowns.active.getValue();
      this.populateDefaultStateDropdown(
        this.defaultStateDropdowns.active,
        keywordManager.getActiveSet(),
      );
      if (currentValue && keywordManager.getActiveSet().has(currentValue)) {
        this.defaultStateDropdowns.active.setValue(currentValue);
      } else {
        const defaultActive = this.getDefaultForGroup(
          keywordManager,
          'activeKeywords',
          'DOING',
        );
        this.defaultStateDropdowns.active.setValue(defaultActive);
        this.plugin.settings.stateTransitions.defaultActive = defaultActive;
        needsSave = true;
      }
    }

    if (this.defaultStateDropdowns.completed) {
      const currentValue = this.defaultStateDropdowns.completed.getValue();
      this.populateDefaultStateDropdown(
        this.defaultStateDropdowns.completed,
        keywordManager.getCompletedSet(),
      );
      if (currentValue && keywordManager.getCompletedSet().has(currentValue)) {
        this.defaultStateDropdowns.completed.setValue(currentValue);
      } else {
        const defaultCompleted = this.getDefaultForGroup(
          keywordManager,
          'completedKeywords',
          'DONE',
        );
        this.defaultStateDropdowns.completed.setValue(defaultCompleted);
        this.plugin.settings.stateTransitions.defaultCompleted =
          defaultCompleted;
        needsSave = true;
      }
    }

    if (needsSave) {
      await this.plugin.saveSettings();
    }
  }

  /**
   * Validate and display transition settings errors.
   * Attaches errors to individual settings using the same pattern as keyword errors.
   */
  private validateTransitionSettings(): void {
    const keywordManager = new KeywordManager(this.plugin.settings);
    const parser = new TransitionParser(keywordManager);
    const result = parser.parse(
      this.plugin.settings.stateTransitions.transitionStatements,
    );

    // Clear previous errors from all transition settings
    this.clearTransitionSettingErrors();

    // Check for default state errors (only if value is not empty)
    const allKeywords = keywordManager.getAllKeywords();

    // Validate inactive default
    const inactive = this.plugin.settings.stateTransitions.defaultInactive;
    if (inactive && !allKeywords.includes(inactive)) {
      this.attachInfoToSetting(
        this.transitionSettings.inactive,
        `Default inactive state '${inactive}' not found in keywords.`,
      );
    }

    // Validate active default
    const active = this.plugin.settings.stateTransitions.defaultActive;
    if (active && !allKeywords.includes(active)) {
      this.attachInfoToSetting(
        this.transitionSettings.active,
        `Default active state '${active}' not found in keywords.`,
      );
    }

    // Validate completed default
    const completed = this.plugin.settings.stateTransitions.defaultCompleted;
    if (completed && !allKeywords.includes(completed)) {
      this.attachInfoToSetting(
        this.transitionSettings.completed,
        `Default completed state '${completed}' not found in keywords.`,
      );
    }

    // Display transition errors - use same styling as keyword errors
    if (result.errors.length > 0) {
      this.attachErrorsToSetting(
        this.transitionSettings.transitions,
        result.errors.map((e) => e.message),
      );
    }
  }

  /**
   * Clear previous error/warning elements from transition settings.
   */
  private clearTransitionSettingErrors(): void {
    const settings = [
      this.transitionSettings.inactive,
      this.transitionSettings.active,
      this.transitionSettings.completed,
      this.transitionSettings.transitions,
    ];

    for (const setting of settings) {
      if (!setting) continue;

      // Clear error divs
      const existingErrors = setting.settingEl.querySelectorAll(
        '.todoseq-setting-item-error',
      );
      for (const el of Array.from(existingErrors)) {
        el.remove();
      }

      // Clear info/warning divs
      const existingInfos = setting.settingEl.querySelectorAll(
        '.todoseq-setting-item-info',
      );
      for (const el of Array.from(existingInfos)) {
        el.remove();
      }

      // Clear invalid input highlighting
      const textArea = setting.settingEl.querySelector('textarea');
      if (textArea) {
        textArea.classList.remove('todoseq-invalid-input');
      }
    }
  }

  /**
   * Attach info messages to a setting's info area.
   */
  private attachInfoToSetting(
    setting: Setting | undefined,
    message: string,
  ): void {
    if (!setting) return;

    const settingInfo = setting.settingEl.querySelector('.setting-item-info');
    if (!settingInfo) return;

    let infoDiv = settingInfo.querySelector('.todoseq-info-message');
    if (!infoDiv) {
      infoDiv = settingInfo.createDiv({
        cls: 'todoseq-setting-item-warning',
      });
    }

    infoDiv.createDiv({ text: message });
  }

  /**
   * Attach error messages to a setting, similar to keyword errors.
   */
  private attachErrorsToSetting(
    setting: Setting | undefined,
    messages: string[],
  ): void {
    if (!setting || messages.length === 0) return;

    const settingInfo = setting.settingEl.querySelector('.setting-item-info');
    if (!settingInfo) return;

    const errorDiv = settingInfo.createDiv({
      cls: 'todoseq-setting-item-error',
    });
    for (const message of messages) {
      errorDiv.createDiv({ text: message });
    }

    // Highlight the input field
    const textArea = setting.settingEl.querySelector('textarea');
    if (textArea) {
      textArea.classList.add('todoseq-invalid-input');
    }
  }
}
