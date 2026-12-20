# 0003: Per-format metadata capabilities

Date: 2026-12-20

Status: accepted

## Context

TODOseq parses several source formats: Markdown tasks, Org headlines and code
comments. Metadata lines (SCHEDULED, DEADLINE, CLOSED, STARTED, DESCRIPTION,
properties drawers) exist only in some of them: inserting a Markdown date line
under a code comment would corrupt the code.

## Decision

`Task.sourceFormat` records which parser produced a task (`markdown`, `org`,
`code-comment`; absent means Markdown for older snapshots).
`supportsTaskMetadata(task)` is the single authority for whether metadata may
be written (`sourceFormat !== 'code-comment'`). Writers suppress automatic
dates for unsupported formats and turn direct date actions into no-ops that
return the unchanged task. Org tasks emit metadata as whitespace-indented lines
below the headline.

## Consequences

- A new format declares its capability once instead of every writer
  re-checking the extension.
- Code-comment tasks never gain metadata; their state changes stay on the
  comment line.
