# Embedded Task Lists

A `todoseq` code block renders a filtered, sorted task list inside a note. The list stays live and updates as tasks change.

![TODOseq embedded task list](./assets/todoseq-editor-embedded-tasklist.png){.ts-img-full .ts-img-dark}
![TODOseq embedded task list](./assets/todoseq-editor-embedded-tasklist-light.png){.ts-img-full .ts-img-light}

## Basic Usage

To create an embedded task list, use a code block with the `todoseq` language:

Embedded task rows render with the checkbox vertically aligned with the task keyword in both the editor and Reader view; a dependency lock or warning marker sits between the checkbox and keyword on the same line. Keywords in embedded lists are intentionally uncolored — active rows use normal text ink and completed rows use muted ink, including a muted priority badge — so an embedded list reads as reporting rather than a second capture surface.

````txt
```todoseq
search: tag:phoenix
sort: urgency
title: Phoenix Tasks
```
````

The block above matches every task tagged `#phoenix`, orders them by urgency, and renders under the heading "Phoenix Tasks". Only `search` is required — `sort` and `title` are optional, and every option is covered below.

![TODOseq embedded task list example](assets/todoseq-embedded-list-example.png){.ts-img-wide .ts-img-dark}
![TODOseq embedded task list example](assets/todoseq-embedded-list-example-light.png){.ts-img-wide .ts-img-light}

## Code Block Parameters

The parameters below decide which tasks the block shows.

| Parameter                             | Description                                                                                                                                                                                                    | Default                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `search:`                             | Any valid search string (see [search](/search.html))                                                                                                                                                           | all tasks                                                           |
| `title:`                              | Adds a custom title displayed above the task list                                                                                                                                                              | —                                                                   |
| `sort:`                               | One of `filepath`, `scheduled`, `deadline`, `closed`, `priority`, `urgency`, or `keyword`                                                                                                                      | `filepath`                                                          |
| `limit:`                              | Set the display limit to restrict the number of results shown                                                                                                                                                  | —                                                                   |
| `show-completed:`                     | One of `show`, `hide`, or `sort-to-end`. Controls how completed tasks are displayed (`completed:` is an alternative alias)                                                                                     | `show`                                                              |
| `show-file:`                          | `show`, `hide`, `true`, or `false`. Controls whether to show the source file info column (responsive layout)                                                                                                   | `show`                                                              |
| `show-future:`                        | One of `show-all`, `show-upcoming`, `hide`, or `sort-to-end`. Controls how future-dated tasks are displayed (`future:` is an alternative alias)                                                                | `show-all`                                                          |
| `show-query:`                         | `show`, `hide`, `true`, or `false`. Controls whether to show the search query and filter parameters in the header                                                                                              | `show`                                                              |
| `wrap-content:`                       | `true`, `false`, `wrap`, `truncate`, or `dynamic`. Controls whether task text wraps to multiple lines or truncates with ellipsis. When wrap is enabled, file info moves to a new row with full filename        | `dynamic` (responsive — truncates on wide screens, wraps on mobile) |
| `show-scheduled-date:`                | `show`, `hide`, `true`, or `false`. Controls whether to show inline scheduled date badges on incomplete tasks                                                                                                  | `hide`                                                              |
| `show-deadline-date:`                 | `show`, `hide`, `true`, or `false`. Controls whether to show inline deadline date badges on incomplete tasks                                                                                                   | `hide`                                                              |
| `collapse:`                           | `true` or `false`. When enabled, the task list is collapsible with a chevron toggle. Requires either `title:` to be set or `show-query: true`                                                                  | `false`                                                             |
| `upcoming-period:`                    | A positive number. Controls how many days ahead tasks are considered "upcoming" when using `show-future: show-upcoming`                                                                                        | global **Upcoming period** setting                                  |
| `scheduled-warning-period:`           | A non-negative number. Tasks appear this many days after their scheduled date                                                                                                                                  | global **Scheduled delay** setting                                  |
| `deadline-warning-period:`            | A non-negative number. Tasks appear this many days before their deadline                                                                                                                                       | global **Deadline advance notice** setting                          |
| `skip-scheduled-warning-if-deadline:` | `true` or `false`. Overrides the global **Ignore Scheduled Delay When Deadline Is Set** setting for this code block                                                                                            | global setting                                                      |
| `skip-deadline-warning-if-scheduled:` | `true` or `false`. Overrides the global **Ignore Deadline Advance Notice When Scheduled Is Set** setting for this code block                                                                                   | global setting                                                      |
| `show-description:`                   | `show`, `hide`, `true`, or `false`. Controls how task descriptions are displayed: `show` displays the icon and description text, `hide` displays only the icon (`true` maps to `show`, `false` maps to `hide`) | `hide`                                                              |

Example:

````txt
```todoseq
search: file:Project1 OR tag:project1
sort: filepath
show-completed: hide
show-future: show-upcoming
limit: 5
title: Project Tasks
show-query: show
```
````

### Search Query

The `search:` parameter accepts any valid TODOseq search query:

````txt
```todoseq
search: tag:project1 AND content:"example"
```

```todoseq
search: state:TODO OR state:DOING
```

```todoseq
search: priority:high AND scheduled:due
```
````

#### Interpolated values

The `search:` query supports Obsidian-template-style placeholders that resolve
against the note containing the block. This makes a block portable: the same
block works in every note, follows renames and moves automatically, and keeps
relative-date queries current.

| Placeholder                       | Resolves to                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ |
| <code v-pre>{{title}}</code>      | The containing note's file name, without extension                                                     |
| <code v-pre>{{folder}}</code>     | The immediate parent folder's name (empty at the vault root)                                           |
| <code v-pre>{{folderPath}}</code> | The vault-relative parent folder path, no trailing slash (empty at the vault root)                     |
| <code v-pre>{{date}}</code>       | Today's date (default `YYYY-MM-DD`) — or a Moment.js format via <code v-pre>{{date:YYYY-MM-DD}}</code> |
| <code v-pre>{{time}}</code>       | The current time (default `HH:mm`) — or a Moment.js format via <code v-pre>{{time:HH:mm}}</code>       |

````txt
```todoseq
search: file:{{title}}
```
````

````txt
```todoseq
search: path:{{folderPath}} scheduled:{{date}}
```
````

Values are inserted verbatim — no quoting, escaping, or trimming. A multi-word
value must be quoted: <code v-pre>file:"{{title}}"</code>. Unquoted, it splits into multiple
search terms. Unknown placeholders (e.g. <code v-pre>{{prop:key}}</code>) and format suffixes on
non-date/time placeholders (e.g. <code v-pre>{{title:x}}</code>) are left as literal text and
searched as-is.

Date/time placeholders resolve at render time, so a <code v-pre>{{date}}</code> query stays
current as the block re-runs on task changes. Put them in date filters:
<code v-pre>scheduled:{{time}}</code> resolves to a time string the date filters can never
match, so it silently returns nothing. Format suffixes pass through to Moment.js
verbatim, so a typo'd format yields a value that matches nothing too.

The header query chip shows the **resolved** query — the <code v-pre>{{...}}</code> placeholders
are already replaced — not the raw block text. A resolved value that breaks the
query's syntax (a bare `path:` at the vault root, an unbalanced parenthesis or
quote from an unquoted multi-word title) is rejected by the search grammar and
renders as an empty list with no error message. Avoid folder placeholders in
notes at the vault root.

### Sort Method

The `sort:` parameter controls how tasks are ordered. Valid options are:

- `filepath` - Sort by file path (default)
- `scheduled` - Sort by scheduled date
- `deadline` - Sort by deadline date
- `closed` - Sort by closed date (when the task was completed)
- `started` - Sort by started date (when work began)
- `priority` - Sort by priority (high → low)
- `urgency` - Sort by urgency score (high → low)
- `keyword` - Sort by keyword state groups

Example:

````txt
```todoseq
search: scheduled:today
sort: priority
```
````

Another example: completed tasks sorted by their CLOSED date, so the most
recently finished tasks come first.

````txt
```todoseq
search: state:completed
sort: closed
```
````

### Completed Tasks

The `show-completed:` parameter controls how completed tasks are displayed. This overrides the global "Completed tasks" setting:

- `show` - Show all completed tasks (default)
- `hide` - Hide completed tasks
- `sort-to-end` - Sort completed tasks to the end of the list

> **Note:** `completed:` is an alternative alias for `show-completed:` and works the same way.

````txt
```todoseq
search: scheduled:due OR deadline:due OR priority:high
show-completed: sort-to-end
```
````

### Future Tasks

The `show-future:` parameter controls how future-dated tasks are displayed. This overrides the global "Future dated tasks" setting:

- `show-all` - Show all future tasks (default)
- `show-upcoming` - Show only upcoming tasks (within 7 days)
- `hide` - Hide all future tasks
- `sort-to-end` - Sort future tasks to the end of the list

> **Note:** `future:` is an alternative alias for `show-future:` and works the same way.

````txt
```todoseq
search: tag:project1
show-future: show-upcoming
```
````

### Limit Results

The `limit:` parameter limits the number of tasks displayed:

````txt
```todoseq
search: file:Project1 OR tag:project1
limit: 10
```
````

### Show File Info

The `show-file:` parameter controls whether to display the source file information column:

- `true` or `show` - Show file info (default, responsive layout)
- `false` or `hide` - Always hide file info

````txt
```todoseq
search: tag:project1
show-file: false
```
````

### Title

The `title:` parameter adds a custom title displayed above the task list:

````txt
```todoseq
search: tag:urgent
sort: priority
title: Urgent Tasks
```
````

The title appears at the top of the embedded task list, above the search query and other parameters.

### Show Query Header

The `show-query:` parameter controls whether the search query and filter parameters are displayed in the header:

- `true` or `show` - Show the query header (default)
- `false` or `hide` - Hide the query header

Useful for a cleaner header, especially with a title:

````txt
```todoseq
search: tag:urgent
sort: priority
title: Urgent Tasks
show-query: false
```
````

When `show-query: false` is set without a `title:`, the task list will display without any header at all.

### Wrap Content

The `wrap-content:` parameter controls how task text is displayed when it exceeds the available width:

- `dynamic` - Responsive mode (default): truncates on wide screens, wraps on narrow/mobile screens (≤480px)
- `false` or `truncate` - Always truncate task text with ellipsis
- `true` or `wrap` - Always wrap task text to multiple lines

When wrapping is enabled (either always or dynamically on narrow screens), the file information moves to a new row below the task text and displays the full filename without truncation.

````txt
```todoseq
search: tag:project1
wrap-content: true
```
````

`dynamic` is the default. To always truncate:

````txt
```todoseq
search: tag:project1
wrap-content: false
```
````

### Show Scheduled Date

The `show-scheduled-date:` parameter controls whether an inline scheduled date badge is displayed on incomplete tasks:

- `true` or `show` - Show scheduled date badges
- `false` or `hide` - Hide scheduled date badges (default)

````txt
```todoseq
search: tag:project1
show-scheduled-date: true
```
````

When enabled, a calendar icon with the scheduled date appears inline after the task text. In truncated mode, the badge is shown inline; in wrap mode, a "Scheduled: date" row appears below the task text. Both scheduled and deadline can be shown simultaneously — when a task has both dates, only the earliest date badge is shown inline.

If a warning period is active on the scheduled date, a `→` arrow appears after the date, indicating the task is delayed (appears after the scheduled date).

### Show Deadline Date

The `show-deadline-date:` parameter controls whether an inline deadline date badge is displayed on incomplete tasks:

- `true` or `show` - Show deadline date badges
- `false` or `hide` - Hide deadline date badges (default)

````txt
```todoseq
search: priority:high
show-deadline-date: true
```
````

When enabled, a calendar icon with the deadline date appears inline after the task text. In truncated mode, the badge is shown inline; in wrap mode, a "Deadline: date" row appears below the task text. Both scheduled and deadline can be shown simultaneously — when a task has both dates, only the earliest date badge is shown inline.

If a warning period is active on the deadline date, a `<-` arrow appears after the date, indicating advance notice (task appears before the deadline).

### Show Closed Date

The `show-closed-date:` parameter controls whether a closed date badge is displayed on completed tasks:

- `true` or `show` - Show closed date badges on completed tasks
- `false` or `hide` - Hide closed date badges (default)

````txt
```todoseq
search: closed:"last 7 days"
show-closed-date: true
```
````

When enabled, a check-circle icon with the closed date appears inline after the task text for completed tasks. In truncated mode, the badge is shown inline; in wrap mode, a "Closed: date" row appears below the task text. This option only affects completed tasks — incomplete tasks will not display a closed date badge.

### Collapsible Task Lists

The `collapse:` parameter makes the task list collapsible, allowing you to save space in your notes:

- `true` - Task list starts collapsed with a chevron toggle
- `false` - Task list is always expanded (default)

The block starts collapsed, with a chevron and a footer counting the hidden tasks. Click the header to expand or collapse it.

> **Note:** The `collapse` option requires either a `title:` to be set OR `show-query: true`. This ensures there's a visible header to click for toggling.

````txt
```todoseq
title: My Tasks
collapse: true
search: tag:project1
sort: priority
```
````

Collapsed, the block is just its header and a count of what is hidden:

![A collapsible list collapsed, showing only its header and a matching task count](./assets/todoseq-embedded-collapse-collapsed.png){.ts-img-wide .ts-img-dark}
![A collapsible list collapsed, showing only its header and a matching task count](./assets/todoseq-embedded-collapse-collapsed-light.png){.ts-img-wide .ts-img-light}

Clicking the header rotates the chevron and reveals the list:

![The same collapsible list expanded, with the chevron rotated and the matching tasks shown](./assets/todoseq-embedded-collapse-expanded.png){.ts-img-wide .ts-img-dark}
![The same collapsible list expanded, with the chevron rotated and the matching tasks shown](./assets/todoseq-embedded-collapse-expanded-light.png){.ts-img-wide .ts-img-light}

### Warning Period Overrides

The warning period parameters override the global [warning period settings](settings.md#warning-periods) for one embedded list, so different views can use different visibility rules.

````txt
```todoseq
search: tag:project1
upcoming-period: 14
scheduled-warning-period: 3
deadline-warning-period: 5
```
````

You can also control the skip behavior per code block:

````txt
```todoseq
search: tag:urgent
skip-scheduled-warning-if-deadline: true
skip-deadline-warning-if-scheduled: false
```
````

> **Note:** When not specified, these parameters fall back to the global settings. See [Warning Period Settings](settings.md#warning-periods) for details on how these settings interact.

### Combined Parameters

You can combine multiple parameters:

````txt
```todoseq
search: (file:Project1 OR tag:project1) AND content:"example"
sort: priority
show-completed: hide
show-future: show-all
show-file: false
show-scheduled-date: true
show-deadline-date: true
limit: 10
```
````

## Visual Date Indicators

Rows with a scheduled or deadline date are tinted by urgency:

- **Overdue**: soft red
- **Due today**: warm orange
- **Within 7 days**: soft green
- **Later**: no tint

When a task has a warning period set, arrow indicators appear next to the date to provide additional context:

- **`→` (right arrow)** on scheduled dates — the task appears after the scheduled date (delayed notice)
- **`←` (left arrow)** on deadline dates — the task appears before the deadline (advance notice)

These arrows appear in both inline date badges (truncated/dynamic mode) and date info rows (wrap mode) when `show-scheduled-date:` or `show-deadline-date:` is enabled.

## Interactive Features

### Toggle Task State

Clicking the checkbox toggles the task between TODO and DONE, and the list refreshes from the file.

### Change Task State

Right-click on the task keyword to select the desired state. The task will be updated in the original file, and the embedded list will refresh automatically.

### Task Context Menu

Right-click anywhere on a task row to access additional actions through the context menu. The embedded task list uses the same [task context menu](task-list.md#task-context-menu) as the main Task List, including the scheduled-date and deadline shortcuts, priority selection, **Copy/Move to...** (today's daily note or any other note), **Copy ID**, **Copy anchor**, **Add copied link as blocker** and **Complete anyway**. The today rows require the Daily Notes core plugin to be enabled, and the migrate rows additionally require a migrated state keyword to be configured in settings.

### Navigate to Task

Click the task text to jump to it in its file.

**Simple click** reuses an existing tab or opens the note in the active pane.

**Shift-click** opens a new split pane.

**Ctrl/Cmd-click** opens a new tab.

In every case the cursor lands on the task's line.

## Error Handling

If no tasks are found or the search query is invalid:

![TODOseq embedded list no tasks found](./assets/todoseq-embedded-list-empty.png){.ts-img-wide .ts-img-dark}
![TODOseq embedded list no tasks found](./assets/todoseq-embedded-list-empty-light.png){.ts-img-wide .ts-img-light}

An invalid sort or filter option shows an error explaining what is wrong and how to fix it.

![TODOseq embedded task list errors](./assets/todoseq-embedded-list-error.png){.ts-img-dark}
![TODOseq embedded task list errors](./assets/todoseq-embedded-list-error-light.png){.ts-img-light}

## Virtual Content

Embedded task lists carry their own row indentation, so they render identically in Reading view, Live Preview, and inside [Virtual Content](https://github.com/Signynt/virtual-content) header or footer groups — with the same spacing between the list and any dashboard that follows it.

## See Also

If you want aggregated counts instead of the tasks themselves — workload by
state, priority, tag, or date bucket — see [Dashboards](/dashboards), which
uses the same search vocabulary with one-click drill-through into the Task
List.

## Render lifetime

An embedded list belongs to the Markdown render that produced it. When the note closes, switches reading modes, or is re-rendered, the list is released and stops receiving updates; a later task change updates only the lists currently on screen. If two refreshes overlap, only the newest result is shown.
