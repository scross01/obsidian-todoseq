# Editor Integration

TODOseq styles tasks and adds controls directly in Obsidian's Markdown editor. This page covers how tasks appear there and how to interact with them.

For information about task display and interaction in Reader view (Reading/Preview mode), see the [Reader View documentation](reader.md).

![TODOseq in editor view](./assets/todoseq-editor-view.png){.ts-img-full .ts-img-dark}
![TODOseq in editor view](./assets/todoseq-editor-view-light.png){.ts-img-full .ts-img-light}

## Task Display in the Editor

Task lines are styled as you type, so they stand out from the prose around them.

### Visual Task Representation

Styling applies as you type and when you open a note:

```markdown
TODO [#A] Write documentation for new feature
DOING [#B] Implement authentication system
DONE [#C] Fix critical bug in payment processing
```

**What you see in the editor:**

![Editor Task Styling Example](./assets/todoseq-editor-task-styling.png){.ts-img-wide .ts-img-dark}
![Editor Task Styling Example](./assets/todoseq-editor-task-styling-light.png){.ts-img-wide .ts-img-light}

- **State keywords** (TODO, DOING, DONE, etc.) are highlighted with bold font and your theme's accent color
- **Completed tasks** (DONE, CANCELED, CANCELLED) keep a faint version of the keyword accent, while the task title uses heavily muted text and a line-through decoration. Archived tasks fade one step further still. A priority badge on either line becomes a neutral chip instead of keeping its priority colour.
- **Checkboxes** (when used) are synchronized with the task state
- SCHEDULED and DEADLINE date lines are formatted with special styling (CLOSED and STARTED date lines too)
- The styling is applied in real-time as you type

## Interactive Task Management

TODOseq provides several ways to interact with tasks directly in the editor:

### Clicking Task Keywords

Click a state keyword to cycle through its states.

Tasks follow logical state sequences:

- `TODO` → `DOING` → `DONE` → `TODO`
- `LATER` → `NOW` → `DONE`
- `WAIT` → `IN-PROGRESS` → `DONE`

### Right-Click Context Menu

Right-click a keyword to pick a next state from a menu instead, without cycling through the ones in between.

### Keyboard Shortcut

For power users who prefer keyboard navigation, use the **TODOseq: Toggle task state** command:

1. Place your cursor on any line containing a valid task
2. Run **TODOseq: Toggle task state** from the Command Palette (Ctrl/Cmd+P)
3. The task cycles through its state sequence

**Adding a shortcut:**

TODOseq binds no hotkey by default. To use your own keys, add a hotkey in Obsidian's settings:

1. Go to **Settings → Hotkeys**
2. Find "TODOseq: Toggle task state"
3. Assign your preferred key combination

For more details on editor integration settings, see the [Settings documentation](settings.md#editor-integration-settings).

### Checkbox Interaction

When tasks use the checkbox format, you have additional interaction options:

```markdown
- [ ] TODO Task with empty checkbox
- [x] DONE Task with checked checkbox
```

![Checkbox Interaction Example](./assets/todoseq-editor-checkbox-interaction.png){.ts-img-wide .ts-img-dark}
![Checkbox Interaction Example](./assets/todoseq-editor-checkbox-interaction-light.png){.ts-img-wide .ts-img-light}

Clicking the checkbox toggles between empty `[ ]` and checked `[x]` states. The task keyword is automatically synchronized with the checkbox state.

### Queued Task Updates

State, priority, scheduled-date and deadline-date changes are saved one at a time per note. If another edit moves the task while a change is waiting, TODOseq follows the task's [ID or block anchor](task-ids.md) instead of trusting the old line. An anonymous task is followed while the row at its captured position still matches, or to the one row in the note with the same content; if the captured row changed and no unique match remains, the queued change is dropped and the note is left unchanged.

### Table Cell Tasks

State commands, checkbox toggles and context-menu changes work on tasks inside Markdown tables. A table task keeps its inline `<br>SCHEDULED:` and `<br>DEADLINE:` dates when its state changes, including repeaters and warning periods. Completing a recurring table task from the editor rolls the row to its next inactive state and advances the inline date without changing the other cells. If a table action cannot verify the target task, the editor shows the reason and leaves the table unchanged instead of failing silently. A date chosen from the table date picker is checked again immediately before the cell is written: if the task row was replaced while the picker was open, the date is not applied and the editor reports the failure. A task that moved to another row remains targetable by its unique content.

### Entering Scheduled and Deadline Dates

TODOseq provides multiple ways to add scheduled and deadline dates to your tasks. When the picker opens it starts from the task's current date, repeater and warning period, and saving writes back the warning you selected, so changing a date keeps an existing warning unless you clear it.

#### Manual Date Entry

When adding a `SCHEDULED:` or `DEADLINE:` date after a task, the editor will autocomplete after the keyword with the required date format, e.g. `<2026-01-01>`, with the date auto-filled to the current date and selected for easy replacement or editing.

Adding either date from the editor uses the same writing path as other task updates. The new line keeps the task's indentation and full quote prefix, stays in the normal date-line order, and leaves an existing block anchor on the task block. For a task inside a nested blockquote, the date is written at the task's own quote depth and is read back as that task's date; a date quoted more deeply than the task remains body text.

![Date Autocomplete Example](./assets/todoseq-editor-date-autocomplete.png){.ts-img-wide .ts-img-dark}
![Date Autocomplete Example](./assets/todoseq-editor-date-autocomplete-light.png){.ts-img-wide .ts-img-light}

#### Smart Date Recognition

When smart date recognition is enabled in settings, you can type natural language dates directly on your task lines. TODOseq automatically converts them to structured Org-mode dates when you finish typing. The supported date patterns are listed below.

**One-time Dates:**

```markdown
TODO Call John today
DOING Review PR tomorrow
LATER Submit report on Friday
LATER Meeting next week
```

**Recurring Dates:**

```markdown
TODO Daily standup daily
TODO Team meeting every Friday
TODO Monthly review monthly
```

**With Time:**

```markdown
TODO Conference call tomorrow at 16:00
TODO Evening review 9pm
TODO Daily meeting daily 20:00
TODO Standup at 8:00am
TODO Call on Friday at 15:30
```

**DEADLINE Detection:**

The system automatically detects whether dates should be SCHEDULED or DEADLINE based on context:

```markdown
TODO Project due tomorrow → DEADLINE
TODO Submit by deadline Friday → DEADLINE
TODO Call John tomorrow → SCHEDULED
TODO Meeting on Monday → SCHEDULED
```

**Supported Date Expressions:**

- **Simple**: today, tomorrow, yesterday
- **Relative**: in 5 days, in 2 weeks, in 3 months, in 2 hours, day before yesterday
- **Next / last / this**: next week, last week, next month, last month, next year, last year
- **Weekdays**: Monday, Tuesday, Friday, next Friday, last Monday, this Friday, on Monday, on Friday
- **With time**: 6pm, 9am, at 8:00am, at 16:00, at 5:30pm, tomorrow at 14:00
- **With day and time**: on Friday at 2pm, on Thursday at 8:30am
- **Time-of-day**: morning (→ 08:00), afternoon (→ 14:00), evening (→ 19:00), noon (→ 12:00), midnight (→ 00:00)
- **Recurring**: daily, every day, weekly, every week, monthly, every month, every Friday
- **Specific dates**: January 27, 27 January, 2026-08-11, 8/11/2026, 27th

**Visual highlight**: When the cursor is on a task line, TODOseq highlights the detected date expression with a subtle outline so you can see exactly what will be converted.

Re-typing a date or moving the cursor away triggers the conversion.

**Input:**

```markdown
TODO Call John tomorrow
```

**Output:**

```markdown
TODO Call John
SCHEDULED: <2026-05-19 Mon>
```

**Configuration:**

See [Settings → Smart Date Recognition](settings.md#smart-date-recognition) for:

- Enable/disable the feature
- Adjust parse delay to prevent false positives
- Choose whether to remove the natural language text after conversion

This feature helps you capture tasks quickly without breaking your writing flow, while ensuring dates are stored in a consistent, structured format that works across all TODOseq features.

## Task State Synchronization

TODOseq ensures that the task state and checkbox are always in sync:

- Changing the task keyword updates the checkbox
- Checking/unchecking the checkbox updates the task keyword
- Both methods update the task's completion date if applicable

This synchronization happens automatically as you interact with tasks in the editor or the [Task List](task-list.md).

## Editor-Specific Features

The editor adds a few things Reader view does not have:

### Real-time Styling

A valid task keyword is styled as soon as you type it, which confirms TODOseq recognizes the line.

### Code Block Styling

With **Include tasks inside code blocks** enabled, keywords inside code blocks are styled too. This applies in Edit mode only; Reader view always shows code blocks without task formatting.

### Tasks in Tables

TODOseq can detect and manage tasks defined within Markdown table cells. This allows you to track tasks in a structured tabular format.

#### How It Works

When you define tasks inside table cells using standard TODOseq syntax, the following behavior applies:

```markdown
| Task             | Notes | Comments |
| ---------------- | ----- | -------- |
| TODO write docs  |       |          |
| DOING review PRs |       |          |
| DONE deploy      |       |          |
```

#### Supported Syntax

Table cell tasks support the same keyword syntax as regular tasks:

**Basic tasks:**

```markdown
| TODO fix the bug | DOING review code | DONE deploy |
```

**With priorities:**

```markdown
| TODO [#A] critical fix | DOING [#B] refactor | TODO [#C] cleanup |
```

**With dates (inline):**

Dates are stored inside the cell using `<br>` separators:

```markdown
| TODO write docs<br>SCHEDULED: <2026-03-01> | DOING review PRs<br>DEADLINE: <2026-02-28> |
```

**Combined:**

```markdown
| TODO [#A] ship feature<br>SCHEDULED: <2026-03-01><br>DEADLINE: <2026-03-15> |
```

#### Date Handling in Tables

Unlike regular tasks where dates appear on separate lines below the task, table task dates are stored inline within the cell, separated by `<br>` tags. This is a limitation of the table format — there are no separate lines available for date entries.

When you add a scheduled or deadline date via the context menu or date picker, the date is appended to the cell content.

#### Interacting with Table Tasks

- **Toggle state**: Click the checkbox in the Task List to cycle through states
- **Set dates**: Right-click a table task in the Task List to access the date picker
- **Change priority**: Right-click to access priority options
- **Open source**: Click the task location link to jump to the table in the editor

#### Limitations

The following limitations apply to Markdown table tasks:

- **Inline dates only**: Dates are stored within the cell using `<br>` separators, not on separate lines
- **Single-line cells**: Each cell is treated as a single task; multi-line content within a cell is not fully supported
- **No subtask support**: Subtask counting does not apply to table tasks
- **Limited navigation**: The goto task action locates the source table, but not the specific task cell

#### Example

```markdown
| COL1            | COL2             | COL3                   |
| --------------- | ---------------- | ---------------------- |
| TODO write docs | DOING review PRs | TODO [#A] ship feature |
| DONE deploy     | CANCELED revert  | WAIT [#B] approval     |
```

### Cursor Position Awareness

The **Toggle task state** command acts on the task on the cursor's line, so you do not have to click the keyword.

### Command Palette Commands

Several editor commands are available in the Command Palette (Ctrl/Cmd+P) and can be bound to shortcuts. Task-specific commands appear only when the cursor is on a task line.

See [Command Palette](command-palette.md) for more details.

## Smart dates and existing metadata

When a smart date conversion updates a task that already has date lines, only the targeted line changes. A task with a scheduled date, a started timestamp and a deadline keeps the scheduled date and started timestamp when the deadline is updated, and date recognition continues past those lines instead of adding a duplicate.

If the recognized date has no line of its own yet, the first existing date line is retagged in place, preserving that line's position among the other metadata.

## Disabling or reloading the plugin

Turning the plugin off or reloading it removes the editor interactions it added, including the right-click keyword menu, and cancels delayed task updates that have not run yet. A file write already in progress is not rolled back.
