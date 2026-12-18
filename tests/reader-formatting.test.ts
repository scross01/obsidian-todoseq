/**
 * @jest-environment jsdom
 */
// Mock localStorage to prevent --localstorage-file warning in Node.js v20+
const mockLocalStorage = {
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  clear: jest.fn(),
  key: jest.fn(),
  length: 0,
};
Object.defineProperty(global, 'localStorage', {
  value: mockLocalStorage,
  writable: true,
});

import { ReaderViewFormatter } from '../src/view/markdown-renderers/reader-formatting';
import { TodoTrackerSettings } from '../src/settings/settings-types';
import {
  createBaseSettings,
  createTestKeywordManager,
} from './helpers/test-helper';
import { TaskParser } from '../src/parser/task-parser';
import { VaultScanner } from '../src/services/vault-scanner';
import { App, TFile, setIcon } from 'obsidian';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';
installObsidianDomMocks();
/**
 * Reach a private ReaderViewFormatter method or field without repeating an
 * inline `as unknown as` assertion block at every call site.
 */
function privateCall<T>(obj: object, method: string): T {
  return (obj as unknown as Record<string, T>)[method];
}

/** Call a private ReaderViewFormatter method with typed arguments. */
function invoke<T>(formatter: object, method: string, ...args: unknown[]): T {
  const fn = (formatter as unknown as Record<string, (...a: unknown[]) => T>)[
    method
  ];
  return fn.apply(formatter, args);
}

/** Create a DOM element with optional text and class. */
function el(tag: string, text?: string, cls?: string): HTMLElement {
  const element = activeDocument.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (cls) element.className = cls;
  return element;
}

/** Create a formatted task keyword span. */
function makeKeywordSpan(keyword: string): HTMLSpanElement {
  const span = el(
    'span',
    keyword,
    'todoseq-keyword-formatted',
  ) as HTMLSpanElement;
  span.setAttribute('data-task-keyword', keyword);
  return span;
}

/** Append an element to a parent and return it. */
function appendTo<T extends HTMLElement>(parent: HTMLElement, child: T): T {
  parent.appendChild(child);
  return child;
}

/**
 * Minimal constraint shape used by tests when calling processDateLines /
 * processDescriptionLines with a context argument. Mirrors the bits of
 * Obsidian's MarkdownPostProcessorContext the formatter actually reads.
 */
type MarkdownPostProcessorContextLike = {
  sourcePath: string;
  getSectionInfo?: (el: HTMLElement) => {
    lineStart: number;
    lineEnd: number;
    text?: string;
  } | null;
  frontmatter?: Record<string, unknown> | null;
};
// Mock Obsidian's createSpan helper on HTMLElement prototype
if (!HTMLElement.prototype.createSpan) {
  HTMLElement.prototype.createSpan = function (config?: {
    cls?: string;
    text?: string;
    attr?: Record<string, string>;
  }): HTMLSpanElement {
    const span = activeDocument.createElement('span');
    if (config?.cls) {
      span.className = config.cls;
    }
    if (config?.text) {
      span.textContent = config.text;
    }
    if (config?.attr) {
      Object.entries(config.attr).forEach(([key, value]) => {
        span.setAttribute(key, value);
      });
    }
    return span;
  };
}

// Polyfill Obsidian's createDiv on DocumentFragment for jsdom
if (typeof window !== 'undefined') {
  (window as any).DocumentFragment.prototype.createDiv = function (
    cls?: string | { cls?: string },
  ): HTMLDivElement {
    const el = activeDocument.createElement('div');
    if (typeof cls === 'string') {
      el.className = cls;
    } else if (cls?.cls) {
      el.className = cls.cls;
    }
    return el;
  };
}

// Mock Obsidian's TFile
jest.mock('obsidian', () => ({
  TFile: class TFile {
    path: string;
    name: string;
    extension: string;
    constructor(path: string, name?: string) {
      this.path = path;
      this.name = name || path.split('/').pop() || '';
      this.extension = 'md';
    }
  },
  App: class App {
    vault = {
      getAbstractFileByPath: jest.fn(),
      read: jest.fn(),
      getFiles: jest.fn().mockReturnValue([]),
    };
  },
  setIcon: jest.fn(),
  setTooltip: jest.fn((el: HTMLElement, tooltip: string) => {
    el.setAttribute('title', tooltip);
  }),
}));
// Mock TodoTracker plugin
const createMockPlugin = (settings: TodoTrackerSettings) => ({
  settings,
  app: new App(),
  registerMarkdownPostProcessor: jest.fn(),
  registerDomEvent: jest.fn(),
  taskEditor: { updateTaskState: jest.fn() },
  taskStateManager: {
    optimisticUpdate: jest.fn(),
    findTaskByPathAndLine: jest.fn().mockReturnValue(null),
    updateParentSubtaskCountsForCheckbox: jest.fn(),
  },
  taskUpdateCoordinator: {
    updateTaskByPath: jest.fn(),
  },
  refreshVisibleEditorDecorations: jest.fn(),
  refreshReaderViewFormatter: jest.fn(),
  recreateParser: jest.fn(),
  scanVault: jest.fn(),
  saveSettings: jest.fn(),
  updateTaskFormatting: jest.fn(),
  keywordManager: createTestKeywordManager(settings),
  getKeywordManager: () => createTestKeywordManager(settings),
});

// Mock VaultScanner - uses dynamic settings from mockPlugin
let mockPluginRef: ReturnType<typeof createMockPlugin> | null = null;
const createMockVaultScanner = (parser: TaskParser | null) => ({
  getParser: jest.fn().mockReturnValue(parser),
  getTasks: jest.fn().mockReturnValue([]),
  getKeywordManager: () =>
    createTestKeywordManager(mockPluginRef?.settings ?? createBaseSettings()),
  on: jest.fn(),
  off: jest.fn(),
  emit: jest.fn(),
  scanVault: jest.fn(),
  scanFile: jest.fn(),
  updateSettings: jest.fn(),
  updateParser: jest.fn(),
  destroy: jest.fn(),
});
describe('ReaderViewFormatter', () => {
  let mockSettings: TodoTrackerSettings;
  let mockPlugin: ReturnType<typeof createMockPlugin>;
  let mockVaultScanner: ReturnType<typeof createMockVaultScanner>;
  let formatter: ReaderViewFormatter;
  let mockParser: TaskParser;
  beforeEach(() => {
    // Setup default settings using createBaseSettings to ensure all properties are included
    mockSettings = createBaseSettings({
      // Add transition settings to ensure proper state transitions
      stateTransitions: {
        defaultInactive: 'TODO',
        defaultActive: 'DOING',
        defaultCompleted: 'DONE',
        transitionStatements: ['TODO -> DOING'],
      },
    });

    // Create mock parser
    mockParser = TaskParser.create(
      createTestKeywordManager(mockSettings),
      null,
    );
    // Create mocks - plugin first so VaultScanner can reference it
    mockPlugin = createMockPlugin(mockSettings);
    mockPluginRef = mockPlugin;
    mockVaultScanner = createMockVaultScanner(mockParser);
    // Create formatter instance
    formatter = new ReaderViewFormatter(
      mockPlugin as unknown as import('../src/main').default,
      mockVaultScanner as unknown as VaultScanner,
    );
    // Setup DOM environment for tests that need it
    activeDocument.body.textContent = '';
  });

  afterEach(() => {
    jest.clearAllMocks();
    formatter.cleanup();
    activeDocument.body.textContent = '';
  });

  /** Call a private ReaderViewFormatter method on the shared formatter. */
  const call = <T>(method: string, ...args: unknown[]): T =>
    invoke<T>(formatter, method, ...args);
  describe('constructor', () => {
    test('should initialize with plugin and vault scanner', () => {
      expect(formatter).toBeDefined();
    });
    test('should initialize settings change detector', () => {
      // The constructor should initialize the settings detector
      // This is tested indirectly through ensureParserUpToDate behavior
      const newFormatter = new ReaderViewFormatter(
        mockPlugin as unknown as import('../src/main').default,
        mockVaultScanner as unknown as VaultScanner,
      );
      expect(newFormatter).toBeDefined();
    });
  });
  describe('createKeywordSpan', () => {
    it.each<[string, string, (span: HTMLSpanElement) => unknown, unknown]>([
      [
        'class',
        'TODO',
        (s) => s.classList.contains('todoseq-keyword-formatted'),
        true,
      ],
      ['text content', 'DONE', (s) => s.textContent, 'DONE'],
      [
        'data attribute',
        'DOING',
        (s) => s.getAttribute('data-task-keyword'),
        'DOING',
      ],
      [
        'aria-label',
        'TODO',
        (s) => s.getAttribute('aria-label'),
        'Task keyword: TODO',
      ],
      ['role attribute', 'TODO', (s) => s.getAttribute('role'), 'mark'],
      ['tabindex', 'TODO', (s) => s.getAttribute('tabindex'), '0'],
    ])('should set %s', (_name, keyword, read, expected) => {
      const span = call<HTMLSpanElement>('createKeywordSpan', keyword);
      expect(read(span)).toBe(expected);
    });
  });
  describe('createTaskContainer', () => {
    it.each<[string, (container: HTMLSpanElement) => unknown, unknown]>([
      ['class', (c) => c.classList.contains('todoseq-task'), true],
      ['tagName', (c) => c.tagName, 'SPAN'],
    ])('should expose %s', (_name, read, expected) => {
      const container = call<HTMLSpanElement>('createTaskContainer');
      expect(read(container)).toBe(expected);
    });
  });
  describe('createCompletedTaskContainer', () => {
    it.each<[string, (container: HTMLSpanElement) => unknown, unknown]>([
      [
        'class',
        (c) => c.classList.contains('todoseq-completed-task-text'),
        true,
      ],
      [
        'data-completed-task attribute',
        (c) => c.getAttribute('data-completed-task'),
        'true',
      ],
      ['tagName', (c) => c.tagName, 'SPAN'],
    ])('should expose %s', (_name, read, expected) => {
      const container = call<HTMLSpanElement>('createCompletedTaskContainer');
      expect(read(container)).toBe(expected);
    });
  });
  describe('getAllTaskKeywords', () => {
    test('should return default keywords when no additional keywords', () => {
      const keywords = call<string[]>('getAllTaskKeywords');
      expect(keywords).toContain('TODO');
      expect(keywords).toContain('DOING');
      expect(keywords).toContain('DONE');
      expect(keywords).toContain('WAIT');
      expect(keywords).toContain('WAITING');
      expect(keywords).toContain('CANCELED');
      expect(keywords).toContain('CANCELLED');
    });
    test('should include additional keywords from settings', () => {
      mockPlugin.settings.additionalInactiveKeywords = ['FIXME', 'HACK'];
      const keywords = call<string[]>('getAllTaskKeywords');
      expect(keywords).toContain('FIXME');
      expect(keywords).toContain('HACK');
    });
  });
  describe('isInQuoteOrCalloutBlock', () => {
    it.each<[string, string | null, boolean]>([
      ['not in blockquote', null, false],
      ['inside blockquote', 'blockquote', true],
      ['inside callout', 'callout', true],
      ['inside admonition', 'admonition', true],
      ['at document root', 'root', false],
    ])('should return %s', (_name, wrapper, expected) => {
      let target: HTMLElement;
      if (wrapper === 'root' || wrapper === null) {
        target = appendTo(activeDocument.body, el('div'));
      } else {
        const parent =
          wrapper === 'blockquote'
            ? activeDocument.createElement('blockquote')
            : el('div', undefined, wrapper);
        target = appendTo(parent, el('div'));
        activeDocument.body.appendChild(parent);
      }
      expect(call<boolean>('isInQuoteOrCalloutBlock', target)).toBe(expected);
    });
  });
  describe('containsTaskKeyword', () => {
    it.each<[string, boolean]>([
      ['TODO something', true],
      ['DONE something', true],
      ['This is just regular text', false],
      ['DOING some work', true],
      ['WAIT for response', true],
    ])('should classify "%s"', (text, expected) => {
      expect(call<boolean>('containsTaskKeyword', text)).toBe(expected);
    });
  });
  describe('getTextNodes', () => {
    test('should return empty array for empty element', () => {
      const div = activeDocument.createElement('div');
      const result = call<Node[]>('getTextNodes', div);
      expect(result).toEqual([]);
    });
    test('should return text nodes from element', () => {
      const div = el('div', 'Hello world');
      const result = call<Node[]>('getTextNodes', div);
      expect(result.length).toBe(1);
      expect(result[0].textContent).toBe('Hello world');
    });
    test('should return multiple text nodes from nested elements', () => {
      const div = activeDocument.createElement('div');
      div.appendChild(activeDocument.createElement('span')).textContent =
        'Hello';
      div.appendChild(activeDocument.createTextNode(' '));
      div.appendChild(activeDocument.createElement('span')).textContent =
        'World';
      const result = call<Node[]>('getTextNodes', div);
      expect(result.length).toBe(3);
    });
    test('should return text nodes in document order', () => {
      const div = activeDocument.createElement('div');
      div.appendChild(activeDocument.createElement('p')).textContent = 'First';
      div.appendChild(activeDocument.createElement('p')).textContent = 'Second';
      const result = call<Node[]>('getTextNodes', div);
      expect(result[0].textContent).toBe('First');
      expect(result[1].textContent).toBe('Second');
    });
  });
  describe('hasPrecedingTask', () => {
    test('should check for task in previous siblings', () => {
      const container = activeDocument.createElement('div');
      const taskParagraph = el('p', 'TODO something');
      const dateParagraph = el('p', 'SCHEDULED: today');
      container.appendChild(taskParagraph);
      container.appendChild(dateParagraph);
      activeDocument.body.appendChild(container);
      const result = call<boolean>('hasPrecedingTask', dateParagraph);
      expect(result).toBe(true);
    });
    test('should return false when no preceding task', () => {
      const container = activeDocument.createElement('div');
      const dateParagraph = el('p', 'SCHEDULED: today');
      container.appendChild(dateParagraph);
      activeDocument.body.appendChild(container);
      const result = call<boolean>('hasPrecedingTask', dateParagraph);
      expect(result).toBe(false);
    });
  });
  describe('hasTaskInPreviousSiblings', () => {
    test('should find task in previous sibling', () => {
      const container = activeDocument.createElement('div');
      const taskParagraph = el('p', 'TODO something');
      const otherParagraph = el('p', 'SCHEDULED: today');
      container.appendChild(taskParagraph);
      container.appendChild(otherParagraph);
      activeDocument.body.appendChild(container);
      const result = call<boolean>('hasTaskInPreviousSiblings', otherParagraph);
      expect(result).toBe(true);
    });
    test('should return false when no previous siblings', () => {
      const paragraph = el('p', 'SCHEDULED: today');
      activeDocument.body.appendChild(paragraph);
      const result = call<boolean>('hasTaskInPreviousSiblings', paragraph);
      expect(result).toBe(false);
    });
    test('should detect task-list-item class', () => {
      const container = activeDocument.createElement('div');
      const taskItem = activeDocument.createElement('div');
      taskItem.classList.add('task-list-item');
      const otherParagraph = el('p', 'SCHEDULED: today');
      container.appendChild(taskItem);
      container.appendChild(otherParagraph);
      activeDocument.body.appendChild(container);
      const result = call<boolean>('hasTaskInPreviousSiblings', otherParagraph);
      expect(result).toBe(true);
    }); // Regression: tasks (heading-based or normal-paragraph-based) whose
    // metadata lines do NOT contain DESCRIPTION: render in reader mode
    // as a separate paragraph outside the task container. After closing
    // and reopening a markdown file in reader mode, those metadata
    // paragraphs were losing their CSS wrapping because the sibling/
    // ancestor walk only inspected one parent level. The walker must
    // climb the parent chain so any reachable preceding heading task is
    // detected, regardless of how many wrapper divs Obsidian inserts.
    describe('close+reopen metadata without DESCRIPTION', () => {
      const makeDateOnlySection = (headingLevel: 1 | 2 | 3 | 4 | 5 | 6) => {
        const section = el('div', undefined, 'markdown-preview-section');
        const headingWrapper = activeDocument.createElement('div');
        headingWrapper.className = `el-h${headingLevel}`;
        const heading = activeDocument.createElement(`h${headingLevel}`);
        const taskContainer = el('span', undefined, 'todoseq-task');
        const taskKeyword = makeKeywordSpan('TODO');
        taskContainer.appendChild(taskKeyword);
        taskContainer.appendChild(
          activeDocument.createTextNode(` task in heading ${headingLevel}`),
        );
        heading.appendChild(taskContainer);
        headingWrapper.appendChild(heading);
        const paragraphWrapper = el('div', undefined, 'el-p');
        const paragraph = el('p', 'SCHEDULED: <2026-07-18 Sat>');
        paragraphWrapper.appendChild(paragraph);
        section.appendChild(headingWrapper);
        section.appendChild(paragraphWrapper);
        activeDocument.body.appendChild(section);
        return { section, headingWrapper, paragraphWrapper, paragraph };
      };
      const expectDetected = (headingLevel: 1 | 2 | 3 | 4 | 5 | 6) => {
        const { section, paragraph } = makeDateOnlySection(headingLevel);
        const result = call<boolean>('hasTaskInPreviousSiblings', paragraph);
        expect(result).toBe(true);
      };
      test.each([1, 2, 3, 4, 5, 6])(
        'detects a heading task at level %i whose metadata lacks DESCRIPTION',
        (level) => {
          expectDetected(level as 1 | 2 | 3 | 4 | 5 | 6);
        },
      );
      test('detects a normal-paragraph task (no heading) whose metadata lacks DESCRIPTION', () => {
        const section = el('div', undefined, 'markdown-preview-section');
        const taskParagraph = activeDocument.createElement('p');
        const taskContainer = el('span', undefined, 'todoseq-task');
        const taskKeyword = makeKeywordSpan('TODO');
        taskContainer.appendChild(taskKeyword);
        taskContainer.appendChild(activeDocument.createTextNode(' normal'));
        taskParagraph.appendChild(taskContainer);
        section.appendChild(taskParagraph);
        const paragraphWrapper = el('div', undefined, 'el-p');
        const paragraph = el('p', 'SCHEDULED: <2026-07-20 Mon>');
        paragraphWrapper.appendChild(paragraph);
        section.appendChild(paragraphWrapper);
        activeDocument.body.appendChild(section);
        const result = call<boolean>('hasTaskInPreviousSiblings', paragraph);
        expect(result).toBe(true);
      });
      test('processDateLines wraps the SCHEDULED metadata when the task preceding it has no DESCRIPTION', async () => {
        const { section, paragraph } = makeDateOnlySection(6);
        await call<Promise<void>>('processDateLines', section);
        const dateContainer = paragraph.querySelector(
          '.todoseq-scheduled-line',
        );
        expect(dateContainer).not.toBeNull();
        expect(
          paragraph.querySelector('.todoseq-scheduled-keyword'),
        ).not.toBeNull();
      });
      test.each([
        ['DEADLINE:', 'todoseq-deadline-line', 'todoseq-deadline-keyword'],
        ['CLOSED:', 'todoseq-closed-line', 'todoseq-closed-keyword'],
      ] as const)(
        'processDateLines wraps %s metadata after a heading task with no DESCRIPTION',
        async (keyword, lineClass, kwClass) => {
          const section = el('div', undefined, 'markdown-preview-section');
          const headingWrapper = el('div', undefined, 'el-h1');
          const heading = activeDocument.createElement('h1');
          const taskContainer = el('span', undefined, 'todoseq-task');
          const taskKeyword = makeKeywordSpan('TODO');
          taskContainer.appendChild(taskKeyword);
          taskContainer.appendChild(activeDocument.createTextNode(' task'));
          heading.appendChild(taskContainer);
          headingWrapper.appendChild(heading);
          const paragraphWrapper = el('div', undefined, 'el-p');
          const paragraph = activeDocument.createElement('p');
          paragraph.textContent = `${keyword} <2026-07-18 Sat>`;
          paragraphWrapper.appendChild(paragraph);
          section.appendChild(headingWrapper);
          section.appendChild(paragraphWrapper);
          activeDocument.body.appendChild(section);
          await call<Promise<void>>('processDateLines', section);
          expect(paragraph.querySelector(`.${lineClass}`)).not.toBeNull();
          expect(paragraph.querySelector(`.${kwClass}`)).not.toBeNull();
          activeDocument.body.removeChild(section);
        },
      );
      test('processDateLines wraps SCHEDULED metadata after a plain-paragraph task (no heading wrapper)', async () => {
        // Fixture case: `TODO [#A] test\\nSCHEDULED: <2026-07-20 Mon>`
        // The task is in a `<p>` (no `el-h*` wrapper). Make sure the fix
        // is not accidentally dependent on heading wrappers.
        const section = el('div', undefined, 'markdown-preview-section');
        const taskParagraph = activeDocument.createElement('p');
        const taskContainer = el('span', undefined, 'todoseq-task');
        const taskKeyword = makeKeywordSpan('TODO');
        taskContainer.appendChild(taskKeyword);
        taskContainer.appendChild(activeDocument.createTextNode(' normal'));
        taskParagraph.appendChild(taskContainer);
        section.appendChild(taskParagraph);
        const paragraphWrapper = el('div', undefined, 'el-p');
        const paragraph = el('p', 'SCHEDULED: <2026-07-20 Mon>');
        paragraphWrapper.appendChild(paragraph);
        section.appendChild(paragraphWrapper);
        activeDocument.body.appendChild(section);
        await call<Promise<void>>('processDateLines', section);
        expect(
          paragraph.querySelector('.todoseq-scheduled-line'),
        ).not.toBeNull();
      });
      test('returns false when no reachable preceding task exists', () => {
        const paragraphWrapper = el('div', undefined, 'el-p');
        const paragraph = el('p', 'SCHEDULED: <2026-07-18 Sat>');
        paragraphWrapper.appendChild(paragraph);
        activeDocument.body.appendChild(paragraphWrapper);
        const result = call<boolean>('hasTaskInPreviousSiblings', paragraph);
        expect(result).toBe(false);
      });
      test('detects a heading task via ancestor walk when post-processor chunks isolate the el-p wrapper', () => {
        // Simulate a chunked post-processor invocation: the metadata
        // paragraph and its el-p wrapper have been moved into a separate
        // wrapper div, but the heading task remains in the same body so
        // the ancestor walk can still reach it via previousElementSibling.
        const { section, paragraphWrapper } = makeDateOnlySection(6);
        const isolatedWrapper = activeDocument.createElement('div');
        isolatedWrapper.appendChild(paragraphWrapper);
        activeDocument.body.appendChild(isolatedWrapper);
        const clonedParagraph = paragraphWrapper.querySelector(
          'p',
        ) as HTMLParagraphElement;
        const result = call<boolean>(
          'hasTaskInPreviousSiblings',
          clonedParagraph,
        );
        expect(result).toBe(true);
      });
    });
  });
  describe('hasTaskBeforeDateInParagraph', () => {
    test('should find task before date in same paragraph', () => {
      const paragraph = el('p', 'TODO something SCHEDULED: today');
      activeDocument.body.appendChild(paragraph);
      const result = call<boolean>('hasTaskBeforeDateInParagraph', paragraph);
      expect(result).toBe(true);
    });
    test('should handle br elements as separators', () => {
      const paragraph = activeDocument.createElement('p');
      paragraph.appendChild(activeDocument.createTextNode('TODO something'));
      paragraph.appendChild(activeDocument.createElement('br'));
      paragraph.appendChild(activeDocument.createTextNode('SCHEDULED: today'));
      activeDocument.body.appendChild(paragraph);
      const result = call<boolean>('hasTaskBeforeDateInParagraph', paragraph);
      expect(result).toBe(true);
    });
    test('should return false when only date line exists', () => {
      const paragraph = el('p', 'SCHEDULED: today');
      activeDocument.body.appendChild(paragraph);
      const result = call<boolean>('hasTaskBeforeDateInParagraph', paragraph);
      expect(result).toBe(false);
    });
  });

  describe('registerPostProcessor', () => {
    test('should register markdown post processor', () => {
      formatter.registerPostProcessor();
      expect(mockPlugin.registerMarkdownPostProcessor).toHaveBeenCalled();
    });
    test('should not process when formatTaskKeywords is disabled', () => {
      mockPlugin.settings.formatTaskKeywords = false;
      formatter.registerPostProcessor();
      const registeredCallback =
        mockPlugin.registerMarkdownPostProcessor.mock.calls[0][0];
      const mockElement = el('div', 'TODO test task');
      const mockContext = { sourcePath: 'test.md' };
      // Should return early without processing
      registeredCallback(mockElement, mockContext);
      expect(
        mockElement.querySelector('.todoseq-keyword-formatted'),
      ).toBeNull();
      expect(mockElement.textContent).toBe('TODO test task');
    });
  });

  describe('findDateKeywordNode', () => {
    test('should find SCHEDULED: in text node', () => {
      const paragraph = el('p', 'SCHEDULED: 2024-01-01');
      activeDocument.body.appendChild(paragraph);
      const result = call<{ node: Text; index: number } | null>(
        'findDateKeywordNode',
        paragraph,
        'SCHEDULED:',
      );
      expect(result).not.toBeNull();
      expect(result?.index).toBe(0);
    });
    test('should find DEADLINE: in text node', () => {
      const paragraph = el('p', 'DEADLINE: 2024-01-01');
      activeDocument.body.appendChild(paragraph);
      const result = call<{ node: Text; index: number } | null>(
        'findDateKeywordNode',
        paragraph,
        'DEADLINE:',
      );
      expect(result).not.toBeNull();
      expect(result?.index).toBe(0);
    });
    test('should return null when keyword not found', () => {
      const paragraph = el('p', 'Some other text');
      activeDocument.body.appendChild(paragraph);
      const result = call<{ node: Text; index: number } | null>(
        'findDateKeywordNode',
        paragraph,
        'SCHEDULED:',
      );
      expect(result).toBeNull();
    });
  });

  describe('processPriorityPillsInTextNode', () => {
    test('should replace priority token in text node with pill', () => {
      const paragraph = el('p', 'Task with priority [#A]');
      activeDocument.body.appendChild(paragraph);
      const textNode = paragraph.firstChild as Text;
      call<void>('processPriorityPillsInTextNode', textNode);
      const pill = paragraph.querySelector('.todoseq-priority-badge');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toBe('A');
      expect(pill?.classList.contains('priority-high')).toBe(true);
    });
    test('should handle multiple priority tokens in single text node', () => {
      const paragraph = el('p', 'Task with priorities [#A], [#B], and [#C]');
      activeDocument.body.appendChild(paragraph);
      const textNode = paragraph.firstChild as Text;
      call<void>('processPriorityPillsInTextNode', textNode);
      const pills = paragraph.querySelectorAll('.todoseq-priority-badge');
      expect(pills.length).toBe(3);
      expect(pills[0].textContent).toBe('C');
      expect(pills[0].classList.contains('priority-low')).toBe(true);
      expect(pills[1].textContent).toBe('B');
      expect(pills[1].classList.contains('priority-med')).toBe(true);
      expect(pills[2].textContent).toBe('A');
      expect(pills[2].classList.contains('priority-high')).toBe(true);
    });
    test('should not modify text node without priority tokens', () => {
      const paragraph = el('p', 'Task without priority');
      activeDocument.body.appendChild(paragraph);
      const textNode = paragraph.firstChild as Text;
      const originalContent = paragraph.innerHTML;
      call<void>('processPriorityPillsInTextNode', textNode);
      expect(paragraph.innerHTML).toEqual(originalContent);
    });
  });

  describe('attachKeywordClickHandlers', () => {
    test('should attach click, contextmenu, and keydown handlers to keywords', () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      keywordSpan.textContent = 'TODO';
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      call<void>('attachKeywordClickHandlers', container, {
        sourcePath: 'test.md',
      });

      expect(keywordSpan.hasAttribute('data-todoseq-handlers-attached')).toBe(
        true,
      );
      expect(keywordSpan.getAttribute('tabindex')).toBe('0');
      expect(keywordSpan.getAttribute('role')).toBe('button');
    });
    test('should skip elements without todoseq-keyword-formatted class', () => {
      const container = activeDocument.createElement('div');
      const span = el('span', 'NOT A KEYWORD');
      container.appendChild(span);
      activeDocument.body.appendChild(container);
      call<void>('attachKeywordClickHandlers', container, {
        sourcePath: 'test.md',
      });

      expect(span.hasAttribute('data-todoseq-handlers-attached')).toBe(false);
      expect(span.getAttribute('tabindex')).toBe(null);
      expect(span.getAttribute('role')).toBe(null);
    });
  });

  describe('handleKeywordKeydown', () => {
    test('should handle Enter key to toggle state', async () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const toggleTaskState = jest.spyOn(formatter as any, 'toggleTaskState');
      const enterEvent = new KeyboardEvent('keydown', { key: 'Enter' });
      call<void>('handleKeywordKeydown', enterEvent, keywordSpan, 'test.md');
      expect(toggleTaskState).toHaveBeenCalledWith(keywordSpan, 'test.md');
    });
    test('should handle Space key to toggle state', async () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const toggleTaskState = jest.spyOn(formatter as any, 'toggleTaskState');
      const spaceEvent = new KeyboardEvent('keydown', { key: ' ' });
      call<void>('handleKeywordKeydown', spaceEvent, keywordSpan, 'test.md');
      expect(toggleTaskState).toHaveBeenCalledWith(keywordSpan, 'test.md');
    });
  });

  describe('attachCheckboxClickHandlers', () => {
    test('should attach click handlers to checkboxes', () => {
      const container = activeDocument.createElement('div');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      container.appendChild(checkbox);
      activeDocument.body.appendChild(container);
      const registerDomEvent = jest.spyOn(mockPlugin, 'registerDomEvent');
      call<void>('attachCheckboxClickHandlers', container, {
        sourcePath: 'test.md',
      });

      expect(registerDomEvent).toHaveBeenCalled();
      expect(registerDomEvent.mock.calls[0][0]).toEqual(checkbox);
      expect(registerDomEvent.mock.calls[0][1]).toEqual('click');
    });
  });

  describe('handleCheckboxClick', () => {
    test('should return early if no task list item found', async () => {
      const container = activeDocument.createElement('div');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      container.appendChild(checkbox);
      activeDocument.body.appendChild(container);
      const clickEvent = { target: checkbox } as unknown as Event;
      await call<Promise<void>>('handleCheckboxClick', clickEvent, 'test.md');
      // Should return early without error
      expect(true).toBe(true);
    });
  });

  describe('handleKeywordContextMenu', () => {
    test('should show context menu on right-click', async () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const mockMenu = { showAtPosition: jest.fn() };
      const buildStateMenu = jest
        .spyOn((formatter as any).menuBuilder, 'buildStateMenu')
        .mockReturnValue(mockMenu);
      const contextMenuEvent = new MouseEvent('contextmenu', {
        clientX: 100,
        clientY: 200,
      });
      call<void>(
        'handleKeywordContextMenu',
        contextMenuEvent,
        keywordSpan,
        'test.md',
      );
      expect(buildStateMenu).toHaveBeenCalledWith('TODO', expect.any(Function));
      expect(mockMenu.showAtPosition).toHaveBeenCalledWith({ x: 100, y: 200 });
    });
  });

  describe('toggleTaskState', () => {
    test('should toggle task state using NEXT_STATE map', async () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const updateTaskState = jest.spyOn(formatter as any, 'updateTaskState');
      await call<Promise<void>>('toggleTaskState', keywordSpan, 'test.md');
      expect(updateTaskState).toHaveBeenCalledWith(
        keywordSpan,
        'test.md',
        'DOING',
      );
    });
    test('should return early if no data-task-keyword attribute', async () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      keywordSpan.textContent = 'TODO';
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const updateTaskState = jest.spyOn(formatter as any, 'updateTaskState');
      await call<Promise<void>>('toggleTaskState', keywordSpan, 'test.md');
      expect(updateTaskState).not.toHaveBeenCalled();
    });
  });

  describe('updateTaskState', () => {
    test('should call taskEditor.updateTaskState', async () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const mockTask = { id: '1', text: 'Test task' };
      const findTaskForKeyword = jest
        .spyOn(formatter as any, 'findTaskForKeyword')
        .mockResolvedValue(mockTask);
      const taskEditor = { updateTaskState: jest.fn() };
      (formatter as any).plugin.taskEditor = taskEditor;
      const savedCoordinator = (formatter as any).plugin.taskUpdateCoordinator;
      (formatter as any).plugin.taskUpdateCoordinator = undefined;
      await call<Promise<void>>(
        'updateTaskState',
        keywordSpan,
        'test.md',
        'DONE',
      );
      expect(findTaskForKeyword).toHaveBeenCalledWith(keywordSpan, 'test.md');
      expect(taskEditor.updateTaskState).toHaveBeenCalledWith(
        mockTask,
        'DONE',
        true,
      );
      (formatter as any).plugin.taskUpdateCoordinator = savedCoordinator;
    });
    test('should return early if task not found', async () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const findTaskForKeyword = jest
        .spyOn(formatter as any, 'findTaskForKeyword')
        .mockResolvedValue(null);
      const updateTaskState = jest.fn();
      (formatter as any).plugin.taskUpdateCoordinator = { updateTaskState };
      await call<Promise<void>>(
        'updateTaskState',
        keywordSpan,
        'test.md',
        'DONE',
      );
      expect(findTaskForKeyword).toHaveBeenCalledWith(keywordSpan, 'test.md');
      expect(updateTaskState).not.toHaveBeenCalled();
    });
  });

  describe('handleKeywordClick', () => {
    test('should handle single click and toggle state', (done) => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const toggleTaskState = jest.spyOn(formatter as any, 'toggleTaskState');
      const clickEvent = new MouseEvent('click');
      call<void>('handleKeywordClick', clickEvent, keywordSpan, 'test.md');
      setTimeout(() => {
        expect(toggleTaskState).toHaveBeenCalledWith(keywordSpan, 'test.md');
        activeDocument.body.removeChild(container);
        done();
      }, 350); // Wait a little longer than DOUBLE_CLICK_THRESHOLD (300ms)
    });
    test('should handle double click and not toggle state', (done) => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const toggleTaskState = jest.spyOn(formatter as any, 'toggleTaskState');
      // First click
      const clickEvent1 = new MouseEvent('click');
      call<void>('handleKeywordClick', clickEvent1, keywordSpan, 'test.md');
      // Second click shortly after (double click)
      const clickEvent2 = new MouseEvent('click');
      call<void>('handleKeywordClick', clickEvent2, keywordSpan, 'test.md');
      setTimeout(() => {
        expect(toggleTaskState).not.toHaveBeenCalled();
        activeDocument.body.removeChild(container);
        done();
      }, 350);
    });
  });

  describe('replaceKeywordInTextNodesAndBuildTask', () => {
    test('should replace keyword in single text node', () => {
      const paragraph = el('p', 'TODO task text');
      activeDocument.body.appendChild(paragraph);
      const keywordSpan = makeKeywordSpan('TODO');
      const taskContainer = el('span', undefined, 'todoseq-task');
      call<void>(
        'replaceKeywordInTextNodesAndBuildTask',
        Array.from(paragraph.childNodes),
        'TODO',
        keywordSpan,
        taskContainer,
      );
      expect(
        taskContainer.querySelector('.todoseq-keyword-formatted'),
      ).not.toBeNull();
      expect(taskContainer.textContent).toContain('task text');
    });
    test('should clone non-text nodes', () => {
      const paragraph = activeDocument.createElement('p');
      paragraph.appendChild(activeDocument.createTextNode('TODO '));
      paragraph.appendChild(activeDocument.createElement('b')).textContent =
        'important';
      paragraph.appendChild(activeDocument.createTextNode(' task'));
      activeDocument.body.appendChild(paragraph);
      const keywordSpan = makeKeywordSpan('TODO');
      const taskContainer = el('span', undefined, 'todoseq-task');
      call<void>(
        'replaceKeywordInTextNodesAndBuildTask',
        Array.from(paragraph.childNodes),
        'TODO',
        keywordSpan,
        taskContainer,
      );
      expect(
        taskContainer.querySelector('.todoseq-keyword-formatted'),
      ).not.toBeNull();
      expect(taskContainer.querySelector('b')).not.toBeNull();
      expect(taskContainer.textContent).toContain('important');
    });
    test('should clone all nodes if keyword not found', () => {
      const paragraph = el('p', 'Regular text without keyword');
      activeDocument.body.appendChild(paragraph);
      const keywordSpan = makeKeywordSpan('TODO');
      const taskContainer = el('span', undefined, 'todoseq-task');
      call<void>(
        'replaceKeywordInTextNodesAndBuildTask',
        Array.from(paragraph.childNodes),
        'TODO',
        keywordSpan,
        taskContainer,
      );
      expect(
        taskContainer.querySelector('.todoseq-keyword-formatted'),
      ).toBeNull();
      expect(taskContainer.textContent).toContain(
        'Regular text without keyword',
      );
    });
  });

  describe('applyCompletedTaskStylingToTaskContainer', () => {
    test('should wrap completed task content in container', () => {
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keywordSpan = makeKeywordSpan('DONE');
      const taskText = activeDocument.createTextNode(' task text');
      taskContainer.appendChild(keywordSpan);
      taskContainer.appendChild(taskText);
      activeDocument.body.appendChild(taskContainer);
      call<void>(
        'applyCompletedTaskStylingToTaskContainer',
        taskContainer,
        'DONE',
      );
      const completedContainer = taskContainer.querySelector(
        '.todoseq-completed-task-text',
      );
      expect(completedContainer).not.toBeNull();
      expect(completedContainer?.getAttribute('data-completed-task')).toBe(
        'true',
      );
      const wrappedKeyword = completedContainer?.querySelector(
        '.todoseq-keyword-formatted',
      );
      expect(wrappedKeyword).not.toBeNull();
      expect(wrappedKeyword?.textContent).toBe('DONE');
    });
    test('should not modify container without keyword span', () => {
      const taskContainer = el('span', undefined, 'todoseq-task');
      const taskText = activeDocument.createTextNode(
        'Task without keyword span',
      );
      taskContainer.appendChild(taskText);
      activeDocument.body.appendChild(taskContainer);
      const originalContent = taskContainer.innerHTML;
      call<void>(
        'applyCompletedTaskStylingToTaskContainer',
        taskContainer,
        'DONE',
      );
      expect(taskContainer.innerHTML).toEqual(originalContent);
    });
    test('should wrap any task container with keyword span', () => {
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keywordSpan = makeKeywordSpan('TODO');
      const taskText = activeDocument.createTextNode(' task text');
      taskContainer.appendChild(keywordSpan);
      taskContainer.appendChild(taskText);
      activeDocument.body.appendChild(taskContainer);
      call<void>(
        'applyCompletedTaskStylingToTaskContainer',
        taskContainer,
        'TODO',
      );
      const completedContainer = taskContainer.querySelector(
        '.todoseq-completed-task-text',
      );
      expect(completedContainer).not.toBeNull();
      expect(completedContainer?.getAttribute('data-completed-task')).toBe(
        'true',
      );
      const wrappedKeyword = completedContainer?.querySelector(
        '.todoseq-keyword-formatted',
      );
      expect(wrappedKeyword).not.toBeNull();
      expect(wrappedKeyword?.textContent).toBe('TODO');
    });
  });

  describe('processPriorityTagLinks', () => {
    test('should replace priority tag links with pills', () => {
      const paragraph = activeDocument.createElement('p');
      paragraph.appendChild(
        activeDocument.createTextNode('Task with priority ['),
      );
      const tagLinkA = activeDocument.createElement('a');
      tagLinkA.href = '#A';
      tagLinkA.className = 'tag';
      tagLinkA.textContent = '#A';
      paragraph.appendChild(tagLinkA);
      paragraph.appendChild(activeDocument.createTextNode(']'));
      activeDocument.body.appendChild(paragraph);
      call<void>('processPriorityTagLinks', paragraph);
      const pill = paragraph.querySelector('.todoseq-priority-badge');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toBe('A');
      expect(pill?.classList.contains('priority-high')).toBe(true);
      const tagLink = paragraph.querySelector('a.tag');
      expect(tagLink).toBeNull();
    });
    test('should skip non-priority tag links', () => {
      const paragraph = activeDocument.createElement('p');
      paragraph.appendChild(activeDocument.createTextNode('Task with tag ['));
      const tagLinkImportant = activeDocument.createElement('a');
      tagLinkImportant.href = '#important';
      tagLinkImportant.className = 'tag';
      tagLinkImportant.textContent = '#important';
      paragraph.appendChild(tagLinkImportant);
      paragraph.appendChild(activeDocument.createTextNode(']'));
      activeDocument.body.appendChild(paragraph);
      const originalContent = paragraph.innerHTML;
      call<void>('processPriorityTagLinks', paragraph);
      expect(paragraph.innerHTML).toEqual(originalContent);
    });
  });

  describe('processTaskKeywords', () => {
    test('should call processTaskListItems, processRegularParagraphs, and processBulletListItems', () => {
      const container = appendTo(activeDocument.body, el('div'));
      const processTaskListItems = jest.spyOn(
        formatter as any,
        'processTaskListItems',
      );
      const processRegularParagraphs = jest.spyOn(
        formatter as any,
        'processRegularParagraphs',
      );
      const processBulletListItems = jest.spyOn(
        formatter as any,
        'processBulletListItems',
      );
      call<void>('processTaskKeywords', container);
      expect(processTaskListItems).toHaveBeenCalled();
      expect(processRegularParagraphs).toHaveBeenCalled();
      expect(processBulletListItems).toHaveBeenCalled();
    });
    test('should warn and return early if task parser is not initialized', () => {
      const container = appendTo(activeDocument.body, el('div'));
      const getTaskParser = jest
        .spyOn(formatter as any, 'getTaskParser')
        .mockReturnValue(null);
      const consoleWarn = jest.spyOn(console, 'warn').mockImplementation();
      call<void>('processTaskKeywords', container);
      expect(consoleWarn).toHaveBeenCalledWith(
        'Task parser not initialized, skipping task keyword processing',
      );
      getTaskParser.mockRestore();
      consoleWarn.mockRestore();
    });
  });

  describe('processPriorityPills', () => {
    test('should process priority pills in task list items', () => {
      const container = activeDocument.createElement('div');
      const taskItem = el('div', undefined, 'task-list-item');
      taskItem.textContent = 'TODO task with priority [#A]';
      container.appendChild(taskItem);
      activeDocument.body.appendChild(container);
      call<void>('processPriorityPills', container);
      const pill = taskItem.querySelector('.todoseq-priority-badge');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toBe('A');
      expect(pill?.classList.contains('priority-high')).toBe(true);
    });
    test('should process priority pills in regular list items', () => {
      const container = activeDocument.createElement('div');
      const listItem = el('li', 'TODO task with priority [#B]');
      container.appendChild(listItem);
      activeDocument.body.appendChild(container);
      call<void>('processPriorityPills', container);
      const pill = listItem.querySelector('.todoseq-priority-badge');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toBe('B');
      expect(pill?.classList.contains('priority-med')).toBe(true);
    });
    test('should skip processing when formatTaskKeywords is false', () => {
      mockPlugin.settings.formatTaskKeywords = false;
      const container = activeDocument.createElement('div');
      const taskItem = el('div', undefined, 'task-list-item');
      taskItem.textContent = 'TODO task with priority [#A]';
      container.appendChild(taskItem);
      activeDocument.body.appendChild(container);
      call<void>('processPriorityPills', container);
      const pill = taskItem.querySelector('.todoseq-priority-badge');
      expect(pill).toBeNull();
      activeDocument.body.removeChild(container);
      mockPlugin.settings.formatTaskKeywords = true; // Reset to default
    });
  });

  describe('createPriorityPill', () => {
    test('should create priority A pill with correct classes', () => {
      const pill = call<HTMLSpanElement>('createPriorityPill', 'A');
      expect(pill.classList.contains('todoseq-priority-badge')).toBe(true);
      expect(pill.classList.contains('priority-high')).toBe(true);
      expect(pill.getAttribute('data-priority')).toBe('A');
      expect(pill.getAttribute('aria-label')).toBe('Priority A');
      expect(pill.getAttribute('role')).toBe('badge');
      expect(pill.textContent).toBe('A');
    });
    test('should create priority B pill with correct classes', () => {
      const pill = call<HTMLSpanElement>('createPriorityPill', 'B');
      expect(pill.classList.contains('todoseq-priority-badge')).toBe(true);
      expect(pill.classList.contains('priority-med')).toBe(true);
      expect(pill.getAttribute('data-priority')).toBe('B');
      expect(pill.getAttribute('aria-label')).toBe('Priority B');
      expect(pill.getAttribute('role')).toBe('badge');
      expect(pill.textContent).toBe('B');
    });
    test('should create priority C pill with correct classes', () => {
      const pill = call<HTMLSpanElement>('createPriorityPill', 'C');
      expect(pill.classList.contains('todoseq-priority-badge')).toBe(true);
      expect(pill.classList.contains('priority-low')).toBe(true);
      expect(pill.getAttribute('data-priority')).toBe('C');
      expect(pill.getAttribute('aria-label')).toBe('Priority C');
      expect(pill.getAttribute('role')).toBe('badge');
      expect(pill.textContent).toBe('C');
    });
  });

  describe('wrapDateKeyword', () => {
    test('should wrap SCHEDULED: keyword in styled spans', () => {
      const paragraph = activeDocument.createElement('p');
      const textNode = activeDocument.createTextNode('SCHEDULED: 2024-01-01');
      paragraph.appendChild(textNode);
      activeDocument.body.appendChild(paragraph);
      call<void>('wrapDateKeyword', textNode, 0, 'SCHEDULED:', 'scheduled');
      const dateContainer = paragraph.querySelector('.todoseq-scheduled-line');
      expect(dateContainer).not.toBeNull();
      const keywordSpan = paragraph.querySelector('.todoseq-scheduled-keyword');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.textContent).toBe('SCHEDULED:');
    });
    test('should wrap DEADLINE: keyword in styled spans', () => {
      const paragraph = activeDocument.createElement('p');
      const textNode = activeDocument.createTextNode('DEADLINE: 2024-01-01');
      paragraph.appendChild(textNode);
      activeDocument.body.appendChild(paragraph);
      call<void>('wrapDateKeyword', textNode, 0, 'DEADLINE:', 'deadline');
      const dateContainer = paragraph.querySelector('.todoseq-deadline-line');
      expect(dateContainer).not.toBeNull();
      const keywordSpan = paragraph.querySelector('.todoseq-deadline-keyword');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.textContent).toBe('DEADLINE:');
    });
    test('should set correct aria-label on date container', () => {
      const paragraph = activeDocument.createElement('p');
      const textNode = activeDocument.createTextNode('SCHEDULED: 2024-01-01');
      paragraph.appendChild(textNode);
      activeDocument.body.appendChild(paragraph);
      call<void>('wrapDateKeyword', textNode, 0, 'SCHEDULED:', 'scheduled');
      const dateContainer = paragraph.querySelector('.todoseq-scheduled-line');
      expect(dateContainer?.getAttribute('aria-label')).toBe(
        'scheduled date line',
      );
    });
    test('should set correct role attributes', () => {
      const paragraph = activeDocument.createElement('p');
      const textNode = activeDocument.createTextNode('SCHEDULED: 2024-01-01');
      paragraph.appendChild(textNode);
      activeDocument.body.appendChild(paragraph);
      call<void>('wrapDateKeyword', textNode, 0, 'SCHEDULED:', 'scheduled');
      const dateContainer = paragraph.querySelector('.todoseq-scheduled-line');
      expect(dateContainer?.getAttribute('role')).toBe('note');
      const keywordSpan = paragraph.querySelector('.todoseq-scheduled-keyword');
      expect(keywordSpan?.getAttribute('role')).toBe('mark');
    });
  });

  describe('processDateLines', () => {
    test('should process paragraphs with SCHEDULED:', async () => {
      const container = activeDocument.createElement('div');
      const taskParagraph = el('p', 'TODO something');
      const dateParagraph = el('p', 'SCHEDULED: today');
      container.appendChild(taskParagraph);
      container.appendChild(dateParagraph);
      activeDocument.body.appendChild(container);
      await call<Promise<void>>('processDateLines', container);
      const dateContainer = dateParagraph.querySelector(
        '.todoseq-scheduled-line',
      );
      expect(dateContainer).not.toBeNull();
    });
    test('should process paragraphs with DEADLINE:', async () => {
      const container = activeDocument.createElement('div');
      const taskParagraph = el('p', 'TODO something');
      const dateParagraph = el('p', 'DEADLINE: today');
      container.appendChild(taskParagraph);
      container.appendChild(dateParagraph);
      activeDocument.body.appendChild(container);
      await call<Promise<void>>('processDateLines', container);
      const dateContainer = dateParagraph.querySelector(
        '.todoseq-deadline-line',
      );
      expect(dateContainer).not.toBeNull();
    });
    test('should skip paragraphs without date keywords', async () => {
      const container = activeDocument.createElement('div');
      const paragraph = el('p', 'Just regular text');
      container.appendChild(paragraph);
      activeDocument.body.appendChild(container);
      await call<Promise<void>>('processDateLines', container);
      // Paragraph should remain unchanged
      expect(paragraph.textContent).toBe('Just regular text');
    });
    test('should skip date lines without preceding task', async () => {
      const container = activeDocument.createElement('div');
      const dateParagraph = el('p', 'SCHEDULED: today');
      container.appendChild(dateParagraph);
      activeDocument.body.appendChild(container);
      await call<Promise<void>>('processDateLines', container);
      // Paragraph should remain unchanged (no preceding task)
      expect(dateParagraph.querySelector('.todoseq-scheduled-line')).toBeNull();
    });
  });

  describe('processPropertiesLines', () => {
    const run = async (container: HTMLElement): Promise<void> => {
      await call<Promise<void>>('processPropertiesLines', container);
    };
    /** Build a paragraph whose source lines are separated by <br>. */
    const buildBlock = (
      parent: HTMLElement,
      lines: string[],
      tag = 'p',
    ): HTMLElement => {
      const block = activeDocument.createElement(tag);
      lines.forEach((line, index) => {
        if (index > 0) block.append(activeDocument.createElement('br'));
        block.append(line);
      });
      parent.append(block);
      return block;
    };
    const getToggle = (root: ParentNode): HTMLButtonElement => {
      const toggle = root.querySelector<HTMLButtonElement>(
        'button.todoseq-properties-toggle',
      );
      if (!toggle) throw new Error('Expected a task properties toggle');
      return toggle;
    };
    const getBodies = (root: ParentNode): HTMLElement[] =>
      Array.from(root.querySelectorAll<HTMLElement>('[data-properties-body]'));
    const getHidden = (root: ParentNode): HTMLElement[] =>
      Array.from(
        root.querySelectorAll<HTMLElement>('[data-properties-hidden]'),
      );

    const DEFAULT_DRAWER = [':PROPERTIES:', ':ID: paper-01', ':END:'];

    /** Mount a task-owned drawer container in the document body. */
    const mount = (
      lines: string[] = DEFAULT_DRAWER,
      taskText: string | null = 'TODO something',
    ): {
      container: HTMLElement;
      drawer: HTMLElement;
      task: HTMLElement | null;
    } => {
      const container = el('div');
      const task = taskText === null ? null : el('p', taskText);
      if (task) container.append(task);
      const drawer = buildBlock(container, lines);
      activeDocument.body.append(container);
      return { container, drawer, task };
    };
    test('styles a drawer rendered with <br> line breaks', async () => {
      const { container, drawer } = mount([
        ':PROPERTIES:',
        ':ID: paper-01',
        ':BLOCKER: data-02',
        ':END:',
      ]);
      await run(container);
      // Start/end boundaries, plus a key and value span for each entry.
      expect(drawer.querySelectorAll('.todoseq-properties-line')).toHaveLength(
        6,
      );
      expect(drawer.querySelector('.todoseq-properties-key')?.textContent).toBe(
        ':ID:',
      );
      expect(drawer.textContent).toBe(
        ':PROPERTIES::ID: paper-01:BLOCKER: data-02:END:',
      );
    });
    test('leaves the task line unstyled when it shares a paragraph', async () => {
      const container = activeDocument.createElement('div');
      const paragraph = buildBlock(container, [
        'TODO something',
        ':PROPERTIES:',
        ':ID: paper-01',
        ':END:',
      ]);
      activeDocument.body.append(container);
      await run(container);
      expect(
        paragraph.querySelector('.todoseq-properties-line'),
      ).not.toBeNull();
      const taskText = paragraph.firstChild as Text;
      expect(taskText.textContent).toBe('TODO something');
      expect(
        taskText.parentElement?.closest('.todoseq-properties-line'),
      ).toBeNull();
    });
    test('does not style a naked key line', async () => {
      const container = activeDocument.createElement('div');
      const task = el('p', 'TODO something');
      const keyLine = el('p', ':ID: paper-01');
      container.append(task, keyLine);
      activeDocument.body.append(container);
      await run(container);
      expect(keyLine.querySelector('.todoseq-properties-line')).toBeNull();
    });
    test('does not style a drawer without a task owner', async () => {
      const { container, drawer } = mount(undefined, null);
      await run(container);
      expect(drawer.querySelector('.todoseq-properties-line')).toBeNull();
    });
    test('adds an expanded disclosure to a closed task-owned drawer', async () => {
      const { container, drawer, task } = mount();
      await run(container);
      const toggle = getToggle(drawer);
      expect(toggle.textContent).toBe('');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(toggle.getAttribute('aria-label')).toBe(
        'Collapse task properties',
      );
      expect(toggle.classList.contains('collapse-icon')).toBe(true);
      expect(toggle.classList.contains('is-collapsed')).toBe(false);
      expect(setIcon).toHaveBeenCalledWith(toggle, 'right-triangle');
      const header = drawer.querySelector('.todoseq-properties-line');
      expect(header?.textContent).toBe(':PROPERTIES:');
      expect(header?.parentElement?.tagName).toBe('P');
      expect(
        header?.parentElement?.classList.contains('todoseq-properties-host'),
      ).toBe(true);
      expect(header?.previousElementSibling).toBe(toggle);
      const bodies = getBodies(drawer);
      expect(bodies.length).toBeGreaterThan(0);
      bodies.forEach((element) => expect(element.hidden).toBe(false));
    });
    test('collapses the drawer body and leaves the header visible', async () => {
      const { container, drawer, task } = mount();
      await run(container);
      const taskText = task.textContent;
      const toggle = getToggle(drawer);
      toggle.click();
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.getAttribute('aria-label')).toBe('Expand task properties');
      expect(toggle.classList.contains('is-collapsed')).toBe(true);
      expect(toggle.isConnected).toBe(true);
      expect(
        drawer.querySelector('.todoseq-properties-line')?.textContent,
      ).toBe(':PROPERTIES:');
      getBodies(drawer).forEach((element) => expect(element.hidden).toBe(true));
      expect(task.textContent).toBe(taskText);
    });
    test('expands the drawer body again from the same toggle', async () => {
      const { container, drawer } = mount();
      await run(container);
      const toggle = getToggle(drawer);
      toggle.click();
      toggle.click();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      getBodies(drawer).forEach((element) =>
        expect(element.hidden).toBe(false),
      );
      expect(toggle.classList.contains('is-collapsed')).toBe(false);
    });
    test('does not add a toggle to an empty drawer', async () => {
      const { container, drawer } = mount([':PROPERTIES:', ':END:']);
      await run(container);
      expect(drawer.querySelector('.todoseq-properties-toggle')).toBeNull();
    });
    test('does not add a toggle to an unclosed drawer', async () => {
      const { container, drawer } = mount([':PROPERTIES:', ':ID: paper-01']);
      await run(container);
      expect(drawer.querySelector('.todoseq-properties-toggle')).toBeNull();
    });
    test('does not add a toggle to a standalone drawer', async () => {
      const { container, drawer } = mount(undefined, null);
      await run(container);
      expect(drawer.querySelector('.todoseq-properties-toggle')).toBeNull();
    });
    test('toggles two task drawers independently', async () => {
      const container = activeDocument.createElement('div');
      const task1 = el('p', 'TODO first');
      const drawer1 = buildBlock(container, [
        ':PROPERTIES:',
        ':ID: first-01',
        ':END:',
      ]);
      const task2 = el('p', 'TODO second');
      const drawer2 = buildBlock(container, [
        ':PROPERTIES:',
        ':ID: second-01',
        ':END:',
      ]);
      container.prepend(task1);
      container.insertBefore(task2, drawer2);
      activeDocument.body.append(container);
      await run(container);
      const toggle1 = getToggle(drawer1);
      const toggle2 = getToggle(drawer2);
      toggle1.click();
      expect(toggle1.getAttribute('aria-expanded')).toBe('false');
      expect(toggle2.getAttribute('aria-expanded')).toBe('true');
      getBodies(drawer2).forEach((element) =>
        expect(element.hidden).toBe(false),
      );
    });
    test('hides the closing line when collapsed', async () => {
      const { container, drawer } = mount();
      await run(container);
      getToggle(drawer).click();
      const end = getBodies(drawer).find(
        (element) => element.textContent === ':END:',
      );
      expect(end).toBeDefined();
      expect(end?.hidden).toBe(true);
    });
    test('hides the line breaks around blank drawer lines when collapsed', async () => {
      const { container, drawer } = mount([
        ':PROPERTIES:',
        ':ID: paper-01',
        '',
        ':END:',
      ]);
      await run(container);
      getToggle(drawer).click();
      const breaks = Array.from(
        drawer.querySelectorAll<HTMLBRElement>('br[data-properties-body]'),
      );
      expect(breaks).toHaveLength(3);
      breaks.forEach((element) => expect(element.hidden).toBe(true));
    });
    test('hide setting removes a populated drawer without a toggle', async () => {
      mockPlugin.settings.hideTaskPropertiesInReadingView = true;
      const { container, drawer } = mount();
      await run(container);
      expect(drawer.querySelector('.todoseq-properties-toggle')).toBeNull();
      const hidden = getHidden(drawer);
      expect(hidden.length).toBeGreaterThanOrEqual(6);
      expect(
        hidden.some((element) => element.textContent === ':PROPERTIES:'),
      ).toBe(true);
      expect(
        hidden.some((element) => element.textContent?.includes('paper-01')),
      ).toBe(true);
      expect(hidden.some((element) => element.textContent === ':END:')).toBe(
        true,
      );
      expect(drawer.querySelectorAll('[data-properties-body]').length).toBe(0);
    });
    test('hide setting removes an empty drawer', async () => {
      mockPlugin.settings.hideTaskPropertiesInReadingView = true;
      const { container, drawer } = mount([':PROPERTIES:', ':END:']);
      await run(container);
      expect(drawer.querySelector('.todoseq-properties-toggle')).toBeNull();
      const hidden = getHidden(drawer);
      expect(hidden).toHaveLength(3);
      expect(
        hidden.some((element) => element.textContent === ':PROPERTIES:'),
      ).toBe(true);
      expect(hidden.some((element) => element.textContent === ':END:')).toBe(
        true,
      );
    });
    test('hide setting leaves following prose visible after an unclosed drawer', async () => {
      mockPlugin.settings.hideTaskPropertiesInReadingView = true;
      const { container, drawer } = mount([
        ':PROPERTIES:',
        ':ID: paper-01',
        'Following prose',
      ]);
      await run(container);
      expect(drawer.querySelector('.todoseq-properties-toggle')).toBeNull();
      const hidden = getHidden(drawer);
      expect(
        hidden.some((element) => element.textContent === ':PROPERTIES:'),
      ).toBe(true);
      expect(
        hidden.some((element) => element.textContent?.includes('paper-01')),
      ).toBe(true);
      expect(
        hidden.some((element) => element.textContent === 'Following prose'),
      ).toBe(false);
      expect(drawer.textContent).toContain('Following prose');
    });
    test('hide setting leaves a standalone drawer visible', async () => {
      mockPlugin.settings.hideTaskPropertiesInReadingView = true;
      const { container, drawer } = mount(undefined, null);
      await run(container);
      expect(drawer.querySelector('.todoseq-properties-toggle')).toBeNull();
      expect(getHidden(drawer)).toHaveLength(0);
    });
    test('hide setting runs with keyword formatting off without formatting tasks', async () => {
      mockPlugin.settings.formatTaskKeywords = false;
      mockPlugin.settings.hideTaskPropertiesInReadingView = true;
      formatter.registerPostProcessor();
      const callback =
        mockPlugin.registerMarkdownPostProcessor.mock.calls[0][0];
      const element = activeDocument.createElement('div');
      const task = el('p', 'TODO hidden task');
      element.append(task);
      const drawer = buildBlock(element, [
        ':PROPERTIES:',
        ':ID: paper-01',
        ':END:',
      ]);
      const date = el('p', 'SCHEDULED: <2026-11-23 Mon>');
      element.append(date);
      activeDocument.body.append(element);
      await callback(element, { sourcePath: 'test.md' });
      expect(getHidden(drawer).length).toBeGreaterThan(0);
      expect(element.querySelector('.todoseq-keyword-formatted')).toBeNull();
      expect(element.querySelector('.todoseq-scheduled-line')).toBeNull();
    });
  });

  // ---------------------------------------------------------------------
  // Source-file fallback for preceding-task detection
  //
  // On close+reopen, Obsidian's reader view invokes our markdown
  // post-processor per section, so the heading-based task and its
  // metadata paragraph can end up in different invocations with no
  // reachable DOM relationship. `hasPrecedingTask` (sync) therefore
  // misses the task and the metadata loses its CSS wrapping.
  //
  // `hasPrecedingTaskAsync` falls back to reading the source file via
  // `context.getSectionInfo` + `vault.cachedRead` so metadata lines
  // whose text appears in the source on a line *after* a task line
  // (regular `- [ ]` task or heading task) still get styled.
  // ---------------------------------------------------------------------
  describe('hasPrecedingTaskAsync source-file fallback', () => {
    // Reset the per-instance cache between tests so a cached entry from
    // a prior test doesn't leak into the next one's read count.
    function clearCache(): void {
      privateCall<Map<string, string[]>>(formatter, 'sourceLinesCache').clear();
    }

    // Replace the plugin's vault methods so the fallback can read a
    // fake file keyed by `sourcePath`.
    function mockVault(
      contents: Record<string, string>,
      options: { rejectGet?: boolean } = {},
    ): { cachedRead: jest.Mock } {
      const cachedRead = jest.fn(
        async (file: { path: string }) => contents[file.path] ?? '',
      );
      formatter.plugin.app.vault.getAbstractFileByPath = ((p: string) => {
        if (options.rejectGet) return null;
        if (p in contents) return new TFile(p);
        return null;
      }) as unknown as typeof App.prototype.vault.getAbstractFileByPath;
      formatter.plugin.app.vault.cachedRead =
        cachedRead as unknown as typeof App.prototype.vault.cachedRead;
      return { cachedRead };
    }

    function makeBareMetadataParagraph(text: string): HTMLParagraphElement {
      // No preceding siblings — fast DOM walk must return false.
      const paragraph = activeDocument.createElement('p');
      paragraph.textContent = text;
      activeDocument.body.appendChild(paragraph);
      return paragraph;
    }

    function hasPrecedingTaskAsync(
      paragraph: HTMLParagraphElement,
      context: MarkdownPostProcessorContextLike,
    ): Promise<boolean> {
      return call<Promise<boolean>>(
        'hasPrecedingTaskAsync',
        paragraph,
        context,
      );
    }
    test('returns true via section-bounded substring search when heading task sits two lines up', async () => {
      clearCache();
      const sourcePath = 'fallback-section.md';
      const source = [
        'Preamble paragraph that is just filler.', // line 0
        '', // line 1
        'Another line of filler.', // line 2
        '', // line 3
        '### TODO task in heading 3', // line 4 (task)
        'SCHEDULED: <2026-07-18 Sat>', // line 5 (metadata)
        '', // line 6
      ].join('\n');
      const { cachedRead } = mockVault({ [sourcePath]: source });
      const paragraph = makeBareMetadataParagraph(
        'SCHEDULED: <2026-07-18 Sat>',
      );
      const result = await hasPrecedingTaskAsync(paragraph, {
        sourcePath,
        // Section empirically marks lines 4–5 as the rendered chunk.
        getSectionInfo: () => ({ lineStart: 4, lineEnd: 5 }),
      });

      expect(result).toBe(true);
      expect(cachedRead).toHaveBeenCalledTimes(1);
    });
    test('returns false via section-bounded scan when no task sits above the metadata', async () => {
      clearCache();
      const sourcePath = 'fallback-section-no-task.md';
      const source = [
        'Preamble paragraph.', // 0
        '', // 1
        'Random prose line, definitely not a task.', // 2
        'SCHEDULED: <2026-07-18 Sat>', // 3 (metadata)
        '', // 4
      ].join('\n');
      const { cachedRead } = mockVault({ [sourcePath]: source });
      const paragraph = makeBareMetadataParagraph(
        'SCHEDULED: <2026-07-18 Sat>',
      );
      const result = await hasPrecedingTaskAsync(paragraph, {
        sourcePath,
        getSectionInfo: () => ({ lineStart: 2, lineEnd: 3 }),
      });

      expect(result).toBe(false);
      expect(cachedRead).toHaveBeenCalledTimes(1);
    });
    test('falls back to full-file scan when getSectionInfo is unavailable', async () => {
      clearCache();
      const sourcePath = 'fallback-full-file.md';
      // Heading task sits far above the metadata so a section-only search
      // would miss it. Full-file scan must still find it.
      const source = [
        'Long preamble that pushes the task down the file.', // 0
        'More filler.', // 1
        '', // 2
        '### TODO inline heading task at line 3', // 3
        'Regular prose line.', // 4
        'More prose.', // 5
        '', // 6
        'Yet another filler line.', // 7
        'SCHEDULED: <2026-07-18 Sat>', // 8 (metadata)
        '', // 9
      ].join('\n');
      const { cachedRead } = mockVault({ [sourcePath]: source });
      const paragraph = makeBareMetadataParagraph(
        'SCHEDULED: <2026-07-18 Sat>',
      );
      const result = await hasPrecedingTaskAsync(paragraph, {
        sourcePath,
        getSectionInfo: () => null,
      });

      expect(result).toBe(true);
      expect(cachedRead).toHaveBeenCalledTimes(1);
    });
    test('caches cachedRead per sourcePath within a single callback pass', async () => {
      clearCache();
      const sourcePath = 'fallback-cache.md';
      const source = [
        '### TODO heading task', // 0
        'SCHEDULED: <2026-07-15 Wed>', // 1
        '', // 2
        'Another task line.', // 3
        '### TODO second heading task', // 4
        'DEADLINE: <2026-07-20 Mon>', // 5
        '', // 6
      ].join('\n');
      const { cachedRead } = mockVault({ [sourcePath]: source });
      const p1 = makeBareMetadataParagraph('SCHEDULED: <2026-07-15 Wed>');
      const p2 = makeBareMetadataParagraph('DEADLINE: <2026-07-20 Mon>');
      const r1 = await hasPrecedingTaskAsync(p1, {
        sourcePath,
        getSectionInfo: () => ({ lineStart: 0, lineEnd: 1 }),
      });
      const r2 = await hasPrecedingTaskAsync(p2, {
        sourcePath,
        getSectionInfo: () => ({ lineStart: 4, lineEnd: 5 }),
      });

      expect(r1).toBe(true);
      expect(r2).toBe(true);
      // Critical: same sourcePath means a single cachedRead call even
      // though we made two independent invocations.
      expect(cachedRead).toHaveBeenCalledTimes(1);
    });
    test('returns false (and skips cachedRead) when the file cannot be resolved', async () => {
      clearCache();
      const sourcePath = 'fallback-missing.md';
      // rejectGet=true forces getAbstractFileByPath to return null for
      // every path, so getSourceLinesCached must short-circuit.
      const { cachedRead } = mockVault({}, { rejectGet: true });
      const paragraph = makeBareMetadataParagraph(
        'SCHEDULED: <2026-07-15 Wed>',
      );
      const result = await hasPrecedingTaskAsync(paragraph, { sourcePath });
      expect(result).toBe(false);
      expect(cachedRead).not.toHaveBeenCalled();
    });

    // Regression: on close+reopen Obsidian can hand us a section that
    // does NOT contain the metadata paragraph (heading task and metadata
    // are in separate post-processor invocations). `computeMetadataLineScope`
    // must fall back to a full-file scan in that case so the task above
    // is still detected. Without the secondary fallback,
    // `hasPrecedingTaskAsync` would short-circuit to false.
    test('falls back to full-file scan when the section-bounded search misses the metadata (close+reopen chunk split)', async () => {
      clearCache();
      const sourcePath = 'chunked-render.md';
      const source = [
        '### TODO task heading on line 0', // line 0 (task, but NOT in section below)
        '', // line 1
        '## regular prose line', // line 2
        '', // line 3
        'random filler', // line 4
        'SCHEDULED: <2026-07-18 Sat>', // line 5 (metadata, NOT in section below)
      ].join('\n');
      const { cachedRead } = mockVault({ [sourcePath]: source });
      const paragraph = makeBareMetadataParagraph(
        'SCHEDULED: <2026-07-18 Sat>',
      );
      // Intentionally returns a section whose bounds contain ONLY the
      // heading line — mirrors the close+reopen chunk split where the
      // metadata paragraph gets its own invocation with a section that
      // excludes the preceding heading.
      const result = await hasPrecedingTaskAsync(paragraph, {
        sourcePath,
        getSectionInfo: () => ({ lineStart: 0, lineEnd: 0 }),
      });

      expect(result).toBe(true);
      expect(cachedRead).toHaveBeenCalledTimes(1);
    });
  });

  describe('findTaskForKeyword', () => {
    const lookup = (keywordSpan: HTMLElement, path = 'test.md') =>
      call<Promise<any>>('findTaskForKeyword', keywordSpan, path);

    const taskParagraph = (
      taskText: string,
      appendKeyword = false,
    ): HTMLSpanElement => {
      const container = el('div');
      const paragraph = el('p', taskText);
      container.appendChild(paragraph);
      activeDocument.body.appendChild(container);
      const keyword = makeKeywordSpan('TODO');
      if (appendKeyword) paragraph.appendChild(keyword);
      else paragraph.prepend(keyword);
      return keyword;
    };
    test('should return null if file not found', async () => {
      const keywordSpan = taskParagraph('TODO Test task', false);
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(null);
      const task = await lookup(keywordSpan);
      expect(task).toBeNull();
    });
    test('should return null if task parser not available', async () => {
      const keywordSpan = taskParagraph('TODO Test task', false);
      const mockFile = new TFile('test.md');
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('TODO Test task');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue(null);
      const task = await lookup(keywordSpan);
      expect(task).toBeNull();
    });
    test('should return null if task container not found', async () => {
      // Create a keyword span not contained in any valid task container
      const keywordSpan = makeKeywordSpan('TODO');
      activeDocument.body.appendChild(keywordSpan);
      const mockFile = new TFile('test.md');
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('TODO Test task');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^TODO (.*)$/,
        parseFile: jest
          .fn()
          .mockReturnValue([{ id: '1', text: 'TODO Test task', line: 0 }]),
      });

      const task = await lookup(keywordSpan);
      expect(task).toBeNull();
    });
    test('should return null if no task found', async () => {
      const keywordSpan = taskParagraph('NOT A TASK', true);
      const mockFile = new TFile('test.md');
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('This is not a task line');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^- \[[ x]\] (.*)$/,
        parseFile: jest.fn().mockReturnValue([]),
      });

      const task = await lookup(keywordSpan);
      expect(task).toBeNull();
    });
    test('should match task by priority badge for paragraphs without data-line', async () => {
      // This tests the bug fix: clicking keyword on TODO [#B] test 2 should NOT match TODO [#A] test 1
      const container = activeDocument.createElement('div');
      // First task: TODO [#A] test 1
      const p1 = activeDocument.createElement('p');
      const taskContainer1 = el('span', undefined, 'todoseq-task');
      const keyword1 = makeKeywordSpan('TODO');
      const priorityBadge1 = el(
        'span',
        undefined,
        'todoseq-priority-badge priority-high',
      );
      priorityBadge1.setAttribute('data-priority', 'A');
      priorityBadge1.textContent = 'A';
      const text1 = activeDocument.createTextNode(' test 1');
      taskContainer1.appendChild(keyword1);
      taskContainer1.appendChild(priorityBadge1);
      taskContainer1.appendChild(text1);
      p1.appendChild(taskContainer1);
      container.appendChild(p1);
      // Second task: TODO [#B] test 2
      const p2 = activeDocument.createElement('p');
      const taskContainer2 = el('span', undefined, 'todoseq-task');
      const keyword2 = makeKeywordSpan('TODO');
      const priorityBadge2 = el(
        'span',
        undefined,
        'todoseq-priority-badge priority-med',
      );
      priorityBadge2.setAttribute('data-priority', 'B');
      priorityBadge2.textContent = 'B';
      const text2 = activeDocument.createTextNode(' test 2');
      taskContainer2.appendChild(keyword2);
      taskContainer2.appendChild(priorityBadge2);
      taskContainer2.appendChild(text2);
      p2.appendChild(taskContainer2);
      container.appendChild(p2);
      activeDocument.body.appendChild(container);
      const mockFile = new TFile('test.md');
      const tasksFromParser = [
        {
          id: '1',
          text: '[#A] test 1',
          line: 0,
          state: 'TODO',
          priority: 'A',
          rawText: 'TODO [#A] test 1',
        },
        {
          id: '2',
          text: '[#B] test 2',
          line: 1,
          state: 'TODO',
          priority: 'B',
          rawText: 'TODO [#B] test 2',
        },
      ];
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('TODO [#A] test 1\nTODO [#B] test 2');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^TODO (.*)$/,
        parseFile: jest.fn().mockReturnValue(tasksFromParser),
      });

      // Clicking on the SECOND task (TODO [#B] test 2) should return the task with priority B
      const task = await lookup(keyword2);
      expect(task).not.toBeNull();
      expect(task.line).toBe(1); // Should be line 1, not line 0
      expect(task.priority).toBe('B');
    });
    test('should use data-line attribute for list items', async () => {
      // Test that list items with data-line attribute work correctly
      const container = activeDocument.createElement('div');
      // Create list items with data-line attribute
      const li1 = activeDocument.createElement('li');
      li1.setAttribute('data-line', '0');
      const taskContainer1 = el('span', undefined, 'todoseq-task');
      const keyword1 = makeKeywordSpan('TODO');
      taskContainer1.appendChild(keyword1);
      taskContainer1.appendChild(activeDocument.createTextNode(' task 1'));
      li1.appendChild(taskContainer1);
      container.appendChild(li1);
      const li2 = activeDocument.createElement('li');
      li2.setAttribute('data-line', '1');
      const taskContainer2 = el('span', undefined, 'todoseq-task');
      const keyword2 = makeKeywordSpan('TODO');
      taskContainer2.appendChild(keyword2);
      taskContainer2.appendChild(activeDocument.createTextNode(' task 2'));
      li2.appendChild(taskContainer2);
      container.appendChild(li2);
      activeDocument.body.appendChild(container);
      const mockFile = new TFile('test.md');
      const tasksFromParser = [
        {
          id: '1',
          text: 'task 1',
          line: 0,
          state: 'TODO',
          rawText: '- TODO task 1',
        },
        {
          id: '2',
          text: 'task 2',
          line: 1,
          state: 'TODO',
          rawText: '- TODO task 2',
        },
      ];
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('- TODO task 1\n- TODO task 2');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^- TODO (.*)$/,
        parseFile: jest.fn().mockReturnValue(tasksFromParser),
      });

      // Clicking on second task should return task at line 1
      const task = await lookup(keyword2);
      expect(task).not.toBeNull();
      expect(task.line).toBe(1);
      expect(task.text).toBe('task 2');
    });
    test('should use substring fallback when exact text does not match', async () => {
      // Test the second-tier matching: substring match
      const container = activeDocument.createElement('div');
      const p = activeDocument.createElement('p');
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keyword = makeKeywordSpan('TODO');
      // Note: no priority badge in this test
      taskContainer.appendChild(keyword);
      taskContainer.appendChild(
        activeDocument.createTextNode(' some unique task text'),
      );
      p.appendChild(taskContainer);
      container.appendChild(p);
      activeDocument.body.appendChild(container);
      const mockFile = new TFile('test.md');
      // Parser returns slightly different text (e.g., with markdown)
      const tasksFromParser = [
        {
          id: '1',
          text: 'some **unique** task text',
          line: 0,
          state: 'TODO',
          rawText: 'TODO some **unique** task text',
        },
      ];
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('TODO some **unique** task text');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^TODO (.*)$/,
        parseFile: jest.fn().mockReturnValue(tasksFromParser),
      });

      const task = await lookup(keyword);
      // Should still match via substring matching (stripMarkdownForDisplay normalizes both)
      expect(task).not.toBeNull();
      expect(task.line).toBe(0);
    });
  });

  describe('createKeywordSpan - archived and completed classes', () => {
    it.each([
      [
        'archived',
        'CANCELED',
        false,
        true,
        'todoseq-archived-keyword',
        'todoseq-completed-keyword',
      ],
      [
        'completed',
        'DONE',
        true,
        false,
        'todoseq-completed-keyword',
        'todoseq-archived-keyword',
      ],
    ])(
      'should add %s class',
      (_name, keyword, completed, archived, active, inactive) => {
        const span = call<HTMLSpanElement>(
          'createKeywordSpan',
          keyword,
          completed,
          archived,
        );
        expect(span.classList.contains('todoseq-keyword-formatted')).toBe(true);
        expect(span.classList.contains(active)).toBe(true);
        expect(span.classList.contains(inactive)).toBe(false);
      },
    );
  });

  describe('createArchivedTaskContainer', () => {
    test('should create span with archived class', () => {
      const container = call<HTMLSpanElement>('createArchivedTaskContainer');
      expect(container.classList.contains('todoseq-archived-task-text')).toBe(
        true,
      );
      expect(container.getAttribute('data-archived-task')).toBe('true');
      expect(container.tagName).toBe('SPAN');
    });
  });

  describe('processTaskListItems', () => {
    test('should format task keyword in task list item with paragraph', () => {
      const container = activeDocument.createElement('div');
      const li = el('li', undefined, 'task-list-item');
      li.setAttribute('data-line', '0');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      li.appendChild(checkbox);
      const p = el('p', 'TODO task text');
      li.appendChild(p);
      container.appendChild(li);
      activeDocument.body.appendChild(container);
      call<void>('processTaskListItems', container, true);
      const keywordSpan = li.querySelector('.todoseq-keyword-formatted');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.getAttribute('data-task-keyword')).toBe('TODO');
      const taskContainer = li.querySelector('.todoseq-task');
      expect(taskContainer).not.toBeNull();
    });
    test('should skip elements inside embedded task list container', () => {
      const container = activeDocument.createElement('div');
      const embedded = el(
        'div',
        undefined,
        'todoseq-embedded-task-list-container',
      );
      const li = el('li', undefined, 'task-list-item');
      li.setAttribute('data-line', '0');
      const p = el('p', 'TODO embedded task');
      li.appendChild(p);
      embedded.appendChild(li);
      container.appendChild(embedded);
      activeDocument.body.appendChild(container);
      call<void>('processTaskListItems', container, true);
      expect(li.querySelector('.todoseq-keyword-formatted')).toBeNull();
    });
    test('should skip elements inside callout when includeCalloutBlocks is false', () => {
      const container = activeDocument.createElement('div');
      const callout = el('div', undefined, 'callout');
      const li = el('li', undefined, 'task-list-item');
      li.setAttribute('data-line', '0');
      const p = el('p', 'TODO callout task');
      li.appendChild(p);
      callout.appendChild(li);
      container.appendChild(callout);
      activeDocument.body.appendChild(container);
      call<void>('processTaskListItems', container, false);
      expect(li.querySelector('.todoseq-keyword-formatted')).toBeNull();
    });
    test('should apply checkbox styling when keyword span already exists', () => {
      const container = activeDocument.createElement('div');
      const li = el('li', undefined, 'task-list-item');
      li.setAttribute('data-line', '0');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      li.appendChild(checkbox);
      const keywordSpan = makeKeywordSpan('TODO');
      const p = activeDocument.createElement('p');
      p.appendChild(keywordSpan);
      p.appendChild(activeDocument.createTextNode(' task text'));
      li.appendChild(p);
      container.appendChild(li);
      activeDocument.body.appendChild(container);
      call<void>('processTaskListItems', container, true);
      expect(checkbox.getAttribute('data-task')).toBeTruthy();
      expect(li.getAttribute('data-task')).toBeTruthy();
    });
    test('should process task list item without paragraph via processTaskListItemDirectly', () => {
      const container = activeDocument.createElement('div');
      const li = el('li', undefined, 'task-list-item');
      li.setAttribute('data-line', '0');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      li.appendChild(checkbox);
      li.appendChild(activeDocument.createTextNode('TODO direct task text'));
      container.appendChild(li);
      activeDocument.body.appendChild(container);
      call<void>('processTaskListItems', container, true);
      const keywordSpan = li.querySelector('.todoseq-keyword-formatted');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.getAttribute('data-task-keyword')).toBe('TODO');
    });
  });

  describe('processRegularParagraphs', () => {
    test('should format task keyword in standalone paragraph', () => {
      const container = activeDocument.createElement('div');
      const p = el('p', 'TODO standalone task');
      container.appendChild(p);
      activeDocument.body.appendChild(container);
      call<void>('processRegularParagraphs', container, true);
      const keywordSpan = p.querySelector('.todoseq-keyword-formatted');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.getAttribute('data-task-keyword')).toBe('TODO');
    });
    test('should skip paragraphs inside embedded task list container', () => {
      const container = activeDocument.createElement('div');
      const embedded = el(
        'div',
        undefined,
        'todoseq-embedded-task-list-container',
      );
      const p = el('p', 'TODO embedded task');
      embedded.appendChild(p);
      container.appendChild(embedded);
      activeDocument.body.appendChild(container);
      call<void>('processRegularParagraphs', container, true);
      expect(p.querySelector('.todoseq-keyword-formatted')).toBeNull();
    });
    test('should skip paragraphs inside callout when disabled', () => {
      const container = activeDocument.createElement('div');
      const callout = el('div', undefined, 'callout');
      const p = el('p', 'TODO callout task');
      callout.appendChild(p);
      container.appendChild(callout);
      activeDocument.body.appendChild(container);
      call<void>('processRegularParagraphs', container, false);
      expect(p.querySelector('.todoseq-keyword-formatted')).toBeNull();
    });
  });

  describe('processBulletListItems', () => {
    test('should format task keyword in bullet list item', () => {
      const container = activeDocument.createElement('div');
      const li = activeDocument.createElement('li');
      li.appendChild(activeDocument.createTextNode('TODO bullet task text'));
      container.appendChild(li);
      activeDocument.body.appendChild(container);
      call<void>('processBulletListItems', container, true);
      const keywordSpan = li.querySelector('.todoseq-keyword-formatted');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.getAttribute('data-task-keyword')).toBe('TODO');
      const taskContainer = li.querySelector('.todoseq-task');
      expect(taskContainer).not.toBeNull();
    });
    test('should process bullet list item with paragraph child', () => {
      const container = activeDocument.createElement('div');
      const li = activeDocument.createElement('li');
      const p = el('p', 'TODO task in paragraph');
      li.appendChild(p);
      container.appendChild(li);
      activeDocument.body.appendChild(container);
      call<void>('processBulletListItems', container, true);
      const keywordSpan = li.querySelector('.todoseq-keyword-formatted');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.getAttribute('data-task-keyword')).toBe('TODO');
    });
    test('should skip bullet items inside embedded task list container', () => {
      const container = activeDocument.createElement('div');
      const embedded = el(
        'div',
        undefined,
        'todoseq-embedded-task-list-container',
      );
      const li = activeDocument.createElement('li');
      li.appendChild(activeDocument.createTextNode('TODO embedded'));
      embedded.appendChild(li);
      container.appendChild(embedded);
      activeDocument.body.appendChild(container);
      call<void>('processBulletListItems', container, true);
      expect(li.querySelector('.todoseq-keyword-formatted')).toBeNull();
    });
    test('should skip bullet items inside callout when disabled', () => {
      const container = activeDocument.createElement('div');
      const callout = el('div', undefined, 'callout');
      const li = activeDocument.createElement('li');
      li.appendChild(activeDocument.createTextNode('TODO callout task'));
      callout.appendChild(li);
      container.appendChild(callout);
      activeDocument.body.appendChild(container);
      call<void>('processBulletListItems', container, false);
      expect(li.querySelector('.todoseq-keyword-formatted')).toBeNull();
    });
  });

  describe('processTaskListItemDirectly', () => {
    test('should format task keyword and wrap in task container', () => {
      const li = el('li', undefined, 'task-list-item');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      li.appendChild(checkbox);
      li.appendChild(activeDocument.createTextNode('TODO direct task'));
      activeDocument.body.appendChild(li);
      call<void>('processTaskListItemDirectly', li);
      const keywordSpan = li.querySelector('.todoseq-keyword-formatted');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.getAttribute('data-task-keyword')).toBe('TODO');
      const taskContainer = li.querySelector('.todoseq-task');
      expect(taskContainer).not.toBeNull();
      expect(checkbox.parentNode).toBe(li);
    });
    test('should apply completed styling for completed keyword', () => {
      const li = el('li', undefined, 'task-list-item');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      li.appendChild(checkbox);
      li.appendChild(activeDocument.createTextNode('DONE completed task'));
      activeDocument.body.appendChild(li);
      call<void>('processTaskListItemDirectly', li);
      const completedContainer = li.querySelector(
        '.todoseq-completed-task-text',
      );
      expect(completedContainer).not.toBeNull();
    });
    test('should apply archived styling for an archived keyword', () => {
      const li = el('li', undefined, 'task-list-item');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      li.appendChild(checkbox);
      li.appendChild(activeDocument.createTextNode('ARCHIVED archived task'));
      activeDocument.body.appendChild(li);
      call<void>('processTaskListItemDirectly', li);
      expect(li.querySelector('.todoseq-archived-task-text')).not.toBeNull();
    });
  });

  describe('processListItemDirectly', () => {
    test('should format task keyword and wrap in task container', () => {
      const li = activeDocument.createElement('li');
      const bullet = el('span', undefined, 'list-bullet');
      li.appendChild(bullet);
      li.appendChild(activeDocument.createTextNode('TODO list task'));
      activeDocument.body.appendChild(li);
      call<void>('processListItemDirectly', li);
      const keywordSpan = li.querySelector('.todoseq-keyword-formatted');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.getAttribute('data-task-keyword')).toBe('TODO');
      const taskContainer = li.querySelector('.todoseq-task');
      expect(taskContainer).not.toBeNull();
      expect(bullet.parentNode).toBe(li);
    });
    test('should apply completed styling for completed keyword', () => {
      const li = activeDocument.createElement('li');
      li.appendChild(activeDocument.createTextNode('DONE completed task'));
      activeDocument.body.appendChild(li);
      call<void>('processListItemDirectly', li);
      const completedContainer = li.querySelector(
        '.todoseq-completed-task-text',
      );
      expect(completedContainer).not.toBeNull();
    });
    test('should apply archived styling for an archived keyword', () => {
      const li = activeDocument.createElement('li');
      li.appendChild(activeDocument.createTextNode('ARCHIVED archived task'));
      activeDocument.body.appendChild(li);
      call<void>('processListItemDirectly', li);
      expect(li.querySelector('.todoseq-archived-task-text')).not.toBeNull();
    });
    test('should preserve collapse indicator elements', () => {
      const li = activeDocument.createElement('li');
      const collapse = el('span', undefined, 'collapse-indicator');
      li.appendChild(collapse);
      li.appendChild(activeDocument.createTextNode('TODO task'));
      activeDocument.body.appendChild(li);
      call<void>('processListItemDirectly', li);
      expect(collapse.parentNode).toBe(li);
    });
    test('should skip items without task keywords', () => {
      const li = activeDocument.createElement('li');
      li.appendChild(activeDocument.createTextNode('Just regular text'));
      activeDocument.body.appendChild(li);
      call<void>('processListItemDirectly', li);
      expect(li.querySelector('.todoseq-keyword-formatted')).toBeNull();
    });
  });

  describe('processParagraphByChildNodes', () => {
    test('should process multi-line paragraph with BR elements', () => {
      const p = activeDocument.createElement('p');
      p.appendChild(activeDocument.createTextNode('TODO first task'));
      p.appendChild(activeDocument.createElement('br'));
      p.appendChild(activeDocument.createTextNode('TODO second task'));
      activeDocument.body.appendChild(p);
      call<void>('processParagraphByChildNodes', p);
      const keywordSpans = p.querySelectorAll('.todoseq-keyword-formatted');
      expect(keywordSpans.length).toBe(2);
      expect(keywordSpans[0]?.getAttribute('data-task-keyword')).toBe('TODO');
      expect(keywordSpans[1]?.getAttribute('data-task-keyword')).toBe('TODO');
    });
    test('should skip already-processed keyword spans', () => {
      const p = activeDocument.createElement('p');
      const existingSpan = makeKeywordSpan('TODO');
      p.appendChild(existingSpan);
      p.appendChild(activeDocument.createTextNode(' task text'));
      activeDocument.body.appendChild(p);
      call<void>('processParagraphByChildNodes', p);
      const keywordSpans = p.querySelectorAll('.todoseq-keyword-formatted');
      expect(keywordSpans.length).toBe(1);
    });
  });

  describe('applyArchivedTaskStylingToTaskContainer', () => {
    test('should wrap archived keyword and following text in archived container', () => {
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keywordSpan = makeKeywordSpan('CANCELED');
      const taskText = activeDocument.createTextNode(' task text');
      taskContainer.appendChild(keywordSpan);
      taskContainer.appendChild(taskText);
      activeDocument.body.appendChild(taskContainer);
      mockSettings.additionalArchivedKeywords = ['CANCELED'];
      const km = createTestKeywordManager(mockSettings);
      (mockPlugin as any).keywordManager = km;
      call<void>('applyArchivedTaskStylingToTaskContainer', taskContainer);
      const archivedContainer = taskContainer.querySelector(
        '.todoseq-archived-task-text',
      );
      expect(archivedContainer).not.toBeNull();
      expect(archivedContainer?.getAttribute('data-archived-task')).toBe(
        'true',
      );
      const wrappedKeyword = archivedContainer?.querySelector(
        '.todoseq-keyword-formatted',
      );
      expect(wrappedKeyword).not.toBeNull();
      expect(wrappedKeyword?.textContent).toBe('CANCELED');
      mockSettings.additionalArchivedKeywords = [];
    });
    test('should not modify container without archived keyword span', () => {
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keywordSpan = makeKeywordSpan('TODO');
      const taskText = activeDocument.createTextNode(' task text');
      taskContainer.appendChild(keywordSpan);
      taskContainer.appendChild(taskText);
      activeDocument.body.appendChild(taskContainer);
      const originalHTML = taskContainer.innerHTML;
      call<void>('applyArchivedTaskStylingToTaskContainer', taskContainer);
      expect(taskContainer.innerHTML).toEqual(originalHTML);
    });
  });

  describe('processDateLines with task containers', () => {
    test('should process SCHEDULED date inside task container', () => {
      const container = activeDocument.createElement('div');
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keywordSpan = makeKeywordSpan('TODO');
      taskContainer.appendChild(keywordSpan);
      taskContainer.appendChild(
        activeDocument.createTextNode(' task SCHEDULED: 2024-01-01'),
      );
      container.appendChild(taskContainer);
      activeDocument.body.appendChild(container);
      call<Promise<void>>('processDateLines', container);
      const scheduledLine = taskContainer.querySelector(
        '.todoseq-scheduled-line',
      );
      expect(scheduledLine).not.toBeNull();
    });
  });

  describe('processDateKeywordsInElement', () => {
    test('should process SCHEDULED keyword in generic element', () => {
      const element = activeDocument.createElement('div');
      element.appendChild(
        activeDocument.createTextNode('SCHEDULED: 2024-01-01'),
      );
      activeDocument.body.appendChild(element);
      call<void>('processDateKeywordsInElement', element);
      const scheduledLine = element.querySelector('.todoseq-scheduled-line');
      expect(scheduledLine).not.toBeNull();
      expect(
        element.querySelector('.todoseq-scheduled-keyword')?.textContent,
      ).toBe('SCHEDULED:');
    });
    test('should process DEADLINE keyword in generic element', () => {
      const element = activeDocument.createElement('div');
      element.appendChild(
        activeDocument.createTextNode('DEADLINE: 2024-01-01'),
      );
      activeDocument.body.appendChild(element);
      call<void>('processDateKeywordsInElement', element);
      const deadlineLine = element.querySelector('.todoseq-deadline-line');
      expect(deadlineLine).not.toBeNull();
    });
    test('should process CLOSED keyword in generic element', () => {
      const element = activeDocument.createElement('div');
      element.appendChild(activeDocument.createTextNode('CLOSED: 2024-01-01'));
      activeDocument.body.appendChild(element);
      call<void>('processDateKeywordsInElement', element);
      const closedLine = element.querySelector('.todoseq-closed-line');
      expect(closedLine).not.toBeNull();
    });
  });

  describe('findDateKeywordNodeInElement', () => {
    test('should find SCHEDULED keyword node', () => {
      const element = activeDocument.createElement('div');
      const textNode = activeDocument.createTextNode(
        'prefix SCHEDULED: 2024-01-01',
      );
      element.appendChild(textNode);
      activeDocument.body.appendChild(element);
      const result = call<{ node: Text; index: number } | null>(
        'findDateKeywordNodeInElement',
        element,
        'SCHEDULED:',
      );
      expect(result).not.toBeNull();
      expect(result?.index).toBe(7);
    });
    test('should return null when keyword not found', () => {
      const element = activeDocument.createElement('div');
      element.appendChild(activeDocument.createTextNode('no date keywords'));
      activeDocument.body.appendChild(element);
      const result = call<{ node: Text; index: number } | null>(
        'findDateKeywordNodeInElement',
        element,
        'SCHEDULED:',
      );
      expect(result).toBeNull();
    });
  });

  describe('containsTaskKeyword - null parser', () => {
    test('should return false when parser is null', () => {
      const getTaskParserSpy = jest
        .spyOn(formatter as any, 'getTaskParser')
        .mockReturnValue(null);
      const result = call<boolean>('containsTaskKeyword', 'TODO task');
      expect(result).toBe(false);
      getTaskParserSpy.mockRestore();
    });
  });

  describe('attachKeywordClickHandlers - already attached', () => {
    test('should skip elements that already have handlers attached', () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      keywordSpan.setAttribute('data-todoseq-handlers-attached', 'true');
      keywordSpan.textContent = 'TODO';
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      call<void>('attachKeywordClickHandlers', container, {
        sourcePath: 'test.md',
      });

      expect(mockPlugin.registerDomEvent).not.toHaveBeenCalled();
    });
  });

  describe('handleKeywordKeydown - additional keys', () => {
    test('should open context menu with Shift+F10', () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const buildStateMenu = jest.fn().mockReturnValue({
        showAtPosition: jest.fn(),
      });
      const menuBuilder = (formatter as any).menuBuilder;
      jest
        .spyOn(menuBuilder, 'buildStateMenu')
        .mockImplementation(buildStateMenu as any);
      const event = new KeyboardEvent('keydown', {
        key: 'F10',
        shiftKey: true,
      });
      Object.defineProperty(event, 'preventDefault', { value: jest.fn() });
      Object.defineProperty(event, 'stopPropagation', { value: jest.fn() });
      call<void>('handleKeywordKeydown', event, keywordSpan, 'test.md');
      expect(buildStateMenu).toHaveBeenCalledWith('TODO', expect.any(Function));
    });
    test('should open context menu with ContextMenu key', () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const buildStateMenu = jest.fn().mockReturnValue({
        showAtPosition: jest.fn(),
      });
      const menuBuilder = (formatter as any).menuBuilder;
      jest
        .spyOn(menuBuilder, 'buildStateMenu')
        .mockImplementation(buildStateMenu as any);
      const event = new KeyboardEvent('keydown', { key: 'ContextMenu' });
      Object.defineProperty(event, 'preventDefault', { value: jest.fn() });
      Object.defineProperty(event, 'stopPropagation', { value: jest.fn() });
      call<void>('handleKeywordKeydown', event, keywordSpan, 'test.md');
      expect(buildStateMenu).toHaveBeenCalledWith('TODO', expect.any(Function));
    });
  });

  describe('handleKeywordContextMenu', () => {
    test('should clear pending click timeout', () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = makeKeywordSpan('TODO');
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      (formatter as any).pendingClickTimeout = 12345;
      const clearTimeoutSpy = jest.spyOn(window, 'clearTimeout');
      const mockMenu = { showAtPosition: jest.fn() };
      jest
        .spyOn((formatter as any).menuBuilder, 'buildStateMenu')
        .mockReturnValue(mockMenu);
      const event = new MouseEvent('contextmenu', {
        clientX: 100,
        clientY: 200,
      });
      Object.defineProperty(event, 'preventDefault', { value: jest.fn() });
      Object.defineProperty(event, 'stopPropagation', { value: jest.fn() });
      call<void>('handleKeywordContextMenu', event, keywordSpan, 'test.md');
      expect(clearTimeoutSpy).toHaveBeenCalledWith(12345);
      expect((formatter as any).pendingClickTimeout).toBeNull();
      clearTimeoutSpy.mockRestore();
    });
    test('should return early when no state attribute', () => {
      const container = activeDocument.createElement('div');
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      keywordSpan.textContent = 'TODO';
      container.appendChild(keywordSpan);
      activeDocument.body.appendChild(container);
      const buildStateMenu = jest.fn().mockReturnValue({
        showAtPosition: jest.fn(),
      });
      const menuBuilder = (formatter as any).menuBuilder;
      jest
        .spyOn(menuBuilder, 'buildStateMenu')
        .mockImplementation(buildStateMenu as any);
      const event = new MouseEvent('contextmenu', {
        clientX: 100,
        clientY: 200,
      });
      Object.defineProperty(event, 'preventDefault', { value: jest.fn() });
      Object.defineProperty(event, 'stopPropagation', { value: jest.fn() });
      call<void>('handleKeywordContextMenu', event, keywordSpan, 'test.md');
      expect(buildStateMenu).not.toHaveBeenCalled();
    });
  });

  describe('updateTaskState - with coordinator', () => {
    test('should use taskUpdateCoordinator when available', async () => {
      const container = activeDocument.createElement('div');
      const p = activeDocument.createElement('p');
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keywordSpan = makeKeywordSpan('TODO');
      taskContainer.appendChild(keywordSpan);
      taskContainer.appendChild(activeDocument.createTextNode(' task text'));
      p.appendChild(taskContainer);
      container.appendChild(p);
      activeDocument.body.appendChild(container);
      const mockTask = {
        path: 'test.md',
        line: 0,
        state: 'TODO',
        text: 'task text',
        rawText: 'TODO task text',
        indent: '',
        listMarker: '',
        completed: false,
        priority: null,
        scheduledDate: null,
        scheduledDateRepeat: null,
        deadlineDate: null,
        deadlineDateRepeat: null,
        closedDate: null,
        urgency: null,
        isDailyNote: false,
        dailyNoteDate: null,
        subtaskCount: 0,
        subtaskCompletedCount: 0,
      };
      const mockFile = new TFile('test.md');
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('TODO task text');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^TODO\s+(.*)$/,
        parseFile: jest.fn().mockReturnValue([mockTask]),
      });

      await call<Promise<void>>(
        'updateTaskState',
        keywordSpan,
        'test.md',
        'DOING',
      );
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalledWith('test.md', 0, 'DOING', 'reader', undefined);
    });
  });

  describe('handleCheckboxClick', () => {
    test('should handle checkbox-only subtask update', async () => {
      const container = activeDocument.createElement('div');
      const li = el('div', undefined, 'task-list-item');
      li.setAttribute('data-line', '0');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      checkbox.checked = true;
      li.appendChild(checkbox);
      li.appendChild(activeDocument.createTextNode('subtask text'));
      container.appendChild(li);
      activeDocument.body.appendChild(container);
      const mockFile = new TFile('test.md');
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('- [ ] subtask text');
      const event = new Event('click');
      Object.defineProperty(event, 'target', { value: checkbox });
      await call<Promise<void>>('handleCheckboxClick', event, 'test.md');
      expect(
        mockPlugin.taskStateManager.updateParentSubtaskCountsForCheckbox,
      ).toHaveBeenCalled();
    });
    test('should handle task with keyword and state transition', async () => {
      const container = activeDocument.createElement('div');
      const li = el('div', undefined, 'task-list-item');
      li.setAttribute('data-line', '0');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      checkbox.checked = true;
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      keywordSpan.setAttribute('data-task-keyword', 'TODO');
      li.appendChild(checkbox);
      li.appendChild(keywordSpan);
      li.appendChild(activeDocument.createTextNode(' task text'));
      container.appendChild(li);
      activeDocument.body.appendChild(container);
      const mockTask = {
        path: 'test.md',
        line: 0,
        state: 'TODO',
        text: 'task text',
        rawText: '- [ ] TODO task text',
        indent: '',
        listMarker: '- ',
        completed: false,
        priority: null,
        scheduledDate: null,
        scheduledDateRepeat: null,
        deadlineDate: null,
        deadlineDateRepeat: null,
        closedDate: null,
        urgency: null,
        isDailyNote: false,
        dailyNoteDate: null,
        subtaskCount: 0,
        subtaskCompletedCount: 0,
      };
      const mockFile = new TFile('test.md');
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(formatter as any, 'findTaskForCheckbox')
        .mockResolvedValue(mockTask);
      const event = new Event('click');
      Object.defineProperty(event, 'target', { value: checkbox });
      await call<Promise<void>>('handleCheckboxClick', event, 'test.md');
      expect(
        mockPlugin.taskUpdateCoordinator.updateTaskByPath,
      ).toHaveBeenCalled();
    });
    test('should return early when no task list item', async () => {
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      activeDocument.body.appendChild(checkbox);
      const event = new Event('click');
      Object.defineProperty(event, 'target', { value: checkbox });
      await call<Promise<void>>('handleCheckboxClick', event, 'test.md');
      expect(
        mockPlugin.taskStateManager.updateParentSubtaskCountsForCheckbox,
      ).not.toHaveBeenCalled();
    });
  });

  describe('attachCheckboxClickHandlers - embedded transclusion', () => {
    test('should handle embedded transclusion checkbox', () => {
      const container = activeDocument.createElement('div');
      const embed = el('div', undefined, 'internal-embed');
      embed.setAttribute('src', 'other-file.md#^block1');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      embed.appendChild(checkbox);
      container.appendChild(embed);
      activeDocument.body.appendChild(container);
      call<void>('attachCheckboxClickHandlers', container, {
        sourcePath: 'test.md',
      });

      expect(mockPlugin.registerDomEvent).toHaveBeenCalledWith(
        checkbox,
        'click',
        expect.any(Function),
      );
    });
  });

  describe('findTaskForKeyword - additional paths', () => {
    test('should create minimal task when no parsed task found at line', async () => {
      const container = activeDocument.createElement('div');
      const p = activeDocument.createElement('p');
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keyword = makeKeywordSpan('TODO');
      taskContainer.appendChild(keyword);
      taskContainer.appendChild(
        activeDocument.createTextNode(' unique task text'),
      );
      const li = activeDocument.createElement('li');
      li.setAttribute('data-line', '0');
      li.appendChild(taskContainer);
      p.appendChild(li);
      container.appendChild(p);
      activeDocument.body.appendChild(container);
      const mockFile = new TFile('test.md');
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('TODO unique task text');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^TODO\s+(.*)$/,
        parseFile: jest.fn().mockReturnValue([]),
      });

      const task = await call<Promise<any>>(
        'findTaskForKeyword',
        keyword,
        'test.md',
      );
      expect(task).not.toBeNull();
      expect(task.path).toBe('test.md');
      expect(task.line).toBe(0);
      expect(task.state).toBe('TODO');
    });
    test('should return null when keyword element has no data-task-keyword', async () => {
      const keyword = el('span', undefined, 'todoseq-keyword-formatted');
      const task = await call<Promise<any>>(
        'findTaskForKeyword',
        keyword,
        'test.md',
      );
      expect(task).toBeNull();
    });
  });

  describe('cleanup - with pending timeout', () => {
    test('should clear pending click timeout', () => {
      (formatter as any).pendingClickTimeout = 99999;
      const clearTimeoutSpy = jest.spyOn(window, 'clearTimeout');
      formatter.cleanup();
      expect(clearTimeoutSpy).toHaveBeenCalledWith(99999);
      expect((formatter as any).pendingClickTimeout).toBeNull();
      clearTimeoutSpy.mockRestore();
    });
  });

  describe('processPriorityPills - embedded and callout skips', () => {
    test('should skip priority pills in embedded task list containers', () => {
      const container = activeDocument.createElement('div');
      const embedded = el(
        'div',
        undefined,
        'todoseq-embedded-task-list-container',
      );
      const taskItem = el('div', undefined, 'task-list-item');
      taskItem.textContent = 'TODO task [#A]';
      embedded.appendChild(taskItem);
      container.appendChild(embedded);
      activeDocument.body.appendChild(container);
      call<void>('processPriorityPills', container);
      expect(taskItem.querySelector('.todoseq-priority-badge')).toBeNull();
    });
    test('should skip priority pills in callout when disabled', () => {
      mockPlugin.settings.includeCalloutBlocks = false;
      const container = activeDocument.createElement('div');
      const callout = el('div', undefined, 'callout');
      const taskItem = el('div', undefined, 'task-list-item');
      taskItem.textContent = 'TODO task [#A]';
      callout.appendChild(taskItem);
      container.appendChild(callout);
      activeDocument.body.appendChild(container);
      call<void>('processPriorityPills', container);
      expect(taskItem.querySelector('.todoseq-priority-badge')).toBeNull();
      mockPlugin.settings.includeCalloutBlocks = true;
    });
    test('should process priority pills in paragraphs with task keywords', () => {
      const container = activeDocument.createElement('div');
      const p = el('p', 'TODO task with priority [#A]');
      container.appendChild(p);
      activeDocument.body.appendChild(container);
      call<void>('processPriorityPills', container);
      const pill = p.querySelector('.todoseq-priority-badge');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toBe('A');
    });
    test('should skip priority pills in paragraphs without task keywords', () => {
      const container = activeDocument.createElement('div');
      const p = el('p', 'Regular text with priority [#A]');
      container.appendChild(p);
      activeDocument.body.appendChild(container);
      call<void>('processPriorityPills', container);
      expect(p.querySelector('.todoseq-priority-badge')).toBeNull();
    });
  });

  describe('registerPostProcessor - end-to-end', () => {
    test('should register callback and format tasks through full pipeline', () => {
      formatter.registerPostProcessor();
      expect(mockPlugin.registerMarkdownPostProcessor).toHaveBeenCalledTimes(1);
      const callback =
        mockPlugin.registerMarkdownPostProcessor.mock.calls[0][0];
      const element = activeDocument.createElement('div');
      const p = el('p', 'TODO full pipeline task');
      element.appendChild(p);
      activeDocument.body.appendChild(element);
      callback(element, { sourcePath: 'test.md' });
      const keywordSpan = element.querySelector('.todoseq-keyword-formatted');
      expect(keywordSpan).not.toBeNull();
      expect(keywordSpan?.getAttribute('data-task-keyword')).toBe('TODO');
    });
    test('should skip processing when formatTaskKeywords is disabled', () => {
      mockPlugin.settings.formatTaskKeywords = false;
      formatter.registerPostProcessor();
      const callback =
        mockPlugin.registerMarkdownPostProcessor.mock.calls[
          mockPlugin.registerMarkdownPostProcessor.mock.calls.length - 1
        ][0];
      const element = activeDocument.createElement('div');
      const p = el('p', 'TODO disabled task');
      element.appendChild(p);
      activeDocument.body.appendChild(element);
      callback(element, { sourcePath: 'test.md' });
      expect(element.querySelector('.todoseq-keyword-formatted')).toBeNull();
      mockPlugin.settings.formatTaskKeywords = true;
    });
  });

  describe('findTaskForCheckbox', () => {
    test('should find a task for a checkbox in task list item', async () => {
      const container = activeDocument.createElement('div');
      const taskListItem = el('div', undefined, 'task-list-item');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      const taskText = activeDocument.createTextNode('Test task');
      taskListItem.appendChild(checkbox);
      taskListItem.appendChild(taskText);
      container.appendChild(taskListItem);
      activeDocument.body.appendChild(container);
      const mockFile = new TFile('test.md');
      const mockTask = { id: '1', text: 'Test task', line: 0 };
      jest
        .spyOn(mockPlugin.app.vault, 'getAbstractFileByPath')
        .mockReturnValue(mockFile);
      jest
        .spyOn(mockPlugin.app.vault, 'read')
        .mockResolvedValue('- [ ] Test task');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^- \[[ x]\] (.*)$/,
        parseFile: jest.fn().mockReturnValue([mockTask]),
      });

      const task = await call<Promise<any>>(
        'findTaskForCheckbox',
        taskListItem,
        mockFile,
      );
      expect(task).toEqual(mockTask);
    });
    test('should return null if no task list item found', async () => {
      const container = activeDocument.createElement('div');
      const checkbox = activeDocument.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-list-item-checkbox';
      container.appendChild(checkbox);
      activeDocument.body.appendChild(container);
      const mockFile = new TFile('test.md');
      jest.spyOn(mockPlugin.app.vault, 'read').mockResolvedValue('');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue({
        testRegex: /^- \[[ x]\] (.*)$/,
        parseFile: jest.fn().mockReturnValue([]),
      });

      const task = await call<Promise<any>>(
        'findTaskForCheckbox',
        activeDocument.createElement('div'),
        mockFile,
      );
      expect(task).toBeNull();
    });
  });

  describe('processLineText - styling branches', () => {
    test('should apply completed styling for completed keyword in line', () => {
      const paragraph = activeDocument.createElement('p');
      paragraph.appendChild(
        activeDocument.createTextNode('DONE completed task'),
      );
      call<void>('processLineText', paragraph, 'DONE completed task', [
        ...Array.from(paragraph.childNodes),
      ]);
      const taskContainer = paragraph.querySelector('.todoseq-task');
      expect(taskContainer).not.toBeNull();
      const completedContainer = paragraph.querySelector(
        '.todoseq-completed-task-text',
      );
      expect(completedContainer).not.toBeNull();
    });
    test('should apply archived styling for archived keyword in line', () => {
      mockSettings.additionalArchivedKeywords = ['CANCELED'];
      const km = createTestKeywordManager(mockSettings);
      (mockPlugin as any).keywordManager = km;
      const wrapper = activeDocument.createElement('div');
      const paragraph = activeDocument.createElement('p');
      paragraph.appendChild(
        activeDocument.createTextNode('CANCELED archived task'),
      );
      wrapper.appendChild(paragraph);
      activeDocument.body.appendChild(wrapper);
      call<void>('processLineText', paragraph, 'CANCELED archived task', [
        ...Array.from(paragraph.childNodes),
      ]);
      const archivedContainer = paragraph.querySelector(
        '.todoseq-archived-task-text',
      );
      expect(archivedContainer).not.toBeNull();
      mockSettings.additionalArchivedKeywords = [];
    });
  });

  describe('replaceKeywordInTextNodesAndBuildTask - edge cases', () => {
    test('should handle keyword at start of text', () => {
      const nodes: Node[] = [activeDocument.createTextNode('TODO task text')];
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      keywordSpan.setAttribute('data-task-keyword', 'TODO');
      call<void>(
        'replaceKeywordInTextNodesAndBuildTask',
        nodes,
        'TODO',
        keywordSpan,
        taskContainer,
      );
      expect(
        taskContainer.querySelector('.todoseq-keyword-formatted'),
      ).not.toBeNull();
      expect(taskContainer.textContent).toContain('task text');
      expect(taskContainer.childNodes[0]?.nodeType).toBe(Node.ELEMENT_NODE);
    });
    test('should handle keyword at end of text', () => {
      const nodes: Node[] = [activeDocument.createTextNode('task text TODO')];
      const taskContainer = el('span', undefined, 'todoseq-task');
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      keywordSpan.setAttribute('data-task-keyword', 'TODO');
      call<void>(
        'replaceKeywordInTextNodesAndBuildTask',
        nodes,
        'TODO',
        keywordSpan,
        taskContainer,
      );
      expect(
        taskContainer.querySelector('.todoseq-keyword-formatted'),
      ).not.toBeNull();
      expect(taskContainer.textContent).toContain('task text');
    });
  });

  describe('processTaskListItemDirectly - null parser', () => {
    test('should return early when parser is null', () => {
      const li = el('li', undefined, 'task-list-item');
      li.appendChild(activeDocument.createTextNode('TODO task'));
      activeDocument.body.appendChild(li);
      const getTaskParserSpy = jest
        .spyOn(formatter as any, 'getTaskParser')
        .mockReturnValue(null);
      call<void>('processTaskListItemDirectly', li);
      expect(li.querySelector('.todoseq-keyword-formatted')).toBeNull();
      getTaskParserSpy.mockRestore();
    });
  });

  describe('processListItemDirectly - null parser', () => {
    test('should return early when parser is null', () => {
      const li = activeDocument.createElement('li');
      li.appendChild(activeDocument.createTextNode('TODO task'));
      activeDocument.body.appendChild(li);
      const getTaskParserSpy = jest
        .spyOn(formatter as any, 'getTaskParser')
        .mockReturnValue(null);
      call<void>('processListItemDirectly', li);
      expect(li.querySelector('.todoseq-keyword-formatted')).toBeNull();
      getTaskParserSpy.mockRestore();
    });
  });

  describe('processParagraphByChildNodes - element nodes', () => {
    test('should process paragraph containing element nodes with task text', () => {
      const paragraph = activeDocument.createElement('p');
      const bold = el('strong', 'TODO');
      paragraph.appendChild(bold);
      paragraph.appendChild(activeDocument.createTextNode(' task text'));
      activeDocument.body.appendChild(paragraph);
      call<void>('processParagraphByChildNodes', paragraph);
      const taskContainer = paragraph.querySelector('.todoseq-task');
      expect(taskContainer).not.toBeNull();
    });
  });

  describe('applyCompletedTaskStylingToTaskContainer - keyword not direct child', () => {
    test('should not wrap when keyword span parent is not the task container', () => {
      const taskContainer = el('span', undefined, 'todoseq-task');
      const innerSpan = activeDocument.createElement('span');
      const keywordSpan = makeKeywordSpan('DONE');
      innerSpan.appendChild(keywordSpan);
      taskContainer.appendChild(innerSpan);
      taskContainer.appendChild(activeDocument.createTextNode(' task text'));
      activeDocument.body.appendChild(taskContainer);
      const originalHTML = taskContainer.innerHTML;
      call<void>(
        'applyCompletedTaskStylingToTaskContainer',
        taskContainer,
        'DONE',
      );
      expect(taskContainer.innerHTML).toEqual(originalHTML);
    });
  });

  describe('hasTaskBeforeDateInParagraph - element node with date', () => {
    test('should detect task before date keyword in element node', () => {
      const paragraph = activeDocument.createElement('p');
      const span = el('span', 'TODO task SCHEDULED: 2024-01-01');
      paragraph.appendChild(span);
      activeDocument.body.appendChild(paragraph);
      const result = call<boolean>('hasTaskBeforeDateInParagraph', paragraph);
      expect(result).toBe(true);
    });
    test('should check previous sibling when paragraph only has date text', () => {
      const container = activeDocument.createElement('div');
      const prevP = el('p', 'TODO something');
      const dateP = el('p', 'SCHEDULED: 2024-01-01');
      container.appendChild(prevP);
      container.appendChild(dateP);
      activeDocument.body.appendChild(container);
      const result = call<boolean>('hasTaskBeforeDateInParagraph', dateP);
      expect(result).toBe(true);
    });
  });

  describe('handleKeywordKeydown - no state attribute', () => {
    test('should return early for Shift+F10 without state attribute', () => {
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      const buildStateMenu = jest.fn().mockReturnValue({
        showAtPosition: jest.fn(),
      });
      jest
        .spyOn((formatter as any).menuBuilder, 'buildStateMenu')
        .mockImplementation(buildStateMenu as any);
      const event = new KeyboardEvent('keydown', {
        key: 'F10',
        shiftKey: true,
      });
      Object.defineProperty(event, 'preventDefault', { value: jest.fn() });
      Object.defineProperty(event, 'stopPropagation', { value: jest.fn() });
      call<void>('handleKeywordKeydown', event, keywordSpan, 'test.md');
      expect(buildStateMenu).not.toHaveBeenCalled();
    });
    test('should return early for ContextMenu key without state attribute', () => {
      const keywordSpan = el('span', undefined, 'todoseq-keyword-formatted');
      const buildStateMenu = jest.fn().mockReturnValue({
        showAtPosition: jest.fn(),
      });
      jest
        .spyOn((formatter as any).menuBuilder, 'buildStateMenu')
        .mockImplementation(buildStateMenu as any);
      const event = new KeyboardEvent('keydown', { key: 'ContextMenu' });
      Object.defineProperty(event, 'preventDefault', { value: jest.fn() });
      Object.defineProperty(event, 'stopPropagation', { value: jest.fn() });
      call<void>('handleKeywordKeydown', event, keywordSpan, 'test.md');
      expect(buildStateMenu).not.toHaveBeenCalled();
    });
  });

  describe('findTaskForCheckbox - null parser', () => {
    test('should return null when parser is null', async () => {
      const mockFile = new TFile('test.md');
      jest.spyOn(mockPlugin.app.vault, 'read').mockResolvedValue('- [ ] test');
      jest.spyOn(formatter as any, 'getTaskParser').mockReturnValue(null);
      const taskListItem = el('div', 'test');
      const result = await call<Promise<any>>(
        'findTaskForCheckbox',
        taskListItem,
        mockFile,
      );
      expect(result).toBeNull();
    });
  });
});
