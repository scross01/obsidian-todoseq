# Moving Tasks

Tasks can be copied, moved or migrated from the [task context menu](task-list.md#task-context-menu), or by [drag and drop](task-list.md#drag-and-drop) from the Task List into an open file.

Some copy/move actions require a daily-note provider: the Daily Notes core plugin, or Periodic Notes with its daily note enabled. When neither provides a daily note, those commands are unavailable in the command palette and nothing is created.

## What travels with a task

Copy, move and drag-and-drop take the whole task block: the task line, its consecutive metadata lines and its indented child tasks. Metadata means `SCHEDULED:`, `DEADLINE:`, `CLOSED:`, `STARTED:` and `DESCRIPTION:` lines directly below the task — no blank line or prose in between. A line that is not one of those ends the block, so a sibling task or paragraph is never dragged along.

A task in a table cell keeps that metadata inline in the same cell, separated by `<br>`. Copy, move and drag-and-drop write it to the destination as ordinary consecutive lines in the original order, with every date token preserved exactly as written, including repeaters and warning periods. If the cell holds content after the task that TODOseq cannot read as metadata, the transfer stops before writing anything rather than dropping it.

Migrate is the exception: the copy keeps the full block, while the source line keeps `STARTED:`, `CLOSED:` and `DESCRIPTION:` and loses only the `SCHEDULED:` and `DEADLINE:` dates it is moving to the new copy. This applies to both today and another page, and to table cells as well: the source cell keeps its history segments and loses only the transferred dates.

A task with an `ID` or block anchor keeps it, and the references TODOseq can find are updated to follow the task. See [Task IDs and Anchors](task-ids.md) for how identities work and what [Task Dependencies](task-dependencies.md#moving-and-copying-tasks) does with them.

## Copy

Copy puts the task text on the clipboard and leaves the note unchanged.

## Copy to today

Copy to Today adds a copy to today's daily note and leaves the original where it is.

## Copy to another page

**Copy to...** in the **Copy/Move to...** submenu opens the same searchable note list and adds a copy of the whole task block to the chosen note, leaving the original in place. A copied task with an ID or block anchor gets a new identity so the copy never competes with the original.

## Move to today

Move to Today appends the task to today's daily note and deletes it from its original file.

## Move to another page

**Move to...** in the **Copy/Move to...** submenu opens a searchable list of every note, with the notes currently open listed first. Choosing a page appends the whole task block there and removes it from the source. Unlike the today actions it does not require the Daily Notes plugin. IDs, anchors and references are preserved and repaired exactly as with Move to today, and picking the note the task is already in reports that it is already there.

## Migrate to today

Migrate to Today copies the task to today's daily note and replaces the original's keyword with a custom state, marking it as moved or archived in place.

The replacement keyword is configured under [Migrated state keyword](settings.md#migrated-state-keyword). A standard keyword such as `ARCHIVED`, or a custom one such as `MOVED`, shows the task's new status and still counts as a known keyword:

```markdown
# source page

TODO Review project timeline
```

After migrating with `ARCHIVED`:

```markdown
# source page

ARCHIVED Review project timeline
```

```markdown
# today's daily note

TODO Review project timeline
```

The replacement does not have to be a task keyword. Any text works, including a marker that stops TODOseq tracking the line:

A non-keyword marker such as `(migrated)` keeps the task text but removes the line from TODOseq:

```markdown
# source page

(migrated) Review project timeline
```

A keyword plus text, such as `ARCHIVED (moved)`, adds context:

```markdown
# source page

ARCHIVED (moved) Review project timeline
```

## Migrate to another page

**Migrate to...** in the **Copy/Move to...** submenu copies the task to the chosen note and replaces the original's keyword with the configured [migrated state keyword](settings.md#migrated-state-keyword), exactly like Migrate to Today. It is available only when that keyword is configured.

## If something goes wrong

A transfer writes the editor's current content, including unsaved changes, and checks the task again just before writing. If the task has moved since the list was drawn, the transfer stops with a notice rather than copying the wrong line.

A failed write to the destination leaves the original untouched. If the destination succeeds but the original cannot be updated, the notice says the task was copied but not updated. A table cell is changed in place: only that cell is cleared, and the row is removed only when it is empty.

If the task changes while the copy is being written — its text, dates, children or anchor — the newer version is never overwritten. The copy stays at the destination, the original keeps your edit, and the notice reports the partial result. Compare both notes before retrying, and remove whichever copy you no longer need.

Links to the task are updated during the transfer. If any could not be updated, the notice names the notes that could not be read and the links that could not be written, and Retry repeats the link updates only.
