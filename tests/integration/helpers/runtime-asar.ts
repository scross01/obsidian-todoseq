/**
 * Pure runtime-asar selection. No filesystem access, so the decision the
 * integration harness makes before launching Obsidian can be unit tested.
 */

export interface RuntimeCandidate {
  /** File name, e.g. `obsidian-1.16.0.asar`. */
  name: string;
  /** Modification time in ms; only breaks ties between equal versions. */
  mtimeMs: number;
}

export interface RuntimeChoice {
  source: 'staged' | 'bundle';
  /** Chosen version, or null when the installed bundle's version is unknown. */
  version: string | null;
  /** Operator-facing problem, or null when nothing needs attention. */
  warning: string | null;
}

const ASAR_NAME = /^obsidian-(\d+)\.(\d+)\.(\d+)\.asar$/;

export function parseAsarVersion(name: string): string | null {
  const match = ASAR_NAME.exec(name);
  if (!match) return null;
  return `${match[1]}.${match[2]}.${match[3]}`;
}

export function compareVersions(a: string, b: string): number {
  const partsA = a.split('.').map(Number);
  const partsB = b.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (partsA[index] ?? 0) - (partsB[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

function newest(candidates: RuntimeCandidate[]): RuntimeCandidate | null {
  const parsed = candidates
    .map((candidate) => ({
      candidate,
      version: parseAsarVersion(candidate.name),
    }))
    .filter(
      (entry): entry is { candidate: RuntimeCandidate; version: string } =>
        entry.version !== null,
    )
    .sort(
      (a, b) =>
        compareVersions(b.version, a.version) ||
        b.candidate.mtimeMs - a.candidate.mtimeMs,
    );
  return parsed[0]?.candidate ?? null;
}

export function chooseRuntime(input: {
  staged: RuntimeCandidate[];
  bundleVersion: string | null;
  minAppVersion: string;
}): RuntimeChoice {
  const best = newest(input.staged);
  const bestVersion = best ? parseAsarVersion(best.name) : null;

  let choice: RuntimeChoice;
  if (bestVersion === null) {
    choice = { source: 'bundle', version: input.bundleVersion, warning: null };
  } else if (
    input.bundleVersion !== null &&
    compareVersions(bestVersion, input.bundleVersion) < 0
  ) {
    choice = {
      source: 'bundle',
      version: input.bundleVersion,
      warning:
        `The staged runtime ${bestVersion} is older than the installed app ` +
        `${input.bundleVersion}; using the installed bundle.`,
    };
  } else {
    choice = { source: 'staged', version: bestVersion, warning: null };
  }

  if (
    choice.version !== null &&
    compareVersions(choice.version, input.minAppVersion) < 0
  ) {
    return {
      ...choice,
      warning:
        `The chosen runtime ${choice.version} is below manifest minAppVersion ` +
        `${input.minAppVersion}; integration tests would exercise an app ` +
        `version this plugin does not support.`,
    };
  }

  return choice;
}
