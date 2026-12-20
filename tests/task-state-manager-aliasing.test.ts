/**
 * Characterizes (does not change) TaskStateManager's snapshot aliasing
 * contract, invariant 7 in ARCHITECTURE.md's write-pipeline section:
 * snapshots are new arrays, but element row objects are shared and mutable.
 */

import { TaskStateManager } from '../src/services/task-state-manager';
import {
  createBaseTask,
  createTestKeywordManager,
} from './helpers/test-helper';

describe('TaskStateManager snapshot aliasing contract', () => {
  let manager: TaskStateManager;

  beforeEach(() => {
    manager = new TaskStateManager(createTestKeywordManager());
    manager.setTasks([
      createBaseTask({ path: 'a.md', line: 3 }),
      createBaseTask({ path: 'b.md', line: 7 }),
    ]);
  });

  it('returns a new array, so mutating the snapshot does not shrink internal state', () => {
    const snapshot = manager.getTasks();
    expect(snapshot).toHaveLength(2);

    snapshot.pop();

    expect(snapshot).toHaveLength(1);
    expect(manager.getTasks()).toHaveLength(2);
  });

  it('shares element objects, so in-place row mutations are visible through the manager', () => {
    const row = manager.getTasks()[0];
    const oldLine = row.line;

    manager.adjustLineIndices(row.path, row.line, 1);

    expect(row.line).toBe(oldLine + 1);
    expect(manager.getTasks()[0].line).toBe(oldLine + 1);
  });

  it('returns a separate committed array whose rows are still the shared objects', () => {
    expect(manager.getCommittedTasks()).not.toBe(manager.getTasks());
    expect(manager.getCommittedTasks()[0]).toBe(manager.getTasks()[0]);
  });
});
