import type { TFile } from 'obsidian';
import { orderDestinationFiles } from '../src/utils/page-candidates';

const file = (path: string): TFile => ({ path }) as unknown as TFile;

describe('orderDestinationFiles', () => {
  it('lists open files first in leaf order', () => {
    const open = [file('notes/b.md'), file('notes/a.md')];
    const all = [file('notes/a.md'), file('notes/c.md')];

    expect(orderDestinationFiles(open, all).map((f) => f.path)).toEqual([
      'notes/b.md',
      'notes/a.md',
      'notes/c.md',
    ]);
  });

  it('de-duplicates a note open in two leaves', () => {
    const open = [file('notes/a.md'), file('notes/a.md')];

    expect(orderDestinationFiles(open, [file('notes/b.md')])).toHaveLength(2);
    expect(
      orderDestinationFiles(open, [file('notes/b.md')]).map((f) => f.path),
    ).toEqual(['notes/a.md', 'notes/b.md']);
  });

  it('appends vault-only files in their own order', () => {
    const all = [file('z.md'), file('a.md'), file('m.md')];

    expect(orderDestinationFiles([], all).map((f) => f.path)).toEqual([
      'z.md',
      'a.md',
      'm.md',
    ]);
  });

  it('returns all files when nothing is open', () => {
    const all = [file('a.md')];

    expect(orderDestinationFiles([], all)).toEqual(all);
  });

  it('returns the open files when the vault list is empty', () => {
    const open = [file('a.md')];

    expect(orderDestinationFiles(open, [])).toEqual(open);
  });

  it('skips falsy entries', () => {
    const open = [null as unknown as TFile, file('a.md')];
    const all = [undefined as unknown as TFile, file('b.md')];

    expect(orderDestinationFiles(open, all).map((f) => f.path)).toEqual([
      'a.md',
      'b.md',
    ]);
  });
});
