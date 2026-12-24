import { afterEach, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import yaml from 'js-yaml';
import { detectPackageManager } from '../src/utils/package-manager.ts';
import { generateGithubActions } from '../src/generators/github-actions.ts';
import type { Config } from '../src/config/schema.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function makeMonorepo(): { root: string; appDir: string } {
  // realpath: a symlinked tmpdir would trip the separate #67 bug.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rnwf-pm-')));
  roots.push(root);
  const appDir = join(root, 'apps', 'mobile');
  mkdirSync(appDir, { recursive: true });
  return { root, appDir };
}

describe('detectPackageManager', () => {
  test('a lockfile in the first dir wins over one further up', () => {
    const { root, appDir } = makeMonorepo();
    writeFileSync(join(appDir, 'yarn.lock'), '');
    writeFileSync(join(root, 'bun.lock'), '');
    expect(detectPackageManager(appDir, root)).toEqual({ packageManager: 'yarn', lockfileDir: appDir });
  });

  test('falls back to a lockfile at a later dir (monorepo root)', () => {
    const { root, appDir } = makeMonorepo();
    writeFileSync(join(root, 'bun.lock'), '');
    expect(detectPackageManager(appDir, root)).toEqual({ packageManager: 'bun', lockfileDir: root });
  });

  test('uses the packageManager field when no dir has a lockfile', () => {
    const { root, appDir } = makeMonorepo();
    writeFileSync(join(root, 'package.json'), JSON.stringify({ packageManager: 'bun@1.4.0' }));
    expect(detectPackageManager(appDir, root)).toEqual({ packageManager: 'bun' });
  });

  test('a lockfile anywhere beats a packageManager field', () => {
    const { root, appDir } = makeMonorepo();
    writeFileSync(join(appDir, 'package.json'), JSON.stringify({ packageManager: 'npm@10.0.0' }));
    writeFileSync(join(root, 'yarn.lock'), '');
    expect(detectPackageManager(appDir, root).packageManager).toBe('yarn');
  });

  test('ignores pnpm and unreadable package.json, defaults to yarn', () => {
    const { root, appDir } = makeMonorepo();
    writeFileSync(join(appDir, 'package.json'), '{ not json');
    writeFileSync(join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@9.0.0' }));
    expect(detectPackageManager(appDir, root)).toEqual({ packageManager: 'yarn' });
  });
});

describe('single-app generate in a monorepo with the lockfile at the git root (#72)', () => {
  const cli = resolve(import.meta.dir, '..', 'src', 'index.ts');
  const appYaml = [
    'project:',
    '  type: expo',
    '  bundleId: com.test.app',
    '  packageName: com.test.app',
    'ci:',
    '  provider: github-actions',
    'build:',
    '  production:',
    '    platform: ios',
    '    distribution: testflight',
    '',
  ].join('\n');

  function generate(lockfile: string): { root: string; appDir: string } {
    const { root, appDir } = makeMonorepo();
    execFileSync('git', ['init', '-q'], { cwd: root });
    writeFileSync(join(root, lockfile), '');
    writeFileSync(join(appDir, 'rn-workflows.yml'), appYaml);
    writeFileSync(join(appDir, 'app.json'), JSON.stringify({ expo: { name: 'Mobile' } }));
    execFileSync('bun', [cli, 'generate', '--cwd', appDir], { stdio: ['ignore', 'pipe', 'pipe'] });
    return { root, appDir };
  }

  function setupNodeStep(root: string): Record<string, unknown> {
    const wf = yaml.load(
      readFileSync(join(root, '.github', 'workflows', 'rn-mobile-production.yml'), 'utf8'),
    ) as { jobs: Record<string, { steps: { uses?: string; with?: Record<string, unknown> }[] }> };
    const steps = Object.values(wf.jobs).flatMap((job) => job.steps);
    return steps.find((s) => s.uses?.startsWith('actions/setup-node'))?.with ?? {};
  }

  test('bun.lock at the root: Fastfile and workflow use bun', () => {
    const { root, appDir } = generate('bun.lock');
    const fastfile = readFileSync(join(appDir, 'fastlane', 'Fastfile'), 'utf8');
    expect(fastfile).toContain('bun expo prebuild');
    expect(fastfile).not.toContain('yarn expo prebuild');
    const workflow = readFileSync(join(root, '.github', 'workflows', 'rn-mobile-production.yml'), 'utf8');
    expect(workflow).toContain('bun install --frozen-lockfile');
    expect(workflow).not.toContain('yarn.lock');
  });

  test('yarn.lock at the root: setup-node caches the root lockfile, not <appDir>/yarn.lock', () => {
    const { root } = generate('yarn.lock');
    expect(setupNodeStep(root)['cache-dependency-path']).toBe('yarn.lock');
  });
});

describe('cache-dependency-path follows lockfileDirFromRoot in every template (#72 review)', () => {
  const base = { type: 'expo' as const, bundleId: 'com.test.app', packageName: 'com.test.app' };
  const configs: Record<string, Config> = {
    plain: {
      project: base,
      ci: 'github-actions',
      build: { staging: { platform: 'all', distribution: 'firebase' } },
    },
    ota: {
      project: base,
      ci: 'github-actions',
      build: {
        production: {
          platform: 'all',
          distribution: 'store',
          android: { buildType: 'aab' },
          ota: { server: 'https://ota.myapp.com', channel: 'production' },
        },
      },
    },
  };

  for (const [kind, config] of Object.entries(configs)) {
    test(`${kind} workflow: every setup-node step caches the root lockfile`, () => {
      const [file] = generateGithubActions(config, {
        packageManager: 'yarn',
        appDir: 'apps/mobile',
        appSlug: 'mobile',
        lockfileDirFromRoot: '',
      });
      const wf = yaml.load(file!.content) as {
        jobs: Record<string, { steps: { uses?: string; with?: Record<string, unknown> }[] }>;
      };
      const paths = Object.values(wf.jobs)
        .flatMap((job) => job.steps)
        .filter((s) => s.uses?.startsWith('actions/setup-node'))
        .map((s) => s.with?.['cache-dependency-path']);
      expect(paths.length).toBeGreaterThan(0);
      expect(new Set(paths)).toEqual(new Set(['yarn.lock']));
    });
  }
});
