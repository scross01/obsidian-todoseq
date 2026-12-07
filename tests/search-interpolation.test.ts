import { interpolateSearchQuery } from '../src/utils/search-interpolation';

const now = new Date(2026, 11, 6, 14, 30, 0); // local, fixed — never Date.now()/UTC
const stubFormat = (date: Date, format: string) => `[${format}]`;

describe('search interpolation', () => {
  test('{{title}} resolves to the file name without extension', () => {
    expect(
      interpolateSearchQuery('file:{{title}}', 'Projects/A/Meeting notes.md'),
    ).toBe('file:Meeting notes');
  });

  test('{{folder}} resolves to the immediate parent folder name', () => {
    expect(
      interpolateSearchQuery('path:{{folder}}', 'Projects/A/Meeting notes.md'),
    ).toBe('path:A');
  });

  test('{{folderPath}} resolves to the vault-relative parent folder path', () => {
    expect(
      interpolateSearchQuery(
        'path:{{folderPath}}',
        'Projects/A/Meeting notes.md',
      ),
    ).toBe('path:Projects/A');
  });

  test('nested folder resolves folder name and path', () => {
    expect(
      interpolateSearchQuery('path:{{folder}}', 'Projects/2026/Deep/note.md'),
    ).toBe('path:Deep');
    expect(
      interpolateSearchQuery(
        'path:{{folderPath}}',
        'Projects/2026/Deep/note.md',
      ),
    ).toBe('path:Projects/2026/Deep');
  });

  test('at vault root, title resolves and folder placeholders become empty', () => {
    expect(interpolateSearchQuery('file:{{title}}', 'note.md')).toBe(
      'file:note',
    );
    expect(interpolateSearchQuery('path:{{folder}}', 'note.md')).toBe('path:');
    expect(interpolateSearchQuery('path:{{folderPath}}', 'note.md')).toBe(
      'path:',
    );
  });

  test('unknown placeholders pass through verbatim', () => {
    expect(interpolateSearchQuery('tag:{{prop:key}}', 'note.md')).toBe(
      'tag:{{prop:key}}',
    );
  });

  test('multiple placeholders in one query all resolve', () => {
    expect(
      interpolateSearchQuery(
        'file:{{title}} path:{{folder}}',
        'Projects/A/Meeting notes.md',
      ),
    ).toBe('file:Meeting notes path:A');
  });

  test('query with no placeholders returns unchanged', () => {
    const query = 'path:A tag:work';
    expect(interpolateSearchQuery(query, 'Projects/A/Meeting notes.md')).toBe(
      query,
    );
  });

  test('placeholder adjacent to other text replaces inline', () => {
    expect(
      interpolateSearchQuery('{{title}}/stuff', 'Projects/A/Meeting notes.md'),
    ).toBe('Meeting notes/stuff');
  });

  test('file without extension keeps the whole basename', () => {
    expect(interpolateSearchQuery('{{title}}', 'A/README')).toBe('README');
  });

  test('{{date}} uses the default format and honors a custom format', () => {
    expect(interpolateSearchQuery('{{date}}', 'note.md', now, stubFormat)).toBe(
      '[YYYY-MM-DD]',
    );
    expect(
      interpolateSearchQuery('{{date:DD/MM/YYYY}}', 'note.md', now, stubFormat),
    ).toBe('[DD/MM/YYYY]');
  });

  test('{{time}} uses the default format and honors a custom format', () => {
    expect(interpolateSearchQuery('{{time}}', 'note.md', now, stubFormat)).toBe(
      '[HH:mm]',
    );
    expect(
      interpolateSearchQuery('{{time:HH:mm:ss}}', 'note.md', now, stubFormat),
    ).toBe('[HH:mm:ss]');
  });

  test('format suffix on a non-date/time placeholder stays literal', () => {
    expect(
      interpolateSearchQuery('{{title:x}}', 'Projects/A/Meeting notes.md'),
    ).toBe('{{title:x}}');
  });

  test('empty format suffix falls back to the default', () => {
    expect(
      interpolateSearchQuery('{{date:}}', 'note.md', now, stubFormat),
    ).toBe('[YYYY-MM-DD]');
  });

  test('date/time resolve independently of sourcePath', () => {
    expect(
      interpolateSearchQuery('{{date}} {{time}}', 'note.md', now, stubFormat),
    ).toBe('[YYYY-MM-DD] [HH:mm]');
    expect(
      interpolateSearchQuery(
        '{{date}} {{time}}',
        'Projects/Deep/note.md',
        now,
        stubFormat,
      ),
    ).toBe('[YYYY-MM-DD] [HH:mm]');
  });

  test('dotfile basename is not hollowed out', () => {
    expect(interpolateSearchQuery('{{title}}', 'A/.gitignore')).toBe(
      '.gitignore',
    );
  });

  test('note directly in a top-level folder resolves folder to that folder', () => {
    expect(
      interpolateSearchQuery('path:{{folder}}', 'Projects/Meeting.md'),
    ).toBe('path:Projects');
    expect(
      interpolateSearchQuery('path:{{folderPath}}', 'Projects/Meeting.md'),
    ).toBe('path:Projects');
  });

  test('static and date placeholders compose in one query', () => {
    expect(
      interpolateSearchQuery(
        'file:{{title}} scheduled:{{date}}',
        'Projects/A/Meeting notes.md',
        now,
        stubFormat,
      ),
    ).toBe('file:Meeting notes scheduled:[YYYY-MM-DD]');
  });
});
