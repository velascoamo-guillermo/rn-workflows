/**
 * One helper defines a leg's trigger path prefixes; on.push.paths and the
 * matrix leg path lists are both derived from it.
 */
import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import yaml from 'js-yaml';
import { loadConfig } from '../src/config/parser';
import { generateGithubActions } from '../src/generators/github-actions';
import { generateMatrixWorkflow } from '../src/generators/github-matrix';
import { pathsFilterPattern, triggerPathPrefixes } from '../src/generators/github-shared';
import { getStep, parseWorkflow, type WorkflowStep } from './helpers/run-step';

const otaAll = loadConfig(resolve(import.meta.dir, 'fixtures', 'ota-e2e-all.yml'));
const extraPaths = ['packages/kit/**', 'tsconfig.base', 'docs?/**', '!packages/kit/README.md'];

describe('trigger path prefixes', () => {
  test('app dir, extraPaths cut at the first glob, the workflow itself; negations dropped', () => {
    expect(triggerPathPrefixes('apps/foo', extraPaths, 'ci/x.yml')).toEqual([
      'apps/foo/',
      'packages/kit/',
      'tsconfig.base',
      'doc',
      'ci/x.yml',
    ]);
  });

  test('a filter pattern matches its prefix literally', () => {
    expect(pathsFilterPattern('apps/foo/')).toBe('apps/foo/**');
    expect(pathsFilterPattern('apps/[x]+/')).toBe('apps/\\[x\\]\\+/**');
    expect(pathsFilterPattern('')).toBe('**');
  });

  test('OTA smart on.push.paths and matrix leg paths come from the same prefixes', () => {
    const config = { ...otaAll, extraPaths };
    const smart = generateGithubActions(config, { appDir: 'apps/foo', appSlug: 'foo', scheme: 'Foo' })[0]!.content;
    const matrix = generateMatrixWorkflow([{ dir: 'apps/foo', slug: 'foo', config, scheme: 'Foo' }]).content;
    const on = (yaml.load(smart) as { on: { push: { paths: string[] } } }).on;
    const legs = JSON.parse(parseWorkflow(matrix).jobs.plan!.env!.RELEASE_LEGS!) as Array<{ paths: string[] }>;

    const expected = (self: string): string[] => triggerPathPrefixes('apps/foo', extraPaths, self);
    expect(on.push.paths).toEqual(expected('.github/workflows/rn-foo-production.yml').map(pathsFilterPattern));
    expect(legs[0]!.paths).toEqual(expected('.github/workflows/rn-release-matrix.yml'));
  });
});

describe('smart workflow promote guard scope', () => {
  const guards = (content: string): WorkflowStep[] => [
    getStep(content, 'ota-ios', 'fresh'),
    getStep(content, 'native-ios', 'ota-fresh'),
  ];

  test('with appDir the guard is scoped to the prefixes on.push.paths is built from', () => {
    const config = { ...otaAll, extraPaths };
    const content = generateGithubActions(config, { appDir: 'apps/foo', appSlug: 'foo', scheme: 'Foo' })[0]!.content;
    const prefixes = triggerPathPrefixes('apps/foo', extraPaths, '.github/workflows/rn-foo-production.yml');
    for (const step of guards(content)) {
      expect(step.env?.RNW_SCOPE).toBe('legs');
      expect(JSON.parse(step.env!.RNW_PATHS!)).toEqual(prefixes);
    }
  });

  test('without appDir there is no paths filter, so the scope is the whole repo', () => {
    const content = generateGithubActions({ ...otaAll, extraPaths }, { scheme: 'Foo' })[0]!.content;
    for (const step of guards(content)) {
      expect(step.env?.RNW_SCOPE).toBe('repo');
      expect(step.env?.RNW_PATHS).toBeUndefined();
    }
  });
});
