import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type PackageManager = 'yarn' | 'npm' | 'bun';

export interface PackageManagerDetection {
  packageManager: PackageManager;
  /** Absolute dir holding the lockfile that decided it; unset when no lockfile was found. */
  lockfileDir?: string;
}

const LOCKFILES: readonly [string, PackageManager][] = [
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
];

function lockfileAt(dir: string): PackageManager | null {
  for (const [file, pm] of LOCKFILES) {
    if (existsSync(resolve(dir, file))) return pm;
  }
  return null;
}

function packageManagerFieldAt(dir: string): PackageManager | null {
  try {
    const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8')) as { packageManager?: unknown };
    if (typeof pkg.packageManager !== 'string') return null;
    const name = pkg.packageManager.split('@')[0];
    return name === 'bun' || name === 'yarn' || name === 'npm' ? name : null;
  } catch {
    return null;
  }
}

/**
 * Package manager for the generated install/prebuild commands. `dirs` go from
 * nearest to farthest (app dir, then the monorepo/git root): the first lockfile
 * wins, then the first `packageManager` field (Corepack), then yarn (#72).
 */
export function detectPackageManager(...dirs: string[]): PackageManagerDetection {
  for (const dir of dirs) {
    const pm = lockfileAt(dir);
    if (pm) return { packageManager: pm, lockfileDir: dir };
  }
  for (const dir of dirs) {
    const pm = packageManagerFieldAt(dir);
    if (pm) return { packageManager: pm };
  }
  return { packageManager: 'yarn' };
}
