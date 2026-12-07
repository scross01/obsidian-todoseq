import type { EmptyStateCopy } from '../task-list/empty-state-copy';

/**
 * The one empty-state presentation for every surface that lists tasks —
 * Task List, embedded task lists and dashboards. Plan 138 unified the copy;
 * the surfaces still rendered it in three formats (icon + left-aligned card,
 * bare centered text, centered card), so this module owns the format the way
 * the copy modules own the words: a dashed card with the title over the
 * subtitle, centered.
 */
export function renderEmptyStateView(
  container: HTMLElement,
  copy: EmptyStateCopy,
): void {
  const empty = container.createDiv({ cls: 'todoseq-empty-state' });
  empty.createDiv({ cls: 'todoseq-empty-state-title', text: copy.title });
  empty.createDiv({
    cls: 'todoseq-empty-state-subtitle',
    text: copy.subtitle,
  });
}
