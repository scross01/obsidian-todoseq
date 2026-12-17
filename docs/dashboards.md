# Dashboards

Dashboard cards embed aggregated task counts in any note. Where an
[embedded task list](/embedded-task-lists) shows the tasks themselves, a card
shows counts grouped by state, priority, keyword, tag or date bucket, with
one-click drill-through into the Task List.

Cards use the same search engine as the Task List, so the same filter gives
the same counts.

## Basic Usage

Create a code block with the `todoseq-dashboard` language:

````txt
```todoseq-dashboard
search: tag:project scheduled:due OR scheduled:overdue
group-by: priority
display: bar
title: Due & overdue
```
````

The card lists one row per group with a proportional bar and count. Click a
row to open the Task List with that group's filter applied; Cmd/Ctrl-click
opens it in a new tab.

![TODOseq dashboard card showing due and overdue work by priority](./assets/todoseq-dashboard-basic-usage.png){.ts-img-wide .ts-img-dark}
![TODOseq dashboard card showing due and overdue work by priority](./assets/todoseq-dashboard-basic-usage-light.png){.ts-img-wide .ts-img-light}

## Code Block Parameters

| Parameter         | Description                                                                                                                                                                                                                                                                  | Default    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `search:`         | Any valid search string (see [search](/search)). Tasks that do not match are excluded from the card before grouping                                                                                                                                                          | all tasks  |
| `group-by:`       | One of `priority`, `state`, `keyword`, `tag`, `scheduled`, `deadline`, or `blocked` (`group:` is an alias)                                                                                                                                                                   | `state`    |
| `display:`        | One of `bar`, `column`, `donut`, `tiles`, `heatmap`, or `strip`. `heatmap` requires `group-by: scheduled` or `deadline`. `strip` drops the header and renders the query chip and group pills inline — it cannot be combined with `title:`, `heatmap-window:`, or `collapse:` | `bar`      |
| `title:`          | Adds a custom title displayed above the card                                                                                                                                                                                                                                 | —          |
| `show-query:`     | `show`, `hide`, `true`, or `false`. Controls the query chip under the title                                                                                                                                                                                                  | `show`     |
| `sort:`           | `fixed`, `count-desc`, `count-asc`, or `label`. Priority, state, and date buckets default to `fixed` (urgency order); keyword and tag default to `count-desc`; blocked defaults to `label`                                                                                   | —          |
| `show-empty:`     | `show`, `hide`, `true`, or `false`. When enabled, groups with zero tasks are shown at `0` instead of being omitted                                                                                                                                                           | `hide`     |
| `max-groups:`     | A positive integer. Truncates long tag/keyword lists and appends an "N more" footer                                                                                                                                                                                          | `8`        |
| `color:`          | `semantic` or `mono`. Semantic maps each attribute to its theme color (High red, overdue red, completed green, …); `mono` collapses all fills to accent steps                                                                                                                | `semantic` |
| `collapse:`       | `true` or `false`. Starts the card collapsed behind its header (same option and behavior as embedded task lists). Requires either `title:` to be set or `show-query: true`                                                                                                   | `false`    |
| `heatmap-window:` | Number of weeks for the heatmap window, 4–52. The heatmap's first column follows the plugin's **Week starts on** setting (Monday or Sunday)                                                                                                                                  | `26`       |

Lines starting with `#` inside the block are treated as comments.

### Interpolated values

The `search:` query supports the same Obsidian-template-style placeholders as
embedded task lists, resolved against the note containing the card:
<code v-pre>{{title}}</code> (file name without extension), <code v-pre>{{folder}}</code> (immediate parent folder
name), <code v-pre>{{folderPath}}</code> (vault-relative parent folder path), <code v-pre>{{date}}</code> (today,
default `YYYY-MM-DD` or a Moment.js format via <code v-pre>{{date:YYYY-MM-DD}}</code>), and
<code v-pre>{{time}}</code> (current time, default `HH:mm` or a format via <code v-pre>{{time:HH:mm}}</code>).

````txt
```todoseq-dashboard
search: path:{{folderPath}} scheduled:{{date}}
```
````

Values are inserted verbatim — quote a multi-word value (<code v-pre>file:"{{title}}"</code>).
Unknown placeholders and format suffixes on non-date/time placeholders are
searched literally. Date/time resolve at render time, the card follows file
renames/moves, and a resolved value that breaks the query's syntax (a bare
`path:` at the vault root, an unbalanced parenthesis or quote) renders as an
empty card with no error message.

## Grouping

- **priority** — High / Medium / Low / None, from the task's `[#A]`/`[#B]`/`[#C]` token
- **state** — Active / Inactive / Waiting / Completed, using your
  [keyword settings](/settings) (never hardcoded). Archived tasks are excluded
  from dashboards (same as the Task List and vault scan) — they are styled in
  notes but do not appear in card counts or groups, and no "Archived" group is
  emitted, even with `show-empty: show`.
- **keyword** — one column per task state actually present in the matched tasks
- **tag** — one group per tag. Tags can overlap, so column sums may exceed the
  card total; the header total explains this in its tooltip. The `#A`/`#B`/`#C`
  priority tags are excluded. A **No tags** group with the `tag:none` filter
  counts the matched tasks that carry no tags; it is omitted when every
  matched task is tagged
- **scheduled** / **deadline** — five buckets in urgency order: Overdue,
  Due today, Next 7 days, Later, No date. Clicking a bucket opens the Task
  List with the matching date filter
- **blocked** — Blocked and Unblocked, using the task's derived `BLOCKER`
  status. Clicking either bucket opens the Task List with `blocked:true` or
  `blocked:false` composed with the card's search. `show-empty` can keep a
  zero-count bucket visible

## Display Forms

Each form has an example below.

- **bar** — the default: one row per group with a color swatch, label, and a
  track filled proportionally to the largest group
- **column** — centered columns with the count above a rounded bar
- **donut** — an SVG ring with a legend; both slices and legend rows are
  clickable
- **tiles** — a responsive grid of tiles with the count in the group color
- **heatmap** — a GitHub-style calendar of upcoming due work (requires
  `group-by: scheduled` or `deadline`). Past days are dimmed, today is
  outlined, and each day is clickable. The first column follows the plugin's
  **Week starts on** setting. Use `heatmap-window:` to control how
  many weeks ahead are shown
- **strip** — a compact headerless row of pills (color dot, label, count),
  with the query chip inline — fits a daily note or a narrow pane. Cannot be
  combined with `title:` or `collapse:`

Cards update automatically when tasks change anywhere in the vault — from the
editor, the Task List, other pages, or
[auto-archive](/auto-archive). When only counts change, the card patches its
numbers in place instead of redrawing, so hover, focus, and scroll survive.

On narrow panes and phones the layout adapts: labels truncate, the donut
legend drops below the ring, tiles wrap, and the heatmap scrolls horizontally.

## Examples

State pipeline as a donut:

````txt
```todoseq-dashboard
search: tag:work
group-by: state
display: donut
title: Work pipeline
```
````

![TODOseq work pipeline donut](./assets/todoseq-dashboard-example-donut.png){.ts-img-wide .ts-img-dark}
![TODOseq work pipeline donut](./assets/todoseq-dashboard-example-donut-light.png){.ts-img-wide .ts-img-light}

Scheduled workload as tiles:

````txt
```todoseq-dashboard
group-by: scheduled
display: tiles
title: Scheduled workload
show-empty: show
```
````

![TODOseq scheduled workload tiles](./assets/todoseq-dashboard-example-tiles.png){.ts-img-wide .ts-img-dark}
![TODOseq scheduled workload tiles](./assets/todoseq-dashboard-example-tiles-light.png){.ts-img-wide .ts-img-light}

Upcoming deadlines heatmap:

````txt
```todoseq-dashboard
group-by: deadline
display: heatmap
heatmap-window: 12
title: Due dates — next 3 months
```
````

![TODOseq deadlines heatmap](./assets/todoseq-dashboard-example-heatmap.png){.ts-img-wide .ts-img-dark}
![TODOseq deadlines heatmap](./assets/todoseq-dashboard-example-heatmap-light.png){.ts-img-wide .ts-img-light}

Compact strip inline in a project note:

````txt
```todoseq-dashboard
search: tag:project
group-by: priority
display: strip
```
````

![TODOseq compact priority strip](./assets/todoseq-dashboard-example-strip.png){.ts-img-wide .ts-img-dark}
![TODOseq compact priority strip](./assets/todoseq-dashboard-example-strip-light.png){.ts-img-wide .ts-img-light}

## Render lifetime

A dashboard belongs to the Markdown render that produced it. Closing the note or switching modes releases it, so later task changes no longer update a hidden card, and overlapping refreshes commit only the newest result.
