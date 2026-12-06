/**
 * Pure, DOM-free decision layer for the archive dialog (extracted from
 * archive-dialog.ts so the component file stays focused on DOM work): the
 * mapping-row derivation shared by the dialog's rows, the preview selection
 * keys and inclusion reconciliation, and the shared-mapping summary rule.
 * No Obsidian imports — everything here unit-tests without the dialog DOM.
 */
import { ArchiveMatch } from '../../services/archive-service';
import { ArchiveStateMapping } from '../../settings/settings-types';

/**
 * One settings/mapping row for the Auto-Archive dialog and settings section.
 * Derived from the user's completed-keyword set plus any stored mappings, so
 * it stays valid by construction: only real keywords appear as sources, and
 * only real archived-group keywords are offered as targets.
 */
export interface ArchiveMappingRow {
  /** Completed-state keyword this row configures (e.g. DONE, CANCELLED). */
  source: string;
  /** Whether this mapping participates in archive runs. */
  enabled: boolean;
  /** Target archived-group keyword (e.g. ARCHIVED, ABANDONED). */
  target: string;
  /** True when the stored target is no longer a valid archived keyword. */
  targetInvalid: boolean;
  /** Valid target options for this row's dropdown (archived keywords, order preserved). */
  validTargets: string[];
}

/**
 * Build one mapping row per completed keyword. Stored mappings carry over
 * `enabled`/`target`; unmapped sources default to disabled with the default
 * target. First stored mapping wins when duplicates exist. Targets that are
 * no longer valid archived keywords are flagged (targetInvalid) but left
 * untouched until the user changes them.
 */
export function buildArchiveMappingRows(
  completedKeywords: string[],
  archivedKeywords: string[],
  stored: ArchiveStateMapping[],
  defaultTarget: string,
): ArchiveMappingRow[] {
  const storedBySource = new Map<string, ArchiveStateMapping>();
  for (const mapping of stored) {
    if (!storedBySource.has(mapping.source)) {
      storedBySource.set(mapping.source, mapping);
    }
  }

  return completedKeywords.map((source) => {
    const mapping = storedBySource.get(source);
    const target = mapping ? mapping.target : defaultTarget;
    return {
      source,
      enabled: mapping ? mapping.enabled : false,
      target,
      targetInvalid:
        mapping !== undefined && !archivedKeywords.includes(mapping.target),
      validTargets: archivedKeywords,
    };
  });
}

/**
 * The completed-keyword pair that built-in keyword lists ship twice (US/UK
 * spelling). In the dialog only, identical alias rows collapse into one row
 * labelled `CANCELED / CANCELLED`; divergent ones stay separate so the user
 * can see (and fix) the difference. Stored mappings always stay
 * one-per-keyword — the grouping is display-only.
 */
const ALIAS_SOURCES = ['CANCELED', 'CANCELLED'];

/**
 * The CANCELED/CANCELLED row pair when their `enabled`, `target` and
 * `targetInvalid` are identical, or null when the pair is absent, incomplete,
 * or divergent (in which case two honest rows are rendered). Pure so the
 * grouping rule stays unit-testable without the dialog DOM.
 */
export function findAliasMappingGroup(
  rows: readonly ArchiveMappingRow[],
): ArchiveMappingRow[] | null {
  const members = rows.filter((row) => ALIAS_SOURCES.includes(row.source));
  if (members.length !== 2) return null;
  const [a, b] = members;
  return a.enabled === b.enabled &&
    a.target === b.target &&
    a.targetInvalid === b.targetInvalid
    ? [a, b]
    : null;
}

/**
 * The single `${state} → ${target}` label shared by every rendered preview
 * match, or null when there are no matches or the mappings differ (in which
 * case the per-row chips stay). Pure so the summary rule stays unit-testable.
 */
export function getSharedMappingLabel(
  matches: readonly Pick<ArchiveMatch, 'state' | 'target'>[],
): string | null {
  if (matches.length === 0) return null;
  const first = `${matches[0].state} \u2192 ${matches[0].target}`;
  for (const match of matches) {
    if (`${match.state} \u2192 ${match.target}` !== first) return null;
  }
  return first;
}

/**
 * Inverse of buildArchiveMappingRows for persistence: rows → stored
 * mappings. Keeps disabled rows and invalid targets so user configuration
 * survives keyword-set changes (invalid targets are simply unusable at run
 * time — the evaluator validates them).
 */
export function toStateMappings(
  rows: ArchiveMappingRow[],
): ArchiveStateMapping[] {
  return rows.map((row) => ({
    source: row.source,
    enabled: row.enabled,
    target: row.target,
  }));
}

/**
 * Merge dialog rows into the stored mappings WITHOUT dropping concurrent
 * writes for sources the dialog does not render (bugfix: the previous
 * whole-array replacement wiped settings-tab toggle changes made while the
 * dialog was open — the two surfaces are simultaneous writers because the
 * dialog opens from the settings tab).
 *
 * - For every source present in `rows`, the dialog's value wins (the user
 *   just changed it there).
 * - Stored entries for unrendered sources pass through untouched (both
 *   known-but-unrendered keywords and legacy entries for removed keywords).
 *
 * Pure: returns a new array; the caller assigns it.
 */
export function mergeMappingRowsIntoStored(
  rows: ArchiveMappingRow[],
  stored: ArchiveStateMapping[],
): ArchiveStateMapping[] {
  const rowSources = new Set(rows.map((row) => row.source));
  const passthrough = stored.filter((m) => !rowSources.has(m.source));
  return [...passthrough, ...toStateMappings(rows)];
}

/** Render cap for the preview list — beyond this, show a muted "N more" footer. */
export const PREVIEW_RENDER_LIMIT = 200;

/**
 * Bulk include controls are scoped to the VISIBLE slice (the rendered rows
 * up to PREVIEW_RENDER_LIMIT), never the whole match set — "select all N"
 * for unrendered rows is a different product decision (plan 015).
 */
export const BULK_INCLUDES_VISIBLE_ONLY = true;

/**
 * Compute the key sets for a bulk include/exclude of the visible preview
 * rows. Pure so the scope rule stays unit-testable: include mode returns the
 * visible keys to add; exclude mode returns them for removal. Sets are
 * deduplicated and disjoint by construction.
 */
export function computeBulkInclude(
  visibleKeys: string[],
  include: boolean,
): { includeKeys: string[]; excludeKeys: string[] } {
  const unique = Array.from(new Set(visibleKeys));
  if (include) {
    return { includeKeys: unique, excludeKeys: [] };
  }
  return { includeKeys: [], excludeKeys: unique };
}

/** Canonical selection identity — same shape as getTaskKey (task-utils): table-cell siblings share path:line. */
export type ArchiveMatchKeyInput = Pick<ArchiveMatch, 'path' | 'line'> & {
  tableCell?: { cellIndex: number };
};

/**
 * Canonical selection key for a preview match: `path:line`, or
 * `path:line:cellIndex` for table-cell matches so two task cells in the same
 * table row are selected independently. Built via join (not path/line
 * template interpolation) so the "no raw key interpolation" grep stays
 * meaningful for this file. Pure and DOM-free so its unit tests need no
 * Obsidian environment.
 */
export function getMatchKey(m: ArchiveMatchKeyInput): string {
  return m.tableCell
    ? [m.path, m.line, m.tableCell.cellIndex].join(':')
    : [m.path, m.line].join(':');
}

/**
 * Fold a refreshed match set into the dialog's inclusion state.
 *
 * A task the preview has never shown before defaults to included. A task the
 * user has already excluded stays excluded, which is the whole reason `seen`
 * is separate from `included`: with one set, every refresh re-added every
 * match and quietly undid the exclusions as soon as any criteria field
 * changed. Keys that no longer match are dropped from `included` so a stale
 * entry can never inflate the apply count, but they stay in `seen`, so a task
 * that stops matching and later comes back does not silently regain inclusion.
 */
export function reconcileInclusions(
  included: Set<string>,
  seen: Set<string>,
  matchKeys: Iterable<string>,
): void {
  const matches = new Set(matchKeys);
  for (const key of matches) {
    if (!seen.has(key)) {
      seen.add(key);
      included.add(key);
    }
  }
  for (const key of Array.from(included)) {
    if (!matches.has(key)) included.delete(key);
  }
}
