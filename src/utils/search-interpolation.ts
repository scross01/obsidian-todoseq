export type DateFormatter = (date: Date, format: string) => string;

const defaultFormatDate: DateFormatter = (date, format) =>
  window.moment(date).format(format);

/**
 * Resolve Obsidian-template-style placeholders in an embedded code block's
 * search query from the path of the note that contains the block.
 *
 * Supported placeholders (MVP):
 *   {{title}}     — file name without extension (Obsidian {{title}} parity)
 *   {{folder}}    — immediate parent folder name; empty at vault root
 *   {{folderPath}} — vault-relative parent folder path (no trailing slash);
 *                    empty at vault root
 *   {{date}}      — today's date; optional Moment.js format via {{date:FORMAT}}
 *                    (default YYYY-MM-DD)
 *   {{time}}      — current time; optional format via {{time:FORMAT}}
 *                    (default HH:mm)
 *
 * Unknown placeholders (e.g. {{prop:x}}) and format suffixes on non-date/time
 * placeholders (e.g. {{title:x}}) are left verbatim, matching Obsidian's
 * template behavior for unset variables. Values are inserted verbatim — a
 * multi-word value must be quoted by the user (e.g. file:"{{title}}"). Date
 * and time resolve at call time (render/refresh time). Inject `now` and
 * `formatDate` to make tests deterministic.
 */
export function interpolateSearchQuery(
  query: string,
  sourcePath: string,
  now: Date = new Date(),
  formatDate: DateFormatter = defaultFormatDate,
): string {
  // Fast path: no placeholders present — return the query untouched. This
  // runs on every embedded-block refresh, so skip the pattern work for the
  // common placeholder-free query.
  if (!query.includes('{{')) return query;

  const slash = sourcePath.lastIndexOf('/');
  const dir = slash === -1 ? '' : sourcePath.slice(0, slash);
  const folder = dir === '' ? '' : dir.slice(dir.lastIndexOf('/') + 1);
  const basename = slash === -1 ? sourcePath : sourcePath.slice(slash + 1);
  const title = basename.replace(/^(.+)\.[^./]+$/, '$1');

  // Static placeholders first — this regex requires `}}` immediately after
  // the name, so `{{title:x}}` is never matched and stays literal.
  const staticResolved = query.replace(
    /\{\{(title|folder|folderPath)\}\}/g,
    (m, kind: 'title' | 'folder' | 'folderPath') => {
      switch (kind) {
        case 'title':
          return title;
        case 'folder':
          return folder;
        case 'folderPath':
          return dir;
      }
    },
  );

  // Date/time placeholders, with an optional Moment.js format suffix.
  return staticResolved.replace(
    /\{\{(date|time)(?::([^}]*))?\}\}/g,
    (m, kind: 'date' | 'time', fmt?: string) => {
      const format =
        fmt && fmt.trim()
          ? fmt.trim()
          : kind === 'date'
            ? 'YYYY-MM-DD'
            : 'HH:mm';
      return formatDate(now, format);
    },
  );
}
