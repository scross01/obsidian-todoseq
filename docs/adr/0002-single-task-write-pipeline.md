# 0002: Single task write pipeline

Date: 2026-12-20

Status: accepted

## Context

Task mutations come from the editor, reader view, task list, embedded lists,
dashboards, archive undo and recurrence. Concurrent writes to the same file
or the same task can lose updates or publish stale results.

## Decision

All task mutations go through `TaskUpdateCoordinator.updateTask`:

- `pendingTaskUpdates` serializes rapid updates to one task.
- `fileUpdateQueues` serializes writes per file (single writer per file).
- Each request reserves a write generation; UI publication is gated on
  `fileWriteGenerations.get(path) === generation`, so an older write can never
  overwrite newer intent.
- A failed write recovers persisted truth through
  `VaultScanner.reconcileFileAfterFailedWrite`, bypassing its own skip marker,
  and commits without repainting when a successor owns the file.

The invariants are listed in `ARCHITECTURE.md` ("Write-pipeline invariants")
and pinned by `tests/write-pipeline-invariants.test.ts`.

## Consequences

- New write paths must enqueue through the coordinator rather than writing
  directly; `TaskWriter` remains the content writer beneath it.
- Recovery is part of the pipeline, not an ad-hoc retry, so failure handling
  and generation ordering stay in one place.
