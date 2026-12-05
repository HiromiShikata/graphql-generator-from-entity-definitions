import * as fs from 'fs';
import * as path from 'path';

type LockfilePackageEntry = {
  version?: string;
};

type Lockfile = {
  packages?: Record<string, LockfilePackageEntry>;
};

const lockfilePath = path.resolve(__dirname, 'package-lock.json');
const lockfile: Lockfile = JSON.parse(fs.readFileSync(lockfilePath, 'utf-8'));

type VersionTuple = [number, number, number];

const parseVersion = (version: string): VersionTuple => {
  const [major, minor, patch] = version
    .split('.')
    .map((part) => parseInt(part, 10));
  return [major, minor, patch];
};

const compareVersionTuples = (a: VersionTuple, b: VersionTuple): number => {
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) {
      return a[index] - b[index];
    }
  }
  return 0;
};

const isAtLeast = (
  version: string,
  lowerBoundInclusive: VersionTuple,
): boolean =>
  compareVersionTuples(parseVersion(version), lowerBoundInclusive) >= 0;

const isCrossSpawnPackageKey = (packageKey: string): boolean =>
  packageKey === 'node_modules/cross-spawn' ||
  packageKey.endsWith('/cross-spawn');

const crossSpawnEntries: { packageKey: string; version: string }[] =
  Object.entries(lockfile.packages ?? {})
    .filter(
      ([packageKey, entry]) =>
        isCrossSpawnPackageKey(packageKey) && typeof entry.version === 'string',
    )
    .map(([packageKey, entry]) => ({
      packageKey,
      version: entry.version as string,
    }));

const firstFixedCrossSpawnVersion: VersionTuple = [7, 1, 1];

describe('package-lock.json cross-spawn advisory GHSA-w3gc-668g-rf8f', () => {
  it('contains at least one cross-spawn entry', () => {
    expect(crossSpawnEntries.length).toBeGreaterThan(0);
  });

  it('has no cross-spawn entry below 7.1.1', () => {
    const vulnerableEntries = crossSpawnEntries.filter(
      ({ version }) => !isAtLeast(version, firstFixedCrossSpawnVersion),
    );
    expect(vulnerableEntries).toEqual([]);
  });
});
