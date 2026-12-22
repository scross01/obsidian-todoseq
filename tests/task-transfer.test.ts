/**
 * Transfers write through TaskWriter: destination appends are atomic, the
 * source is revalidated before it changes, and table tasks move one cell.
 */

import { App, TFile } from 'obsidian';
import TodoTracker from '../src/main';
import { TaskWriter } from '../src/services/task-writer';
import { TaskReferenceService } from '../src/services/task-reference-service';
import { Task } from '../src/types/task';
import {
  createBaseSettings,
  createBaseTask,
  createTestKeywordManager,
} from './helpers/test-helper';

class MemoryFile extends TFile {
  path: string;
  constructor(path: string) {
    super();
    this.path = path;
  }
}

interface Harness {
  store: Map<string, string>;
  writer: TaskWriter;
  file: (path: string) => TFile;
}

function harness(
  files: Record<string, string>,
  unreadable: string[] = [],
): Harness {
  const store = new Map(Object.entries(files));
  const read = async (file: TFile): Promise<string> => {
    if (unreadable.includes(file.path)) throw new Error('unreadable');
    return store.get(file.path) ?? '';
  };
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) =>
        store.has(path) ? new MemoryFile(path) : null,
      read,
      cachedRead: read,
      getFiles: () => [...store.keys()].map((path) => new MemoryFile(path)),
      process: async (file: TFile, fn: (data: string) => string) => {
        const next = fn(store.get(file.path) ?? '');
        store.set(file.path, next);
        return next;
      },
      modify: async (file: TFile, data: string) => {
        store.set(file.path, data);
      },
    },
    workspace: { getActiveViewOfType: () => null },
  };
  const settings = { ...createBaseSettings(), migrateToTodayState: 'DONE' };
  const plugin = { app, settings };
  const writer = new TaskWriter(
    plugin as unknown as TodoTracker,
    createTestKeywordManager(createBaseSettings()),
  );
  return {
    store,
    writer,
    file: (path: string) => new MemoryFile(path),
  };
}

const SOURCE = 'notes/source.md';
const DEST = 'notes/today.md';
const SOURCE_TEXT = 'Intro\n\n- [ ] TODO Water the plants\n';

function task(overrides: Partial<Task> = {}): Task {
  return createBaseTask({
    path: SOURCE,
    line: 0,
    text: 'Water the plants',
    state: 'TODO',
    rawText: '- [ ] TODO Water the plants',
    ...overrides,
  });
}

describe('TaskWriter blocker history migration', () => {
  const taggedSource = [
    'Intro',
    '',
    'TODO Water the plants',
    ':PROPERTIES:',
    ':ID: water-1',
    ':BLOCKER: data-02',
    ':END:',
    '',
  ].join('\n');

  it('moves an active reference to history and keeps other properties', async () => {
    const h = harness({ [SOURCE]: taggedSource, [DEST]: '' });
    const result = await h.writer.migrateBlockerHistory(
      task({
        line: 2,
        state: 'TODO',
        rawText: 'TODO Water the plants',
        id: 'water-1',
        blockedBy: ['data-02'],
      }),
      'to-history',
      ['data-02'],
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe(
      [
        'Intro',
        '',
        'TODO Water the plants',
        ':PROPERTIES:',
        ':ID: water-1',
        ':ARCHIVED_BLOCKER: data-02',
        ':END:',
        '',
      ].join('\n'),
    );
  });

  it('is idempotent when the reference is already history', async () => {
    const h = harness({ [SOURCE]: taggedSource, [DEST]: '' });
    const dependent = task({
      line: 2,
      state: 'TODO',
      rawText: 'TODO Water the plants',
      blockedBy: ['data-02'],
    });
    await h.writer.migrateBlockerHistory(dependent, 'to-history', ['data-02']);
    const once = h.store.get(SOURCE);
    const second = await h.writer.migrateBlockerHistory(
      dependent,
      'to-history',
      ['data-02'],
    );

    expect(second.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe(once);
  });

  it('promotes history back to the active list', async () => {
    const source = taggedSource.replace(':BLOCKER:', ':ARCHIVED_BLOCKER:');
    const h = harness({ [SOURCE]: source, [DEST]: '' });
    const result = await h.writer.migrateBlockerHistory(
      task({
        line: 2,
        state: 'TODO',
        rawText: 'TODO Water the plants',
        archivedBlockers: ['data-02'],
      }),
      'to-active',
      ['data-02'],
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toContain(':BLOCKER: data-02');
    expect(h.store.get(SOURCE)).not.toContain('ARCHIVED_BLOCKER');
  });
});

describe('TaskWriter transfers', () => {
  it('copies the block and leaves the source untouched', async () => {
    const h = harness({ [SOURCE]: SOURCE_TEXT, [DEST]: 'Existing\n' });
    const result = await h.writer.transferTask(
      task({ line: 2 }),
      h.file(DEST),
      'copy',
    );
    expect(result.status).toBe('success');
    expect(h.store.get(DEST)).toBe('Existing\n\n- [ ] TODO Water the plants\n');
    expect(h.store.get(SOURCE)).toBe(SOURCE_TEXT);
  });

  it('reuses a persisted ID when the task snapshot is stale', async () => {
    const source = [
      'TODO Water the plants',
      ':PROPERTIES:',
      ':ID: water-1',
      ':END:',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source });

    const first = await h.writer.ensureTaskId(task({ line: 0, id: undefined }));
    const second = await h.writer.ensureTaskId(
      task({ line: 0, id: undefined }),
    );

    expect(first.identity).toBe('water-1');
    expect(second.identity).toBe('water-1');
    expect(h.store.get(SOURCE)).toBe(source);
  });

  it('reuses a persisted anchor when the task snapshot is stale', async () => {
    const anchored = 'Intro\n\n- [ ] TODO Water the plants ^todoseq-existing\n';
    const h = harness({ [SOURCE]: anchored });

    const result = await h.writer.ensureBlockAnchor(task({ line: 2 }));

    expect(result.status).toBe('success');
    expect(result.link).toBe('[[notes/source#^todoseq-existing]]');
    expect(h.store.get(SOURCE)).toBe(anchored);
  });

  it('keeps both payloads when two copies race for the destination', async () => {
    const h = harness({ [SOURCE]: SOURCE_TEXT, [DEST]: '' });
    const other = createBaseTask({
      path: 'notes/other.md',
      line: 0,
      text: 'Call the plumber',
      state: 'TODO',
      rawText: '- [ ] TODO Call the plumber',
    });
    h.store.set('notes/other.md', '- [ ] TODO Call the plumber\n');
    const [a, b] = await Promise.all([
      h.writer.transferTask(task({ line: 2 }), h.file(DEST), 'copy'),
      h.writer.transferTask(other, h.file(DEST), 'copy'),
    ]);
    expect([a.status, b.status]).toEqual(['success', 'success']);
    const destination = h.store.get(DEST) ?? '';
    expect(destination).toContain('Water the plants');
    expect(destination).toContain('Call the plumber');
  });

  it('moves a task by removing only its lines', async () => {
    const h = harness({ [SOURCE]: SOURCE_TEXT, [DEST]: '' });
    const result = await h.writer.transferTask(
      task({ line: 2 }),
      h.file(DEST),
      'move',
    );
    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe('Intro\n\n');
    expect(h.store.get(DEST)).toContain('Water the plants');
  });

  it('refuses a stale source without touching the destination', async () => {
    const h = harness({ [SOURCE]: SOURCE_TEXT, [DEST]: 'Existing\n' });
    h.store.set(SOURCE, 'Intro\n\n- [ ] TODO Something else\n');
    const result = await h.writer.transferTask(
      task({ line: 2 }),
      h.file(DEST),
      'move',
    );
    expect(result.status).toBe('stale-source');
    expect(h.store.get(DEST)).toBe('Existing\n');
    expect(h.store.get(SOURCE)).toBe('Intro\n\n- [ ] TODO Something else\n');
  });

  it('leaves the source intact when the destination write fails', async () => {
    const h = harness({ [SOURCE]: SOURCE_TEXT });
    const app = (h.writer as unknown as { plugin: { app: App } }).plugin.app;
    const originalProcess = app.vault.process;
    app.vault.process = async () => {
      throw new Error('disk full');
    };
    try {
      const result = await h.writer.transferTask(
        task({ line: 2 }),
        h.file(DEST),
        'move',
      );
      expect(result.status).toBe('destination-failed');
      expect(h.store.get(SOURCE)).toBe(SOURCE_TEXT);
    } finally {
      app.vault.process = originalProcess;
    }
  });

  it('migrates the source keyword after copying', async () => {
    const h = harness({ [SOURCE]: SOURCE_TEXT, [DEST]: '' });
    const result = await h.writer.transferTask(
      task({ line: 2 }),
      h.file(DEST),
      'migrate',
    );
    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe('Intro\n\n- [ ] DONE Water the plants\n');
    expect(h.store.get(DEST)).toContain('- [ ] TODO Water the plants');
  });

  it('carries a properties drawer with a copied task', async () => {
    const source = [
      'Intro',
      '',
      'TODO Water the plants',
      ':PROPERTIES:',
      ':ID: water-1',
      ':BLOCKER: data-02',
      ':END:',
      'SCHEDULED: <2026-05-10 Sun>',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source, [DEST]: '' });
    const result = await h.writer.transferTask(
      task({ line: 2, state: 'TODO', rawText: 'TODO Water the plants' }),
      h.file(DEST),
      'copy',
    );
    expect(result.status).toBe('success');
    const destination = h.store.get(DEST) ?? '';
    expect(destination).toContain(':BLOCKER: data-02');
    expect(destination).toMatch(/:ID: [0-9a-f-]{36}/);
    expect(destination).not.toContain(':ID: water-1');
    expect(destination).toContain(':END:\nSCHEDULED:');
  });

  it('moves the whole drawer and leaves no metadata behind', async () => {
    const source = [
      'Intro',
      '',
      'TODO Water the plants',
      ':PROPERTIES:',
      ':ID: water-1',
      ':END:',
      'DESCRIPTION: keep',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source, [DEST]: '' });
    await h.writer.transferTask(
      task({ line: 2, state: 'TODO', rawText: 'TODO Water the plants' }),
      h.file(DEST),
      'move',
    );
    expect(h.store.get(SOURCE)).toBe('Intro\n\n');
    expect(h.store.get(DEST)).toContain(
      ':ID: water-1\n:END:\nDESCRIPTION: keep',
    );
  });

  it('migrates while retaining the drawer and history lines', async () => {
    const source = [
      'Intro',
      '',
      'TODO Water the plants',
      ':PROPERTIES:',
      ':ID: water-1',
      ':END:',
      'SCHEDULED: <2026-05-10 Sun>',
      'STARTED: [2026-05-09 Sat]',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source, [DEST]: '' });
    await h.writer.transferTask(
      task({ line: 2, state: 'TODO', rawText: 'TODO Water the plants' }),
      h.file(DEST),
      'migrate',
    );
    expect(h.store.get(SOURCE)).not.toContain(':ID:');
    expect(h.store.get(SOURCE)).toContain('STARTED:');
    expect(h.store.get(SOURCE)).not.toContain('SCHEDULED:');
    expect(h.store.get(DEST)).toContain(':ID: water-1');
  });

  it('migrates nested task identity out of the retained source', async () => {
    const source = [
      'Intro',
      '',
      '- [ ] TODO Parent ^parent',
      '  :PROPERTIES:',
      '  :ID: parent-1',
      '  :END:',
      '  - [ ] TODO Child ^child',
      '    :PROPERTIES:',
      '    :ID: child-1',
      '    :END:',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await h.writer.transferTask(
      task({
        line: 2,
        text: 'Parent',
        rawText: '- [ ] TODO Parent ^parent',
      }),
      h.file(DEST),
      'migrate',
    );

    expect(result.status).toBe('success');
    const retained = h.store.get(SOURCE) ?? '';
    expect(retained).toContain('- [ ] DONE Parent');
    expect(retained).toContain('  - [ ] TODO Child');
    expect(retained).not.toContain('^parent');
    expect(retained).not.toContain('^child');
    expect(retained).not.toContain('parent-1');
    expect(retained).not.toContain('child-1');
    const destination = h.store.get(DEST) ?? '';
    expect(destination).toContain('Parent ^parent');
    expect(destination).toContain('Child ^child');
    expect(destination).toContain('parent-1');
    expect(destination).toContain('child-1');
  });

  it('reads quoted retained drawers with the task property grammar', async () => {
    const source = [
      'Intro',
      '',
      '- [ ] TODO Parent ^parent',
      '> :PROPERTIES:',
      '> :ID: parent-1',
      '> :KEEP: retained',
      '> :END:',
      '  - [ ] TODO Child ^child',
      '    :PROPERTIES:',
      '    :ID: child-1',
      '    :END:',
      '- [ ] TODO Neighbor ^neighbor',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await h.writer.transferTask(
      task({
        line: 2,
        text: 'Parent',
        rawText: '- [ ] TODO Parent ^parent',
      }),
      h.file(DEST),
      'migrate',
    );

    expect(result.status).toBe('success');
    const retained = h.store.get(SOURCE) ?? '';
    expect(retained).toContain('- [ ] DONE Parent');
    expect(retained).not.toContain('parent-1');
    expect(retained).not.toContain('child-1');
    expect(retained).toContain(':KEEP: retained');
    expect(retained).toContain('- [ ] TODO Neighbor ^neighbor');
    expect(h.store.get(DEST)).toContain(':ID: parent-1');
  });

  it('moves a table task by clearing only its cell', async () => {
    const row = '| a\\|b | TODO Water the plants | keep |';
    const h = harness({ [SOURCE]: row + '\n', [DEST]: '' });
    const tableTask = task({
      line: 0,
      text: 'Water the plants',
      rawText: row,
      isTableTask: true,
      tableCell: { cellIndex: 1 },
    });
    const result = await h.writer.transferTask(tableTask, h.file(DEST), 'move');
    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe('| a\\|b |  | keep |\n');
    expect(h.store.get(DEST)).toBe('TODO Water the plants\n');
  });

  it('removes a table row when the task was its only content', async () => {
    const row = '| TODO Water the plants |';
    const h = harness({ [SOURCE]: row + '\n', [DEST]: '' });
    const result = await h.writer.transferTask(
      task({
        line: 0,
        rawText: row,
        isTableTask: true,
        tableCell: { cellIndex: 0 },
      }),
      h.file(DEST),
      'move',
    );
    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe('');
  });
});

describe('TaskWriter table transfer metadata', () => {
  const CELL =
    'TODO Water the plants<br>SCHEDULED: <2026-03-01 .+1w -2d><br>DEADLINE: <2026-02-28><br>CLOSED: [2026-02-27]<br>DESCRIPTION: desc';
  const ROW = `| a | ${CELL} | keep |\n`;
  const TRANSFERRED = [
    'TODO Water the plants',
    'SCHEDULED: <2026-03-01 .+1w -2d>',
    'DEADLINE: <2026-02-28>',
    'CLOSED: [2026-02-27]',
    'DESCRIPTION: desc',
  ].join('\n');

  const tableTask = (row: string, overrides: Partial<Task> = {}): Task =>
    task({
      line: 0,
      text: 'Water the plants',
      rawText: row.split('|')[2]?.trim() ?? row,
      isTableTask: true,
      tableCell: { cellIndex: 1 },
      ...overrides,
    });

  it('moves every inline metadata segment to standalone lines', async () => {
    const h = harness({ [SOURCE]: ROW, [DEST]: '' });

    const result = await h.writer.transferTask(
      tableTask(ROW),
      h.file(DEST),
      'move',
    );

    expect(result.status).toBe('success');
    expect(h.store.get(DEST)).toBe(TRANSFERRED + '\n');
    expect(h.store.get(SOURCE)).toBe('| a |  | keep |\n');
  });

  it('copies inline metadata and leaves the source row untouched', async () => {
    const h = harness({ [SOURCE]: ROW, [DEST]: 'Existing\n' });

    const result = await h.writer.transferTask(
      tableTask(ROW),
      h.file(DEST),
      'copy',
    );

    expect(result.status).toBe('success');
    expect(h.store.get(DEST)).toBe('Existing\n\n' + TRANSFERRED + '\n');
    expect(h.store.get(SOURCE)).toBe(ROW);
  });

  it('migrates inline metadata and keeps history in the source cell', async () => {
    const h = harness({ [SOURCE]: ROW, [DEST]: '' });

    const result = await h.writer.transferTask(
      tableTask(ROW),
      h.file(DEST),
      'migrate',
    );

    expect(result.status).toBe('success');
    expect(h.store.get(DEST)).toBe(TRANSFERRED + '\n');
    expect(h.store.get(SOURCE)).toBe(
      '| a | DONE Water the plants<br>CLOSED: [2026-02-27]<br>DESCRIPTION: desc | keep |\n',
    );
  });

  it.each(['<br>', '<br/>', '<BR />'])(
    'recognizes the %s break variant',
    async (breakTag) => {
      const cell = `TODO Water the plants${breakTag}SCHEDULED: <2026-03-01>${breakTag}DEADLINE: <2026-02-28 .+1w -2d>`;
      const row = `| ${cell} |\n`;
      const h = harness({ [SOURCE]: row, [DEST]: '' });

      const result = await h.writer.transferTask(
        tableTask(row, { tableCell: { cellIndex: 0 } }),
        h.file(DEST),
        'move',
      );

      expect(result.status).toBe('success');
      expect(h.store.get(DEST)).toBe(
        'TODO Water the plants\nSCHEDULED: <2026-03-01>\nDEADLINE: <2026-02-28 .+1w -2d>\n',
      );
      expect(h.store.get(SOURCE)).toBe('');
    },
  );

  it('keeps a trailing block anchor on the first line when copying', async () => {
    const row = '| TODO Water the plants ^water<br>SCHEDULED: <2026-03-01> |\n';
    const h = harness({ [SOURCE]: row, [DEST]: '' });

    const result = await h.writer.transferTask(
      tableTask(row, {
        tableCell: { cellIndex: 0 },
        embedReference: '^water',
      }),
      h.file(DEST),
      'copy',
    );

    expect(result.status).toBe('success');
    const destination = h.store.get(DEST) ?? '';
    expect(destination.split('\n')[0]).toMatch(/^TODO Water the plants \^\S+$/);
    expect(destination).toContain('SCHEDULED: <2026-03-01>');
  });

  it('keeps interleaved history when migrating a dated cell', async () => {
    const row =
      '| TODO Water the plants<br>SCHEDULED: <2026-03-01><br>CLOSED: [2026-02-27]<br>DEADLINE: <2026-02-28> |\n';
    const h = harness({ [SOURCE]: row, [DEST]: '' });

    const result = await h.writer.transferTask(
      tableTask(row, { tableCell: { cellIndex: 0 } }),
      h.file(DEST),
      'migrate',
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe(
      '| DONE Water the plants<br>CLOSED: [2026-02-27] |\n',
    );
    expect(h.store.get(DEST)).toBe(
      'TODO Water the plants\nSCHEDULED: <2026-03-01>\nCLOSED: [2026-02-27]\nDEADLINE: <2026-02-28>\n',
    );
  });

  it('removes an otherwise empty row after moving a dated task', async () => {
    const row = '| TODO Water the plants<br>SCHEDULED: <2026-03-01> |\n';
    const h = harness({ [SOURCE]: row, [DEST]: '' });

    const result = await h.writer.transferTask(
      tableTask(row, { tableCell: { cellIndex: 0 } }),
      h.file(DEST),
      'move',
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe('');
    expect(h.store.get(DEST)).toBe(
      'TODO Water the plants\nSCHEDULED: <2026-03-01>\n',
    );
  });

  it('leaves a dated table task intact when the destination write fails', async () => {
    const h = harness({ [SOURCE]: ROW });
    const app = (h.writer as unknown as { plugin: { app: App } }).plugin.app;
    const originalProcess = app.vault.process;
    app.vault.process = async () => {
      throw new Error('disk full');
    };
    try {
      const result = await h.writer.transferTask(
        tableTask(ROW),
        h.file(DEST),
        'move',
      );
      expect(result.status).toBe('destination-failed');
      expect(h.store.get(SOURCE)).toBe(ROW);
    } finally {
      app.vault.process = originalProcess;
    }
  });

  it('rejects a cell with unrecognized trailing content before appending', async () => {
    const row =
      '| TODO Water the plants<br>SCHEDULED: <2026-03-01><br>mystery note |\n';
    const h = harness({ [SOURCE]: row, [DEST]: 'Existing\n' });

    const result = await h.writer.transferTask(
      tableTask(row, { tableCell: { cellIndex: 0 } }),
      h.file(DEST),
      'move',
    );

    expect(result.status).toBe('stale-source');
    expect(h.store.get(DEST)).toBe('Existing\n');
    expect(h.store.get(SOURCE)).toBe(row);
  });
});

describe('TaskWriter transfer reference repair', () => {
  const ANCHORED_SOURCE = [
    'Intro',
    '',
    '- [ ] TODO Water the plants ^water',
    ':PROPERTIES:',
    ':ID: water-1',
    ':END:',
    '',
  ].join('\n');

  const anchoredTask = (overrides: Partial<Task> = {}): Task =>
    task({
      line: 2,
      rawText: '- [ ] TODO Water the plants ^water',
      embedReference: '^water',
      id: 'water-1',
      ...overrides,
    });

  it('repairs a dependent BLOCKER in another file after a move', async () => {
    const dependent = [
      'TODO Child',
      ':PROPERTIES:',
      ':BLOCKER: [[notes/source#^water]]',
      ':END:',
      '',
    ].join('\n');
    const h = harness({
      [SOURCE]: ANCHORED_SOURCE,
      [DEST]: '',
      'notes/dependent.md': dependent,
    });

    const result = await h.writer.transferTask(
      anchoredTask(),
      h.file(DEST),
      'move',
    );

    expect(result.status).toBe('success');
    expect(result.referenceRepairs?.[0].applied).toBe(1);
    expect(h.store.get('notes/dependent.md')).toContain(
      '[[notes/today#^water]]',
    );
    expect(h.store.get(DEST)).toContain('Water the plants ^water');
  });

  it('repairs prose links and embeds in a note with no tasks', async () => {
    const prose = 'See [[notes/source#^water]] and ![[notes/source#^water]].';
    const h = harness({
      [SOURCE]: ANCHORED_SOURCE,
      [DEST]: '',
      'notes/prose.md': prose,
    });

    const result = await h.writer.transferTask(
      anchoredTask(),
      h.file(DEST),
      'move',
    );

    expect(result.status).toBe('success');
    expect(result.referenceRepairs?.[0].applied).toBe(2);
    expect(h.store.get('notes/prose.md')).toBe(
      'See [[notes/today#^water]] and ![[notes/today#^water]].',
    );
  });

  it("repairs a reference in the moved task's own file", async () => {
    const child = [
      'TODO Child',
      ':PROPERTIES:',
      ':BLOCKER: [[notes/source#^water]]',
      ':END:',
      '',
    ].join('\n');
    const h = harness({
      [SOURCE]: ANCHORED_SOURCE + child,
      [DEST]: '',
    });

    await h.writer.transferTask(anchoredTask(), h.file(DEST), 'move');

    expect(h.store.get(SOURCE)).toContain('[[notes/today#^water]]');
    expect(h.store.get(SOURCE)).not.toContain('Water the plants');
  });

  it('forks identity on copy and remaps only internal references', async () => {
    const source = [
      'Intro',
      '',
      '- [ ] TODO Water the plants ^water',
      ':PROPERTIES:',
      ':ID: water-1',
      ':BLOCKER: [[notes/source#^water]]',
      ':END:',
      '',
    ].join('\n');
    const external = [
      'TODO Other',
      ':PROPERTIES:',
      ':BLOCKER: [[notes/source#^water]]',
      ':END:',
      '',
    ].join('\n');
    const h = harness({
      [SOURCE]: source,
      [DEST]: '',
      'notes/external.md': external,
    });

    const result = await h.writer.transferTask(
      anchoredTask(),
      h.file(DEST),
      'copy',
    );

    expect(result.status).toBe('success');
    const destination = h.store.get(DEST) ?? '';
    const copiedAnchor = /\^todoseq-[a-z0-9]+/.exec(destination)?.[0];
    expect(copiedAnchor).toBeDefined();
    expect(destination).toContain(`Water the plants ${copiedAnchor}`);
    expect(destination).not.toContain(':ID: water-1');
    expect(destination).toContain(`:BLOCKER: [[notes/today#${copiedAnchor}]]`);
    expect(h.store.get('notes/external.md')).toContain(
      '[[notes/source#^water]]',
    );
    expect(h.store.get(SOURCE)).toContain(':ID: water-1');
  });

  it('preserves dollar sequences in aliases when remapping copied links', async () => {
    const source = [
      'Intro',
      '',
      '- [ ] TODO Water the plants ^water',
      ':PROPERTIES:',
      ':ID: water-1',
      ':BLOCKER: [[notes/source#^water|Cost $& $1]]',
      ':END:',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await h.writer.transferTask(
      anchoredTask(),
      h.file(DEST),
      'copy',
    );

    expect(result.status).toBe('success');
    const destination = h.store.get(DEST) ?? '';
    const copiedAnchor = /\^todoseq-[a-z0-9]+/.exec(destination)?.[0];
    expect(copiedAnchor).toBeDefined();
    expect(destination).toContain(
      `:BLOCKER: [[notes/today#${copiedAnchor}|Cost $& $1]]`,
    );
  });

  it('gives separate copies distinct anchors', async () => {
    const h = harness({
      [SOURCE]: ANCHORED_SOURCE,
      'notes/a.md': '',
      'notes/b.md': '',
    });
    await h.writer.transferTask(anchoredTask(), h.file('notes/a.md'), 'copy');
    await h.writer.transferTask(anchoredTask(), h.file('notes/b.md'), 'copy');
    const first = /\^todoseq-[a-z0-9]+/.exec(
      h.store.get('notes/a.md') ?? '',
    )?.[0];
    const second = /\^todoseq-[a-z0-9]+/.exec(
      h.store.get('notes/b.md') ?? '',
    )?.[0];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first).not.toBe(second);
  });

  it('migrates identity to the destination and off the retained source', async () => {
    const dependent = [
      'TODO Child',
      ':PROPERTIES:',
      ':BLOCKER: [[notes/source#^water]]',
      ':END:',
      '',
    ].join('\n');
    const h = harness({
      [SOURCE]: ANCHORED_SOURCE,
      [DEST]: '',
      'notes/dependent.md': dependent,
    });

    const result = await h.writer.transferTask(
      anchoredTask(),
      h.file(DEST),
      'migrate',
    );

    expect(result.status).toBe('success');
    const source = h.store.get(SOURCE) ?? '';
    expect(source).toContain('- [ ] DONE Water the plants');
    expect(source).not.toContain('^water');
    expect(source).not.toContain(':ID:');
    expect(h.store.get(DEST)).toContain(':ID: water-1');
    expect(h.store.get(DEST)).toContain('Water the plants ^water');
    expect(h.store.get('notes/dependent.md')).toContain(
      '[[notes/today#^water]]',
    );
  });

  it('reports a failed repair and retries only that link', async () => {
    const h = harness({
      [SOURCE]: ANCHORED_SOURCE,
      [DEST]: '',
      'notes/a.md': 'A [[notes/source#^water]]',
      'notes/broken.md': 'B [[notes/source#^water]]',
    });
    const app = (h.writer as unknown as { plugin: { app: App } }).plugin.app;
    const originalProcess = app.vault.process;
    app.vault.process = async (file: TFile, fn: (data: string) => string) => {
      if (file.path === 'notes/broken.md') throw new Error('locked');
      return originalProcess(file, fn);
    };

    try {
      const result = await h.writer.transferTask(
        anchoredTask(),
        h.file(DEST),
        'move',
      );
      expect(result.status).toBe('partial-references');
      expect(h.store.get(DEST)).toContain('Water the plants');
      expect(h.store.get(SOURCE)).not.toContain('Water the plants');
      expect(h.store.get('notes/a.md')).toContain('[[notes/today#^water]]');
      expect(h.writer.hasPendingReferenceRepairs()).toBe(true);
    } finally {
      app.vault.process = originalProcess;
    }

    const reports = await h.writer.retryPendingReferenceRepairs();
    expect(reports[0].applied).toBe(1);
    expect(h.store.get('notes/broken.md')).toBe('B [[notes/today#^water]]');
    expect(h.writer.hasPendingReferenceRepairs()).toBe(false);
  });

  it('applies readable repairs when another note cannot be scanned or written', async () => {
    const h = harness(
      {
        [SOURCE]: ANCHORED_SOURCE,
        [DEST]: '',
        'notes/a.md': 'A [[notes/source#^water]]',
        'notes/locked.md': 'B [[notes/source#^water]]',
        'notes/unreadable.md': 'C [[notes/source#^water]]',
      },
      ['notes/unreadable.md'],
    );
    const app = (h.writer as unknown as { plugin: { app: App } }).plugin.app;
    const originalProcess = app.vault.process;
    app.vault.process = async (file: TFile, fn: (data: string) => string) => {
      if (file.path === 'notes/locked.md') throw new Error('locked');
      return originalProcess(file, fn);
    };

    try {
      const result = await h.writer.transferTask(
        anchoredTask(),
        h.file(DEST),
        'move',
      );

      expect(result.status).toBe('partial-references');
      expect(result.reason).toContain('notes/unreadable.md');
      expect(result.unreadablePaths).toEqual(['notes/unreadable.md']);
      expect(h.store.get('notes/a.md')).toBe('A [[notes/today#^water]]');
      expect(h.store.get('notes/locked.md')).toBe('B [[notes/source#^water]]');
      expect(h.writer.hasPendingReferenceRepairs()).toBe(true);
    } finally {
      app.vault.process = originalProcess;
    }
  });

  it('reports a complete discovery failure without inventing edit retries', async () => {
    const h = harness({ [SOURCE]: ANCHORED_SOURCE, [DEST]: '' });
    const collect = jest
      .spyOn(TaskReferenceService.prototype, 'collectAnchorReferences')
      .mockRejectedValue(new Error('cache unavailable'));

    try {
      const result = await h.writer.transferTask(
        anchoredTask(),
        h.file(DEST),
        'move',
      );

      expect(result.status).toBe('partial-references');
      expect(result.referenceDiscoveryFailed).toBe(true);
      expect(result.reason).toContain('could not be scanned');
      expect(result.unreadablePaths).toBeUndefined();
      expect(h.writer.hasPendingReferenceRepairs()).toBe(false);
    } finally {
      collect.mockRestore();
    }
  });

  it('repairs references to nested anchors after a move', async () => {
    const source = [
      'Intro',
      '',
      '- [ ] TODO Parent ^parent',
      '  - [ ] TODO Child ^child',
      '',
    ].join('\n');
    const dependent = [
      'TODO Dependent',
      ':PROPERTIES:',
      ':BLOCKER: [[notes/source#^parent]] [[notes/source#^child]]',
      ':END:',
      '',
    ].join('\n');
    const h = harness({
      [SOURCE]: source,
      [DEST]: '',
      'notes/dependent.md': dependent,
    });

    const result = await h.writer.transferTask(
      task({
        line: 2,
        text: 'Parent',
        rawText: '- [ ] TODO Parent ^parent',
      }),
      h.file(DEST),
      'move',
    );

    expect(result.status).toBe('success');
    expect(h.store.get('notes/dependent.md')).toBe(
      'TODO Dependent\n:PROPERTIES:\n:BLOCKER: [[notes/today#^parent]] [[notes/today#^child]]\n:END:\n',
    );
    expect(h.store.get(DEST)).toContain('Parent ^parent');
    expect(h.store.get(DEST)).toContain('Child ^child');
  });

  it('leaves an unharmed transfer untouched when nothing references it', async () => {
    const h = harness({ [SOURCE]: ANCHORED_SOURCE, [DEST]: '' });
    const result = await h.writer.transferTask(
      anchoredTask(),
      h.file(DEST),
      'move',
    );
    expect(result.status).toBe('success');
    expect(result.referenceRepairs).toBeUndefined();
  });
});

describe('Copy anchor placement', () => {
  const anchorTask = (
    line: number,
    rawText: string,
    overrides: Partial<Task> = {},
  ): Task =>
    task({
      line,
      rawText,
      text: 'Water the plants',
      state: 'TODO',
      ...overrides,
    });

  it('puts a new anchor on the task line when it has no metadata', async () => {
    const source = '- [ ] TODO Water the plants\n';
    const h = harness({ [SOURCE]: source });

    const result = await h.writer.ensureBlockAnchor(
      anchorTask(0, '- [ ] TODO Water the plants'),
    );

    expect(result.status).toBe('success');
    expect(result.identity).toMatch(/^todoseq-[0-9a-f]{8}$/);
    expect(h.store.get(SOURCE)).toBe(
      `- [ ] TODO Water the plants ^${result.identity}\n`,
    );
  });

  it('puts a new anchor on the final metadata line', async () => {
    const source =
      '- [ ] TODO Water the plants\n  SCHEDULED: <2026-11-23 Mon>\n';
    const h = harness({ [SOURCE]: source });

    const result = await h.writer.ensureBlockAnchor(
      anchorTask(0, '- [ ] TODO Water the plants'),
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe(
      `- [ ] TODO Water the plants\n  SCHEDULED: <2026-11-23 Mon> ^${result.identity}\n`,
    );
  });

  it('puts a new anchor after :END:', async () => {
    const source = [
      '- [ ] TODO Water the plants',
      ':PROPERTIES:',
      ':ID: water-1',
      ':END:',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source });

    const result = await h.writer.ensureBlockAnchor(
      anchorTask(0, '- [ ] TODO Water the plants'),
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe(
      [
        '- [ ] TODO Water the plants',
        ':PROPERTIES:',
        ':ID: water-1',
        `:END: ^${result.identity}`,
        '',
      ].join('\n'),
    );
  });

  it('relocates a legacy task-line anchor once and keeps the same link', async () => {
    const source =
      '- [ ] TODO Water the plants ^water\n  SCHEDULED: <2026-11-23 Mon>\n';
    const h = harness({ [SOURCE]: source });

    const first = await h.writer.ensureBlockAnchor(
      anchorTask(0, '- [ ] TODO Water the plants ^water', {
        embedReference: '^water',
      }),
    );
    expect(first.status).toBe('success');
    expect(first.link).toBe('[[notes/source#^water]]');
    expect(h.store.get(SOURCE)).toBe(
      '- [ ] TODO Water the plants\n  SCHEDULED: <2026-11-23 Mon> ^water\n',
    );

    const second = await h.writer.ensureBlockAnchor(
      anchorTask(0, '- [ ] TODO Water the plants', {
        embedReference: '^water',
      }),
    );
    expect(second.link).toBe(first.link);
    expect(h.store.get(SOURCE)).toBe(
      '- [ ] TODO Water the plants\n  SCHEDULED: <2026-11-23 Mon> ^water\n',
    );
  });

  it('reuses a block-end anchor from a stale snapshot without writing', async () => {
    const source =
      '- [ ] TODO Water the plants\n  SCHEDULED: <2026-11-23 Mon> ^water\n';
    const h = harness({ [SOURCE]: source });

    const result = await h.writer.ensureBlockAnchor(
      anchorTask(0, '- [ ] TODO Water the plants'),
    );

    expect(result.status).toBe('success');
    expect(result.link).toBe('[[notes/source#^water]]');
    expect(h.store.get(SOURCE)).toBe(source);
  });

  it('keeps a task-line anchor when metadata is separated by a blank line', async () => {
    const source =
      '- [ ] TODO Water the plants\n\n  SCHEDULED: <2026-11-23 Mon>\n';
    const h = harness({ [SOURCE]: source });

    const result = await h.writer.ensureBlockAnchor(
      anchorTask(0, '- [ ] TODO Water the plants'),
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe(
      `- [ ] TODO Water the plants ^${result.identity}\n\n  SCHEDULED: <2026-11-23 Mon>\n`,
    );
  });

  it('does not put the anchor on an indented continuation paragraph', async () => {
    const source = '- [ ] TODO Water the plants\n  Continuation prose.\n';
    const h = harness({ [SOURCE]: source });

    const result = await h.writer.ensureBlockAnchor(
      anchorTask(0, '- [ ] TODO Water the plants'),
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe(
      `- [ ] TODO Water the plants ^${result.identity}\n  Continuation prose.\n`,
    );
  });

  it('is byte-idempotent and returns one anchor for repeated calls', async () => {
    const source = '- [ ] TODO Water the plants\n';
    const h = harness({ [SOURCE]: source });
    const t = anchorTask(0, '- [ ] TODO Water the plants');

    const first = await h.writer.ensureBlockAnchor(t);
    const once = h.store.get(SOURCE);
    const second = await h.writer.ensureBlockAnchor(t);

    expect(second.link).toBe(first.link);
    expect(h.store.get(SOURCE)).toBe(once);
    expect(once?.match(/\^todoseq-[0-9a-f]{8}/g)).toHaveLength(1);
  });
});

describe('Anchor preservation through writes', () => {
  it('leaves a block-end anchor on its metadata line after a state change', async () => {
    const source =
      'TODO Water the plants\nSCHEDULED: <2026-11-23 Mon> ^water\n';
    const h = harness({ [SOURCE]: source });

    await h.writer.applyLineUpdate(
      task({
        line: 0,
        rawText: 'TODO Water the plants',
        text: 'Water the plants',
        state: 'TODO',
        embedReference: '^water',
      }),
      'DONE',
      true,
      true,
    );

    expect(h.store.get(SOURCE)).toBe(
      'DONE Water the plants\nSCHEDULED: <2026-11-23 Mon> ^water\n',
    );
  });

  it('moves a block-end anchor to :END: when a drawer is added', async () => {
    const source =
      'TODO Water the plants\nSCHEDULED: <2026-11-23 Mon> ^water\n';
    const h = harness({ [SOURCE]: source });

    await h.writer.ensureTaskId(
      task({
        line: 0,
        rawText: 'TODO Water the plants',
        text: 'Water the plants',
        state: 'TODO',
        embedReference: '^water',
        id: undefined,
      }),
    );

    const out = h.store.get(SOURCE) ?? '';
    expect(out).toContain(':PROPERTIES:');
    expect(out).toMatch(/:END: \^water\n$/);
  });

  it('relocates an anchor to the task line when its date line is removed', async () => {
    const source =
      'TODO Water the plants\nSCHEDULED: <2026-11-23 Mon> ^water\n';
    const h = harness({ [SOURCE]: source });

    await h.writer.removeTaskScheduledDate(
      task({
        line: 0,
        rawText: 'TODO Water the plants',
        text: 'Water the plants',
        state: 'TODO',
        embedReference: '^water',
      }),
    );

    expect(h.store.get(SOURCE)).toBe('TODO Water the plants ^water\n');
  });

  it('keeps the anchor on the rolled date line', async () => {
    const source =
      'TODO Water the plants\nSCHEDULED: <2026-11-23 Mon> ^water\n';
    const h = harness({ [SOURCE]: source });

    await h.writer.applyRecurrenceUpdate(
      task({
        line: 0,
        rawText: 'TODO Water the plants',
        text: 'Water the plants',
        state: 'TODO',
        embedReference: '^water',
        scheduledDate: new Date(2026, 10, 23),
      }),
      { newScheduledDate: new Date(2026, 10, 24) },
    );

    const out = h.store.get(SOURCE) ?? '';
    expect(out).toContain('SCHEDULED: <2026-11-24');
    expect(out).toMatch(/\^water\n$/);
  });
});

describe('Transfer identity with an anchored drawer end', () => {
  const source = [
    'Intro',
    '',
    '- [ ] TODO Water the plants',
    ':PROPERTIES:',
    ':ID: water-1',
    ':END: ^water',
    '',
  ].join('\n');

  const blockTask = (): Task =>
    task({ line: 2, embedReference: '^water', id: 'water-1' });

  it('copies with a fresh ID and anchor, leaving the source untouched', async () => {
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await h.writer.transferTask(
      blockTask(),
      h.file(DEST),
      'copy',
    );

    expect(result.status).toBe('success');
    const destination = h.store.get(DEST) ?? '';
    expect(destination).toMatch(/:ID: [0-9a-f-]{36}/);
    expect(destination).toMatch(/:END: \^todoseq-[0-9a-f]{8}/);
    expect(destination).not.toContain(':ID: water-1');
    expect(h.store.get(SOURCE)).toBe(source);
  });

  it('moves the anchored drawer without changing its identity', async () => {
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await h.writer.transferTask(
      blockTask(),
      h.file(DEST),
      'move',
    );

    expect(result.status).toBe('success');
    expect(h.store.get(DEST)).toContain(':END: ^water');
    expect(h.store.get(DEST)).toContain(':ID: water-1');
    expect(h.store.get(SOURCE)).toBe('Intro\n\n');
  });

  it('migrates identity out of the retained source', async () => {
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await h.writer.transferTask(
      blockTask(),
      h.file(DEST),
      'migrate',
    );

    expect(result.status).toBe('success');
    expect(h.store.get(DEST)).toContain(':END: ^water');
    const retained = h.store.get(SOURCE) ?? '';
    expect(retained).not.toContain('^water');
    expect(retained).not.toContain(':ID: water-1');
    expect(retained).not.toContain(':PROPERTIES:');
  });
});

describe('TaskWriter transfer source conflicts', () => {
  interface MemoryEditor {
    lines: string[];
    lineCount(): number;
    getLine(line: number): string;
    getValue(): string;
    replaceRange(
      text: string,
      from: { line: number; ch: number },
      to: { line: number; ch: number },
    ): void;
  }

  const appOf = (h: Harness): App =>
    (h.writer as unknown as { plugin: { app: App } }).plugin.app;

  const memoryEditor = (text: string): MemoryEditor => {
    const lines = text.split('\n');
    const offset = (position: { line: number; ch: number }): number => {
      let result = 0;
      for (let i = 0; i < position.line; i++) {
        result += (lines[i] ?? '').length + 1;
      }
      return result + position.ch;
    };
    return {
      lines,
      lineCount: () => lines.length,
      getLine: (line) => lines[line] ?? '',
      getValue: () => lines.join('\n'),
      replaceRange: (text, from, to) => {
        const value = lines.join('\n');
        const next =
          value.slice(0, offset(from)) + text + value.slice(offset(to));
        lines.splice(0, lines.length, ...next.split('\n'));
      },
    };
  };

  const useSourceEditor = (h: Harness, editor: MemoryEditor): (() => void) => {
    const app = appOf(h);
    const original = app.workspace.getActiveViewOfType;
    app.workspace.getActiveViewOfType = (() => ({
      file: h.file(SOURCE),
      editor,
    })) as unknown as typeof app.workspace.getActiveViewOfType;
    return () => {
      app.workspace.getActiveViewOfType = original;
    };
  };

  /** Edit the source right after the destination write lands. */
  const transferWithEdit = async (
    h: Harness,
    transferred: Task,
    action: 'copy' | 'move' | 'migrate',
    edit: (lines: string[]) => void,
    editor?: MemoryEditor,
  ): Promise<Awaited<ReturnType<TaskWriter['transferTask']>>> => {
    const app = appOf(h);
    const originalProcess = app.vault.process;
    app.vault.process = async (file: TFile, fn: (data: string) => string) => {
      const next = fn(h.store.get(file.path) ?? '');
      h.store.set(file.path, next);
      if (file.path === DEST) {
        if (editor) {
          edit(editor.lines);
        } else {
          const lines = (h.store.get(SOURCE) ?? '').split('\n');
          edit(lines);
          h.store.set(SOURCE, lines.join('\n'));
        }
      }
      return next;
    };
    try {
      return await h.writer.transferTask(transferred, h.file(DEST), action);
    } finally {
      app.vault.process = originalProcess;
    }
  };

  const ANCHORED_SOURCE = [
    '- [ ] TODO Water the plants ^water',
    'SCHEDULED: <2026-03-01>',
    '',
  ].join('\n');
  const DEPENDENT = 'See [[notes/source#^water]].\n';

  it('keeps a deadline edited during a move and reports partial', async () => {
    const h = harness({
      [SOURCE]: ANCHORED_SOURCE,
      [DEST]: '',
      'notes/dependent.md': DEPENDENT,
    });

    const result = await transferWithEdit(
      h,
      task({
        line: 0,
        rawText: '- [ ] TODO Water the plants ^water',
        embedReference: '^water',
      }),
      'move',
      (lines) => {
        lines[1] = 'SCHEDULED: <2026-04-01>';
      },
    );

    expect(result.status).toBe('partial');
    expect(h.store.get(DEST)).toBe(
      '- [ ] TODO Water the plants ^water\nSCHEDULED: <2026-03-01>\n',
    );
    expect(h.store.get(SOURCE)).toContain('SCHEDULED: <2026-04-01>');
    expect(h.store.get(SOURCE)).toContain('Water the plants');
    expect(h.store.get('notes/dependent.md')).toBe(DEPENDENT);
  });

  it('keeps a child inserted during a move and reports partial', async () => {
    const source = '- [ ] TODO Water the plants\n';
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await transferWithEdit(
      h,
      task({ line: 0 }),
      'move',
      (lines) => {
        lines.splice(1, 0, '  - [ ] TODO Child');
      },
    );

    expect(result.status).toBe('partial');
    expect(h.store.get(SOURCE)).toBe(
      '- [ ] TODO Water the plants\n  - [ ] TODO Child\n',
    );
    expect(h.store.get(DEST)).toBe('- [ ] TODO Water the plants\n');
  });

  it('keeps an extended title and reports partial', async () => {
    const h = harness({
      [SOURCE]: '- [ ] TODO Water the plants\n',
      [DEST]: '',
    });

    const result = await transferWithEdit(
      h,
      task({ line: 0 }),
      'move',
      (lines) => {
        lines[0] = '- [ ] TODO Water the plants now';
      },
    );

    expect(result.status).toBe('partial');
    expect(h.store.get(SOURCE)).toBe('- [ ] TODO Water the plants now\n');
    expect(h.store.get(DEST)).toBe('- [ ] TODO Water the plants\n');
  });

  it('keeps a renamed anchor and skips reference repair', async () => {
    const h = harness({
      [SOURCE]: ANCHORED_SOURCE,
      [DEST]: '',
      'notes/dependent.md': DEPENDENT,
    });

    const result = await transferWithEdit(
      h,
      task({
        line: 0,
        rawText: '- [ ] TODO Water the plants ^water',
        embedReference: '^water',
      }),
      'move',
      (lines) => {
        lines[0] = '- [ ] TODO Water the plants ^renamed';
      },
    );

    expect(result.status).toBe('partial');
    expect(h.store.get('notes/dependent.md')).toBe(DEPENDENT);
    expect(h.store.get(SOURCE)).toContain('^renamed');
    expect(h.store.get(DEST)).toContain('^water');
  });

  it('keeps a deadline edited during a migrate and reports partial', async () => {
    const source = [
      '- [ ] TODO Water the plants',
      'SCHEDULED: <2026-03-01>',
      'DEADLINE: <2026-02-28>',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await transferWithEdit(
      h,
      task({ line: 0 }),
      'migrate',
      (lines) => {
        lines[2] = 'DEADLINE: <2026-03-15>';
      },
    );

    expect(result.status).toBe('partial');
    expect(h.store.get(SOURCE)).toContain('DEADLINE: <2026-03-15>');
    expect(h.store.get(SOURCE)).toContain('SCHEDULED: <2026-03-01>');
    expect(h.store.get(DEST)).toContain('DEADLINE: <2026-02-28>');
  });

  it('keeps a target cell date edited during a table move and reports partial', async () => {
    const row = '| TODO Water the plants<br>SCHEDULED: <2026-03-01> | keep |\n';
    const h = harness({ [SOURCE]: row, [DEST]: '' });

    const result = await transferWithEdit(
      h,
      task({
        line: 0,
        rawText: 'TODO Water the plants',
        isTableTask: true,
        tableCell: { cellIndex: 0 },
      }),
      'move',
      (lines) => {
        lines[0] = lines[0].replace('<2026-03-01>', '<2026-04-01>');
      },
    );

    expect(result.status).toBe('partial');
    expect(h.store.get(SOURCE)).toBe(
      '| TODO Water the plants<br>SCHEDULED: <2026-04-01> | keep |\n',
    );
    expect(h.store.get(DEST)).toBe(
      'TODO Water the plants\nSCHEDULED: <2026-03-01>\n',
    );
  });

  it('keeps a target cell date edited during a table migrate and reports partial', async () => {
    const row = '| TODO Water the plants<br>DEADLINE: <2026-02-28> | keep |\n';
    const h = harness({ [SOURCE]: row, [DEST]: '' });

    const result = await transferWithEdit(
      h,
      task({
        line: 0,
        rawText: 'TODO Water the plants',
        isTableTask: true,
        tableCell: { cellIndex: 0 },
      }),
      'migrate',
      (lines) => {
        lines[0] = lines[0].replace('<2026-02-28>', '<2026-03-15>');
      },
    );

    expect(result.status).toBe('partial');
    expect(h.store.get(SOURCE)).toBe(
      '| TODO Water the plants<br>DEADLINE: <2026-03-15> | keep |\n',
    );
    expect(h.store.get(DEST)).toBe(
      'TODO Water the plants\nDEADLINE: <2026-02-28>\n',
    );
  });

  it('keeps a deadline edited in the live editor during a move', async () => {
    const source = '- [ ] TODO Water the plants\nSCHEDULED: <2026-03-01>\n';
    const h = harness({ [SOURCE]: source, [DEST]: '' });
    const editor = memoryEditor(source);
    const restore = useSourceEditor(h, editor);

    try {
      const result = await transferWithEdit(
        h,
        task({ line: 0 }),
        'move',
        (lines) => {
          lines[1] = 'SCHEDULED: <2026-04-01>';
        },
        editor,
      );

      expect(result.status).toBe('partial');
      expect(editor.getValue()).toContain('SCHEDULED: <2026-04-01>');
      expect(editor.getValue()).toContain('Water the plants');
      expect(h.store.get(DEST)).toBe(
        '- [ ] TODO Water the plants\nSCHEDULED: <2026-03-01>\n',
      );
    } finally {
      restore();
    }
  });

  it('still moves when the edit lands outside the block', async () => {
    const source = [
      '- [ ] TODO Water the plants',
      '- [ ] TODO Neighbor',
      'SCHEDULED: <2026-03-01>',
      '',
    ].join('\n');
    const h = harness({ [SOURCE]: source, [DEST]: '' });

    const result = await transferWithEdit(
      h,
      task({ line: 0 }),
      'move',
      (lines) => {
        lines[2] = 'SCHEDULED: <2026-04-01>';
      },
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe(
      '- [ ] TODO Neighbor\nSCHEDULED: <2026-04-01>\n',
    );
  });

  it('still moves a table task when a sibling cell changes', async () => {
    const row = '| TODO Water the plants | keep |\n';
    const h = harness({ [SOURCE]: row, [DEST]: '' });

    const result = await transferWithEdit(
      h,
      task({
        line: 0,
        rawText: 'TODO Water the plants',
        isTableTask: true,
        tableCell: { cellIndex: 0 },
      }),
      'move',
      (lines) => {
        lines[0] = lines[0].replace('keep', 'edited');
      },
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe('|  | edited |\n');
  });

  it('still moves an unchanged task', async () => {
    const h = harness({
      [SOURCE]: '- [ ] TODO Water the plants\n',
      [DEST]: '',
    });

    const result = await transferWithEdit(h, task({ line: 0 }), 'move', () => {
      // no edit
    });

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe('');
  });

  it('copies the snapshot even when the source is edited meanwhile', async () => {
    const h = harness({
      [SOURCE]: '- [ ] TODO Water the plants\n',
      [DEST]: '',
    });

    const result = await transferWithEdit(
      h,
      task({ line: 0 }),
      'copy',
      (lines) => {
        lines[0] = '- [ ] TODO Water the plants now';
      },
    );

    expect(result.status).toBe('success');
    expect(h.store.get(SOURCE)).toBe('- [ ] TODO Water the plants now\n');
    expect(h.store.get(DEST)).toBe('- [ ] TODO Water the plants\n');
  });
});
