import {
  chooseRuntime,
  compareVersions,
  parseAsarVersion,
  type RuntimeCandidate,
} from './integration/helpers/runtime-asar';

function staged(name: string, mtimeMs = 0): RuntimeCandidate {
  return { name, mtimeMs };
}

describe('parseAsarVersion', () => {
  it('reads the version out of an updater asar name', () => {
    expect(parseAsarVersion('obsidian-1.16.0.asar')).toBe('1.16.0');
  });

  it('ignores names that are not plain release asars', () => {
    for (const name of [
      'obsidian.asar',
      'obsidian-1.16.0-beta.asar',
      'obsidian-1.16.0.asar.bak',
      'other.asar',
    ]) {
      expect(parseAsarVersion(name)).toBeNull();
    }
  });
});

describe('compareVersions', () => {
  it('compares numerically, not lexicographically', () => {
    expect(compareVersions('1.16.0', '1.15.1')).toBeGreaterThan(0);
    expect(compareVersions('1.15.1', '1.15.1')).toBe(0);
    expect(compareVersions('1.9.0', '1.10.0')).toBeLessThan(0);
  });
});

describe('chooseRuntime', () => {
  it('falls back to the bundle and warns when it is below minAppVersion', () => {
    const choice = chooseRuntime({
      staged: [],
      bundleVersion: '1.15.1',
      minAppVersion: '1.16.0',
    });
    expect(choice.source).toBe('bundle');
    expect(choice.version).toBe('1.15.1');
    expect(choice.warning).toContain('1.16.0');
  });

  it('does not warn when the bundle satisfies minAppVersion', () => {
    const choice = chooseRuntime({
      staged: [],
      bundleVersion: '1.15.1',
      minAppVersion: '1.15.0',
    });
    expect(choice).toEqual({
      source: 'bundle',
      version: '1.15.1',
      warning: null,
    });
  });

  it('stages a newer candidate without a warning', () => {
    const choice = chooseRuntime({
      staged: [staged('obsidian-1.16.0.asar')],
      bundleVersion: '1.15.1',
      minAppVersion: '1.16.0',
    });
    expect(choice).toEqual({
      source: 'staged',
      version: '1.16.0',
      warning: null,
    });
  });

  it('picks the highest staged version, not the newest file', () => {
    const choice = chooseRuntime({
      staged: [
        staged('obsidian-1.16.0.asar', 9_000),
        staged('obsidian-1.17.0.asar', 1_000),
      ],
      bundleVersion: '1.15.1',
      minAppVersion: '1.16.0',
    });
    expect(choice.version).toBe('1.17.0');
  });

  it('orders by version rather than recency', () => {
    const choice = chooseRuntime({
      staged: [
        staged('obsidian-1.15.1.asar', 9_000),
        staged('obsidian-1.16.0.asar', 1_000),
      ],
      bundleVersion: '1.15.1',
      minAppVersion: '1.16.0',
    });
    expect(choice.version).toBe('1.16.0');
  });

  it('prefers the installed bundle when the staged build is older', () => {
    const choice = chooseRuntime({
      staged: [staged('obsidian-1.14.0.asar')],
      bundleVersion: '1.15.1',
      minAppVersion: '1.14.0',
    });
    expect(choice.source).toBe('bundle');
    expect(choice.version).toBe('1.15.1');
    expect(choice.warning).toContain('1.14.0');
    expect(choice.warning).toContain('1.15.1');
  });

  it('stages when the bundle version is unknown', () => {
    const choice = chooseRuntime({
      staged: [staged('obsidian-1.15.1.asar')],
      bundleVersion: null,
      minAppVersion: '1.15.0',
    });
    expect(choice).toEqual({
      source: 'staged',
      version: '1.15.1',
      warning: null,
    });
  });

  it('reports minAppVersion over the older-than-bundle warning', () => {
    const choice = chooseRuntime({
      staged: [staged('obsidian-1.15.1.asar')],
      bundleVersion: '1.15.1',
      minAppVersion: '1.16.0',
    });
    expect(choice.source).toBe('staged');
    expect(choice.warning).toContain('minAppVersion');
    expect(choice.warning).toContain('1.16.0');
    expect(choice.warning).not.toContain('older than the installed app');
  });

  it('leaves an unknown runtime unreported', () => {
    const choice = chooseRuntime({
      staged: [],
      bundleVersion: null,
      minAppVersion: '1.16.0',
    });
    expect(choice).toEqual({ source: 'bundle', version: null, warning: null });
  });
});
