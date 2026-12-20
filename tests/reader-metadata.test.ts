/**
 * Focused tests for the reader metadata helpers extracted from
 * ReaderViewFormatter.
 *
 * @jest-environment jsdom
 */

import { ReaderMetadataDisclosure } from '../src/view/markdown-renderers/reader-metadata';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';

describe('ReaderMetadataDisclosure', () => {
  let metadata: ReaderMetadataDisclosure;

  beforeAll(() => {
    installObsidianDomMocks();
  });

  beforeEach(() => {
    metadata = new ReaderMetadataDisclosure();
  });

  it('adds a disclosure button that toggles the drawer body and aria state', () => {
    const root = document.createElement('div');
    const host = document.createElement('li');
    const header = document.createElement('p');
    header.dataset.propertiesDrawer = 'd1';
    header.dataset.propertiesRole = 'start';
    const body = document.createElement('p');
    body.dataset.propertiesBody = 'd1';
    host.appendChild(header);
    root.append(host, body);

    metadata.addPropertiesDisclosure(root, 'd1');

    const button = root.querySelector('button');
    expect(button).not.toBeNull();
    expect(button?.getAttribute('aria-expanded')).toBe('true');
    expect(header.previousElementSibling).toBe(button);
    expect(host.classList.contains('todoseq-properties-host')).toBe(true);

    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(body.hidden).toBe(true);
    expect(button?.getAttribute('aria-expanded')).toBe('false');
    expect(button?.getAttribute('aria-label')).toBe('Expand task properties');
  });

  it('does nothing when the drawer header is absent', () => {
    const root = document.createElement('div');

    metadata.addPropertiesDisclosure(root, 'missing');

    expect(root.querySelector('button')).toBeNull();
  });

  it('splits a block into rendered lines across <br> and newlines, keeping text parts', () => {
    const block = document.createElement('p');
    block.append(
      document.createTextNode('line one'),
      document.createElement('br'),
      document.createTextNode('line\ntwo'),
    );

    const lines = metadata.collectRenderedLines(block);

    expect(lines.map((line) => line.text)).toEqual(['line one', 'line', 'two']);
    expect(lines[0].parts).toHaveLength(1);
    expect(lines[1].breakBefore).not.toBeNull();
  });

  it('wraps a whole text node and a partial range', () => {
    const parent = document.createElement('p');
    const full = document.createTextNode('whole');
    const partial = document.createTextNode('abcdef');
    parent.append(full, partial);

    metadata.wrapTextRange(full, 0, 5, 'cls-full', { role: 'note' });
    metadata.wrapTextRange(partial, 2, 4, 'cls-part', {});

    expect(parent.querySelector('.cls-full')?.textContent).toBe('whole');
    expect(parent.querySelector('.cls-part')?.textContent).toBe('cd');
    expect(parent.textContent).toBe('wholeabcdef');
  });

  it('moves DESCRIPTION content and following siblings into a styled container', () => {
    const paragraph = document.createElement('p');
    const before = document.createTextNode('text ');
    const keyword = document.createTextNode('DESCRIPTION: details');
    const after = document.createElement('strong');
    after.textContent = 'bold';
    paragraph.append(before, keyword, after);

    metadata.wrapDescriptionLine(paragraph as HTMLParagraphElement, keyword, 0);

    const container = paragraph.querySelector('.todoseq-task-description');
    expect(container).not.toBeNull();
    expect(
      container?.querySelector('.todoseq-description-keyword')?.textContent,
    ).toBe('DESCRIPTION:');
    expect(container?.textContent).toContain('details');
    expect(container?.querySelector('strong')?.textContent).toBe('bold');
    expect(paragraph.textContent).toBe('text DESCRIPTION: detailsbold');
  });
});
