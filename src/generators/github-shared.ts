import type { Config } from '../config/schema.ts';
import { yamlScalar } from '../utils/render.ts';

const DEFAULT_BRANCH: Record<string, string> = {
  preview: 'develop',
  staging: 'staging',
  production: 'main',
};

/** Branch a build profile releases from (push trigger): preview→develop, staging→staging, else main. */
export function branchFor(profileName: string): string {
  return DEFAULT_BRANCH[profileName] ?? 'main';
}

/** Command prefix for the Expo CLI under the project's package manager. */
export function expoCliFor(packageManager: 'yarn' | 'npm' | 'bun'): string {
  if (packageManager === 'bun') return 'bunx expo';
  if (packageManager === 'npm') return 'npx expo';
  return 'yarn expo';
}

/** Frozen-lockfile JS dependency install for the project's package manager. */
export function installCommandFor(packageManager: 'yarn' | 'npm' | 'bun'): string {
  if (packageManager === 'bun') return 'bun install --frozen-lockfile';
  if (packageManager === 'npm') return 'npm ci';
  return 'yarn install --frozen-lockfile';
}

/** GitHub `runs-on` value: a single label or a label list. */
export type RunsOn = string | string[];

const DEFAULTS: Record<'android' | 'ios', string> = {
  ios: 'macos-latest',
  android: 'ubuntu-latest',
};

/** Runner for a platform build job: `ci.runners.<platform>` or the hosted default. */
export function runsOnFor(config: Config, platform: 'android' | 'ios'): RunsOn {
  return config.runners?.[platform] ?? DEFAULTS[platform];
}

/** A runner is self-hosted when its label list includes `self-hosted`. */
export function isSelfHosted(runsOn: RunsOn): boolean {
  return Array.isArray(runsOn) && runsOn.includes('self-hosted');
}

/** Render `runs-on`: plain scalar, or a YAML flow sequence for label lists. */
export function renderRunsOn(runsOn: RunsOn): string {
  if (typeof runsOn === 'string') return yamlScalar(runsOn);
  return `[${runsOn.map(yamlScalar).join(', ')}]`;
}

/** One OTA/native leg: an (optional app ×) build profile × platform. */
export interface LegRef {
  /** Monorepo app slug; omitted for single-app repos. */
  appSlug?: string;
  profile: string;
  platform: 'android' | 'ios';
}

/**
 * Git tag prefix marking "a native binary for this leg's runtimeVersion was
 * shipped": `rnw/native/[<slug>/]<profile>/<platform>`. The full tag is
 * `<prefix>/<hash>`; lookup via `git ls-remote`, durable unlike the cache.
 */
export function nativeTagPrefix({ appSlug, profile, platform }: LegRef): string {
  return ['rnw', 'native', ...(appSlug ? [appSlug] : []), profile, platform].join('/');
}

/** Concurrency group serializing a leg's OTA publishes: `rnw-[<slug>-]<profile>-<platform>`. */
export function legConcurrencyGroup({ appSlug, profile, platform }: LegRef): string {
  return ['rnw', ...(appSlug ? [appSlug] : []), profile, platform].join('-');
}

/**
 * actions/cache key for a leg's staging-patched e2e test binary:
 * `rnw-e2e-[<slug>-]<profile>-<platform>-<stagingChannel>-<hash>`. The channel
 * is baked into the binary, so renaming it must miss. `hash` is usually the
 * fingerprint job's output expression; cached at `$RUNNER_TEMP/rnw-e2e/<platform>`.
 */
export function e2eCacheKey(leg: LegRef, stagingChannel: string, hash: string): string {
  return ['rnw', 'e2e', ...(leg.appSlug ? [leg.appSlug] : []), leg.profile, leg.platform, stagingChannel, hash].join('-');
}

/**
 * Git-root-relative prefix for a path glob: everything before the first glob
 * metacharacter (`packages/**` → `packages/`). Over-selects, never misses:
 * `?` makes the character before it optional, so that one is dropped too.
 */
function globPrefix(glob: string): string {
  const cut = glob.search(/[*?[{]/);
  if (cut === -1) return glob;
  return glob.slice(0, glob[cut] === '?' ? Math.max(cut - 1, 0) : cut);
}

/**
 * The single definition of which paths re-ship an app: git-root-relative
 * prefixes ('' = any file) for its dir, `ci.extraPaths` and the workflow file.
 * Negated globs are dropped (over-selects). Feeds `on.push.paths`, the matrix
 * leg `paths` and the promote guard, which must all agree.
 */
export function triggerPathPrefixes(appDir: string, extraPaths: readonly string[], selfPath: string): string[] {
  return [
    appDir === '' ? '' : `${appDir}/`,
    ...extraPaths.filter((p) => !p.startsWith('!')).map(globPrefix),
    selfPath,
  ];
}

/** `on.push.paths` pattern matching exactly the files that start with `prefix`. */
export function pathsFilterPattern(prefix: string): string {
  return `${prefix.replace(/[\\*?+[\]!]/g, '\\$&')}**`;
}
