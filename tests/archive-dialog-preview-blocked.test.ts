/**
 * @jest-environment jsdom
 *
 * Plan 135 Step 1 — prove whether an archive candidate can be refused by the
 * blocked-completion gate. The archive apply path writes an archived keyword
 * to an already-completed task, so both halves of isCompletionRequest (an
 * incomplete source task, a completed-state target keyword) look false. This
 * test pins the observed outcome with a real TaskUpdateCoordinator and
 * TaskDependencyManager, exactly the call shape ArchiveService.applyArchives
 * makes via deps.apply.
 */
import { TaskDependencyManager } from '../src/services/task-dependency-manager';
import { TaskStateManager } from '../src/services/task-state-manager';
import { TaskUpdateCoordinator } from '../src/services/task-update-coordinator';
import {
  createBaseSettings,
  createBaseTask,
  createTestKeywordManager,
} from './helpers/test-helper';

(window as unknown as { activeDocument: Document }).activeDocument = document;

function createArchiveCandidateFixture() {
  const settings = createBaseSettings({
    additionalArchivedKeywords: ['ARCHIVED'],
  });
  const keywordManager = createTestKeywordManager(settings);
  const state = new TaskStateManager(keywordManager);
  const blocker = createBaseTask({
    path: 'blocker.md',
    line: 0,
    id: 'blocker',
    text: 'Blocker',
    state: 'TODO',
  });
  const candidate = createBaseTask({
    path: 'done.md',
    line: 0,
    id: 'done',
    text: 'Finished work',
    rawText: '- [x] DONE Finished work',
    state: 'DONE',
    completed: true,
    closedDate: new Date(2026, 0, 1),
    blockedBy: ['blocker'],
  });
  state.setTasks([blocker, candidate]);
  const dependencyManager = new TaskDependencyManager(state);
  const writer = {
    updateTaskState: jest.fn(
      async (task: ReturnType<typeof createBaseTask>, newState: string) => ({
        ...task,
        state: newState,
        completed: keywordManager.isCompleted(newState),
      }),
    ),
  };
  const plugin = {
    settings,
    app: { vault: {}, workspace: {} },
    taskEditor: writer,
    taskStateManager: state,
    vaultScanner: undefined,
    embeddedTaskListProcessor: undefined,
    refreshVisibleEditorDecorations: jest.fn(),
    isUserInitiatedUpdate: false,
  };
  const coordinator = new TaskUpdateCoordinator(
    plugin as never,
    state,
    keywordManager,
    { isExpectedChange: () => false } as never,
    dependencyManager,
  );
  return { candidate, coordinator, dependencyManager, writer };
}

describe('archive candidate reachability', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // Observed result (plan 135 step 1): Unreachable. The blocked-completion
  // gate never refuses an archive write — the candidate is already completed
  // and the target is an archived keyword, so isCompletionRequest is false
  // even though the dependency engine still records blocking reasons for it.
  it('is Unreachable: a completed DONE task with an incomplete blocker archives to ARCHIVED without refusal', async () => {
    const { candidate, coordinator, dependencyManager, writer } =
      createArchiveCandidateFixture();

    // The fixture is genuinely blocked-shaped: the dependency engine records
    // a blocking reason for the candidate even though it is completed.
    expect(
      dependencyManager
        .getBlockingReasons('done.md:0')
        .some((reason) => reason.blocking),
    ).toBe(true);

    // The exact call ArchiveService.applyArchives makes via deps.apply.
    const outcome = await coordinator.updateTaskState(
      candidate,
      'ARCHIVED',
      'task-list',
    );

    expect(outcome).toEqual({ status: 'applied' });
    expect(writer.updateTaskState).toHaveBeenCalledTimes(1);
    coordinator.destroy();
  });
});
