/**
 * Focused tests for the priority-pill renderer extracted from
 * ReaderViewFormatter.
 *
 * @jest-environment jsdom
 */

import { ReaderPriorityPills } from '../src/view/markdown-renderers/reader-priority-pills';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';

function textNodes(root: HTMLElement): Node[] {
  const nodes: Node[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) nodes.push(node);
  return nodes;
}

function createPills(
  overrides: { formatTaskKeywords?: boolean; parser?: unknown } = {},
): ReaderPriorityPills {
  return new ReaderPriorityPills({
    getSettings: () =>
      ({
        formatTaskKeywords: overrides.formatTaskKeywords ?? true,
        includeCalloutBlocks: true,
      }) as never,
    isInQuoteOrCalloutBlock: () => false,
    getTaskParser: () =>
      (overrides.parser ?? {
        testRegex: /TODO|DONE/,
        isHeadingTaskLine: () => false,
      }) as never,
    getTextNodes: (element) => textNodes(element),
  });
}

describe('ReaderPriorityPills', () => {
  beforeAll(() => {
    installObsidianDomMocks();
  });

  it('renders [#A], [#B] and [#C] as pills with the existing classes', () => {
    const root = document.createElement('div');
    const paragraph = document.createElement('p');
    paragraph.textContent = 'TODO [#A] [#B] [#C] task';
    root.appendChild(paragraph);

    createPills().processPriorityPills(root);

    const pills = root.querySelectorAll('.todoseq-priority-badge');
    expect(pills).toHaveLength(3);
    const classByPriority = new Map(
      Array.from(pills).map((pill) => [
        pill.getAttribute('data-priority'),
        pill.className,
      ]),
    );
    expect(classByPriority.get('A')).toContain('priority-high');
    expect(classByPriority.get('B')).toContain('priority-med');
    expect(classByPriority.get('C')).toContain('priority-low');
  });

  it('leaves text without a priority token unchanged', () => {
    const root = document.createElement('div');
    const paragraph = document.createElement('p');
    paragraph.textContent = 'TODO plain task';
    root.appendChild(paragraph);

    createPills().processPriorityPills(root);

    expect(root.querySelector('.todoseq-priority-badge')).toBeNull();
    expect(paragraph.textContent).toBe('TODO plain task');
  });

  it('does nothing when task-keyword formatting is disabled', () => {
    const root = document.createElement('div');
    const paragraph = document.createElement('p');
    paragraph.textContent = 'TODO [#A] task';
    root.appendChild(paragraph);

    createPills({ formatTaskKeywords: false }).processPriorityPills(root);

    expect(root.querySelector('.todoseq-priority-badge')).toBeNull();
  });

  it('skips embedded task-list containers', () => {
    const root = document.createElement('div');
    const embedded = document.createElement('div');
    embedded.className = 'todoseq-embedded-task-list-container';
    const paragraph = document.createElement('p');
    paragraph.textContent = 'TODO [#A] task';
    embedded.appendChild(paragraph);
    root.appendChild(embedded);

    createPills().processPriorityPills(root);

    expect(root.querySelector('.todoseq-priority-badge')).toBeNull();
  });

  it('converts an Obsidian-rendered priority tag link back into a pill', () => {
    const root = document.createElement('div');
    const paragraph = document.createElement('p');
    paragraph.appendChild(document.createTextNode('TODO ['));
    const link = document.createElement('a');
    link.className = 'tag';
    link.setAttribute('href', '#A');
    link.textContent = '#A';
    paragraph.appendChild(link);
    paragraph.appendChild(document.createTextNode('] task'));
    root.appendChild(paragraph);

    createPills().processPriorityPills(root);

    const pill = root.querySelector('.todoseq-priority-badge');
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toBe('A');
    expect(root.querySelector('a.tag')).toBeNull();
  });
});
