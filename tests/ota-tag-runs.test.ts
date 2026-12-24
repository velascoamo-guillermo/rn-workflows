/**
 * A tag run can never promote, so it must not upload to staging or run the
 * OTA e2e either. The native pre-release e2e gate still runs on tags.
 */
import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { loadConfig } from '../src/config/parser';
import { generateGithubActions } from '../src/generators/github-actions';
import { generateMatrixWorkflow } from '../src/generators/github-matrix';
import { parseWorkflow, stepRuns, type IfContext, type WorkflowStep } from './helpers/run-step';

const fixture = (name: string) => loadConfig(resolve(import.meta.dir, 'fixtures', name));
const smart = (name: string): string => generateGithubActions(fixture(name), { scheme: 'App' })[0]!.content;
const matrix = (name: string): string =>
  generateMatrixWorkflow([{ dir: 'apps/alpha', slug: 'alpha', config: fixture(name), scheme: 'Alpha' }]).content;

/** The OTA ship section of a job: from its bundle export to the end. */
function shipSteps(content: string, job: string, prefix: string): WorkflowStep[] {
  const steps = parseWorkflow(content).jobs[job]!.steps;
  const start = steps.findIndex((s) => s.id === `${prefix}export`);
  expect(start).toBeGreaterThan(-1);
  return steps.slice(start);
}

const ran = (steps: WorkflowStep[], ctx: IfContext): string[] => steps.filter((s) => stepRuns(s, ctx)).map((s) => s.name!);

const ctx = (refType: string, platform: string, e2e: boolean): IfContext => ({
  github: { ref_type: refType },
  matrix: { e2e, platform, selfHosted: false },
  steps: { recheck: { exists: 'true' }, fresh: { promote: 'true' }, 'ota-fresh': { promote: 'true' }, 'fresh-direct': { promote: 'true' }, 'ota-fresh-direct': { promote: 'true' } },
});

const targets = [
  { name: 'smart e2e ios', content: smart('ota-e2e-all.yml'), job: 'ota-ios', prefix: '', platform: 'ios', e2e: true },
  { name: 'smart e2e android (native re-check hit)', content: smart('ota-e2e-all.yml'), job: 'native-android', prefix: 'ota-', platform: 'android', e2e: true },
  { name: 'matrix e2e ios', content: matrix('ota-e2e-all.yml'), job: 'ota', prefix: '', platform: 'ios', e2e: true },
  { name: 'matrix e2e android (native re-check hit)', content: matrix('ota-e2e-all.yml'), job: 'native', prefix: 'ota-', platform: 'android', e2e: true },
  { name: 'smart direct', content: smart('ota-no-e2e-android.yml'), job: 'ota-android', prefix: '', platform: 'android', e2e: false },
  { name: 'matrix direct', content: matrix('ota-no-e2e-android.yml'), job: 'ota', prefix: '', platform: 'android', e2e: false },
];

describe('OTA ship steps on tag runs', () => {
  for (const t of targets) {
    test(`${t.name}: nothing is packaged, uploaded or e2e-tested on a tag`, () => {
      const steps = shipSteps(t.content, t.job, t.prefix);
      expect(ran(steps, ctx('tag', t.platform, t.e2e))).toEqual([]);
      const onBranch = ran(steps, ctx('branch', t.platform, t.e2e)).join('\n');
      expect(onBranch).toContain(t.e2e ? 'Upload OTA update to staging channel' : 'Upload OTA update');
      if (t.e2e) expect(onBranch).toContain('Run Maestro flows');
    });
  }

  test('matrix native: the pre-release e2e gate still runs on a tag', () => {
    const steps = parseWorkflow(matrix('ota-e2e-all.yml')).jobs.native!.steps;
    const gate = steps.find((s) => s.id === 'ios-maestro')!;
    expect(stepRuns(gate, { ...ctx('tag', 'ios', true), steps: { recheck: { exists: 'false' } } })).toBe(true);
  });
});
