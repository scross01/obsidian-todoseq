#!/usr/bin/env node
/**
 * Unit-coverage floor enforcement.
 *
 * Reads coverage/coverage-final.json (produced by `npm test`) and enforces:
 *   - Aggregate suite thresholds: statements >= 75, branches >= 65,
 *     functions >= 70, lines >= 75. These live here rather than in
 *     jest.config.json because Jest applies a global coverageThreshold to
 *     every run, so a subset run (a single file or --testNamePattern) failed
 *     on coverage it was never meant to collect. This script is only invoked
 *     by the full-run coverage scripts.
 *   - Hard per-file floor for every src/** file that is not exempt:
 *       statements >= 60, lines >= 60, branches >= 50.
 *   - Exempt files are reported but never fail; each carries a one-line
 *     reason (integration/E2E-owned glue or a separately-tracked controller).
 *   - Goal-tracked files (60-75% statements) are reported. With
 *     --strict-goals the script additionally fails if any goal file is below
 *     75% statements. Strict goals stay red while the backlog is open.
 *
 * The exempt/goal lists were re-derived from the post-plan-161 coverage run
 * (2026-12-19). Re-run `npm test`, then update these lists when a file
 * graduates (exempt -> goal/strong) or a new module lands below the floor.
 */
import fs from 'fs';
import path from 'path';

const coveragePath = path.resolve('coverage/coverage-final.json');

if (!fs.existsSync(coveragePath)) {
  console.error(
    'coverage/coverage-final.json not found. Run `npm test` (or `npm run test:coverage:unit`) first.',
  );
  process.exit(2);
}

const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));

/**
 * Exempt modules: below the 60% statement floor, or post-decomposition
 * DOM-event controllers whose residual branches are integration/E2E-owned.
 * Each value is the one-line reason required by the coverage-floor policy.
 */
const EXEMPT_REASONS = {
  'src/view/task-list/task-list-navigation.ts':
    'Obsidian leaf/workspace/modifier navigation; covered by integration/E2E, not jsdom unit tests.',
  'src/view/task-list/search-suggestions.ts':
    'Post-plan-156 search controller; dropdown/DOM event branches; controller unit tests tracked separately (plan 161 handoff).',
  'src/view/task-list/task-list-task-actions.ts':
    'Post-plan-156 task action/menu glue; coordinator/context-menu branches are integration-owned.',
  'src/view/task-list/saved-searches.ts':
    'Post-plan-156 saved-search dialog controller; modal/dialog flows are integration/E2E-owned.',
  'src/view/task-list/task-list-toolbar.ts':
    'Post-plan-156 toolbar controller; untested settings/future/description event branches are DOM-heavy; controller unit tests tracked separately (plan 161 handoff).',
  'src/ui-manager.ts':
    'Editor/checkbox/context-menu glue; real CodeMirror leaf and DOM listener branches are integration-owned (plan 161).',
  'src/plugin-lifecycle.ts':
    'Plugin registration/lifecycle wiring; covered by the integration suite.',
  'src/view/embedded-task-list/embedded-task-item-renderer.ts':
    'Obsidian item/DOM rendering; integration/E2E-owned.',
  'src/view/editor-extensions/task-formatting.ts':
    'CodeMirror ViewPlugin/table-DOM glue; residual editor/CodeMirror branches are integration-owned (plans 160/161).',
  'src/view/task-list/task-list-view.ts':
    'TaskListView facade; residual onOpen/full-render/navigation wiring is integration-owned (plan 161).',
};
const EXEMPT_FILES = Object.keys(EXEMPT_REASONS);

/**
 * Goal-tracked modules: 60-75% statements. They clear the hard floor but are
 * below the 75% suite goal. --strict-goals fails while any remain below 75%.
 */
const GOAL_TRACKED_FILES = [
  'src/view/task-list/task-list-main-tab.ts',
  'src/settings/settings.ts',
  'src/services/smart-date-processor.ts',
  'src/view/embedded-task-list/task-list-renderer.ts',
  'src/view/task-list/task-list-renderer.ts',
  'src/view/components/saved-search-dialog.ts',
  'src/view/components/search-options-dropdown.ts',
];

const SUITE_THRESHOLDS = {
  statements: 75,
  branches: 65,
  functions: 70,
  lines: 75,
};

const STRICT_GOALS = process.argv.includes('--strict-goals');

function metrics(data) {
  let statements = 0;
  let statementsHit = 0;
  let branches = 0;
  let branchesHit = 0;
  let functions = 0;
  let functionsHit = 0;
  const lineCounts = new Map();

  for (const id of Object.keys(data.statementMap)) {
    statements += 1;
    const count = data.s[id];
    if (count > 0) statementsHit += 1;
    const line = data.statementMap[id].start.line;
    if (!lineCounts.has(line)) lineCounts.set(line, []);
    lineCounts.get(line).push(count);
  }

  for (const id of Object.keys(data.branchMap)) {
    for (const count of data.b[id]) {
      branches += 1;
      if (count > 0) branchesHit += 1;
    }
  }

  for (const id of Object.keys(data.fnMap)) {
    functions += 1;
    if (data.f[id] > 0) functionsHit += 1;
  }

  let lines = 0;
  let linesHit = 0;
  for (const counts of lineCounts.values()) {
    lines += 1;
    if (counts.some((count) => count > 0)) linesHit += 1;
  }

  const pct = (hit, total) => (total ? (hit / total) * 100 : 100);
  return {
    statements: pct(statementsHit, statements),
    branches: pct(branchesHit, branches),
    functions: pct(functionsHit, functions),
    lines: pct(linesHit, lines),
    counts: {
      statements,
      statementsHit,
      branches,
      branchesHit,
      functions,
      functionsHit,
      lines,
      linesHit,
    },
  };
}

const byFile = new Map();
for (const data of Object.values(coverage)) {
  const rel = path.relative(process.cwd(), data.path).split(path.sep).join('/');
  if (!rel.startsWith('src/')) continue;
  byFile.set(rel, metrics(data));
}

// Aggregate across every src file Jest reports, exempt or not: the suite
// thresholds describe the whole unit suite, not the per-file policy.
const totals = {
  statements: 0,
  statementsHit: 0,
  branches: 0,
  branchesHit: 0,
  functions: 0,
  functionsHit: 0,
  lines: 0,
  linesHit: 0,
};
for (const m of byFile.values()) {
  for (const key of Object.keys(totals)) totals[key] += m.counts[key];
}
const suitePct = (hit, total) => (total ? (hit / total) * 100 : 100);
const suite = {
  statements: suitePct(totals.statementsHit, totals.statements),
  branches: suitePct(totals.branchesHit, totals.branches),
  functions: suitePct(totals.functionsHit, totals.functions),
  lines: suitePct(totals.linesHit, totals.lines),
};
const suiteFailures = Object.entries(SUITE_THRESHOLDS)
  .filter(([metric, min]) => suite[metric] < min)
  .map(([metric, min]) => `${metric} ${suite[metric].toFixed(1)}% < ${min}%`);

const exemptSet = new Set(EXEMPT_FILES);
const goalSet = new Set(GOAL_TRACKED_FILES);
const violations = [];
const exemptRows = [];
const goalRows = [];

for (const [file, m] of byFile) {
  if (exemptSet.has(file)) {
    exemptRows.push({ file, ...m });
    continue;
  }

  const failed = [];
  if (m.statements < 60)
    failed.push(`statements ${m.statements.toFixed(1)}% < 60%`);
  if (m.lines < 60) failed.push(`lines ${m.lines.toFixed(1)}% < 60%`);
  if (m.branches < 50) failed.push(`branches ${m.branches.toFixed(1)}% < 50%`);
  if (failed.length > 0) violations.push({ file, failed });

  if (goalSet.has(file)) goalRows.push({ file, ...m });
}

// Goal files that are not exempt but were not in the coverage map (path drift).
for (const file of GOAL_TRACKED_FILES) {
  if (!byFile.has(file)) {
    console.warn(
      `warning: goal-tracked file not found in coverage map: ${file}`,
    );
  }
}
for (const file of EXEMPT_FILES) {
  if (!byFile.has(file)) {
    console.warn(`warning: exempt file not found in coverage map: ${file}`);
  }
}

const fmt = (n) => `${n.toFixed(1)}%`;

console.log(
  `\nSuite coverage: ${fmt(suite.statements)} stmts (>= ${SUITE_THRESHOLDS.statements}%)  ` +
    `${fmt(suite.branches)} br (>= ${SUITE_THRESHOLDS.branches}%)  ` +
    `${fmt(suite.functions)} fn (>= ${SUITE_THRESHOLDS.functions}%)  ` +
    `${fmt(suite.lines)} ln (>= ${SUITE_THRESHOLDS.lines}%)`,
);

if (exemptRows.length > 0) {
  console.log('\nExempt from the hard floor (reported, not failed):');
  for (const row of exemptRows.sort((a, b) => a.statements - b.statements)) {
    console.log(
      `  ${fmt(row.statements).padStart(6)} stmts  ${fmt(row.branches).padStart(6)} br  ${fmt(row.lines).padStart(6)} ln  ${row.file}`,
    );
    console.log(`         reason: ${EXEMPT_REASONS[row.file]}`);
  }
}

if (goalRows.length > 0) {
  console.log('\nGoal-tracked (60-75% statements; strict goal is 75%):');
  for (const row of goalRows.sort((a, b) => a.statements - b.statements)) {
    const flag =
      STRICT_GOALS && row.statements < 75 ? '  <-- below 75% goal' : '';
    console.log(
      `  ${fmt(row.statements).padStart(6)} stmts  ${fmt(row.branches).padStart(6)} br  ${fmt(row.lines).padStart(6)} ln  ${row.file}${flag}`,
    );
  }
}

let failed = false;

if (violations.length > 0) {
  failed = true;
  console.error('\nCoverage floor violations:');
  for (const v of violations) {
    console.error(`  ${v.file}: ${v.failed.join('; ')}`);
  }
}

if (suiteFailures.length > 0) {
  failed = true;
  console.error('\nSuite coverage below threshold:');
  for (const failure of suiteFailures) {
    console.error(`  ${failure}`);
  }
}

if (STRICT_GOALS) {
  const goalFailures = goalRows.filter((r) => r.statements < 75);
  if (goalFailures.length > 0) {
    failed = true;
    console.error(
      `\n--strict-goals: ${goalFailures.length} goal-tracked file(s) below 75% statements (backlog, not a regression):`,
    );
    for (const r of goalFailures.sort((a, b) => a.statements - b.statements)) {
      console.error(`  ${fmt(r.statements).padStart(6)}  ${r.file}`);
    }
  }
}

const checked = byFile.size;
if (!failed) {
  console.log(
    `\ncoverage floor: OK (${checked} files checked, ${exemptRows.length} exempt, ${goalRows.length} goal-tracked${STRICT_GOALS ? ', strict goals met' : ''})`,
  );
  process.exit(0);
}

// Strict-goal backlog is expected to be red until goal files clear 75%;
// per-file and suite failures are regressions.
process.exit(1);
