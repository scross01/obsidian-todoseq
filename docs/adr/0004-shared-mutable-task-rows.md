# 0004: Shared mutable task rows

Date: 2026-12-20

Status: accepted

## Context

The task list renders large vaults on every keystroke-adjacent update. Deep
copying every `Task` on every snapshot would allocate per row per revision,
and line-index adjustments must reach every snapshot of a row at once.

## Decision

Snapshots return new arrays but share their element objects:

- `getTasks()` / `getCommittedTasks()` return `[...internal]`.
- Row objects are shared and may be mutated in place for performance
  (`adjustLineIndices`, `optimisticUpdate`, committed-row patches).
- The committed array is a separate array even when its rows are the same
  objects as the visible snapshot.

Consumers must not retain a snapshot across a revision without re-reading.
This records the current contract; it is not an endorsement of a future
immutable model.

## Consequences

- Snapshots are O(n) array copies, not O(n) row copies.
- Any consumer caching rows across revisions can observe in-place changes;
  the rule is to re-read after `getRevision()` / `getCommittedRevision()`
  changes.
- Making rows immutable would be a separate, large design decision.
