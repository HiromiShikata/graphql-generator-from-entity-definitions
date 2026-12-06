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

const resolvedVersionOf = (packageName: string): string | undefined =>
  lockfile.packages?.[`node_modules/${packageName}`]?.version;

const bumpedDevDependencyTargetVersions: {
  packageName: string;
  targetVersion: string;
}[] = [
  { packageName: '@types/node', targetVersion: '26.6.11' },
  {
    packageName: '@typescript-eslint/eslint-plugin',
    targetVersion: '8.74.0',
  },
  { packageName: '@typescript-eslint/parser', targetVersion: '8.74.0' },
  { packageName: 'eslint', targetVersion: '10.16.0' },
  { packageName: 'prettier', targetVersion: '3.10.1' },
  { packageName: 'ts-jest', targetVersion: '29.4.15' },
];

describe('package-lock.json resolved versions after dependency bump', () => {
  bumpedDevDependencyTargetVersions.forEach(
    ({ packageName, targetVersion }) => {
      it(`resolves ${packageName} to ${targetVersion}`, () => {
        expect(resolvedVersionOf(packageName)).toEqual(targetVersion);
      });
    },
  );
});
