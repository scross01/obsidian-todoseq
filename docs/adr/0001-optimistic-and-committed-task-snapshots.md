# 0001: Optimistic and committed task snapshots

Date: 2026-12-20

Status: accepted

## Context

UI feedback must be instant, but dependency authorization (blocked tasks,
search, promotion) must never act on a state that has not been persisted. A
single task list cannot serve both: the visible list leads the file while a
write is in flight.

## Decision

`TaskStateManager` publishes two snapshots:

- `getTasks()` is the optimistic projection the UI renders. It advances
  immediately on user intent (`optimisticUpdate`, sync-phase writes).
- `getCommittedTasks()` is persisted truth. It advances only when a scan,
  successful write, or failed-write recovery commits rows
  (`setTasksForPaths`, `setTasksFromScan`, `setCommittedTasksForPaths`,
  `commitTaskByPathAndLine`).

Dependency evaluation reads the committed snapshot (`TaskDependencyManager`
rebuilds from `getCommittedTasks()`), never the optimistic one.

## Consequences

- A blocked-completion gate can trust its snapshot even mid-write.
- Code that needs "what the user sees" must ask for it explicitly; the two
  snapshots have separate revisions (`getRevision`, `getCommittedRevision`).
- Recovery paths must commit persisted truth even when they deliberately do
  not repaint the UI (see ADR 0002).
