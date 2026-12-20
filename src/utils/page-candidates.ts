import type { TFile } from 'obsidian';

/**
 * Order destination files for the page picker: markdown files currently open
 * in markdown leaves first (de-duplicated by path, in leaf order), then every
 * other vault markdown file not already listed. The modal supplies the two
 * arrays; this function owns only ordering/dedup so it is unit-testable
 * without an Obsidian runtime.
 */
export function orderDestinationFiles(
  openFiles: TFile[],
  allFiles: TFile[],
): TFile[] {
  const seen = new Set<string>();
  const ordered: TFile[] = [];
  for (const file of openFiles) {
    if (file && !seen.has(file.path)) {
      seen.add(file.path);
      ordered.push(file);
    }
  }
  for (const file of allFiles) {
    if (file && !seen.has(file.path)) {
      seen.add(file.path);
      ordered.push(file);
    }
  }
  return ordered;
}
