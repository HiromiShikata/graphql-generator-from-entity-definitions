import * as fs from 'fs';
import * as path from 'path';

type LockfilePackageEntry = {
  version?: string;
};

type Lockfile = {
  packages?: Record<string, LockfilePackageEntry>;
};

type VersionTuple = [number, number, number];

const lockfilePath = path.resolve(__dirname, 'package-lock.json');
const lockfile: Lockfile = JSON.parse(fs.readFileSync(lockfilePath, 'utf-8'));

const firstPatchedVersion: VersionTuple = [7, 1, 0];

const parseVersion = (version: string): VersionTuple => {
  const [major, minor, patch] = version
    .split('.')
    .map((part) => parseInt(part, 10));
  return [major, minor, patch];
};

const compareVersions = (left: VersionTuple, right: VersionTuple): number => {
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) {
      return left[index] - right[index];
    }
  }
  return 0;
};

const isVulnerableCrossSpawnVersion = (version: string): boolean =>
  compareVersions(parseVersion(version), firstPatchedVersion) < 0;

const isCrossSpawnPackageKey = (packageKey: string): boolean =>
  packageKey === 'node_modules/cross-spawn' ||
  packageKey.endsWith('/node_modules/cross-spawn');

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

describe('package-lock.json cross-spawn resolved versions (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh)', () => {
  it('contains at least one cross-spawn package entry with a version field', () => {
    expect(crossSpawnEntries.length).toBeGreaterThan(0);
  });

  it('does not resolve cross-spawn to a version below 7.1.0', () => {
    crossSpawnEntries.forEach(({ packageKey, version }) => {
      expect({
        packageKey,
        version,
        isVulnerable: isVulnerableCrossSpawnVersion(version),
      }).toEqual({
        packageKey,
        version,
        isVulnerable: false,
      });
    });
  });
});
