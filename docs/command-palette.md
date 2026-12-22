# Command Palette

TODOseq adds the commands below to Obsidian's Command Palette. Each can also be given a hotkey.

## Available Commands

- TODOseq: Show task list
- TODOseq: Show task issues
- TODOseq: Open task list in new tab
- TODOseq: Rescan vault
- TODOseq: Retry failed task reference repairs
- TODOseq: Archive completed tasks
- TODOseq: Undo last archive run
- TODOseq: Toggle task state _(editor only)_
- TODOseq: Complete anyway (blocked task) _(editor only)_
- TODOseq: Copy task ID _(editor only)_
- TODOseq: Copy task anchor _(editor only)_
- TODOseq: Add copied link as blocker _(editor only)_
- TODOseq: Cycle task state _(editor only)_
- TODOseq: Copy task to today _(editor only)_
- TODOseq: Move task to today _(editor only)_
- TODOseq: Migrate task to today _(editor only)_
- TODOseq: Add scheduled date _(editor only)_
- TODOseq: Add deadline date _(editor only)_
- TODOseq: Add description _(editor only)_
- TODOseq: Set priority high _(editor only)_
- TODOseq: Set priority medium _(editor only)_
- TODOseq: Set priority low _(editor only)_
- TODOseq: Open context menu _(editor only)_
- TODOseq: Open scheduled date picker _(editor only)_
- TODOseq: Open deadline date picker _(editor only)_

### Search aliases

Commands also match extra search terms in the Command Palette and in
Hotkeys search; the aliases are never displayed. For example, "tasks" or
"todo" finds Show task list, "reindex" finds Rescan vault, "due" finds
Add deadline date, and "cleanup" finds Archive completed tasks. Aliases
require Obsidian 1.16.2 or later; on earlier versions commands match their
names only.

### Show task list

Opens the TODOseq Task List view. By default, Task List view is opened in the right sidebar.

### Show task issues

Opens the Task List and reveals its Issues panel. Each row names a problem found while building the dependency index and links to its source task; select a row to jump to that task.

The same panel opens from the **Issues** count in the Task List toolbar. Diagnostics are session-local and update as the index rebuilds. See [Task Dependencies](task-dependencies.md#completion-enforcement-and-task-actions).

### Open task list in new tab

Opens the Task List in a new main-area tab, so it can sit beside your notes.

### Rescan vault

Runs a full vault scan.

A rescan is only needed after changing the vault-level Excluded files setting; creating, editing and deleting files update the list automatically.

### Retry failed task reference repairs

Retries the reference links that a copy, move or migrate could not rewrite, without repeating the transfer itself. The notice reports how many links were repaired, or how many still could not be updated.

**Availability**: Only while repairs are pending for the current session.

See [Moving and copying tasks](task-dependencies.md#moving-and-copying-tasks) for when a link repair can fail.

### Archive completed tasks

Opens the archive preview dialog. Choose a criterion ("Closed at least" N days ago with presets, or "Closed before" a date), adjust the state mappings, review the matching tasks, and confirm. Nothing is written until you apply. See [Auto-Archive](auto-archive.md).

### Undo last archive run

Reverts the most recent archive run. Each line is verified before restoring; lines that changed since the run are skipped and reported. Undo is session-scoped — it stays available until Obsidian restarts.

**Availability**: Only when there is something to undo; the command is greyed out otherwise.

### Toggle task state

Toggle the state of the task at the current cursor position in the Markdown editor.

**State Cycle**:

- `TODO` → `DOING` → `DONE`
- `LATER` → `NOW` → `DONE`
- `DONE` → `TODO` (cycles back)

**Default Shortcut**: none. TODOseq binds no hotkey by default; add your own in **Settings → Hotkeys**.

### Complete anyway (blocked task)

Completes the task at the cursor even though a dependency still blocks it, moving it to its next completed or archived state. This is the command-palette form of **Complete anyway** in the task context menu.

**Availability**: Only when the cursor is on an incomplete task that is currently blocked.

See [Completion enforcement and task actions](task-dependencies.md#completion-enforcement-and-task-actions).

### Copy task ID

Copies the ID of the task at the cursor, creating and saving one first when the task has none. This is the command-palette form of **Copy ID** in the task context menu.

**Availability**: Only when the cursor is on a task.

### Copy task anchor

Copies a file-qualified block-anchor link for the task at the cursor, creating and saving the anchor first when needed. Available for Markdown task lines only. This is the command-palette form of **Copy anchor** in the task context menu.

**Availability**: Only when the cursor is on a task. Non-Markdown tasks report that anchors are Markdown-only.

### Add copied link as blocker

Adds the ID or block-anchor link on the clipboard as a blocker of the task at the cursor. The clipboard must hold exactly one reference that resolves to exactly one collected task. This is the command-palette form of **Add copied link as blocker** in the task context menu.

**Availability**: Only when the cursor is on a task and the dependency coordinator is ready.

### Cycle task state

Cycle the state of any task line between task states and no task keyword. This command is available on any line that can contain a task.

**State Cycle**:

- No task keyword → `TODO` → `DOING` → `DONE` → No task keyword (cycles back)

**Example**:

```markdown
- test new cycle task state command
```

After using the command:

```markdown
- TODO test new cycle task state command
```

### Copy task to today

Copy the task at the current cursor position to today's daily note while keeping the original task in place. This command requires an enabled daily-note provider (the Daily Notes core plugin, or Periodic Notes' daily note). When no provider is enabled the command is unavailable and no note is created.

### Move task to today

Move the task at the current cursor position to today's daily note, removing it from its original location. This command requires an enabled daily-note provider (the Daily Notes core plugin, or Periodic Notes' daily note). When no provider is enabled the command is unavailable and no note is created.

### Migrate task to today

Copy the task at the current cursor position to today's daily note and update the original task with a custom state keyword. The keyword used is configured in settings (see [Migrated state keyword](settings.md#migrated-state-keyword)). This command requires an enabled daily-note provider (Daily Notes or Periodic Notes' daily note) and a configured migrated state keyword.

### Add scheduled date

Add a scheduled date to the task at the current cursor position, defaulted to the current date.

```txt
TODO example task
SCHEDULED: <2026-01-16>
```

### Add deadline date

Add a deadline date to the task at the current cursor position, defaulted to the current date.

```txt
TODO example task
DEADLINE: <2026-01-16>
```

### Add description

Add a description line to the task at the current cursor position. If the task already has a description, the cursor moves to the end of the existing description text for editing. An existing description is reused whether it is unquoted at any indentation or quoted at any blockquote depth with `>` in the first column, so the command does not add a duplicate line.

```txt
TODO example task
DESCRIPTION:
```

After typing:

```txt
TODO example task
DESCRIPTION: Pick up milk, eggs, and bread
```

The description line is inserted immediately after the task line.

### Set priority high/medium/low

Set the priority of the task at the current cursor position to high `[#A]`, medium `[#B]` or low `[#C]`.

### Open context menu

Opens the task context menu at the current cursor position in the Markdown editor. This command provides quick access to common task actions without using the mouse.

**Availability**: Only appears when the cursor is on a valid task line.

**Features**:

- Go to task (navigation)
- Priority selection (high, medium, low, or none)
- Scheduled date shortcuts (today, tomorrow, next week, etc.)
- Deadline date picker with calendar interface
- Copy task to today's daily note
- Move task to today's daily note
- Migrate task to today's daily note

### Open scheduled date picker

Opens a date picker dialog for setting the scheduled date of the task at the current cursor position. The date picker provides a calendar interface for selecting dates.

**Availability**: Only appears when the cursor is on a valid task line.

**Features**:

- Calendar-based date selection
- Quick date shortcuts (today, tomorrow, next week, etc.)
- Support for recurring dates with repeat patterns
- Changes take effect immediately, without needing to save the file

**Example**:

```txt
TODO example task
SCHEDULED: <2026-01-16>
```

### Open deadline date picker

Opens a date picker dialog for setting the deadline date of the task at the current cursor position. The date picker provides a calendar interface for selecting dates.

**Availability**: Only appears when the cursor is on a valid task line.

**Features**:

- Calendar-based date selection
- Quick date shortcuts (today, tomorrow, next week, etc.)
- Support for recurring dates with repeat patterns
- Changes take effect immediately, without needing to save the file

**Example**:

```txt
TODO example task
DEADLINE: <2026-01-16>
```
