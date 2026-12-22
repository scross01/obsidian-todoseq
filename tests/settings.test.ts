/**
 * @jest-environment jsdom
 */

import { TodoTrackerSettingTab } from '../src/settings/settings';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';
import { createBaseSettings } from './helpers/test-helper';
import { DefaultSettings } from '../src/settings/settings-types';
import { SUPPORTED_EXTENSIONS } from '../src/parser/code-comment-task-parser';
import type { SettingDefinitionItem } from 'obsidian';
import { requireApiVersion, Setting } from 'obsidian';

// Mock obsidian
jest.mock('obsidian', () => ({
  PluginSettingTab: class MockPluginSettingTab {
    app: Record<string, unknown>;
    plugin: Record<string, unknown>;
    constructor(app: Record<string, unknown>, plugin: Record<string, unknown>) {
      this.app = app;
      this.plugin = plugin;
    }
    getSettingDefinitions() {
      return [];
    }
    getControlValue(_key: string) {
      return undefined;
    }
    setControlValue(_key: string, _value: unknown) {}
    update() {}
    refreshDomState() {}
    hide() {}
  },
  requireApiVersion: jest.fn(() => false),
  Setting: class MockSetting {
    private nameText = '';
    private descText = '';
    private headingFlag = false;
    private controlCallback: ((component: unknown) => void) | null = null;
    nameEl = activeDocument.createElement('div');
    controlEl = activeDocument.createElement('div');

    setName(name: string): this {
      this.nameText = name;
      return this;
    }

    setDesc(desc: string): this {
      this.descText = desc;
      return this;
    }

    setHeading(): this {
      this.headingFlag = true;
      return this;
    }

    addText(callback: (component: unknown) => void): this {
      this.controlCallback = callback;
      const inputEl = activeDocument.createElement('input');
      const textComponent = {
        // Mirror the real TextComponent: setValue writes to the input.
        setValue: jest.fn(function (
          this: { inputEl: HTMLInputElement },
          value: string,
        ) {
          this.inputEl.value = value;
          return this;
        }),
        setPlaceholder: jest.fn().mockReturnThis(),
        onChange: jest.fn().mockReturnThis(),
        inputEl,
      };
      callback(textComponent);
      // Mirror the real Setting: the control mounts into settingEl.
      this.settingEl.appendChild(inputEl);
      return this;
    }

    addTextArea(callback: (component: unknown) => void): this {
      this.controlCallback = callback;
      const textAreaComponent = {
        setValue: jest.fn().mockReturnThis(),
        setPlaceholder: jest.fn().mockReturnThis(),
        onChange: jest.fn().mockReturnThis(),
        inputEl: activeDocument.createElement('textarea'),
      };
      callback(textAreaComponent);
      return this;
    }

    lastStepper: {
      setLimits: jest.Mock;
      setValue: jest.Mock;
      onChange: jest.Mock;
    } | null = null;

    addStepper(callback: (component: unknown) => void): this {
      this.controlCallback = callback;
      const stepperEl = activeDocument.createElement('div');
      stepperEl.className = 'stepper';
      const stepper = {
        setLimits: jest.fn().mockReturnThis(),
        setValue: jest.fn().mockReturnThis(),
        onChange: jest.fn().mockReturnThis(),
      };
      this.lastStepper = stepper;
      callback(stepper);
      this.settingEl.appendChild(stepperEl);
      return this;
    }

    addToggle(callback: (component: unknown) => void): this {
      this.controlCallback = callback;
      const toggleComponent = {
        setValue: jest.fn().mockReturnThis(),
        onChange: jest.fn().mockReturnThis(),
      };
      callback(toggleComponent);
      return this;
    }

    addDropdown(callback: (component: unknown) => void): this {
      this.controlCallback = callback;
      const dropdownComponent = {
        addOption: jest.fn().mockReturnThis(),
        setValue: jest.fn().mockReturnThis(),
        onChange: jest.fn().mockReturnThis(),
        selectEl: activeDocument.createElement('select'),
      };
      callback(dropdownComponent);
      return this;
    }

    private settingElCache: HTMLElement | null = null;

    get settingEl(): HTMLElement {
      if (!this.settingElCache) {
        const el = activeDocument.createElement('div');
        el.className = 'setting-item';
        const info = activeDocument.createElement('div');
        info.className = 'setting-item-info';
        el.appendChild(info);
        this.settingElCache = el;
      }
      return this.settingElCache;
    }
  },
  App: jest.fn(),
  Notice: jest.fn(),
}));

jest.mock('../src/view/task-list/task-list-view', () => ({
  TaskListView: class MockTaskListView {
    static viewType = 'todoseq-view';
    updateTasks = jest.fn();
    setViewMode = jest.fn();
    updateContextMenuConfig = jest.fn();
    refreshVisibleList = jest.fn().mockResolvedValue(undefined);
  },
}));

jest.mock('../src/utils/settings-utils', () => ({
  parseKeywordInput: jest
    .fn()
    .mockImplementation((input: string) =>
      input.split(/[,\s]+/).filter((s) => s.length > 0),
    ),
  formatKeywordsForInput: jest
    .fn()
    .mockImplementation((keywords: string[]) => keywords.join(', ')),
  validateKeywordGroupsDetailed: jest.fn().mockReturnValue({
    errors: [],
    warnings: [],
  }),
}));

jest.mock('../src/parser/task-parser', () => ({
  TaskParser: {
    validateKeywords: jest.fn(),
    create: jest.fn(),
  },
}));

jest.mock('../src/services/transition-parser', () => ({
  TransitionParser: jest.fn().mockImplementation(() => ({
    parse: jest.fn().mockReturnValue({ errors: [] }),
  })),
}));

jest.mock('../src/utils/keyword-manager', () => ({
  KeywordManager: jest.fn().mockImplementation(() => ({
    getInactiveSet: jest.fn().mockReturnValue(new Set(['TODO', 'LATER'])),
    getActiveSet: jest.fn().mockReturnValue(new Set(['DOING', 'NOW'])),
    getCompletedSet: jest.fn().mockReturnValue(new Set(['DONE', 'CANCELLED'])),
    getAllKeywords: jest.fn().mockReturnValue(['TODO', 'DOING', 'DONE']),
    getKeywordsForGroup: jest.fn().mockImplementation((group: string) => {
      if (group === 'completedKeywords') return ['DONE', 'CANCELLED'];
      if (group === 'activeKeywords') return ['DOING', 'NOW'];
      return ['TODO', 'LATER'];
    }),
  })),
}));

beforeAll(() => {
  installObsidianDomMocks();
});

describe('TodoTrackerSettingTab', () => {
  let settingTab: TodoTrackerSettingTab;
  let pluginMock: Record<string, unknown>;
  let appMock: Record<string, unknown>;

  beforeEach(() => {
    const settings = createBaseSettings();

    const workspaceMock = {
      getLeavesOfType: jest.fn().mockReturnValue([]),
    };

    appMock = {
      workspace: workspaceMock,
    };

    pluginMock = {
      app: appMock,
      settings: settings,
      saveSettings: jest.fn().mockResolvedValue(undefined),
      taskDependencyManager: { clearCache: jest.fn() },
      lifecycleManager: {
        scheduleDependencySurfaceRefresh: jest.fn(),
      },
      recreateParser: jest.fn().mockResolvedValue(undefined),
      scanVault: jest.fn().mockResolvedValue(undefined),
      refreshVisibleEditorDecorations: jest.fn(),
      refreshReaderViewFormatter: jest.fn(),
      updateTaskListViewSettings: jest.fn(),
      updateTaskUpdateCoordinatorSettings: jest.fn(),
      replaceKeywordManager: jest.fn(),
      updateTaskFormatting: jest.fn(),
      getTasks: jest.fn().mockReturnValue([]),
      smartDateProcessor: {
        setEnabled: jest.fn(),
      },
      embeddedTaskListProcessor: {
        updateSettings: jest.fn(),
      },
      keywordManager: {
        getKeywordsForGroup: jest.fn((group: string) =>
          group === 'completedKeywords'
            ? ['DONE', 'CANCELED', 'CANCELLED']
            : group === 'archivedKeywords'
              ? ['ARCHIVED']
              : [],
        ),
      },
    };

    settingTab = new TodoTrackerSettingTab(appMock as any, pluginMock as any);
  });

  afterEach(() => {
    (requireApiVersion as jest.Mock).mockReturnValue(false);
    jest.clearAllMocks();
  });

  describe('constructor', () => {
    it('should create setting tab with plugin reference', () => {
      expect(settingTab).toBeDefined();
      expect((settingTab as any).plugin).toBe(pluginMock);
    });
  });

  describe('validateFileExtensions', () => {
    it('should validate correct file extensions', () => {
      const result = (settingTab as any).validateFileExtensions('.md, .txt');
      expect(result.valid).toEqual(['.md', '.txt']);
      expect(result.invalid).toEqual([]);
    });

    it('should reject extensions without dot prefix', () => {
      const result = (settingTab as any).validateFileExtensions('md, txt');
      expect(result.valid).toEqual([]);
      expect(result.invalid).toEqual(['md', 'txt']);
    });

    it('should reject single dot extension', () => {
      const result = (settingTab as any).validateFileExtensions('.');
      expect(result.valid).toEqual([]);
      expect(result.invalid).toEqual(['.']);
    });

    it('should reject extensions with invalid characters', () => {
      const result = (settingTab as any).validateFileExtensions('.md, .t$x');
      expect(result.valid).toEqual(['.md']);
      expect(result.invalid).toEqual(['.t$x']);
    });

    it('should allow multi-level extensions', () => {
      const result = (settingTab as any).validateFileExtensions('.txt.bak');
      expect(result.valid).toEqual(['.txt.bak']);
      expect(result.invalid).toEqual([]);
    });

    it('should handle empty input', () => {
      const result = (settingTab as any).validateFileExtensions('');
      expect(result.valid).toEqual([]);
      expect(result.invalid).toEqual([]);
    });
  });

  describe('getDefaultForGroup', () => {
    it('should return preferred default if in keyword set', () => {
      const keywordManagerMock = {
        getKeywordsForGroup: jest.fn().mockReturnValue(['TODO', 'LATER']),
      };
      const result = (settingTab as any).getDefaultForGroup(
        keywordManagerMock,
        'inactiveKeywords',
        'TODO',
      );
      expect(result).toBe('TODO');
    });

    it('should return first keyword if preferred not in set', () => {
      const keywordManagerMock = {
        getKeywordsForGroup: jest.fn().mockReturnValue(['LATER', 'SOMEDAY']),
      };
      const result = (settingTab as any).getDefaultForGroup(
        keywordManagerMock,
        'inactiveKeywords',
        'TODO',
      );
      expect(result).toBe('LATER');
    });

    it('should return preferred default for empty set', () => {
      const keywordManagerMock = {
        getKeywordsForGroup: jest.fn().mockReturnValue([]),
      };
      const result = (settingTab as any).getDefaultForGroup(
        keywordManagerMock,
        'inactiveKeywords',
        'TODO',
      );
      expect(result).toBe('TODO');
    });
  });

  describe('parseKeywordInputsFromUI', () => {
    it('should return fallback values when no bindings exist', () => {
      const result = (settingTab as any).parseKeywordInputsFromUI();
      expect(result).toBeDefined();
      expect(Array.isArray(result.additionalActiveKeywords)).toBe(true);
    });
  });

  describe('toGroupKeywordInput', () => {
    it('should map setting keys to group names', () => {
      const bySetting = {
        additionalActiveKeywords: ['STARTED'],
        additionalInactiveKeywords: ['FIXME'],
        additionalWaitingKeywords: ['ON-HOLD'],
        additionalCompletedKeywords: ['NEVER'],
        additionalArchivedKeywords: ['OLD'],
      };
      const result = (settingTab as any).toGroupKeywordInput(bySetting);
      expect(result.activeKeywords).toEqual(['STARTED']);
      expect(result.inactiveKeywords).toEqual(['FIXME']);
      expect(result.waitingKeywords).toEqual(['ON-HOLD']);
      expect(result.completedKeywords).toEqual(['NEVER']);
      expect(result.archivedKeywords).toEqual(['OLD']);
    });
  });

  describe('keywordSettingToGroup mapping', () => {
    it('should map additionalActiveKeywords to activeKeywords', () => {
      const mapping = (settingTab as any).keywordSettingToGroup;
      expect(mapping.additionalActiveKeywords).toBe('activeKeywords');
    });

    it('should map additionalInactiveKeywords to inactiveKeywords', () => {
      const mapping = (settingTab as any).keywordSettingToGroup;
      expect(mapping.additionalInactiveKeywords).toBe('inactiveKeywords');
    });

    it('should map additionalWaitingKeywords to waitingKeywords', () => {
      const mapping = (settingTab as any).keywordSettingToGroup;
      expect(mapping.additionalWaitingKeywords).toBe('waitingKeywords');
    });

    it('should map additionalCompletedKeywords to completedKeywords', () => {
      const mapping = (settingTab as any).keywordSettingToGroup;
      expect(mapping.additionalCompletedKeywords).toBe('completedKeywords');
    });

    it('should map additionalArchivedKeywords to archivedKeywords', () => {
      const mapping = (settingTab as any).keywordSettingToGroup;
      expect(mapping.additionalArchivedKeywords).toBe('archivedKeywords');
    });
  });

  describe('populateDefaultStateDropdown', () => {
    it('should populate select element with sorted options from keyword set', () => {
      const selectEl = activeDocument.createElement('select');
      const dropdown = { selectEl };
      const keywords = new Set(['DOING', 'TODO', 'NOW']);

      (settingTab as any).populateDefaultStateDropdown(dropdown, keywords);

      const options = Array.from(selectEl.children);
      expect(options.length).toBe(3);
      // Should be sorted alphabetically
      expect(options[0].textContent).toBe('DOING');
      expect(options[0].getAttribute('value')).toBe('DOING');
      expect(options[1].textContent).toBe('NOW');
      expect(options[2].textContent).toBe('TODO');
    });

    it('should handle empty keyword set', () => {
      const selectEl = activeDocument.createElement('select');
      const dropdown = { selectEl };

      (settingTab as any).populateDefaultStateDropdown(dropdown, new Set());

      expect(selectEl.children.length).toBe(0);
    });
  });

  describe('clearTransitionSettingErrors', () => {
    it('should remove error/info elements and clear textarea highlighting', () => {
      // Create transition settings with elements that have error/info children
      const inactiveEl = activeDocument.createElement('div');
      inactiveEl.className = 'setting-item';
      const inactiveInfo = activeDocument.createElement('div');
      inactiveInfo.className = 'setting-item-info';
      const inactiveError = activeDocument.createElement('div');
      inactiveError.className = 'todoseq-setting-item-error';
      inactiveEl.appendChild(inactiveInfo);
      inactiveEl.appendChild(inactiveError);

      const transitionsEl = activeDocument.createElement('div');
      transitionsEl.className = 'setting-item';
      const transitionsInfo = activeDocument.createElement('div');
      transitionsInfo.className = 'setting-item-info';
      const transitionsWarning = activeDocument.createElement('div');
      transitionsWarning.className = 'todoseq-setting-item-info';
      const textarea = activeDocument.createElement('textarea');
      textarea.classList.add('todoseq-invalid-input');
      transitionsEl.appendChild(transitionsInfo);
      transitionsEl.appendChild(transitionsWarning);
      transitionsEl.appendChild(textarea);

      (settingTab as any).transitionSettings = {
        inactive: { settingEl: inactiveEl },
        active: null,
        completed: undefined,
        transitions: { settingEl: transitionsEl },
      };

      (settingTab as any).clearTransitionSettingErrors();

      // Error/info elements should be removed
      expect(
        inactiveEl.querySelector('.todoseq-setting-item-error'),
      ).toBeFalsy();
      expect(
        transitionsEl.querySelector('.todoseq-setting-item-info'),
      ).toBeFalsy();
      // Textarea highlighting should be cleared
      expect(textarea.classList.contains('todoseq-invalid-input')).toBe(false);
    });

    it('should handle null/undefined settings gracefully', () => {
      (settingTab as any).transitionSettings = {
        inactive: null,
        active: undefined,
        completed: null,
        transitions: undefined,
      };

      expect(() =>
        (settingTab as any).clearTransitionSettingErrors(),
      ).not.toThrow();
    });
  });

  describe('attachInfoToSetting', () => {
    it('should append info message to setting info area', () => {
      const settingEl = activeDocument.createElement('div');
      const info = activeDocument.createElement('div');
      info.className = 'setting-item-info';
      settingEl.appendChild(info);
      const setting = { settingEl };

      (settingTab as any).attachInfoToSetting(setting, 'Test warning');

      const warningDiv = settingEl.querySelector(
        '.todoseq-setting-item-warning',
      );
      expect(warningDiv).toBeTruthy();
      expect(warningDiv?.textContent).toBe('Test warning');
    });

    it('should do nothing when setting is undefined', () => {
      expect(() =>
        (settingTab as any).attachInfoToSetting(undefined, 'message'),
      ).not.toThrow();
    });
  });

  describe('attachErrorsToSetting', () => {
    it('should append error messages and highlight textarea', () => {
      const settingEl = activeDocument.createElement('div');
      const info = activeDocument.createElement('div');
      info.className = 'setting-item-info';
      const textarea = activeDocument.createElement('textarea');
      settingEl.appendChild(info);
      settingEl.appendChild(textarea);
      const setting = { settingEl };

      (settingTab as any).attachErrorsToSetting(setting, [
        'Error one',
        'Error two',
      ]);

      const errorDiv = settingEl.querySelector('.todoseq-setting-item-error');
      expect(errorDiv).toBeTruthy();
      expect(errorDiv?.textContent).toContain('Error one');
      expect(errorDiv?.textContent).toContain('Error two');
      expect(textarea.classList.contains('todoseq-invalid-input')).toBe(true);
    });

    it('should do nothing with empty messages array', () => {
      const settingEl = activeDocument.createElement('div');
      const info = activeDocument.createElement('div');
      info.className = 'setting-item-info';
      settingEl.appendChild(info);
      const setting = { settingEl };

      (settingTab as any).attachErrorsToSetting(setting, []);

      expect(
        settingEl.querySelector('.todoseq-setting-item-error'),
      ).toBeFalsy();
    });
  });

  describe('validateKeywordRegexForAllGroups', () => {
    afterEach(() => {
      const { TaskParser } = jest.requireMock('../src/parser/task-parser');
      (TaskParser.validateKeywords as jest.Mock).mockReset();
    });

    it('should validate all keywords as valid when no regex errors', () => {
      const parsedBySetting = {
        additionalActiveKeywords: ['STARTED'],
        additionalInactiveKeywords: ['FIXME'],
        additionalWaitingKeywords: ['ON-HOLD'],
        additionalCompletedKeywords: ['NEVER'],
        additionalArchivedKeywords: ['OLD'],
      };

      const result = (settingTab as any).validateKeywordRegexForAllGroups(
        parsedBySetting,
      );

      expect(result.validBySetting.additionalActiveKeywords).toEqual([
        'STARTED',
      ]);
      expect(result.validBySetting.additionalInactiveKeywords).toEqual([
        'FIXME',
      ]);
      expect(result.errorsByGroup.activeKeywords).toEqual([]);
      expect(result.errorsByGroup.inactiveKeywords).toEqual([]);
    });

    it('should separate invalid keywords into errors', () => {
      const { TaskParser } = jest.requireMock('../src/parser/task-parser');
      (TaskParser.validateKeywords as jest.Mock).mockImplementation(
        (keywords: string[]) => {
          if (keywords[0] === 'INVALID!' || keywords[0] === 'BAD@KEY') {
            throw new Error('Invalid keyword syntax');
          }
        },
      );

      const parsedBySetting = {
        additionalActiveKeywords: ['STARTED'],
        additionalInactiveKeywords: ['FIXME', 'INVALID!'],
        additionalWaitingKeywords: [],
        additionalCompletedKeywords: ['BAD@KEY'],
        additionalArchivedKeywords: [],
      };

      const result = (settingTab as any).validateKeywordRegexForAllGroups(
        parsedBySetting,
      );

      // Valid keywords should pass through
      expect(result.validBySetting.additionalActiveKeywords).toEqual([
        'STARTED',
      ]);
      expect(result.validBySetting.additionalInactiveKeywords).toEqual([
        'FIXME',
      ]);
      expect(result.validBySetting.additionalCompletedKeywords).toEqual([]);

      // Invalid keywords should appear in errors
      expect(result.errorsByGroup.inactiveKeywords).toContain(
        'Invalid keyword syntax: INVALID!',
      );
      expect(result.errorsByGroup.completedKeywords).toContain(
        'Invalid keyword syntax: BAD@KEY',
      );
    });

    it('should handle negative prefix tokens', () => {
      const { TaskParser } = jest.requireMock('../src/parser/task-parser');
      (TaskParser.validateKeywords as jest.Mock).mockImplementation(
        (keywords: string[]) => {
          if (keywords[0] === 'INVALID') {
            throw new Error('Invalid');
          }
        },
      );

      const parsedBySetting = {
        additionalActiveKeywords: ['-EXCLUDE'],
        additionalInactiveKeywords: ['INVALID'],
        additionalWaitingKeywords: [],
        additionalCompletedKeywords: [],
        additionalArchivedKeywords: [],
      };

      const result = (settingTab as any).validateKeywordRegexForAllGroups(
        parsedBySetting,
      );

      // Negative prefix tokens should have the '-' stripped before validation
      expect(result.validBySetting.additionalActiveKeywords).toEqual([
        '-EXCLUDE',
      ]);
      expect(result.errorsByGroup.inactiveKeywords).toContain(
        'Invalid keyword syntax: INVALID',
      );
    });
  });

  describe('renderKeywordValidationState', () => {
    it('should render errors and warnings into keyword field DOM', () => {
      const inputEl = activeDocument.createElement('input');
      const settingEl = activeDocument.createElement('div');
      settingEl.className = 'setting-item';
      const info = activeDocument.createElement('div');
      info.className = 'setting-item-info';
      settingEl.appendChild(info);

      (settingTab as any).keywordFieldBindings.set('additionalActiveKeywords', {
        settingKey: 'additionalActiveKeywords',
        inputEl,
        settingEl,
      });

      (settingTab as any).renderKeywordValidationState(
        {
          activeKeywords: [],
          inactiveKeywords: [],
          waitingKeywords: [],
          completedKeywords: [],
          archivedKeywords: [],
        },
        [
          {
            group: 'activeKeywords',
            message: 'Duplicate keyword: STARTED',
          },
        ],
        [
          {
            group: 'activeKeywords',
            message: 'Keyword similar to built-in',
          },
        ],
      );

      const errorDiv = settingEl.querySelector('.todoseq-setting-item-error');
      expect(errorDiv).toBeTruthy();
      expect(errorDiv?.textContent).toContain('Duplicate keyword: STARTED');

      const warningDiv = settingEl.querySelector(
        '.todoseq-setting-item-warning',
      );
      expect(warningDiv).toBeTruthy();
      expect(warningDiv?.textContent).toContain('Keyword similar to built-in');

      // Input should be marked invalid due to errors
      expect(inputEl.classList.contains('todoseq-invalid-input')).toBe(true);
    });

    it('should clear previous errors before re-rendering', () => {
      const inputEl = activeDocument.createElement('input');
      const settingEl = activeDocument.createElement('div');
      settingEl.className = 'setting-item';
      const info = activeDocument.createElement('div');
      info.className = 'setting-item-info';
      // Add a pre-existing error element
      const oldError = activeDocument.createElement('div');
      oldError.className = 'todoseq-setting-item-error';
      oldError.textContent = 'Old error';
      settingEl.appendChild(info);
      settingEl.appendChild(oldError);
      inputEl.classList.add('todoseq-invalid-input');

      (settingTab as any).keywordFieldBindings.set('additionalActiveKeywords', {
        settingKey: 'additionalActiveKeywords',
        inputEl,
        settingEl,
      });

      // Render with no errors this time
      (settingTab as any).renderKeywordValidationState(
        {
          activeKeywords: [],
          inactiveKeywords: [],
          waitingKeywords: [],
          completedKeywords: [],
          archivedKeywords: [],
        },
        [],
        [],
      );

      // Old error should be removed
      expect(
        settingEl.querySelector('.todoseq-setting-item-error'),
      ).toBeFalsy();
      // Invalid class should be removed
      expect(inputEl.classList.contains('todoseq-invalid-input')).toBe(false);
    });
  });

  describe('parseKeywordInputsFromUI with bindings', () => {
    it('should read values from keyword field bindings when present', () => {
      const activeInput = activeDocument.createElement('input');
      activeInput.value = 'STARTED, IN-PROGRESS';
      const inactiveInput = activeDocument.createElement('input');
      inactiveInput.value = 'FIXME, HACK';

      (settingTab as any).keywordFieldBindings.set('additionalActiveKeywords', {
        settingKey: 'additionalActiveKeywords',
        inputEl: activeInput,
        settingEl: activeDocument.createElement('div'),
      });
      (settingTab as any).keywordFieldBindings.set(
        'additionalInactiveKeywords',
        {
          settingKey: 'additionalInactiveKeywords',
          inputEl: inactiveInput,
          settingEl: activeDocument.createElement('div'),
        },
      );

      const result = (settingTab as any).parseKeywordInputsFromUI();

      // Values from bindings should override fallbacks
      expect(result.additionalActiveKeywords).toContain('STARTED');
      expect(result.additionalActiveKeywords).toContain('IN-PROGRESS');
      expect(result.additionalInactiveKeywords).toContain('FIXME');
      // Groups without bindings should use fallback settings
      expect(Array.isArray(result.additionalWaitingKeywords)).toBe(true);
    });
  });

  describe('declarative settings', () => {
    type GroupDef = {
      type: 'group';
      heading?: string;
      items: SettingDefinitionItem[];
    };

    const findSetting = (
      definitions: SettingDefinitionItem[],
      name: string,
    ): SettingDefinitionItem | undefined => {
      for (const def of definitions) {
        if ('name' in def && def.name === name) {
          return def;
        }
        if ('items' in def && Array.isArray(def.items)) {
          const found = findSetting(def.items, name);
          if (found) return found;
        }
      }
      return undefined;
    };

    const controlOf = (
      def: SettingDefinitionItem | undefined,
    ): Record<string, unknown> | undefined =>
      def && 'control' in def
        ? (def as { control: Record<string, unknown> }).control
        : undefined;

    it('hides the experimental group description item name and control', () => {
      const defs = settingTab.getSettingDefinitions();
      const renderItem = findSetting(defs, 'Experimental features');
      expect(renderItem).toBeDefined();
      expect(typeof (renderItem as any)?.render).toBe('function');

      const setting = new Setting();
      (renderItem as any).render(setting);

      expect(setting.nameEl.classList.contains('todoseq-hidden')).toBe(true);
      expect(setting.controlEl.classList.contains('todoseq-hidden')).toBe(true);
    });

    it('returns formatTaskKeywords first and exactly 8 groups with expected headings', () => {
      const defs = settingTab.getSettingDefinitions();

      expect(defs[0]).toMatchObject({
        name: 'Format task keywords',
        control: { type: 'toggle', key: 'formatTaskKeywords' },
      });
      expect(defs[1]).toMatchObject({
        name: 'Hide task properties in Reading view',
        control: {
          type: 'toggle',
          key: 'hideTaskPropertiesInReadingView',
        },
      });

      const groups = defs.filter((d): d is GroupDef => {
        return 'type' in d && d.type === 'group';
      });
      expect(groups).toHaveLength(8);
      expect(groups.map((g) => g.heading)).toEqual([
        'Task list',
        'Task detection',
        'Task keywords',
        'Task state transitions',
        'Task dependencies',
        'Warning periods',
        'Auto-archive completed tasks',
        'Experimental',
      ]);
    });

    it('renders each group in the target layout order', () => {
      const defs = settingTab.getSettingDefinitions();

      const namesIn = (items: SettingDefinitionItem[]): string[] => {
        const names: string[] = [];
        const walk = (list: SettingDefinitionItem[]) => {
          for (const item of list) {
            if ('name' in item) names.push(item.name);
            if ('items' in item && Array.isArray(item.items)) walk(item.items);
          }
        };
        walk(items);
        return names;
      };

      const group = (heading: string): GroupDef => {
        const found = defs.find(
          (d): d is GroupDef =>
            'type' in d && d.type === 'group' && d.heading === heading,
        );
        expect(found).toBeDefined();
        return found!;
      };

      const expected: Record<string, string[]> = {
        'Task list': [
          'Completed tasks',
          'Future dated tasks',
          'Task descriptions',
          'Upcoming period (days)',
          'Default sort method',
          'Week starts on',
        ],
        'Task detection': [
          'Include tasks inside quote and callout blocks',
          'Include tasks inside comments',
          'Include tasks inside code blocks',
          'Enable language comment support',
          'Enable smart date recognition',
          'Remove date keywords',
        ],
        'Task keywords': [
          'Inactive keywords',
          'Active keywords',
          'Waiting keywords',
          'Completed keywords',
          'Archived keywords',
        ],
        'Task state transitions': [
          'State transitions',
          'Default inactive state',
          'Default active state',
          'Default completed state',
          'Track started date',
          'Started date records',
          'Track closed date',
          'Migrated state keyword',
        ],
        'Task dependencies': [
          'Enforce blocked tasks',
          'Respect parent and ordered task dependencies',
          'Require checkboxes to be complete',
          'Show task issues',
        ],
        'Warning periods': [
          'Deadline advance notice (days)',
          'Scheduled delay (days)',
          'Ignore scheduled delay when deadline is set',
          'Ignore deadline advance notice when scheduled is set',
        ],
        'Auto-archive completed tasks': [
          'Enable automatic archiving',
          'Archive threshold (days)',
          'DONE →',
          'CANCELED →',
          'CANCELLED →',
          'Preview and archive',
        ],
        Experimental: [
          'Experimental features',
          'Detect org-mode files',
          'Scan code files for comments',
          'Use extended Markdown checkbox styles',
        ],
      };

      for (const [heading, names] of Object.entries(expected)) {
        expect(namesIn(group(heading).items)).toEqual(names);
      }
    });

    it('uses the expected control shapes for spot-checked settings', () => {
      const defs = settingTab.getSettingDefinitions();

      const defaultSort = controlOf(findSetting(defs, 'Default sort method'));
      expect(defaultSort).toMatchObject({
        type: 'dropdown',
        key: 'defaultSortMethod',
      });
      const defaultSortOptions = defaultSort?.options as Record<string, string>;
      expect(Object.keys(defaultSortOptions)).toHaveLength(8);
      expect(Object.keys(defaultSortOptions)).toContain('sortByStarted');

      expect(
        controlOf(findSetting(defs, 'Upcoming period (days)')),
      ).toMatchObject({
        type: 'number',
        key: 'upcomingPeriod',
        min: 0,
        max: 30,
      });

      const removeKeywords = controlOf(
        findSetting(defs, 'Remove date keywords'),
      );
      expect(typeof removeKeywords?.disabled).toBe('function');

      expect(controlOf(findSetting(defs, 'Track closed date'))).toMatchObject({
        type: 'toggle',
        key: 'trackClosedDate',
      });
    });

    it('uses stepper controls on Obsidian 1.16.2+', () => {
      (requireApiVersion as jest.Mock).mockReturnValue(true);
      const defs = settingTab.getSettingDefinitions();

      for (const [name, key] of [
        ['Upcoming period (days)', 'upcomingPeriod'],
        ['Deadline advance notice (days)', 'defaultDeadlineWarningPeriod'],
        ['Scheduled delay (days)', 'defaultScheduledWarningPeriod'],
      ] as const) {
        const control = controlOf(findSetting(defs, name));
        expect(control).toMatchObject({
          type: 'stepper',
          key,
          min: 0,
          max: 30,
          step: 1,
        });
        // The stepper clamps, so the number control's range-warning hook
        // must not be carried over.
        expect(control?.validate).toBeUndefined();
      }
    });

    it('exposes search aliases on the named settings', () => {
      const defs = settingTab.getSettingDefinitions();
      const expected: Record<string, string[]> = {
        'Format task keywords': ['highlight', 'color', 'bold'],
        'Hide task properties in Reading view': [
          'properties',
          'drawer',
          'reading view',
        ],
        'Completed tasks': ['done', 'filter'],
        'Future dated tasks': ['upcoming', 'filter'],
        'Upcoming period (days)': ['days', 'window'],
        'Week starts on': ['calendar', 'week'],
        'Enable smart date recognition': ['natural language', 'dates'],
        'Inactive keywords': ['todo', 'states'],
        'Active keywords': ['doing', 'states'],
        'Waiting keywords': ['blocked', 'states'],
        'State transitions': ['workflow', 'cycle', 'status'],
        'Enforce blocked tasks': ['blocked', 'blocker', 'dependencies'],
        'Respect parent and ordered task dependencies': [
          'parent',
          'ordered',
          'blocked',
        ],
        'Require checkboxes to be complete': ['checkbox', 'blocked'],
        'Deadline advance notice (days)': ['warning', 'notice'],
        'Scheduled delay (days)': ['warning', 'delay'],
        'Detect org-mode files': ['org', 'extension'],
        'Scan code files for comments': ['code', 'comments', 'todo'],
      };

      for (const [name, aliases] of Object.entries(expected)) {
        const def = findSetting(defs, name) as
          { aliases?: string[] } | undefined;
        expect(def?.aliases).toEqual(aliases);
      }

      // No other row may carry aliases, and every alias is lowercase.
      const withAliases: string[] = [];
      const walk = (items: SettingDefinitionItem[]) => {
        for (const item of items) {
          if ('name' in item && 'aliases' in item && item.aliases) {
            withAliases.push(item.name);
            expect(item.aliases).toEqual(
              item.aliases.map((alias) => alias.toLowerCase()),
            );
          }
          if ('items' in item && Array.isArray(item.items)) walk(item.items);
        }
      };
      walk(defs);
      expect(withAliases.sort()).toEqual(Object.keys(expected).sort());
    });

    it('setControlValue writes the value, persists, and refreshes task list views', async () => {
      const settings = pluginMock.settings as unknown as {
        upcomingPeriod: number;
      };

      await (settingTab as any).setControlValue('upcomingPeriod', 14);

      expect(settings.upcomingPeriod).toBe(14);
      expect(pluginMock.saveSettings as jest.Mock).toHaveBeenCalledTimes(1);
      expect(
        appMock.workspace.getLeavesOfType as jest.Mock,
      ).toHaveBeenCalledWith('todoseq-view');
    });

    it.each([
      'enforceTaskHierarchyDependencies',
      'enforceCheckboxDependencies',
    ])(
      'setControlValue for %s invalidates and refreshes dependencies',
      async (key) => {
        await (settingTab as any).setControlValue(key, true);

        expect(
          (pluginMock.taskDependencyManager as { clearCache: jest.Mock })
            .clearCache,
        ).toHaveBeenCalledTimes(1);
        expect(
          (
            pluginMock.lifecycleManager as {
              scheduleDependencySurfaceRefresh: jest.Mock;
            }
          ).scheduleDependencySurfaceRefresh,
        ).toHaveBeenCalledTimes(1);
      },
    );

    it('setControlValue for formatTaskKeywords triggers updateTaskFormatting', async () => {
      await (settingTab as any).setControlValue('formatTaskKeywords', true);

      expect(
        pluginMock.updateTaskFormatting as jest.Mock,
      ).toHaveBeenCalledTimes(1);
    });

    it('setControlValue for the Reading-view hide setting refreshes readers without rerendering', async () => {
      const settings = pluginMock.settings as unknown as {
        hideTaskPropertiesInReadingView: boolean;
      };
      const updateSpy = jest.spyOn(settingTab, 'update');

      await (settingTab as any).setControlValue(
        'hideTaskPropertiesInReadingView',
        true,
      );

      expect(settings.hideTaskPropertiesInReadingView).toBe(true);
      expect(pluginMock.saveSettings as jest.Mock).toHaveBeenCalledTimes(1);
      expect(
        pluginMock.refreshReaderViewFormatter as jest.Mock,
      ).toHaveBeenCalledTimes(1);
      expect(updateSpy).not.toHaveBeenCalled();
    });

    it('setControlValue for includeCodeBlocks disables language comment support and rescans', async () => {
      const settings = pluginMock.settings as unknown as {
        languageCommentSupport: boolean;
      };
      settings.languageCommentSupport = true;
      const snapshots: Array<Record<string, unknown>> = [];
      (pluginMock.saveSettings as jest.Mock).mockImplementation(async () => {
        snapshots.push(JSON.parse(JSON.stringify(pluginMock.settings)));
      });
      const updateSpy = jest.spyOn(settingTab, 'update');

      await (settingTab as any).setControlValue('includeCodeBlocks', false);

      expect(settings.languageCommentSupport).toBe(false);
      expect(snapshots.at(-1)).toMatchObject({ languageCommentSupport: false });
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(pluginMock.recreateParser as jest.Mock).toHaveBeenCalledTimes(1);
      expect(pluginMock.scanVault as jest.Mock).toHaveBeenCalledTimes(1);
      expect(
        pluginMock.refreshVisibleEditorDecorations as jest.Mock,
      ).toHaveBeenCalledTimes(1);
      expect(
        pluginMock.refreshReaderViewFormatter as jest.Mock,
      ).toHaveBeenCalledTimes(1);
    });

    it('setControlValue for enableSmartDateRecognition disables remove date keywords and updates the processor', async () => {
      const settings = pluginMock.settings as unknown as {
        smartDateRemoveKeywords: boolean;
      };
      const snapshots: Array<Record<string, unknown>> = [];
      (pluginMock.saveSettings as jest.Mock).mockImplementation(async () => {
        snapshots.push(JSON.parse(JSON.stringify(pluginMock.settings)));
      });
      const updateSpy = jest.spyOn(settingTab, 'update');

      await (settingTab as any).setControlValue(
        'enableSmartDateRecognition',
        false,
      );

      expect(settings.smartDateRemoveKeywords).toBe(false);
      expect(snapshots.at(-1)).toMatchObject({
        smartDateRemoveKeywords: false,
      });
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(
        (pluginMock.smartDateProcessor as { setEnabled: jest.Mock }).setEnabled,
      ).toHaveBeenCalledWith(false);
    });

    it('setControlValue for number fields does not re-render the tab', async () => {
      const updateSpy = jest.spyOn(settingTab, 'update');

      await (settingTab as any).setControlValue('upcomingPeriod', 14);
      await (settingTab as any).setControlValue(
        'defaultDeadlineWarningPeriod',
        5,
      );
      await (settingTab as any).setControlValue(
        'defaultScheduledWarningPeriod',
        5,
      );

      expect(updateSpy).not.toHaveBeenCalled();
    });

    it('number controls define a validate hook so the runtime clears stale range warnings', () => {
      const defs = settingTab.getSettingDefinitions();
      const numberControls = [
        controlOf(findSetting(defs, 'Upcoming period (days)')),
        controlOf(findSetting(defs, 'Deadline advance notice (days)')),
        controlOf(findSetting(defs, 'Scheduled delay (days)')),
      ];

      expect(numberControls.map((c) => c?.key)).toEqual([
        'upcomingPeriod',
        'defaultDeadlineWarningPeriod',
        'defaultScheduledWarningPeriod',
      ]);
      for (const control of numberControls) {
        expect(control).toMatchObject({
          type: 'number',
          min: 0,
          max: 30,
        });
        expect(typeof control?.validate).toBe('function');
        expect(control.validate(50)).toBeUndefined();
      }
    });

    it('setControlValue for unrelated controls does not re-render the tab', async () => {
      const updateSpy = jest.spyOn(settingTab, 'update');

      await (settingTab as any).setControlValue('formatTaskKeywords', true);
      await (settingTab as any).setControlValue('detectOrgModeFiles', true);

      expect(updateSpy).not.toHaveBeenCalled();
    });

    it('detectOrgModeFiles toggles .org in additionalFileExtensions', async () => {
      const settings = pluginMock.settings as unknown as {
        additionalFileExtensions: string[];
      };
      const snapshots: Array<Record<string, unknown>> = [];
      (pluginMock.saveSettings as jest.Mock).mockImplementation(async () => {
        snapshots.push(JSON.parse(JSON.stringify(pluginMock.settings)));
      });

      await (settingTab as any).setControlValue('detectOrgModeFiles', true);
      expect(settings.additionalFileExtensions).toContain('.org');
      expect(
        (snapshots.at(-1)?.additionalFileExtensions as string[]).includes(
          '.org',
        ),
      ).toBe(true);

      await (settingTab as any).setControlValue('detectOrgModeFiles', false);
      expect(settings.additionalFileExtensions).not.toContain('.org');
      expect(
        (snapshots.at(-1)?.additionalFileExtensions as string[]).includes(
          '.org',
        ),
      ).toBe(false);
    });

    it('scanCodeFiles adds and removes SUPPORTED_EXTENSIONS preserving user extensions', async () => {
      const settings = pluginMock.settings as unknown as {
        additionalFileExtensions: string[];
      };
      settings.additionalFileExtensions = ['.custom'];
      const snapshots: Array<Record<string, unknown>> = [];
      (pluginMock.saveSettings as jest.Mock).mockImplementation(async () => {
        snapshots.push(JSON.parse(JSON.stringify(pluginMock.settings)));
      });

      await (settingTab as any).setControlValue('scanCodeFiles', true);
      for (const ext of SUPPORTED_EXTENSIONS) {
        expect(settings.additionalFileExtensions).toContain(ext);
      }
      expect(settings.additionalFileExtensions).toContain('.custom');

      await (settingTab as any).setControlValue('scanCodeFiles', false);
      for (const ext of SUPPORTED_EXTENSIONS) {
        expect(settings.additionalFileExtensions).not.toContain(ext);
      }
      expect(settings.additionalFileExtensions).toEqual(['.custom']);
      expect(snapshots.at(-1)?.additionalFileExtensions).toEqual(['.custom']);
    });

    describe('cross-field transition validation', () => {
      it('warns when a stored default-state override is not in the keyword set', () => {
        const completedEl = activeDocument.createElement('div');
        completedEl.className = 'setting-item';
        const completedInfo = activeDocument.createElement('div');
        completedInfo.className = 'setting-item-info';
        completedEl.appendChild(completedInfo);

        const transitionsEl = activeDocument.createElement('div');
        transitionsEl.className = 'setting-item';
        const transitionsInfo = activeDocument.createElement('div');
        transitionsInfo.className = 'setting-item-info';
        transitionsEl.appendChild(transitionsInfo);

        (settingTab as any).transitionSettings = {
          completed: { settingEl: completedEl },
          transitions: { settingEl: transitionsEl },
        };

        const settings = pluginMock.settings as unknown as {
          stateTransitions: { defaultCompleted: string };
        };
        settings.stateTransitions.defaultCompleted = 'NOT-A-KEYWORD';

        (settingTab as any).validateTransitionSettings();

        const warning = completedEl.querySelector(
          '.todoseq-setting-item-warning',
        );
        expect(warning).toBeTruthy();
        expect(warning?.textContent).toContain('Default completed state');
        expect(
          transitionsEl.querySelector('.todoseq-setting-item-error'),
        ).toBeFalsy();
      });

      it('does not warn when the default-state override is a real keyword', () => {
        const completedEl = activeDocument.createElement('div');
        completedEl.className = 'setting-item';
        const completedInfo = activeDocument.createElement('div');
        completedInfo.className = 'setting-item-info';
        completedEl.appendChild(completedInfo);

        (settingTab as any).transitionSettings = {
          completed: { settingEl: completedEl },
        };

        const settings = pluginMock.settings as unknown as {
          stateTransitions: { defaultCompleted: string };
        };
        settings.stateTransitions.defaultCompleted = 'DONE';

        (settingTab as any).validateTransitionSettings();

        expect(
          completedEl.querySelector('.todoseq-setting-item-warning'),
        ).toBeFalsy();
      });
    });

    it('updateDefaultStateDropdowns rewrites a stored default override no longer in the keyword set', async () => {
      const selectEl = activeDocument.createElement('select');
      const dropdown = {
        selectEl,
        getValue: jest.fn().mockReturnValue('NOT-A-KEYWORD'),
        setValue: jest.fn(),
      };
      (settingTab as any).defaultStateDropdowns.completed = dropdown;

      const settings = pluginMock.settings as unknown as {
        stateTransitions: { defaultCompleted: string };
      };
      settings.stateTransitions.defaultCompleted = 'NOT-A-KEYWORD';

      await (settingTab as any).updateDefaultStateDropdowns();

      expect(dropdown.setValue).toHaveBeenCalledWith('DONE');
      expect(settings.stateTransitions.defaultCompleted).toBe('DONE');
      expect(pluginMock.saveSettings as jest.Mock).toHaveBeenCalledTimes(1);
    });

    describe('auto-archive mapping rows (mobile layout hook)', () => {
      it('every mapping row carries the todoseq-archive-mapping-item class so mobile CSS can stack its controls', () => {
        const defs = settingTab.getSettingDefinitions();
        const group = defs.find(
          (d): d is GroupDef =>
            'type' in d &&
            d.type === 'group' &&
            d.heading === 'Auto-archive completed tasks',
        );
        expect(group).toBeDefined();

        const sourceNames = ['DONE →', 'CANCELED →', 'CANCELLED →'];
        const mappingDefs = group!.items.filter(
          (item) => 'name' in item && sourceNames.includes(item.name),
        );
        expect(mappingDefs).toHaveLength(3);

        for (const def of mappingDefs) {
          const defWithRender = def as {
            render?: (s: Setting) => void;
            name: string;
          };
          const render = defWithRender.render;
          expect(typeof render).toBe('function');

          const setting = new Setting();
          render!(setting);
          expect(setting.settingEl.classList).toContain(
            'todoseq-archive-mapping-item',
          );
        }
      });
      it('non-mapping items in the group do not carry the mapping-row class', () => {
        const defs = settingTab.getSettingDefinitions();
        const group = defs.find(
          (d): d is GroupDef =>
            'type' in d &&
            d.type === 'group' &&
            d.heading === 'Auto-archive completed tasks',
        );
        expect(group).toBeDefined();

        const enableDef = group!.items.find(
          (item) =>
            'name' in item && item.name === 'Enable automatic archiving',
        ) as { render?: (s: Setting) => void } | undefined;
        expect(enableDef).toBeDefined();

        const setting = new Setting();
        enableDef!.render!(setting);
        expect(setting.settingEl.classList).not.toContain(
          'todoseq-archive-mapping-item',
        );
      });

      it('ships a 90-day default criterion (fresh installs show 90)', () => {
        // Pinned per maintainer request: the default must be 90, not 30.
        expect(DefaultSettings.taskArchive.criterionDays).toBe(90);

        // The threshold control renders the stored value — with defaults
        // (fresh install, no persisted drift) that is 90.
        const defs = settingTab.getSettingDefinitions();
        const group = defs.find(
          (d): d is GroupDef =>
            'type' in d &&
            d.type === 'group' &&
            d.heading === 'Auto-archive completed tasks',
        );
        const thresholdDef = group!.items.find(
          (item) => 'name' in item && item.name === 'Archive threshold (days)',
        ) as { render?: (s: Setting) => void } | undefined;
        expect(thresholdDef).toBeDefined();

        const setting = new Setting();
        thresholdDef!.render!(setting);
        const input = setting.settingEl.querySelector('input');
        expect(input?.value).toBe('90');
      });

      it('renders a stepper for the threshold on Obsidian 1.16.2+', () => {
        (requireApiVersion as jest.Mock).mockReturnValue(true);
        const defs = settingTab.getSettingDefinitions();
        const group = defs.find(
          (d): d is GroupDef =>
            'type' in d &&
            d.type === 'group' &&
            d.heading === 'Auto-archive completed tasks',
        );
        const thresholdDef = group!.items.find(
          (item) => 'name' in item && item.name === 'Archive threshold (days)',
        ) as { render?: (s: Setting) => void } | undefined;

        const setting = new Setting();
        thresholdDef!.render!(setting);

        const stepper = (
          setting as unknown as {
            lastStepper: {
              setLimits: jest.Mock;
              setValue: jest.Mock;
              onChange: jest.Mock;
            } | null;
          }
        ).lastStepper;

        expect(setting.settingEl.querySelector('.stepper')).not.toBeNull();
        // The stepper replaces the text input; rendering both would be a bug.
        expect(setting.settingEl.querySelector('input')).toBeNull();
        expect(stepper?.setLimits).toHaveBeenCalledWith(1, 3650, 1);
        expect(stepper?.setValue).toHaveBeenCalledWith(90);

        // Valid stepper values persist; out-of-range values are ignored.
        const settings = pluginMock.settings as unknown as {
          taskArchive: { criterionDays: number };
        };
        const onChange = stepper?.onChange.mock.calls[0][0] as (
          value: number,
        ) => void;
        onChange(120);
        expect(settings.taskArchive.criterionDays).toBe(120);
        expect(pluginMock.saveSettings).toHaveBeenCalledTimes(1);
        onChange(0);
        expect(settings.taskArchive.criterionDays).toBe(120);
        // Out-of-range values are ignored, not persisted.
        expect(pluginMock.saveSettings).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('keyword group commit debounce and blur', () => {
    interface FakeTextComponent {
      inputEl: HTMLInputElement;
      setValue: jest.Mock;
      setPlaceholder: jest.Mock;
      onChange: jest.Mock;
    }

    function setupKeywordField(): {
      inputEl: HTMLInputElement;
      change: (value: string) => void;
    } {
      const inputEl = activeDocument.createElement('input');
      const settingEl = activeDocument.createElement('div');
      settingEl.className = 'setting-item';
      const info = activeDocument.createElement('div');
      info.className = 'setting-item-info';
      settingEl.appendChild(info);

      let changeHandler: ((value: string) => void) | null = null;
      const text: FakeTextComponent = {
        inputEl,
        setValue: jest.fn((value: string) => {
          inputEl.value = value;
          return text;
        }),
        setPlaceholder: jest.fn(() => text),
        onChange: jest.fn((cb: (value: string) => void) => {
          changeHandler = cb;
          return text;
        }),
      };

      const setting = {
        setName: jest.fn(function (this: unknown) {
          return this;
        }),
        setDesc: jest.fn(function (this: unknown) {
          return this;
        }),
        addText: jest.fn((cb: (component: FakeTextComponent) => void) => {
          cb(text);
          return setting;
        }),
        settingEl,
      };

      (settingTab as any).configureKeywordGroupSetting(
        setting,
        'additionalActiveKeywords',
        'Active keywords',
        'desc',
        [],
      );

      return {
        inputEl,
        change: (value: string) => {
          inputEl.value = value;
          changeHandler?.(value);
        },
      };
    }

    beforeEach(() => {
      jest.useFakeTimers();
      jest
        .spyOn(settingTab as any, 'refreshPreservingEditingState')
        .mockResolvedValue(undefined);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('does not cleanup or rescan while typing a keyword with a comma', async () => {
      const { inputEl, change } = setupKeywordField();

      change('STARTED, ');

      await jest.advanceTimersByTimeAsync(1000);

      expect(inputEl.value).toBe('STARTED, ');
      expect(pluginMock.saveSettings).not.toHaveBeenCalled();
      expect(pluginMock.recreateParser).not.toHaveBeenCalled();
      expect(pluginMock.scanVault).not.toHaveBeenCalled();
    });

    it('restarts the idle timer on each keystroke so partial keywords do not rescan', async () => {
      const { change } = setupKeywordField();

      change('STARTED');
      await jest.advanceTimersByTimeAsync(1000);
      change('STARTED, BLOCKED');
      await jest.advanceTimersByTimeAsync(1000);

      expect(pluginMock.scanVault).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(500);

      expect(pluginMock.saveSettings).toHaveBeenCalledTimes(1);
      expect(pluginMock.scanVault).toHaveBeenCalledTimes(1);
    });

    it('commits immediately when the field loses focus and cancels the timer', async () => {
      const { inputEl, change } = setupKeywordField();

      change('STARTED, ');
      await jest.advanceTimersByTimeAsync(100);

      inputEl.dispatchEvent(new Event('blur'));
      await jest.advanceTimersByTimeAsync(0);

      expect(pluginMock.saveSettings).toHaveBeenCalledTimes(1);
      expect(pluginMock.recreateParser).toHaveBeenCalledTimes(1);
      expect(pluginMock.scanVault).toHaveBeenCalledTimes(1);

      // The cancelled debounce timer must not run a second commit.
      await jest.advanceTimersByTimeAsync(2000);
      expect(pluginMock.scanVault).toHaveBeenCalledTimes(1);
    });

    it('does not rescan on blur when there is no pending edit', async () => {
      const { inputEl } = setupKeywordField();

      inputEl.dispatchEvent(new Event('blur'));
      await jest.advanceTimersByTimeAsync(2000);

      expect(pluginMock.saveSettings).not.toHaveBeenCalled();
      expect(pluginMock.scanVault).not.toHaveBeenCalled();
    });
  });

  describe('keyword drafts during delayed refreshes', () => {
    interface FakeField {
      inputEl: HTMLInputElement;
      change: (value: string) => void;
    }

    const fields = new Map<string, FakeField>();

    const deferred = <T>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((res) => {
        resolve = res;
      });
      return { promise, resolve };
    };

    /** A keyword field wired through the real onChange/binding code. */
    const keywordField = (
      settingKey: string,
      currentValue: string[],
    ): FakeField => {
      const inputEl = activeDocument.createElement('input');
      activeDocument.body.appendChild(inputEl);
      let changeHandler: ((value: string) => void) | null = null;
      const text = {
        inputEl,
        setValue: jest.fn((value: string) => {
          inputEl.value = value;
          return text;
        }),
        setPlaceholder: jest.fn(() => text),
        onChange: jest.fn((cb: (value: string) => void) => {
          changeHandler = cb;
          return text;
        }),
      };
      const settingEl = activeDocument.createElement('div');
      const setting = {
        setName: jest.fn(function (this: unknown) {
          return this;
        }),
        setDesc: jest.fn(function (this: unknown) {
          return this;
        }),
        addText: jest.fn((cb: (component: typeof text) => void) => {
          cb(text);
          return setting;
        }),
        settingEl,
      };
      (settingTab as any).configureKeywordGroupSetting(
        setting,
        settingKey,
        settingKey,
        'desc',
        currentValue,
      );
      const field: FakeField = {
        inputEl,
        change: (value: string) => {
          inputEl.value = value;
          changeHandler?.(value);
        },
      };
      fields.set(settingKey, field);
      return field;
    };

    /**
     * The tab's real update() rebuilds every keyword input from persisted
     * settings. Re-render through the same production wiring.
     */
    const renderFromPersisted = (): void => {
      for (const key of [...fields.keys()]) {
        keywordField(
          key,
          (pluginMock.settings as Record<string, string[]>)[key] ?? [],
        );
      }
    };

    beforeEach(() => {
      jest.useFakeTimers();
      fields.clear();
      jest.spyOn(settingTab, 'update').mockImplementation(() => {
        renderFromPersisted();
      });
    });

    afterEach(() => {
      jest.useRealTimers();
      activeDocument.body.innerHTML = '';
    });

    it('keeps a draft typed while an earlier commit scans', async () => {
      const a = keywordField('additionalActiveKeywords', []);
      const b = keywordField('additionalWaitingKeywords', []);
      const scan = deferred<void>();
      (pluginMock.scanVault as jest.Mock).mockReturnValueOnce(scan.promise);

      a.change('STARTED');
      a.inputEl.dispatchEvent(new Event('blur'));
      await jest.advanceTimersByTimeAsync(0);
      expect(pluginMock.saveSettings).toHaveBeenCalledTimes(1);

      b.change('ON-HOLD, ');
      b.inputEl.focus();
      b.inputEl.setSelectionRange(8, 8);

      scan.resolve();
      await jest.advanceTimersByTimeAsync(0);

      const freshB = (settingTab as any).keywordFieldBindings.get(
        'additionalWaitingKeywords',
      ).inputEl;
      expect(freshB).toBe(b.inputEl);
      expect(freshB.value).toBe('ON-HOLD, ');
      expect(activeDocument.activeElement).toBe(freshB);
      expect(freshB.selectionStart).toBe(8);
      expect(
        (pluginMock.settings as Record<string, string[]>)
          .additionalWaitingKeywords,
      ).not.toContain('ON-HOLD');

      // Completing B commits exactly once more and refreshes the tab then.
      b.change('ON-HOLD, WAITING');
      await jest.advanceTimersByTimeAsync(1500);
      expect(pluginMock.saveSettings).toHaveBeenCalledTimes(2);
      expect(pluginMock.scanVault).toHaveBeenCalledTimes(2);
      expect(settingTab.update).toHaveBeenCalledTimes(1);
    });

    it('keeps a draft typed while a later edit scans in reverse order', async () => {
      const a = keywordField('additionalActiveKeywords', []);
      const b = keywordField('additionalWaitingKeywords', []);
      const scan = deferred<void>();
      (pluginMock.scanVault as jest.Mock).mockReturnValueOnce(scan.promise);

      b.change('WAITING');
      b.inputEl.dispatchEvent(new Event('blur'));
      await jest.advanceTimersByTimeAsync(0);

      a.change('STARTED, ');
      a.inputEl.focus();
      a.inputEl.setSelectionRange(9, 9);

      scan.resolve();
      await jest.advanceTimersByTimeAsync(0);

      const freshA = (settingTab as any).keywordFieldBindings.get(
        'additionalActiveKeywords',
      ).inputEl;
      expect(freshA).toBe(a.inputEl);
      expect(freshA.value).toBe('STARTED, ');
      expect(freshA.selectionStart).toBe(9);
    });

    it('drops the pending rebuild when the tab closes but keeps the save', async () => {
      const a = keywordField('additionalActiveKeywords', []);
      const scan = deferred<void>();
      (pluginMock.scanVault as jest.Mock).mockReturnValueOnce(scan.promise);

      a.change('STARTED');
      a.inputEl.dispatchEvent(new Event('blur'));
      await jest.advanceTimersByTimeAsync(0);

      settingTab.hide();
      scan.resolve();
      await jest.advanceTimersByTimeAsync(0);

      expect(pluginMock.saveSettings).toHaveBeenCalledTimes(1);
      expect(settingTab.update).not.toHaveBeenCalled();
    });
  });

  describe('archive mapping rows derive at render time (plan 014)', () => {
    /**
     * The mock plugin's getKeywordsForGroup is a jest.fn over fixed arrays;
     * point it at a mutable source so a second getSettingDefinitions() call
     * can simulate a keyword commit while the tab is open.
     */
    function setKeywordGroups(completed: string[], archived: string[]): void {
      (
        pluginMock.keywordManager as { getKeywordsForGroup: jest.Mock }
      ).getKeywordsForGroup.mockImplementation((group: string) => {
        if (group === 'completedKeywords') return [...completed];
        if (group === 'archivedKeywords') return [...archived];
        return [];
      });
    }

    function mappingNames(): string[] {
      const defs = settingTab.getSettingDefinitions();
      const group = defs.find(
        (d): d is GroupDef =>
          'type' in d &&
          d.type === 'group' &&
          d.heading === 'Auto-archive completed tasks',
      );
      expect(group).toBeDefined();
      const known = new Set([
        'Enable automatic archiving',
        'Archive threshold (days)',
        'Preview and archive',
      ]);
      return group!.items
        .filter((item) => 'name' in item && !known.has(item.name))
        .map((item) => (item as { name: string }).name);
    }

    it('re-derives mapping rows on every getSettingDefinitions call', () => {
      setKeywordGroups(['DONE'], ['ARCHIVED']);
      expect(mappingNames()).toEqual(['DONE \u2192']);

      // Keyword commit while the tab is open: next render must reflect it.
      setKeywordGroups(['DONE', 'SHIPPED'], ['ARCHIVED']);
      expect(mappingNames()).toEqual(['DONE \u2192', 'SHIPPED \u2192']);

      // Renamed/removed keyword: row disappears without stale entries.
      setKeywordGroups(['DONE', 'SHIPPED'], ['ARCHIVED', 'ABANDONED']);
      expect(mappingNames()).toEqual(['DONE \u2192', 'SHIPPED \u2192']);
    });

    it('keyword commit triggers exactly one guarded tab refresh', async () => {
      const updateSpy = jest
        .spyOn(settingTab, 'update')
        .mockImplementation(() => {});

      await (settingTab as any).refreshPreservingEditingState();

      expect(updateSpy).toHaveBeenCalledTimes(1);
    });

    it('guarded refresh restores focus and caret to the same keyword input', async () => {
      jest.spyOn(settingTab, 'update').mockImplementation(() => {});

      const input = activeDocument.createElement('input');
      input.value = 'SHIPPED';
      activeDocument.body.appendChild(input);
      input.focus();
      input.setSelectionRange(4, 4);

      (settingTab as any).keywordFieldBindings.set(
        'additionalCompletedKeywords',
        {
          settingKey: 'additionalCompletedKeywords',
          inputEl: input,
          settingEl: activeDocument.createElement('div'),
        },
      );

      await (settingTab as any).refreshPreservingEditingState();

      expect(activeDocument.activeElement).toBe(input);
      expect(input.selectionStart).toBe(4);

      input.remove();
    });

    it('guarded refresh does not throw when nothing is focused', async () => {
      jest.spyOn(settingTab, 'update').mockImplementation(() => {});

      await expect(
        (settingTab as any).refreshPreservingEditingState(),
      ).resolves.toBeUndefined();
    });
  });
});
