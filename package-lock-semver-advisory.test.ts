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

const fixedSemverVersionByMajor: Record<number, VersionTuple> = {
  5: [5, 7, 3],
  6: [6, 3, 2],
  7: [7, 8, 6],
};

const isSemverPackageKey = (packageKey: string): boolean =>
  packageKey === 'node_modules/semver' || packageKey.endsWith('/semver');

const semverEntries: { packageKey: string; version: string }[] = Object.entries(
  lockfile.packages ?? {},
)
  .filter(
    ([packageKey, entry]) =>
      isSemverPackageKey(packageKey) && typeof entry.version === 'string',
  )
  .map(([packageKey, entry]) => ({
    packageKey,
    version: entry.version as string,
  }));

const isVulnerableSemverVersion = (version: string): boolean => {
  const parsed = parseVersion(version);
  const fixed = fixedSemverVersionByMajor[parsed[0]];
  return fixed !== undefined && compareVersionTuples(parsed, fixed) < 0;
};

describe('package-lock.json semver resolved versions (GHSA-rfgr-cjwv-66j6)', () => {
  it('contains at least one semver package entry', () => {
    expect(semverEntries.length).toBeGreaterThan(0);
  });

  it('does not resolve any semver entry to a vulnerable version', () => {
    const vulnerableEntries = semverEntries.filter(({ version }) =>
      isVulnerableSemverVersion(version),
    );
    expect(vulnerableEntries).toEqual([]);
  });
});
