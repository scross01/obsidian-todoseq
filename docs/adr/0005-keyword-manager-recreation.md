# 0005: Keyword manager recreation

Date: 2026-12-20

Status: accepted

## Context

`KeywordManager` derives keyword resolution (active, completed, archived
groups, checkbox states) from settings at construction. Multiple components
hold a reference: `TaskStateManager`, `TaskUpdateCoordinator` (and its
`RecurrenceCoordinator`), `TaskWriter` and `ArchiveService`. Mutating one
instance in place would be invisible to derived caches and easy to miss; the
repo has already hit stale-keyword bugs after settings changes.

## Decision

`KeywordManager` snapshots settings at construction and is never mutated in
place. On a settings change, `VaultScanner.updateSettings()` builds a new
instance and `TodoTracker.replaceKeywordManager()` installs that same instance
into every holder. That method is the only sanctioned replacement point; a
new holder must be added there.

## Consequences

- Every holder sees the same generation of keyword resolution.
- `setKeywordManager` / `updateKeywordManager` on individual services remain
  the receiving half, but are called only from the replacement point.
- Tests assert holder identity after replacement
  (`tests/runtime-ownership.test.ts`).
