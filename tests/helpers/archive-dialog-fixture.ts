import { ArchiveDialog } from '../../src/view/components/archive-dialog';
import {
  ArchiveMatch,
  ArchiveRunResult,
} from '../../src/services/archive-service';
import {
  ArchiveStateMapping,
  TodoTrackerSettings,
} from '../../src/settings/settings-types';
import { createBaseSettings } from './test-helper';

/**
 * A preview match shaped like ArchiveService.evaluateArchiveCriteria output.
 */
export function makeArchiveMatch(
  overrides: Partial<ArchiveMatch> = {},
): ArchiveMatch {
  return {
    path: 'notes.md',
    line: 1,
    rawText: '- [x] DONE Finished thing',
    state: 'DONE',
    target: 'ARCHIVED',
    closedDate: new Date(2026, 0, 1),
    ...overrides,
  } as ArchiveMatch;
}

export interface ArchiveDialogFixture {
  dialog: ArchiveDialog;
  settings: TodoTrackerSettings;
  applyArchives: jest.Mock<Promise<ArchiveRunResult>, unknown[]>;
  saveSettings: jest.Mock<Promise<void>, unknown[]>;
}

export interface ArchiveDialogFixtureOptions {
  /** Matches returned by the faked evaluateArchiveCriteria. */
  matches?: ArchiveMatch[];
  /** Stored state mappings the dialog rows are built from. */
  stateMappings?: ArchiveStateMapping[];
  completedKeywords?: string[];
  archivedKeywords?: string[];
  applyArchives?: () => Promise<ArchiveRunResult>;
}

/**
 * Structural fake plugin + dialog for jsdom tests of the archive dialog's
 * preview, mapping and footer behaviour (pattern of archive-dialog-open).
 */
export function createDialogFixture(
  options: ArchiveDialogFixtureOptions = {},
): ArchiveDialogFixture {
  const settings = createBaseSettings();
  if (options.stateMappings) {
    settings.taskArchive.stateMappings = options.stateMappings;
  }
  const completedKeywords = options.completedKeywords ?? ['DONE'];
  const archivedKeywords = options.archivedKeywords ?? ['ARCHIVED'];
  const keywordManager = {
    getKeywordsForGroup: (group: string) =>
      group === 'completedKeywords' ? completedKeywords : archivedKeywords,
  };
  const saveSettings = jest.fn(async () => {});
  const applyArchives =
    options.applyArchives ??
    jest.fn(async (): Promise<ArchiveRunResult> => ({
      archived: [],
      skipped: [],
      referenceFailures: [],
    }));
  const plugin = {
    settings,
    taskStateManager: {
      getTasks: () => [],
      findTaskByPathAndLine: () => null,
    },
    taskUpdateCoordinator: { updateTaskState: jest.fn() },
    archiveService: {
      evaluateArchiveCriteria: jest.fn(() => options.matches ?? []),
      applyArchives,
      hasUndoableRun: () => false,
    },
    keywordManager,
    vaultScanner: null,
    saveSettings,
    performUndo: jest.fn(),
    app: {},
  };
  const dialog = new ArchiveDialog(plugin as never, keywordManager as never);
  return { dialog, settings, applyArchives, saveSettings };
}

/** Let the dialog's async persistence and apply chains settle. */
export function flushDialogWork(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}
