/**
 * @jest-environment jsdom
 *
 * Archive dialog preview behaviours from plan 135: the shared mapping
 * summary, the once-only counts, and the inline apply-failure report with
 * its Retry action.
 */
import { Notice } from 'obsidian';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';
import {
  createDialogFixture,
  flushDialogWork,
  makeArchiveMatch,
} from './helpers/archive-dialog-fixture';

installObsidianDomMocks();

describe('ArchiveDialog preview summary and counts', () => {
  afterEach(() => {
    activeDocument.body.innerHTML = '';
  });

  function previewMapping(): HTMLElement {
    const el = activeDocument.querySelector<HTMLElement>(
      '.todoseq-archive-preview-mapping',
    );
    if (!el) throw new Error('mapping summary not found');
    return el;
  }

  function headerText(): string {
    const el = activeDocument.querySelector<HTMLElement>(
      '.todoseq-archive-preview-count',
    );
    if (!el) throw new Error('preview header not found');
    return el.textContent ?? '';
  }

  it('renders one shared mapping summary and no per-row chips when every match shares a rewrite', () => {
    const matches = Array.from({ length: 5 }, (_, i) =>
      makeArchiveMatch({ path: 'notes.md', line: i + 1 }),
    );
    const { dialog } = createDialogFixture({ matches });
    dialog.open();

    const summary = previewMapping();
    expect(summary.textContent).toBe('DONE → ARCHIVED');
    expect(summary.classList.contains('todoseq-hidden')).toBe(false);
    expect(
      activeDocument.querySelectorAll('.todoseq-archive-chip').length,
    ).toBe(0);
  });

  it('keeps the per-row chips and hides the summary when the mappings differ', () => {
    const matches = [
      makeArchiveMatch({ path: 'notes.md', line: 1 }),
      makeArchiveMatch({ path: 'notes.md', line: 2, state: 'CANCELLED' }),
    ];
    const { dialog } = createDialogFixture({ matches });
    dialog.open();

    expect(
      activeDocument.querySelectorAll('.todoseq-archive-chip').length,
    ).toBe(2);
    expect(previewMapping().classList.contains('todoseq-hidden')).toBe(true);
  });

  it('states the match total and the selected count once, and keeps the count current on exclusion', () => {
    const matches = Array.from({ length: 5 }, (_, i) =>
      makeArchiveMatch({ path: 'notes.md', line: i + 1 }),
    );
    const { dialog } = createDialogFixture({ matches });
    dialog.open();

    expect(headerText()).toBe('5 tasks match · 5 selected');

    const firstBox = activeDocument.querySelector<HTMLInputElement>(
      '.todoseq-archive-row input[type="checkbox"]',
    );
    firstBox!.checked = false;
    firstBox!.dispatchEvent(new Event('change'));

    expect(headerText()).toBe('5 tasks match · 4 selected');
  });

  it('keeps the bulk row hidden when nothing matches', () => {
    const { dialog } = createDialogFixture({ matches: [] });
    dialog.open();

    const bulkRow = activeDocument.querySelector<HTMLElement>(
      '.todoseq-archive-bulk',
    );
    expect(bulkRow!.classList.contains('todoseq-hidden')).toBe(true);
    expect(headerText()).toBe('0 tasks match · 0 selected');
  });
});

describe('ArchiveDialog apply failure reporting', () => {
  afterEach(() => {
    activeDocument.body.innerHTML = '';
  });

  function notices(): unknown[] {
    return ((Notice as unknown as { instances?: unknown[] }).instances ??= []);
  }

  it('reports the failure inline with a working Retry, keeps the dialog open, and never points at the console', async () => {
    const applyArchives = jest.fn(async () => {
      throw new Error('disk full');
    });
    const matches = [
      makeArchiveMatch({ path: 'notes.md', line: 1 }),
      makeArchiveMatch({ path: 'notes.md', line: 2 }),
    ];
    const { dialog } = createDialogFixture({ matches, applyArchives });
    dialog.open();

    notices().length = 0;
    const applyBtn = activeDocument.querySelector<HTMLButtonElement>(
      '.todoseq-archive-footer button.mod-cta',
    );
    applyBtn!.click();
    await flushDialogWork();

    const failureRow = activeDocument.querySelector<HTMLElement>(
      '.todoseq-archive-failure',
    );
    expect(failureRow).not.toBeNull();
    expect(failureRow!.getAttribute('role')).toBe('alert');
    expect(failureRow!.textContent).toContain(
      'Nothing was archived. Your tasks are unchanged.',
    );
    expect(failureRow!.classList.contains('todoseq-hidden')).toBe(false);
    expect(applyBtn!.disabled).toBe(false);
    expect(notices()).toHaveLength(0);

    const retryBtn = failureRow!.querySelector<HTMLButtonElement>('button');
    expect(retryBtn).not.toBeNull();
    expect(retryBtn!.disabled).toBe(false);
    retryBtn!.click();
    await flushDialogWork();

    expect(applyArchives).toHaveBeenCalledTimes(2);
    expect(
      activeDocument.querySelector('.todoseq-archive-modal'),
    ).not.toBeNull();
  });
});
