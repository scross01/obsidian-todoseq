/**
 * Module-boundary ratchet guard.
 *
 * The documented layering is utils/types -> parser/search -> services ->
 * view/settings -> plugin root. This suite builds the *runtime* import graph
 * (value imports only; `import type` is erased and creates no runtime edge),
 * fails on any upward edge that is not a documented exception, and caps the
 * size of the largest import cycle.
 *
 * A violation is fixed by moving the shared symbol to a lower layer or by
 * inverting the dependency. Raising KNOWN_EXCEPTIONS or MAX_SCC_SIZE needs a
 * documented reason in the same commit.
 */

import * as fs from 'fs';
import * as path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..');
const SRC_ROOT = path.join(REPO_ROOT, 'src');

interface SourceFile {
  /** Repo-relative POSIX path, e.g. `src/main.ts`. */
  path: string;
  content: string;
}

interface ImportEdge {
  from: string;
  to: string;
}

interface BoundaryReport {
  violations: string[];
  /** Documented exceptions that now allow more edges than actually exist. */
  staleExceptions: string[];
  maxSccSize: number;
}

/**
 * Static relative imports/exports that run at runtime. The `(?!type\b)`
 * lookahead drops `import type`/`export type`, which TypeScript erases.
 */
const RELATIVE_VALUE_IMPORT =
  /(?:import|export)\s+(?!type\b)[^;]*?from\s+["'](\.\.?\/[^"']+)["']/g;

const ROOT_LAYER_FILES = new Set([
  'src/main.ts',
  'src/plugin-lifecycle.ts',
  'src/ui-manager.ts',
]);

function layerOf(file: string): number {
  if (ROOT_LAYER_FILES.has(file)) return 4;
  // Pure types/defaults: importable from every layer.
  if (file === 'src/settings/settings-types.ts') return 0;
  if (file.startsWith('src/view/') || file.startsWith('src/settings/'))
    return 3;
  if (file.startsWith('src/services/')) return 2;
  if (file.startsWith('src/parser/') || file.startsWith('src/search/'))
    return 1;
  return 0; // types, utils
}

/**
 * Post-plan-163 exceptions: the three view UI components EditorController
 * constructs directly. Service-owned menu/date-picker/notice UI; dependency
 * inversion is deferred to the runtime-ownership plan (168).
 */
const KNOWN_EXCEPTIONS: Record<string, number> = {
  'src/services/editor-controller.ts -> src/view/components/task-context-menu.ts': 1,
  'src/services/editor-controller.ts -> src/view/components/date-picker-menu.ts': 1,
  'src/services/editor-controller.ts -> src/view/components/reference-repair-notice.ts': 1,
};

/**
 * Measured after plan 163. The remaining 5-node service core
 * (task-writer, task-update-coordinator, task-state-manager,
 * recurrence-coordinator, task-dependency-manager) is mutually dependent by
 * design; the next structural target is splitting it by interfaces, not by
 * more import moves.
 */
const MAX_SCC_SIZE = 5;

function readSourceFiles(root: string): SourceFile[] {
  const files: SourceFile[] = [];
  const walk = (dir: string): void => {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.ts')) {
        files.push({
          path: path.relative(REPO_ROOT, fullPath).split(path.sep).join('/'),
          content: fs.readFileSync(fullPath, 'utf8'),
        });
      }
    }
  };
  walk(root);
  return files;
}

function resolveRelativeImport(
  fromFile: string,
  specifier: string,
  knownFiles: Set<string>,
): string | null {
  const base = path.posix.normalize(
    path.posix.join(path.posix.dirname(fromFile), specifier),
  );
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) {
    if (knownFiles.has(candidate)) return candidate;
  }
  return null;
}

function extractImportEdges(files: SourceFile[]): ImportEdge[] {
  const knownFiles = new Set(files.map((file) => file.path));
  const edges: ImportEdge[] = [];
  for (const file of files) {
    RELATIVE_VALUE_IMPORT.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = RELATIVE_VALUE_IMPORT.exec(file.content)) !== null) {
      const resolved = resolveRelativeImport(file.path, match[1], knownFiles);
      if (resolved === null) {
        throw new Error(
          `Cannot resolve relative import "${match[1]}" in ${file.path}`,
        );
      }
      edges.push({ from: file.path, to: resolved });
    }
  }
  return edges;
}

/** Tarjan's algorithm; returns the size of the largest strongly connected component. */
function maxStronglyConnectedComponentSize(
  files: SourceFile[],
  edges: ImportEdge[],
): number {
  const adjacency = new Map<string, string[]>(
    files.map((file) => [file.path, []]),
  );
  for (const edge of edges) adjacency.get(edge.from)?.push(edge.to);

  let nextIndex = 0;
  const index = new Map<string, number>();
  const lowLink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  let largest = 0;

  const visit = (node: string): void => {
    index.set(node, nextIndex);
    lowLink.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const neighbour of adjacency.get(node) ?? []) {
      if (!index.has(neighbour)) {
        visit(neighbour);
        lowLink.set(
          node,
          Math.min(lowLink.get(node)!, lowLink.get(neighbour)!),
        );
      } else if (onStack.has(neighbour)) {
        lowLink.set(node, Math.min(lowLink.get(node)!, index.get(neighbour)!));
      }
    }

    if (lowLink.get(node) === index.get(node)) {
      let componentSize = 0;
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        componentSize += 1;
      } while (member !== node);
      largest = Math.max(largest, componentSize);
    }
  };

  for (const file of files) {
    if (!index.has(file.path)) visit(file.path);
  }
  return largest;
}

function checkModuleBoundaries(
  files: SourceFile[],
  exceptions: Record<string, number>,
  maxSccSize: number,
): BoundaryReport {
  const edges = extractImportEdges(files);
  const upwardCounts = new Map<string, number>();
  const violations: string[] = [];

  for (const edge of edges) {
    if (layerOf(edge.to) <= layerOf(edge.from)) continue;
    const pair = `${edge.from} -> ${edge.to}`;
    const count = (upwardCounts.get(pair) ?? 0) + 1;
    upwardCounts.set(pair, count);
    const allowed = exceptions[pair];
    if (allowed === undefined) {
      violations.push(
        `Import from ${edge.from} to ${edge.to} violates the layer direction. ` +
          `Move the shared symbol to a lower layer or invert the dependency; ` +
          `do not add an exception without a documented reason.`,
      );
    } else if (count > allowed) {
      violations.push(
        `Import from ${edge.from} to ${edge.to} occurs ${count} times but ` +
          `KNOWN_EXCEPTIONS allows ${allowed}. Raise the number only with a documented reason.`,
      );
    }
  }

  const staleExceptions = Object.entries(exceptions)
    .filter(([pair, allowed]) => (upwardCounts.get(pair) ?? 0) < allowed)
    .map(
      ([pair, allowed]) =>
        `KNOWN_EXCEPTIONS entry "${pair}" allows ${allowed} but only ` +
        `${upwardCounts.get(pair) ?? 0} remain; lower the number to keep the ratchet tight.`,
    );

  const measuredMaxScc = maxStronglyConnectedComponentSize(files, edges);
  if (measuredMaxScc > maxSccSize) {
    violations.push(
      `Largest import cycle has ${measuredMaxScc} modules (MAX_SCC_SIZE is ${maxSccSize}). ` +
        `Break the cycle by moving shared code to a lower layer or importing it as a type.`,
    );
  }

  return {
    violations,
    staleExceptions,
    maxSccSize: measuredMaxScc,
  };
}

describe('module boundaries', () => {
  it('keeps the src runtime import graph within the layer direction and SCC budget', () => {
    const files = readSourceFiles(SRC_ROOT);
    const report = checkModuleBoundaries(files, KNOWN_EXCEPTIONS, MAX_SCC_SIZE);

    // Stale exceptions are advisory: print the instruction instead of failing.
    if (report.staleExceptions.length > 0) {
      process.stderr.write(report.staleExceptions.join('\n') + '\n');
    }

    expect(report.violations).toEqual([]);
    expect(report.maxSccSize).toBeLessThanOrEqual(MAX_SCC_SIZE);
  });

  it('detects a forbidden upward value import', () => {
    const files: SourceFile[] = [
      {
        path: 'src/parser/consumer.ts',
        content: `import { helper } from '../services/provider';\n`,
      },
      {
        path: 'src/services/provider.ts',
        content: 'export const helper = 1;\n',
      },
    ];

    const report = checkModuleBoundaries(files, {}, MAX_SCC_SIZE);

    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toContain(
      'Import from src/parser/consumer.ts to src/services/provider.ts violates the layer direction.',
    );
  });

  it('ignores type-only imports because they are erased at runtime', () => {
    const files: SourceFile[] = [
      {
        path: 'src/parser/consumer.ts',
        content: `import type { Provider } from '../services/provider';\n`,
      },
      {
        path: 'src/services/provider.ts',
        content: 'export interface Provider { value: number }\n',
      },
    ];

    const report = checkModuleBoundaries(files, {}, MAX_SCC_SIZE);

    expect(report.violations).toEqual([]);
  });

  it('allows a documented exception at its ratcheted count and flags a stale entry', () => {
    const files: SourceFile[] = [
      {
        path: 'src/parser/consumer.ts',
        content: `import { helper } from '../services/provider';\n`,
      },
      {
        path: 'src/services/provider.ts',
        content: 'export const helper = 1;\n',
      },
    ];
    const pair = 'src/parser/consumer.ts -> src/services/provider.ts';

    const atCount = checkModuleBoundaries(files, { [pair]: 1 }, MAX_SCC_SIZE);
    expect(atCount.violations).toEqual([]);
    expect(atCount.staleExceptions).toEqual([]);

    const stale = checkModuleBoundaries(files, { [pair]: 2 }, MAX_SCC_SIZE);
    expect(stale.violations).toEqual([]);
    expect(stale.staleExceptions).toHaveLength(1);
    expect(stale.staleExceptions[0]).toContain('lower the number');
  });

  it('fails when a documented exception is exceeded', () => {
    const files: SourceFile[] = [
      {
        path: 'src/parser/consumer.ts',
        content:
          `import { helper } from '../services/provider';\n` +
          `import { other } from '../services/provider';\n`,
      },
      {
        path: 'src/services/provider.ts',
        content: 'export const helper = 1;\nexport const other = 2;\n',
      },
    ];
    const pair = 'src/parser/consumer.ts -> src/services/provider.ts';

    const report = checkModuleBoundaries(files, { [pair]: 1 }, MAX_SCC_SIZE);

    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toContain('occurs 2 times');
  });

  it('fails when the largest import cycle exceeds the budget', () => {
    const files: SourceFile[] = Array.from({ length: 6 }, (_, index) => ({
      path: `src/utils/cycle-${index}.ts`,
      content: `import { value } from './cycle-${(index + 1) % 6}';\nexport const value = ${index};\n`,
    }));

    const report = checkModuleBoundaries(files, {}, MAX_SCC_SIZE);

    expect(report.maxSccSize).toBe(6);
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toContain(
      'Largest import cycle has 6 modules',
    );
  });
});
