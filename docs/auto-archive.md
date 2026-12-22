# Auto-Archive

Auto-Archive rewrites completed task keywords (e.g. `DONE`) to an archived keyword (e.g. `ARCHIVED`) once a task's CLOSED date is at least the threshold days old. The tasks stay in your notes with their history intact; they just stop appearing in the Task List. You can run it manually from a preview dialog, or opt in to automatic runs after vault scans.

## Why Archive?

Completed tasks accumulate forever. `DONE` lines are useful history, but after a while they bury the work that still matters. Archiving keeps the record in the note — the line and its CLOSED date are unchanged apart from the keyword — while removing the task from the Task List, because archived tasks are not collected during vault scans (see [Task Entry](task-entry.md)).

Renaming a note does not bring its archived tasks back: archived keywords stay excluded when a file is renamed, just as they are during a scan.

## How It Works

A task is a candidate when all of these hold:

- Its state has an **enabled mapping** to an archived keyword (configured in [Settings](settings.md))
- It has a **CLOSED date** — tasks without one are never archived
- The CLOSED date is **at least the threshold days ago** (days mode), or **before** the criterion date (date mode, manual runs only)

When a task matches, its state keyword is rewritten:

```markdown
- DONE Write quarterly report
  CLOSED: [2026-01-05 Mon 10:12]
```

becomes:

```markdown
- ARCHIVED Write quarterly report
  CLOSED: [2026-01-05 Mon 10:12]
```

Everything else on the line — text, priority, dates, indentation, table-cell position — is preserved. Archived states are terminal: an archived task is never re-archived, and archiving never touches tasks in states you have not mapped.

## Manual Run (Preview and Archive)

Open the dialog with **TODOseq: Archive completed tasks** in the Command Palette, or the **Preview and archive…** button in settings. Nothing is written until you confirm.

![TODOseq archive preview dialog](./assets/todoseq-archive-dialog.png){.ts-img-wide .ts-img-dark}
![TODOseq archive preview dialog](./assets/todoseq-archive-dialog-light.png){.ts-img-wide .ts-img-light}

**Criterion** — choose _Closed at least_ N days ago (with 30/90/180/365 presets) or _Closed before_ a specific date. Date mode is available for manual runs only; automatic runs always use the days threshold.

**State mappings** — the same rows as the settings section, editable here. Changes apply immediately and persist. `CANCELED` and `CANCELLED` are shown as one row when they are configured identically (toggling it or changing its target updates both); when their stored mappings differ, the two rows stay separate so the difference is visible.

**Preview list** — the header states how many tasks match and how many are selected (`5 tasks match · 5 selected`). When every shown task carries the same rewrite, it is stated once above the list (`DONE → ARCHIVED`); when the rewrites differ, each row shows its own. Each row has a checkbox:

- Uncheck rows you want to leave alone
- Tasks in table cells are previewed per cell, so two tasks sharing one table row are archived (or skipped) independently
- **Select shown** / **Deselect shown** bulk-toggle the rows in the list
- The list shows up to 200 rows ("+N more not shown"); the bulk buttons apply to the rendered rows only, so they never silently touch tasks you cannot see

**Apply** — the button states the exact scope: _Archive 30 tasks_ (everything matches), _Archive 12 of 30 tasks_ (you excluded some), or _Nothing to archive_ (no matches). Each task is re-checked against the current file content right before writing; lines that changed since the preview are skipped and reported. Skipped tasks keep their current keyword and are not added to the Undo list.

## Automatic Runs

Enable **Enable automatic archiving** in settings to run after every full vault scan — at startup and on manual rescans. Ordinary note edits do not trigger it.

Automatic runs always use the days threshold (never date mode), respect the same mappings and safety rails as manual runs, and stay silent when nothing matches. When tasks are archived, a notice shows what happened with an **Undo** button.

## Undo

- Click **Undo** in the completion notice, or run **TODOseq: Undo last archive run** from the Command Palette
- The most recent run is reverted; each line is verified before restoring, and lines that changed since the run are skipped and reported
- A run that is interrupted partway is still undoable — Undo restores exactly the tasks that were archived
- Undo is **session-scoped** — it stays available until Obsidian restarts

## Safety Rails

- Tasks without a CLOSED date are never archived
- Only states you explicitly map participate
- Archived tasks are never re-archived
- Every line is re-verified immediately before writing; stale lines are skipped, not overwritten
- A run that cannot write leaves every task untouched and says so in the dialog (see below)
- Settings and dialog edits cannot overwrite each other — both surfaces write safely to the same mappings

## Setting It Up

1. Decide the archived keyword(s) — `ARCHIVED` is built in; add your own under **Archived keywords** in [Settings](settings.md)
2. Set the **Archive threshold (days)** (default 90)
3. Enable the mapping rows for the completed states you want archived
4. Try it with **Preview and archive…** first; turn on **Enable automatic archiving** when you trust the result

## Settings Reference

See [Settings](settings.md) for every option: [Auto-archive completed tasks](settings.md#auto-archive-completed-tasks).

## Keyboard and pop-out windows

The archive dialog keeps Tab and Shift+Tab inside it, Escape closes it, and closing returns focus to the control that opened it. This also works when the dialog is opened in a pop-out window.

## Failed archive writes

If archiving cannot be written to the note, the task returns to its completed state rather than staying hidden as though the archive had succeeded. A later edit to that task is based on the keyword that is actually in the note.

If the run itself fails before writing anything, the dialog stays open and reports it inline — "Nothing was archived. Your tasks are unchanged." — with a **Retry** button that runs the same selection again. Nothing is written and no undo entry is created; the selection in the preview is kept, so Retry re-checks the same tasks against the current files.
