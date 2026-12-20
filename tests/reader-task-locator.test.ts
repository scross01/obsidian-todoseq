/**
 * Focused tests for the source-line locator extracted from
 * ReaderViewFormatter.
 *
 * @jest-environment jsdom
 */

import { ReaderTaskLocator } from '../src/view/markdown-renderers/reader-task-locator';
import { Task } from '../src/types/task';
import { MarkdownPostProcessorContext } from 'obsidian';
import { createBaseTask } from './helpers/test-helper';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';

function createLocator(
  tasks: Task[] = [],
  overrides: Partial<{
    containsTaskKeyword: (text: string) => boolean;
    findFirstKeywordIndex: (text: string) => number;
    findDateKeywordNode: (
      paragraph: HTMLParagraphElement,
      keyword: string,
    ) => { node: Text; index: number } | null;
    wrapDateKeyword: (
      node: Text,
      index: number,
      keyword: string,
      type: 'scheduled' | 'deadline' | 'closed' | 'started',
    ) => void;
  }> = {},
): ReaderTaskLocator {
  let revision = 1;
  return new ReaderTaskLocator({
    getTasks: () => tasks,
    getRevision: () => revision++,
    containsTaskKeyword: overrides.containsTaskKeyword ?? (() => false),
    findFirstKeywordIndex: overrides.findFirstKeywordIndex ?? (() => -1),
    findDateKeywordNode: overrides.findDateKeywordNode ?? (() => null),
    wrapDateKeyword: overrides.wrapDateKeyword ?? (() => undefined),
  });
}

function contextWith(
  section: { lineStart: number; lineEnd: number } | null,
): MarkdownPostProcessorContext {
  return {
    sourcePath: 'note.md',
    getSectionInfo: () => section,
    docId: 'note.md',
    frontmatter: {},
    addChild: () => undefined,
  } as unknown as MarkdownPostProcessorContext;
}

describe('ReaderTaskLocator', () => {
  beforeAll(() => {
    installObsidianDomMocks();
  });

  it('matches a rendered task paragraph to its source line', () => {
    const tasks = [
      createBaseTask({ path: 'note.md', line: 4, text: 'Buy milk' }),
      createBaseTask({ path: 'note.md', line: 9, text: 'Call mom' }),
    ];
    const locator = createLocator(tasks);
    const item = document.createElement('div');
    item.textContent = 'Buy milk';

    expect(
      locator.findTaskLineForElement(item, 'note.md', contextWith(null)),
    ).toBe(4);
  });

  it('matches when prose precedes the task text', () => {
    const tasks = [
      createBaseTask({ path: 'note.md', line: 7, text: 'Buy milk' }),
    ];
    const locator = createLocator(tasks);
    const item = document.createElement('div');
    item.textContent = 'remember to Buy milk today';

    expect(
      locator.findTaskLineForElement(item, 'note.md', contextWith(null)),
    ).toBe(7);
  });

  it('prefers the candidate inside the reported section bounds', () => {
    const tasks = [
      createBaseTask({ path: 'note.md', line: 2, text: 'Buy milk' }),
      createBaseTask({ path: 'note.md', line: 30, text: 'Buy milk' }),
    ];
    const locator = createLocator(tasks);
    const item = document.createElement('div');
    item.textContent = 'Buy milk';

    expect(
      locator.findTaskLineForElement(
        item,
        'note.md',
        contextWith({ lineStart: 25, lineEnd: 35 }),
      ),
    ).toBe(30);
  });

  it('finds a rendered task row in source lines by normalized text', () => {
    const locator = createLocator();
    const item = document.createElement('div');
    item.textContent = 'TODO Buy milk CLOSED: [2026-01-01]';
    const lines = ['# Heading', '- TODO Buy milk', '- TODO other'];
    const parser = { testRegex: /TODO/ } as never;

    expect(locator.findSourceLineForTaskElement(item, lines, parser)).toBe(1);
  });

  it('resolves a metadata line to its scope from section bounds', () => {
    const locator = createLocator();
    const paragraph = document.createElement('p');
    paragraph.textContent = 'SCHEDULED: <2026-01-15 Thu>';
    const lines = ['TODO task', 'SCHEDULED: <2026-01-15 Thu>', 'prose'];

    expect(
      locator.computeMetadataLineScope(
        paragraph,
        lines,
        contextWith({ lineStart: 0, lineEnd: 2 }),
      ),
    ).toEqual({ metadataLineIdx: 1, scopeStart: 0 });
  });

  it('does not cross a sibling paragraph that is itself a task', () => {
    const container = document.createElement('div');
    const earlier = document.createElement('p');
    earlier.textContent = 'TODO earlier task';
    const metadata = document.createElement('p');
    metadata.textContent = 'SCHEDULED: <2026-01-15 Thu>';
    container.append(earlier, metadata);
    const locator = createLocator([], {
      containsTaskKeyword: (text) => text.includes('TODO'),
    });

    expect(locator.hasTaskInPreviousSiblings(metadata)).toBe(true);
  });

  it('resolves a date line nested under a quote wrapper to its owner', () => {
    const section = document.createElement('div');
    const owner = document.createElement('h6');
    owner.textContent = 'TODO heading task';
    const wrapper = document.createElement('div');
    const metadata = document.createElement('p');
    metadata.textContent = 'CLOSED: [2026-01-15 Thu]';
    wrapper.appendChild(metadata);
    section.append(owner, wrapper);
    const locator = createLocator([], {
      containsTaskKeyword: (text) => text.includes('TODO'),
    });

    expect(locator.hasTaskInPreviousSiblings(metadata)).toBe(true);
  });

  it('wraps each date keyword present in a paragraph', () => {
    const node = document.createTextNode('SCHEDULED: <2026-01-15 Thu>');
    const paragraph = document.createElement('p');
    paragraph.appendChild(node);
    const wrapDateKeyword = jest.fn();
    const locator = createLocator([], {
      findDateKeywordNode: (_p, keyword) =>
        keyword === 'SCHEDULED:' ? { node, index: 0 } : null,
      wrapDateKeyword,
    });

    locator.processDateKeywordsInParagraph(paragraph);

    expect(wrapDateKeyword).toHaveBeenCalledTimes(1);
    expect(wrapDateKeyword).toHaveBeenCalledWith(
      node,
      0,
      'SCHEDULED:',
      'scheduled',
    );
  });
});
