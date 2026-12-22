# Task List

The Task List collects every task TODOseq finds in your vault, with filters, sorting and quick actions.

![TODOseq with task list side panel](./assets/todoseq-editor-sidepanel-with-context-menu.png){.ts-img-full .ts-img-dark}
![TODOseq with task list side panel](./assets/todoseq-editor-sidepanel-with-context-menu-light.png){.ts-img-full .ts-img-light}

## Opening the Task List

### Automatic Opening

The Task List automatically opens in the right sidebar when the TODOseq plugin is first enabled. You can drag and drop the panel to reposition it within the Obsidian interface, such as moving to different panel locations or making it a floating window.

The list follows the vault. Edits, renames and deletions made in Obsidian — or outside it — update the list, and a task's current state is kept even when a background vault scan and a live edit land at the same time. Configured non-Markdown formats (Org notes, code comments) refresh live too; renaming one to an unsupported extension removes its tasks from the list.

### Ribbon

On mobile, TODOseq adds an `Open TODOseq` ribbon icon for opening the Task List. If the ribbon is hidden, turn on **Settings → Interface → Show ribbon**. The [Command Palette](#command-palette) command works whether or not the ribbon is visible. Phone chrome follows Obsidian's device mode, so a phone in landscape or with the keyboard open keeps the phone layout instead of switching to tablet/desktop popups. With the soft keyboard open, the last results stay scrollable above it, including when the Task List is open in the phone sidebar.

### Command Palette

1. Open the command palette with `Ctrl/Cmd + P`
2. Search for "TODOseq: Show task list"
3. Select the command to open/show the Task List in the right sidebar

![Command Palette Example](./assets/todoseq-command-palette.png){.ts-img-wide .ts-img-dark}
![Command Palette Example](./assets/todoseq-command-palette-light.png){.ts-img-wide .ts-img-light}

### Keyboard Shortcut

You can assign a custom keyboard shortcut to the "TODOseq: Show task list" command in Obsidian's Hotkeys settings.

### Status Bar Task Count

When a note is focused, Obsidian's status bar shows the number of open tasks in that note (for example, "3 tasks").

- **Click** the count to open the Task List in the sidebar, filtered to the focused note
- **Cmd/Ctrl-click** to open the filtered Task List in a new main tab — the same drill-through behavior as [dashboard cards](/dashboards)

The filter targets the note itself, so the list shows only that note's tasks. Clear the search field in the Task List to see everything again.

## Task List Interface

The Task List consists of several key components:

### 1. Search and Settings Toolbar

Located at the top of the Task List, the toolbar contains:

![Search and Settings Toolbar](./assets/todoseq-search-and-settings-toolbar.png){.ts-img-wide .ts-img-dark}
![Search and Settings Toolbar](./assets/todoseq-search-and-settings-toolbar-light.png){.ts-img-wide .ts-img-light}

- **Search field**: Live filtering of tasks as you type
- **Case sensitivity toggle**: Button to toggle case-sensitive search
- **View mode icons**: Three buttons for different task display modes
- **Sort method dropdown**: Choose how tasks are ordered
- **Task count**: Shows "X of Y tasks" based on current filters

The **sliders button** (last in the toolbar) expands and collapses a compact
settings panel below the search row with three dropdowns — **Completed tasks:**
and **Future dated tasks:** control which tasks are shown, and **Task
descriptions:** controls whether descriptions are included. The panel's rows
stay compact with small labels, and each dropdown's value sits right-aligned
against its edge; on mobile it sits in an outlined card with tighter row
spacing.

### 2. Task List

The main area displays all detected tasks with the following information:

![Task List Example](./assets/todoseq-task-list-example.png){.ts-img-wide .ts-img-dark}
![Task List Example](./assets/todoseq-task-list-example-light.png){.ts-img-wide .ts-img-light}

- **Checkbox**: Visual indicator of completion status
- **State keyword**: Colored badge showing task state (TODO, DOING, DONE, etc.). Right-click the badge to see all next state options
- **Priority badge**: Shows `[#A]`, `[#B]`, or `[#C]` if present
- **Task text**: The full text of the task
- **Date displays**: Shows scheduled dates, deadline dates (for incomplete tasks), or closed dates (for completed tasks) below the task text
- **File path**: Shows the file name and line number location of the task in your vault. Hover the mouse over it to see the full path
- **Empty state**: When no tasks match, the message names the filter responsible — "Future dated tasks" or "Completed tasks" — and how many tasks it is hiding, rather than telling you to clear an empty search

## Task Interactions

### Clicking the State Keyword

Clicking the colored state keyword cycles the task through its state sequence:

- **Basic workflow**: TODO → DOING → DONE → TODO
- **Deferred tasks**: LATER → NOW → DONE
- **Waiting tasks**: WAIT → IN-PROGRESS → DONE
- **Cancelled tasks**: CANCELED → TODO

### Using the Checkbox

The checkbox provides a simple toggle between completed and incomplete states:

- **Check the box**: Task state changes to DONE
- **Uncheck the box**: Task state changes to TODO
- **Automatic synchronization**: Both the keyword and checkbox are updated

### Right-Click Context Menu

Right-click any **task keyword** to see all available state options in a popup menu. This shows all possible states for the current task type, allows direct selection of any state, and provides quick access to less commonly used states.

![TODOseq task context menu](./assets/todoseq-context-menu.png){.ts-img-detail .ts-img-dark}
![TODOseq task context menu](./assets/todoseq-context-menu-light.png){.ts-img-detail .ts-img-light}

### Task Context Menu

Right-click a task row to open its context menu without navigating to the source file.

![TODOseq task row context menu](./assets/todoseq-task-context-menu.png){.ts-img-detail .ts-img-dark}
![TODOseq task row context menu](./assets/todoseq-task-context-menu-light.png){.ts-img-detail .ts-img-light}

The context menu includes several sections:

**Go to Task** - Navigate directly to the task's location in its source file. This opens the file and positions your cursor on the exact line containing the task.

**Priority Selection** - Quickly set or change the task priority using flag icons. Choose from high priority `[#A]`, medium priority `[#B]`, low priority `[#C]`, or remove priority entirely. The priority is updated immediately in the source file.

**Scheduled Date Shortcuts** - Set or modify the task's scheduled date with convenient options:

- Today
- Tomorrow
- This weekend
- Next week
- Clear scheduled date
- Pick date...

The date picker adds a calendar view, a time picker and repeat options.

- **Deadline** - Access deadline options using the new Date Picker. The date picker provides quick date selections, calendar view, time picker, and repeat options.

- **Copy** - Copy the task text to your clipboard. This includes the task keyword, priority, and task text, making it easy to paste the task elsewhere.

- **Copy/Move to...** - Opens a submenu of transfer actions, grouped by what happens to the original task: **Copy** keeps it, **Move** removes it, and **Migrate** replaces its keyword with the configured migrated state. Each group has a `today` row (requires the Daily Notes plugin) and a `...` row that opens a searchable list of notes.

- **Copy ID** / **Copy anchor** - Copy a stable reference to the task for links, embeds or a dependency. See [Task IDs and Anchors](task-ids.md).

- **Add copied link as blocker** - Appears while the clipboard holds one ID or block-anchor link that resolves to exactly one task. Adds it to this task's blocker list. See [Task Dependencies](task-dependencies.md#copying-identities). If you reopen the menu for another task while it is still loading, the latest task wins and clipboard availability is checked again for it.

Inside **Copy/Move to...**:

- **Copy to today** - Copy the task to the end of today's daily note, keeping the original in place. Requires the Daily Notes plugin.

- **Copy to...** - Copy the task to any note chosen from a searchable list, keeping the original in place.

- **Move to today** - Remove the task from its note and append it to today's daily note. Requires the Daily Notes plugin.

- **Move to...** - Choose any note from a searchable list (currently open notes first) and move the task there. Does not require the Daily Notes plugin.

- **Migrate to today** - Copy the task to today's daily note and replace the original's keyword with the configured [migrated state keyword](settings.md#migrated-state-keyword). Requires the Daily Notes plugin and a configured keyword.

- **Migrate to...** - Copy the task to any note chosen from a searchable list and replace the original's keyword with the configured migrated state keyword. Requires a configured keyword.

The context menu supports keyboard navigation with arrow keys and Enter to select options, and can be dismissed with Escape. The **Copy/Move to...** submenu opens on hover and closes when the pointer moves to another menu item; on touch devices a single tap opens it. On mobile devices, long-press on a task row opens the context menu. When opened from the phone sidebar (or a pop-out window) the menu and its date picker stay in that document, so they stay centered, keep working from the keyboard, and dismiss when the sidebar scrolls. On phones, the menu for changing a task's state uses the device's native menu.

### Date Picker

![TODOseq date picker](./assets/todoseq-date-picker.png){.ts-img-detail .ts-img-dark}
![TODOseq date picker](./assets/todoseq-date-picker-light.png){.ts-img-detail .ts-img-light}

Use the Date Picker for selecting and managing task dates. The Date Picker provides:

- **Quick select options**: Today, Tomorrow, Next weekend, Next week
- **Calendar view**: Visual calendar for selecting specific dates
- **Time picker**: 30-minute increment time selection (optional)
- **Repeat options**: Built-in and custom repeat patterns (daily, weekly, monthly, yearly, custom)
- **Warning period**: Set advance notice for deadlines or delayed notice for scheduled dates

The Date Picker can be accessed from the task context menu by selecting "Pick date..." for either scheduled or deadline dates.

### Opening Source Location

Clicking a task row opens its note. Where it opens depends on the modifier:

**Simple click** reuses an existing Markdown tab when there is one; otherwise it opens in the active pane or a new tab.

**Shift-click** opens a new split pane.

**Ctrl/Cmd-click** opens a new tab.

In every case the cursor lands on the task's line.

### Drag and Drop

You can drag tasks from the Task List directly into an open file in your vault. This provides an alternative way to copy, move, or migrate tasks without using the context menu.

**Starting a drag**: Click and hold on any task in the Task List, then drag it to your target file.

**Action selection**: Press modifier keys during the drag to choose the action:

- **No modifier**: Copy - the task is duplicated in the target location while keeping the original
- **Alt/Option**: Move - the task is moved to the target location and removed from the original
- **Ctrl+Alt / Ctrl+Option**: Migrate - the task is copied to the target and the original is updated with a custom state (requires [Migrated state keyword](settings.md#migrated-state-keyword) to be configured)

**Drop behavior**: When dropping into a file in the editor view, the task is inserted at the cursor position.
A notice appears confirming the action: "Task copied", "Task moved", or "Task migrated".

## Sort Methods

Choose how tasks are ordered with the dropdown in the toolbar. See [Sort Methods](sort-methods.md) for details.

## Search Functionality

The search field filters tasks as you type. On mobile, pressing the keyboard's **Search** key (or Enter) confirms the search and dismisses the keyboard.

See [Search Functionality](search.md) for details.

## Task Display and Styling

### Completed Task Indicators

Tasks with DONE, CANCELED, or CANCELLED states are visually marked as completed. Their state badge keeps only a faint blend of the theme accent, while the title fades into heavily muted text with strikethrough. Completed rows also mute their priority badge to a neutral chip. Archived tasks fade further still in the editor and Reader view. Embedded task-list keywords remain uncolored.

### Priority Badges

Task priority indicators use colors picked from the current active theme:

- `[#A]` - High priority - theme color red
- `[#B]` - Medium priority - theme interactive accent
- `[#C]` - Low priority - theme background modifier border
- No priority - No badge displayed

### Subtask Indicators

Tasks can contain subtasks represented by indented checkbox items. TODOseq detects these subtasks and displays a progress indicator in the task list showing how many have been completed.

The subtask indicator appears as `[x/y]` where `x` is the number of completed subtasks and `y` is the total number of subtasks. For example, `[1/3]` means one of three subtasks is complete.

### Date Displays

Tasks can display date information below the task text in the Task List:

**Scheduled Dates** - Shown for incomplete tasks with a scheduled date. Displays "Scheduled: [date]" with color coding based on urgency:

- Red: Overdue tasks
- Orange: Due today
- Green: Due within 7 days

**Deadline Dates** - Shown for incomplete tasks with a deadline date. Displays "Deadline: [date]" with the same color coding as scheduled dates.

**Closed Dates** - Shown for completed tasks with a closed date. Displays "Closed: [date]" in a grey theme, indicating when the task was marked as complete.

Date displays include repeat icons (⟳) when the date has a repeat pattern configured. The time is shown when available (e.g., "Today 10:00 am").

#### Warning Period Indicators

When a task has a warning period set, a small arrow indicator appears after the date:

- **`→` (right arrow)** on scheduled dates — indicates the task appears _later_ than the scheduled date (delayed notice)
- **`←` (left arrow)** on deadline dates — indicates the task appears _earlier_ than the deadline (advance notice)

These arrows are only shown when a warning period is active (either per-task via `-Nd` syntax or via global default settings).

![A task scheduled for yesterday with a delay, and a task with a deadline one week out](./assets/todoseq-warning-period-arrows.png){.ts-img-detail .ts-img-dark}
![A task scheduled for yesterday with a delay, and a task with a deadline one week out](./assets/todoseq-warning-period-arrows-light.png){.ts-img-detail .ts-img-light}

#### Hover Tooltips

Hovering over a date in the task list shows detailed information about the warning period and repeat pattern:

```
Scheduled: Yesterday
Repeat: Every 2 days (from done)
Warning period: -1d (appears Today)
```

The tooltip includes:

- The date label and formatted date
- The repeat pattern in descriptive format (if set)
- The warning period with the effective appearance date

## Relative date labels

Today, Tomorrow, Yesterday and the signed day counts are counted in local calendar days, and the seven-day highlight uses the same count, so labels stay correct across daylight-saving transitions.

## Search results and scrolled rows

The list always shows the result of the query currently in the search box. If an earlier, slower search finishes after a newer one, its result is discarded instead of replacing the current rows, result count or error.

Rows revealed by scrolling are refreshed with the task's current text, state, priority and actions, so a task edited since it was last on screen appears with its new content. A query that returns no tasks also resets the scroll bookkeeping, so continued scrolling cannot bring back rows from the previous query.

## Failed writes

If saving a task change fails, the list returns to the task's actual content in the note instead of keeping a state or archive that was only displayed. Edits made while that recovery is in progress are applied to the saved content, so they cannot persist the change that failed.

## Subtask counts

A parent's subtask total and completed count reflect the checkbox children the parser counted, not every later task that happens to be indented. Completing a plain sibling or a task outside the parent's parsed span leaves that parent's progress unchanged; after a reparse, the same counts are produced from the source.
