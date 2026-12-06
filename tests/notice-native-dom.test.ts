/**
 * @jest-environment jsdom
 *
 * Contract: the archive and reference-repair notices must append their own
 * `.todoseq-notice-*` elements in the same task as `new Notice(...)` and
 * before returning. On mobile, a notice that adds none of its own elements
 * renders natively and its `containerEl` is hidden with `.mod-native`, so a
 * later append (or a style/class added after construction) would silently
 * remove the action row from the phone notice while the desktop notice keeps
 * working. These tests lock the synchronous-append order.
 */

import { showArchiveRunNotice } from '../src/view/components/archive-dialog';
import { showReferenceRepairNotice } from '../src/view/components/reference-repair-notice';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';
import type { TaskWriter } from '../src/services/task-writer';

const mockNotices: Array<{ messageEl: HTMLElement }> = [];

jest.mock('obsidian', () => ({
  Notice: class {
    messageEl: HTMLElement;
    constructor(_message: string, _timeout?: number) {
      this.messageEl = document.createElement('div');
      mockNotices.push(this);
    }
    hide(): void {}
  },
}));

beforeAll(() => {
  installObsidianDomMocks();
});

describe('notice DOM contract (synchronous custom layout)', () => {
  beforeEach(() => {
    mockNotices.length = 0;
  });

  it('archive notice appends its action row and button synchronously', () => {
    showArchiveRunNotice('Archived 3 tasks', { actionLabel: 'Undo' });

    const messageEl = mockNotices[0].messageEl;
    expect(messageEl.querySelector('.todoseq-notice-actions')).not.toBeNull();
    expect(
      messageEl.querySelector('.todoseq-notice-action-btn'),
    ).not.toBeNull();
  });

  it('reference-repair notice appends its row even without a writer', () => {
    showReferenceRepairNotice(null, 2);

    const messageEl = mockNotices[0].messageEl;
    expect(messageEl.querySelector('.todoseq-notice-actions')).not.toBeNull();
    expect(messageEl.querySelector('.todoseq-notice-action-btn')).toBeNull();
  });

  it('reference-repair notice wires the Retry button to the writer', async () => {
    const writer = {
      retryPendingReferenceRepairs: jest.fn().mockResolvedValue([]),
    } as unknown as TaskWriter;

    showReferenceRepairNotice(writer, 2);

    const messageEl = mockNotices[0].messageEl;
    const retryBtn = messageEl.querySelector(
      '.todoseq-notice-action-btn',
    ) as HTMLElement | null;
    expect(retryBtn).not.toBeNull();

    retryBtn!.click();
    await Promise.resolve();
    expect(writer.retryPendingReferenceRepairs).toHaveBeenCalled();
  });
});
