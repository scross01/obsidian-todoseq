# Search Functionality

The search field filters tasks across the vault as you type. This page covers the syntax, from plain words to prefixed and boolean queries.

![Search Options](./assets/todoseq-search-options-menu.png){.ts-img-detail .ts-img-dark}
![Search Options](./assets/todoseq-search-options-menu-light.png){.ts-img-detail .ts-img-light}

## Basic Search

### Search Field Overview

The search field is located in the Task List toolbar and provides live filtering as you type. Basic search matches the entered text against the task text, the task's `DESCRIPTION:` line, the file path, and the filename. Matching uses the displayed text as well as the raw line: typing the words you see still matches when a priority token or footnote reference sat between them, and the literal marker text remains searchable. A trailing block anchor such as `^todoseq-abc123` is the task's identity, not its content, so it is not matched. For example, searching `todoseq` does not find every task that has a generated anchor.

Results follow live edits. Moving a task under a different heading or renaming its note updates `heading:` matches without a manual rescan.

### Accents and Language-Specific Letters

By default, search ignores accents and a few Latin letters that have no plain
ASCII spelling, on **both** the query and the task text. `cafe` finds `café`,
`lodz` finds `Łódź`, and `strasse` finds `Straße`. The same works in reverse:
typing `café` finds a task that says `cafe`.

| You can type | It also matches    |
| ------------ | ------------------ |
| `o`          | `ó`, `ö`, `ø`, `ǿ` |
| `l`          | `ł`                |
| `d`          | `đ`, `ð`           |
| `h`          | `ħ`                |
| `i`          | `ı`, `İ`           |
| `ss`         | `ß`, `ẞ`           |
| `ae`         | `æ`                |
| `oe`         | `œ`                |
| `th`         | `þ`                |

Composed and decomposed spellings compare alike: `café` typed with one
pre-composed character matches `cafe` plus a combining accent. The folding
applies to unprefixed tasks and phrases, `content:`, `description:`, `heading:`,
`file:`, `path:` segments, tag text, literal `state:` values, unquoted property
keys and string values, and the autocomplete list. Matching remains
case-insensitive as before; the A/a toolbar toggle turns **all** of this off and
restores exact original spelling and case. Quoted property values are always
exact and are not folded.

This first release covers Latin accents and the letters listed above. It does
not remove Greek, Cyrillic or Arabic marks, does not strip kana voicing marks,
and does not transliterate between scripts; those characters still compare
exactly apart from Unicode canonical equivalence. It is not a fuzzy search.

Folding can make two previously distinct spellings match the same query. That is
intended, and each task, tag, state or property key keeps its original spelling
in the results and in the note.

Searching without a prefix looks in the task line _and_ its description, so a task can match on either:

```txt
format
```

```markdown
TODO check the document format

TODO release the presentation
DESCRIPTION: updated document format presentation
```

Both tasks match, because `format` appears in the first task's line and in the second task's description. To search the task line only, or the description only, use the `content:` and `description:` prefixes respectively.

### Search Shortcuts

**Focus Search Field:**

Press `/` to focus the search field (unless already typing in another input).

**Clear Search:**

Press `Escape` to clear the current search and remove focus.

**Toggle Case Sensitivity:**

Click the "A/a" button in the toolbar to toggle case-sensitive matching.

## Advanced Search Syntax

Queries can combine terms with boolean logic and grouping.

### Exact Phrase Search

Use double quotes to search for exact phrases:

```txt
"write documentation"
```

This will only match tasks containing the exact sequence "write documentation".
The phrase must be a complete word sequence: `"star"` matches `star` but not
`starfish`. Boundaries are Unicode-aware, so `"東京"` matches an isolated `東京`
but not `東京都`, and `"C++"` matches only isolated `C++` — punctuation is
literal. Prefix values remain substrings: `content:"東京"` still finds
`東京都`.

In the default mode the phrase is folded like any other search text. In strict
mode it keeps original spelling and case. Because the boundary rule is not
ASCII-based, strict mode now distinguishes `"café"` from `cafés` instead of
treating the accented letter as a word separator.

### OR Logic

Use `OR` or `or` to match either term (case doesn't matter):

```txt
meeting OR call
```

This will match tasks containing "meeting" OR "call". To search for the literal word `or` or `and` in task text, quote it (`"or"`) — unquoted it is treated as an operator.

### AND Logic (Implicit)

Multiple terms without operators use implicit AND:

```txt
meeting work
```

This will match tasks containing BOTH "meeting" AND "work". An explicit `AND` or `and` works identically: `meeting AND work`.

### Exclusion (NOT Logic)

Use `-` to exclude terms:

```txt
meeting -personal
```

This will match tasks containing "meeting" but NOT "personal".

### Grouping with Parentheses

Use parentheses for complex expressions:

```txt
(meeting OR call) -personal
```

This will match tasks containing "meeting" OR "call" but NOT "personal".

### Multiple Exclusions

You can exclude multiple terms:

```txt
project -personal -home
```

This will match tasks containing "project" but excluding both "personal" and "home".

### Advanced Search Examples

```txt
"send email" (projectX OR projectY) -external
```

Find "send email" tasks that mention either "projectX" or "projectY" but exclude "external".

```txt
(meeting OR call) project -weekend
```

Find project-related meetings or calls that don't mention "weekend".

```txt
work (home OR office) -phone
```

Find work tasks related to home or office, excluding phone related ones.

## Search Filters

TODOseq supports filter keywords similar to Obsidian's general vault search for targeted searching.
Embedded task lists and dashboards interpolate placeholders (<code v-pre>{{title}}</code>,
<code v-pre>{{folder}}</code>, <code v-pre>{{date}}</code>, …) into their search queries — see
[embedded task lists](/embedded-task-lists) and [dashboards](/dashboards). The
Task List's own search bar does not interpolate.

### Invalid Query Handling

Queries with structural errors (unbalanced parentheses, a dangling `OR`, an unknown `priority:` or `blocked:` value, or a calendar-invalid date like `scheduled:2026-02-30`) show an error message instead of silently returning no results. Open-ended values — paths, filenames, tags, content, state keywords, quoted phrases — are not validated, because matching nothing is a legitimate outcome for them. Embedded blocks have no error surface, so they render an invalid resolved query (e.g. a bare `path:` at the vault root) as an empty list — see the embedded docs.

### Available Prefix Filters

| Prefix         | Description                               | Example                     |
| -------------- | ----------------------------------------- | --------------------------- |
| `path:`        | Find tasks in specific file paths         | `path:Journal`              |
| `file:`        | Find tasks in files with matching names   | `file:meeting.md`           |
| `tag:`         | Find tasks containing specific tags       | `tag:urgent`                |
| `state:`       | Find tasks with specific states or groups | `state:active`              |
| `priority:`    | Find tasks with specific priorities       | `priority:high`             |
| `blocked:`     | Find blocked or unblocked tasks           | `blocked:true`              |
| `content:`     | Find tasks with specific content          | `content:project`           |
|                | _(the task line only)_                    |                             |
| `description:` | Find tasks by their DESCRIPTION: line     | `description:meeting notes` |
| `heading:`     | Find tasks under a matching heading       | `heading:Setup`             |
| `scheduled:`   | Find tasks with scheduled dates           | `scheduled:due`             |
| `deadline:`    | Find tasks with deadline dates            | `deadline:"this week"`      |
| `closed:`      | Find tasks by closed date                 | `closed:yesterday`          |
| `started:`     | Find tasks by start date                  | `started:today`             |
| `property:`    | Find tasks based on page properties       | `property:[type:Project]`   |

### Using Search Filters

Search filters can be used alone or combined with other search terms:

```txt
path:projects
```

Find all tasks in the "projects" folder.

```txt
file:meeting content:project
```

Find tasks with "project" in the task details only in files containing "meeting" in the file name.

```txt
state:TODO priority:high
```

Find high priority tasks that are in TODO state.

```txt
description:bank heading:finance
```

Find tasks whose `DESCRIPTION:` line mentions "bank" that live under a
heading containing "finance". `description:` never matches tasks without a
`DESCRIPTION:` line. `heading:` matches the nearest heading above the task
(text after the `#`s), so `heading:Setup` finds everything under any
`## Setup`-style section; tasks before the first heading never match.

These prefixes narrow a search to one field. A term with no prefix is broader
by design: it matches the task line _or_ the description, so `bank` in the
query above would also find a task whose `DESCRIPTION:` mentions "bank" while
its line says something else. Use `content:bank` when you want the task line
alone, and `description:bank` when you want the description alone.

The `state:` filter and state autocomplete suggestions follow the effective keyword configuration from settings. This includes custom keywords and advanced built-in overrides. Archived keywords are excluded from state search suggestions because archived tasks are not collected into the task index.

```txt
[type:Project]
```

Find tasks on pages marked as projects.

### Tasks Without Tags

Use `tag:none` to find tasks that have no tags at all:

```txt
tag:none
```

This is a search sentinel, not a literal `#none` tag, so a task tagged `#none`
does not match it. Search the literal tag with `tag:#none`; quoting the value
(`tag:"none"`) is still the sentinel, matching how `priority:none` and
`scheduled:none` behave. Negation composes as usual, so `-tag:none` finds tasks
that have at least one tag. The `tag:` autocomplete offers `none` alongside the
vault's existing tags.

Tags may contain multibyte characters and emoji, so `#🏠` and `#中文标签` count
as tags here and in the dashboard's tag groups.

### State Group Keywords

In addition to matching individual state keywords (e.g., `state:TODO`, `state:DOING`), the `state:` filter supports group keywords that match all tasks belonging to a keyword group. These group keywords are resolved dynamically based on your settings, so any custom keywords you have configured are included automatically.

| Group Keyword | Description                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| `active`      | Matches all active state keywords (default: NOW, DOING, IN-PROGRESS, plus any custom active keywords)         |
| `inactive`    | Matches all inactive state keywords (default: TODO, LATER, plus any custom inactive keywords)                 |
| `waiting`     | Matches all waiting state keywords (default: WAIT, WAITING, plus any custom waiting keywords)                 |
| `completed`   | Matches all completed state keywords (default: DONE, CANCELED, CANCELLED, plus any custom completed keywords) |

#### State Group Examples

```txt
state:active
```

Find all tasks in any active state (NOW, DOING, IN-PROGRESS, and any custom active keywords).

```txt
state:inactive priority:high
```

Find high priority tasks in any inactive state (TODO, LATER, and any custom inactive keywords).

```txt
-state:completed
```

Find all tasks that are not in a completed state. This is a convenient alternative to excluding each completed keyword individually.

```txt
state:active OR state:waiting
```

Find all tasks that are either active or waiting.

```txt
[type:Project] state:active deadline:"this week"
```

Find active tasks on project pages with deadlines this week.

Group keywords must be lowercase (`state:active`, `state:inactive`, `state:waiting`, `state:completed`). Using uppercase (e.g., `state:ACTIVE`) will perform a regular exact match against a task keyword named "ACTIVE" rather than matching the group. This ensures group keywords and individual task keywords never conflict.

## Date Filter Expressions

Dates can be filtered with the expressions below.

### Basic Date Expressions

| Expression   | Description                        |
| ------------ | ---------------------------------- |
| `overdue`    | Tasks that are past their deadline |
| `due`        | Tasks due today or overdue         |
| `today`      | Tasks due today                    |
| `tomorrow`   | Tasks due tomorrow                 |
| `this week`  | Tasks due this week\*              |
| `next week`  | Tasks due next week\*              |
| `this month` | Tasks due this month               |
| `next month` | Tasks due next month               |

\*Weeks start on Monday by default; this can be changed in the settings.

### Date Expression Examples

```txt
scheduled:today
```

Find tasks scheduled for today.

```txt
deadline:overdue
```

Find tasks with overdue deadlines.

```txt
scheduled:"this week"
```

Find tasks scheduled for the current week.

```txt
deadline:"next month"
```

Find tasks with deadlines in the next month.

```txt
started:today
```

Find tasks that were started today (entry into an active state).

```txt
started:"this week"
```

Find tasks started during the current week.

```txt
started:yesterday
```

Find tasks started yesterday.

> `started:` supports the same date expressions as `scheduled:` and `deadline:` (today, yesterday, this week, date literals, and ranges). Note that "overdue" is intentionally not supported for this prefix — the STARTED date records when work began, so "overdue" has no meaning for it.
>
> Tasks can also be _sorted_ by their STARTED and CLOSED dates in the Task List and embedded lists (`sort: started` / `sort: closed`).

### Next N Days Expression

```txt
scheduled:"next 7 days"
```

Find tasks scheduled in the next 7 days.

```txt
deadline:"next 14 days"
```

Find tasks with deadlines in the next 14 days.

## Date Range Syntax

Use `..` to specify date ranges. Both bounds are optional — omit one to
search "from a date onward" or "up to a date". A written day is included
in the range, and partial dates (`YYYY-MM` or `YYYY`) expand to the whole
month or year:

```txt
scheduled:2026-10-07..        # from October 7 onward
scheduled:..2026-12-31        # up to and including December 31
scheduled:2026-10..2026-12    # October 1 through December 31
```

### Comparison Operators for Dates

The four date prefixes (`scheduled:`, `deadline:`, `closed:`, `started:`)
also accept value-side comparison operators — `<`, `<=`, `>`, `>=` — with
their usual arithmetic boundary meaning (`<` excludes the day, `<=`
includes it), including partial dates:

```txt
scheduled:<2026-10-01         # scheduled before October 1
scheduled:>=2026-10           # scheduled in October or later
deadline:>2026-12-31          # due after the end of the year
closed:<=2026-06-30           # closed up to and including June 30
```

Operators and ranges express the same sets — pick whichever reads better:
`scheduled:<2026-10-01` equals `scheduled:..2026-09-30`, and
`scheduled:>=2026-10` equals `scheduled:2026-10..`.

### Date Range Examples

```txt
scheduled:2026-01-01..2026-01-31
```

Find tasks scheduled in January 2026.

```txt
deadline:2026-06-01..2026-06-30
```

Find tasks with deadlines in June 2026.

```txt
scheduled:2026-01-01..2026-03-31
```

Find tasks scheduled in Q1 2026.

### Combining Date Ranges with Other Filters

```txt
scheduled:2026-01-01..2026-01-31 priority:high
```

Find high priority tasks scheduled in January 2026.

```txt
deadline:2026-06-01..2026-06-30 state:TODO
```

Find TODO tasks with deadlines in June 2026.

## Closed Date Filter Expressions

The `closed:` prefix filters tasks by when they were marked as complete. It supports unique expressions tailored for completed tasks.

### Closed Date Expressions

| Expression    | Description                                 |
| ------------- | ------------------------------------------- |
| `today`       | Tasks closed today                          |
| `yesterday`   | Tasks closed yesterday                      |
| `last 7 days` | Tasks closed in the last 7 days (inclusive) |
| `last week`   | Tasks closed last calendar week\*           |
| `last month`  | Tasks closed last calendar month            |
| `this week`   | Tasks closed this week\*                    |
| `this month`  | Tasks closed this month                     |
| `none`        | Tasks that are not closed                   |

\*Weeks start on Monday by default; this can be changed in the settings.

### Closed Date Expression Examples

```txt
closed:today
```

Find tasks closed today.

```txt
closed:yesterday
```

Find tasks closed yesterday.

```txt
closed:"last 7 days"
```

Find tasks closed in the last 7 days.

```txt
closed:"last week"
```

Find tasks closed last calendar week.

```txt
closed:"this month"
```

Find tasks closed this month.

```txt
closed:none
```

Find tasks that are not yet closed.

### Closed Date Range Syntax

Use `..` to specify date ranges for closed dates — the same forms as
[scheduled/deadline ranges](#date-range-syntax) apply to all four date
prefixes, including one-sided ranges, comparison operators, and partial
months/years.

```txt
closed:2026-01-01..2026-01-31
closed:..2026-12-31
closed:>2026-06-30
```

Find tasks closed in January 2026, before 2027, or after June 30.

### Combining Closed Date with Other Filters

```txt
closed:"last 7 days" priority:high
```

Find high priority tasks closed in the last 7 days.

```txt
closed:2026-01-01..2026-01-31 state:DONE
```

Find tasks marked as DONE in January 2026.

## Priority Filter Values

TODOseq supports multiple ways to filter by priority.

| Value  | Description                    |
| ------ | ------------------------------ |
| `high` | High priority tasks (`[#A]`)   |
| `med`  | Medium priority tasks (`[#B]`) |
| `low`  | Low priority tasks (`[#C]`)    |
| `A`    | Short form for high priority   |
| `B`    | Short form for medium priority |
| `C`    | Short form for low priority    |
| `none` | Tasks without priority         |

Other values (for example `priority:urgent` or `priority:p1`) are rejected with an error instead of silently matching nothing — `medium` is also accepted as a synonym of `med`.

### Priority Filter Examples

```txt
priority:high
```

Find high priority tasks.

```txt
priority:med -state:DOING
```

Find medium priority tasks excluding those in DOING state.

```txt
priority:a OR priority:b
```

Find high or medium priority tasks.

```txt
priority:none
```

Find tasks without priority assignments.

## Blocked Filter

Use `blocked:true` for incomplete tasks that are waiting on a dependency, and `blocked:false` for tasks that are actionable: no dependencies, all dependencies complete, or already completed. The values are lowercase and must be exactly `true` or `false`; uppercase, quoted, empty and other values are rejected.

```txt
blocked:true
```

Find tasks waiting on a dependency.

```txt
state:TODO blocked:false
```

Find actionable TODO tasks.

```txt
-blocked:true priority:high
```

Find high-priority tasks that are not blocked.

Blocked status comes from `BLOCKER` references and is derived, never written to the note. Missing, ambiguous, excluded or temporarily unvalidated dependencies count as blocked while the task is incomplete. Completing a blocker releases its dependents immediately. See [Task Dependencies](/task-dependencies) for the reference rules.

## Property Search

Tasks can be found by the frontmatter properties of their notes.

### Basic Property Search

To search for tasks on pages with a specific property, use brackets with the property name and value separated by a colon. For example, to find all tasks on pages marked as a "Project", you would use `[type:Project]`. The property name and value are separated by a colon within the brackets. You can use quotes around either the property name or value for exact matching. Without quotes, the search matches partially and folds accents and the Latin letters listed under [Accents and Language-Specific Letters](#accents-and-language-specific-letters); every spelling of the key that folds to the query is included.

```txt
[type:Project]
```

This syntax is consistent with Obsidian's native property search format, making it familiar if you've used Obsidian's property search before. The quotes are optional but recommended for exact matching.

### Key-Only Search

You can also search for pages that have a specific property regardless of its value. Use `[type:]` or just `[type]` to find all pages with the `type` property set. Use it to list tasks on pages of one category, whatever their status.

```txt
[type:]
```

This will match all pages that have a `type` property, whether it's set to "Project", "Personal", "Note", or any other value.

### Exact vs Partial Matching

By default, property searches match partially. The search `[type:ject]` would match "Project" because "ject" is contained within "Project". For exact matching, use quotes around the value: `[type:"Project"]`. This will only match pages where the property value is exactly "Project".

```txt
[type:"Project"]
```

Exact matching is case sensitive, while partial matching is case insensitive by default. You can also toggle case sensitivity using the A/a button in the toolbar. A quoted key selects that exact key spelling and bypasses the folded key comparison, so `["Résumé":cafe]` uses the literal `Résumé` key while its unquoted value still matches `Café` partially. Quoted values stay exact and are never folded, even when the global matching is case-insensitive; like a quoted key, they also select the key spelling exactly, so `[place:"Other"]` does not match a `Place` key.

### Negation

You can exclude pages with specific properties using the minus sign. For example, `-[type:Personal]` will exclude all pages where the type property is "Personal".

```txt
-[type:Personal]
```

### Null Values

Use `[type:null]` for an actual null value, `[type:"null"]` for the literal
text `null`, and `[type:""]` for an exact empty string. These are three
different filters. `[type]` and `[type:]` are presence checks and include empty
strings, empty arrays and null, but exclude pages without the key.

```txt
[type:null]
```

This matches pages where the `type` property is null. It does not match a page
whose value is the text `null` or an empty string.

### OR Operator

You can combine multiple values using the OR operator within a property search. For example, `[status:Draft OR Published]` will match pages where the status is either "Draft" or "Published".

```txt
[status:Draft OR Published]
```

This allows you to search for tasks across multiple related categories without needing separate searches.

### Type-Aware Comparisons

For numeric properties, you can use comparison operators like `>`, `<`, `>=`, and `<=`. For example, `["size":>100]` matches pages where the size property is greater than 100.

```txt
["priority":>5]
```

This type-aware comparison works with numeric values and allows for more precise filtering based on quantitative properties.

### Date Property Comparisons

Comparison operators also work with date properties, enabling you to filter tasks based on page property date ranges. You can use `>`, `<`, `>=`, and `<=` with dates in `YYYY-MM-DD` format to find tasks with dates before or after a specific point in time. The same operators now also work directly on the task date fields — see [Comparison Operators for Dates](#comparison-operators-for-dates).

A property stored with a time — such as a _Date & time_ property written
`2026-02-06T09:30` — is compared by its date; the time of day is ignored.
Date text in a local format such as `06/02/2026` is not parsed, because
TODOseq cannot tell day-first from month-first.

```txt
[deadline:>2026-01-15]
```

This finds tasks on pages with a deadline property after January 15, 2026. Similarly, `[created:<2026-01-01]` would find tasks created before the start of 2026.

### Checkbox (Boolean) Property Search

Boolean properties can be searched using `true` and `false` values.

```txt
[published:true]
```

This finds tasks on pages where the published property is set to true. Conversely, `[active:false]` would find tasks on pages where the active property is explicitly set to false.

### Array Property Matching

When a property contains multiple values (an array or list), the search will match if any element in the array matches your search term. For example, if a page has `tags: [work, urgent]`, both `[tags:work]` and `[tags:urgent]` will match that page.

```txt
[tags:work]
```

This finds tasks on pages where "work" appears anywhere in the tags array.

### Property Search Cache

TODOseq indexes properties across the vault, so a property search works even for notes that have not been opened recently. The index updates as files change.

## Combining Search Techniques

Prefixes, phrases and boolean operators can be combined in one query.

### Complex Query Examples

```txt
path:projects tag:urgent priority:high scheduled:"this week"
```

Find urgent, high priority tasks scheduled for this week in the projects folder.

```txt
(file:meeting OR file:notes) content:project state:TODO -tag:blocked
```

Find TODO project tasks in meeting or notes files, excluding tasks with the #blocked tag.

```txt
"code review" (state:TODO OR state:DOING) deadline:"next 7 days"
```

Find code review tasks that are TODO or DOING with deadlines in the next 7 days.

```txt
path:work/ scheduled:2026-01-01..2026-01-31 priority:A OR priority:B
```

Find high or medium priority tasks scheduled in January 2026 in the work folder.

```txt
[type:Project] (state:TODO OR state:DOING) -[status:Blocked]
```

Find TODO or DOING tasks on project pages, excluding those with blocked status.

```txt
[type:Project] state:active deadline:"this week"
```

Find all active tasks on project pages with deadlines this week.

```txt
-state:completed priority:high scheduled:"this week"
```

Find high priority tasks scheduled this week that are not yet completed.

## Saved Searches

Saved searches let you save frequently used search queries along with their view settings as named presets. This allows you to quickly switch between custom views like "Agenda", "Overdue", or "Active" with a single click.

### What Gets Saved

A saved search captures the complete view configuration:

- **Name** - a label for the search (e.g., "Today", "Overdue", "Active")
- **Search query** - the full search string
- **View mode** - optional override (show all / sort completed last / hide completed)
- **Sort method** - optional override (scheduled / deadline / priority / urgency / etc.)
- **Future task sorting** - optional override (show / show upcoming / sort to end / hide)
- **Match case** - optional override (on / off)

When a saved search has optional settings, those override the current view settings when applied. If a setting is not specified in the saved search, the current global setting is used.

When a saved search has optional settings, those override the current view settings when applied. If a setting is not specified in the saved search, the current global setting is used.

### Default Presets

TODOseq ships with three default saved searches:

| Name    | Query              | Sort           | View Mode      | Future Tasks |
| ------- | ------------------ | -------------- | -------------- | ------------ |
| Today   | `scheduled:today`  | Scheduled date | Hide completed | Hide         |
| Overdue | `deadline:overdue` | Deadline date  | Hide completed | Hide         |
| Active  | `state:active`     | Urgency        | Sort to end    | Hide         |

Default presets are fully editable and deletable, just like user-created saved searches.

### Saving a Search

1. Type a search query in the search bar and adjust the view settings (sort, view mode, future tasks, match case) to your liking
2. Click the **bookmark icon** that appears in the search input area
3. Enter a name for the search in the dialog that opens
4. Optionally adjust the match case setting in the dialog (On / Off / Use current setting)
5. Click **Save**

The bookmark icon only appears when the search input is non-empty. If the current search matches an existing saved search, clicking the bookmark icon opens the edit dialog instead.

### Applying a Saved Search

1. Open the search dropdown by clicking on or focusing the search input
2. Find the **Saved Searches** section in the dropdown
3. Click on a saved search name to apply it

When a saved search is applied:

- The search query is set in the search input
- View mode, sort method, and future task settings are applied if specified
- The list immediately re-renders with the saved configuration

### Editing a Saved Search

1. Open the search dropdown
2. Hover over a saved search to reveal the **edit** (pencil) icon
3. Click the edit icon to open the edit dialog
4. Modify the name, query, or any of the settings (including match case)
5. Click **Save changes**

### Deleting a Saved Search

There are two ways to delete a saved search:

**From the dropdown:**

1. Open the search dropdown
2. Hover over a saved search to reveal the **delete** (trash) icon
3. Click the delete icon

**From the edit dialog:**

1. Open the edit dialog for the saved search (click the pencil icon in the dropdown, or click the bookmark icon when the search input matches a saved search)
2. Click the **Delete** button
3. Confirm the deletion

### Saving from Search History

Each search history item has a small **bookmark icon** that appears on hover. Clicking it opens the save dialog with the history query pre-filled, making it easy to promote a recent search to a saved preset.

### Visual Indicator

When viewing a saved search, the bookmark icon in the search bar is highlighted in the accent color, and the saved search name appears as a label near the search input. This helps you know when you're viewing a saved preset.

### Clearing a Saved Search

Pressing Escape or clicking the clear button exits the saved search view, just like clearing any search. The visual indicator disappears and the view returns to default.

## Search Logic and Behavior

### Search Matching Rules

1. **Case Sensitivity**: Off by default, toggle with A/a button
2. **Accents**: Ignored in the default mode, including the Latin letter mappings above; the A/a toggle restores exact spelling
3. **Whitespace**: Multiple spaces are treated as single space
4. **Punctuation**: Most punctuation is treated as literal characters
5. **Order**: Search terms can appear in any order in results
6. **Proximity**: Terms don't need to be adjacent unless using quotes

## Property changes and collection views

Editing only a note's properties changes what property filters match without changing any task. Once the property index has processed a batch of such edits, the Task List, embedded task lists and dashboard cards re-run their property queries, so filtered results update without an edit to the task itself.

## Property matching details

Property filters use one matching contract for the fast index and the metadata fallback. An unquoted value matches partially and ignores case, across every spelling of the key, so `[type:ject]` finds `Project` and `[type:Project]` also finds `project` and `Project backlog`. Quoting a value makes it exact and case-sensitive, and ignores whitespace before the quote: `[type: "Project"]` matches only the exact value `Project`.

`[type]` and `[type:]` ask whether the key exists. They include keys whose value is empty, an empty array or null, and exclude notes without the key. `[type:null]` matches an actual null value, `[type:"null"]` matches that literal text, and `[type:""]` matches an exact empty string; the three are not conflated. Numeric and boolean values stay typed, so `[size:1]` does not match `12`.

Unquoted values fold accents on both sides, so `[place:lodz]` finds `Łódź`,
while `[place:"lodz"]` does not. Unquoted keys fold too: `[résumé:cafe]`
searches the `résumé` and `resume` keys and finds the value `Café`. Quoting the
key (`["résumé":cafe]`) restricts the search to that spelling. The fast index
and the metadata fallback use this same contract, in the Task List, embedded
task lists and dashboard cards.

## Combining filters and errors

Adjacent terms and explicit `AND` bind more tightly than `OR`, so `alpha OR beta gamma` means `alpha OR (beta gamma)`. Use parentheses to change that grouping. A date range stays attached to the field it follows, so `state:TODO scheduled:2026-01-01..2026-12-31` filters on both `state` and the scheduled range.

Queries must be structurally complete. A stray closing parenthesis, an unclosed parenthesis or quote, or a dangling operator is reported as an invalid query instead of being silently ignored or reduced to the text before it. A complete query that simply matches nothing is still a valid empty result. The Task List shows the validation message and clears it when the query is corrected.
