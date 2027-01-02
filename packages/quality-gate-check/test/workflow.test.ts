import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { FLOORS } from '../src/gate.ts';
import { PKG } from '../src/paths.ts';

const file = path.join(PKG, '../../.github/workflows/sonarcloud.yml');
const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
interface Step { name?: string; id?: string; if?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; 'continue-on-error'?: string | boolean }
const wf = parse(text) as { on: Record<string, unknown>; permissions: Record<string, string>; jobs: { sonarcloud: { env: Record<string, string>; steps: Step[] } } };
const steps = wf.jobs.sonarcloud.steps;
const gateOn = "steps.connected.outputs.enabled == 'true'";

describe('the workflow is ready but switched off', () => {
  test('runs on pull requests, pushes to main and by hand, and reads the repository only', () => {
    assert.deepEqual(Object.keys(wf.on).sort(), ['pull_request', 'push', 'workflow_dispatch']);
    assert.deepEqual(wf.permissions, { contents: 'read', 'pull-requests': 'read' });
  });
  test('the first step has no condition, so the job always runs and the run is green', () => {
    assert.equal(steps[0]!.id, 'connected');
    assert.equal(steps[0]!.if, undefined);
  });
  test('every other step runs only when SonarCloud is connected', () => {
    // The judge also waits for the saved file, so a failed download in advisory mode does not turn the run red.
    // The warning step also waits for a failed step (and always() so it still runs after one), but never without the connection.
    for (const s of steps.slice(1)) assert.ok(s.if === gateOn || s.if === `${gateOn} && github.event_name == 'pull_request' && hashFiles('scanner-report.json') != ''` || s.if === `${gateOn} && github.event_name != 'pull_request'` || s.if?.startsWith(`always() && ${gateOn} && (`), s.name ?? s.uses);
  });
  test('the check asks for the token, the organization and the project key, and says which are missing', () => {
    const run = steps[0]!.run!;
    for (const v of ['SONAR_TOKEN', 'SONAR_ORGANIZATION', 'SONAR_PROJECT_KEY']) assert.ok(run.includes(`"$${v}"`), v);
    assert.match(run, /::notice::SonarCloud is not connected yet/);
  });
  test('the real check script says enabled=true only when the token, the organization and the project key are all set', () => {
    const cases: Array<[string, Record<string, string>, string]> = [
      ['nothing set', {}, 'false'],
      ['only the token', { SONAR_TOKEN: 't' }, 'false'],
      ['the token and the organization', { SONAR_TOKEN: 't', SONAR_ORGANIZATION: 'o' }, 'false'],
      ['no token but both variables', { SONAR_ORGANIZATION: 'o', SONAR_PROJECT_KEY: 'k' }, 'false'],
      ['an empty token', { SONAR_TOKEN: '', SONAR_ORGANIZATION: 'o', SONAR_PROJECT_KEY: 'k' }, 'false'],
      ['all three', { SONAR_TOKEN: 't', SONAR_ORGANIZATION: 'o', SONAR_PROJECT_KEY: 'k' }, 'true'],
    ];
    for (const [label, env, expected] of cases) {
      const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sonar-')), 'out');
      fs.writeFileSync(out, '');
      const r = spawnSync('bash', ['-c', steps[0]!.run!], { env: { PATH: process.env.PATH ?? '', GITHUB_OUTPUT: out, ...env }, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(fs.readFileSync(out, 'utf8').trim(), `enabled=${expected}`, label);
      assert.equal(/::notice::/.test(r.stdout), expected === 'false', label);
    }
  });
});

describe('the workflow is safe to leave on', () => {
  test('the token is read from the secret in one place, the job environment, and never printed or pasted into a script', () => {
    assert.equal(wf.jobs.sonarcloud.env.SONAR_TOKEN, '${{ secrets.SONAR_TOKEN }}');
    assert.equal((text.match(/secrets\./g) ?? []).length, 1);
    assert.doesNotMatch(text, /echo[^\n]*\$\{?SONAR_TOKEN/);
  });
  test('no script pastes a value an outsider can choose (branch name, pull request title) into the shell', () => {
    for (const s of steps) assert.doesNotMatch(s.run ?? '', /\$\{\{\s*github\.(head_ref|ref_name|event\.pull_request\.(title|head))/, s.name);
    assert.ok(steps.some((s) => s.env?.BRANCH?.includes('github.head_ref')), 'the branch name goes through an environment value');
  });
  test('the scan uses a pinned major version of the scan action, and the checkout and node setup are pinned the same way', () => {
    for (const s of steps.filter((x) => x.uses !== undefined)) assert.match(s.uses!, /^[\w./-]+@v\d+$/, s.uses);
  });
  test('turning enforcement on is a repository variable: until it is "true" the scan and the judge only advise', () => {
    const scan = steps.find((s) => s.uses?.startsWith('SonarSource/'))!;
    assert.equal(scan['continue-on-error'], "${{ vars.QUALITY_GATE_ENFORCE != 'true' }}");
    const judge = steps.find((s) => s.run?.includes('quality-gate-check/src/cli.ts'))!;
    const save = steps.find((s) => s.run?.includes('measures/component'))!;
    assert.equal(save['continue-on-error'], "${{ vars.QUALITY_GATE_ENFORCE != 'true' }}");
    assert.match(save.run!, /--data-urlencode "\$scope"/);
    assert.match(judge.run!, /flag="--advisory"/);
    assert.match(judge.run!, /\[ "\$ENFORCE" = "true" \]; then flag=""/);
  });
});

describe('the workflow works for a project in either region, and says so when a step failed', () => {
  test('the server address is one job value with an EU default, the measures call uses it, and no script hard-codes the server', () => {
    assert.equal(wf.jobs.sonarcloud.env.SONAR_HOST_URL, "${{ vars.SONAR_HOST_URL || 'https://sonarcloud.io' }}");
    const save = steps.find((s) => s.run?.includes('measures/component'))!;
    assert.match(save.run!, /"\$SONAR_HOST_URL\/api\/measures\/component"/);
    assert.equal((text.match(/https:\/\/sonarcloud\.io/g) ?? []).length, 1, 'the EU address appears once, as the default');
  });
  test('a scan or measures step allowed to fail leaves a warning, and the warning step prints no secret', () => {
    const scan = steps.find((s) => s.uses?.startsWith('SonarSource/'))!;
    const save = steps.find((s) => s.run?.includes('measures/component'))!;
    assert.equal(scan.id, 'scan');
    assert.equal(save.id, 'measures');
    const warn = steps.find((s) => s.run?.includes('::warning::'))!;
    assert.match(warn.if!, /always\(\)/);
    assert.match(warn.if!, /steps\.scan\.outcome == 'failure'/);
    assert.match(warn.if!, /steps\.measures\.outcome == 'failure'/);
    assert.match(warn.run!, /SONAR_HOST_URL/);
    assert.doesNotMatch(warn.run!, /\$\{?SONAR_TOKEN/);
  });
});

describe('only pull requests are judged', () => {
  test('the judge runs on pull requests only, and every other event gets a notice saying why', () => {
    const judge = steps.find((s) => s.run?.includes('quality-gate-check/src/cli.ts'))!;
    assert.match(judge.if!, /github\.event_name == 'pull_request'/);
    const note = steps.find((s) => s.run?.includes('Only pull requests are judged'))!;
    assert.match(note.if!, /github\.event_name != 'pull_request'/);
    assert.match(note.run!, /::notice::/);
    assert.ok(steps.indexOf(note) < steps.indexOf(judge));
  });
});

describe('the workflow and the package agree', () => {
  test('the scan reads the properties file, which exists, and passes the organization and key as variables, not as files', () => {
    const args = String(steps.find((s) => s.uses?.startsWith('SonarSource/'))!.with!.args);
    const m = /-Dproject\.settings=(\S+)/.exec(args);
    assert.ok(m && fs.existsSync(path.join(PKG, '../..', m[1]!)), 'properties file exists');
    assert.match(args, /-Dsonar\.organization=\$\{\{ vars\.SONAR_ORGANIZATION \}\}/);
    assert.match(args, /-Dsonar\.qualitygate\.wait=true/);
    assert.doesNotMatch(fs.readFileSync(path.join(PKG, 'sonar-project.properties'), 'utf8'), /sonar\.(organization|projectKey|token)/);
  });
  test('the measures it saves are exactly the metrics the gate reads', () => {
    const run = steps.find((s) => s.run?.includes('metricKeys'))!.run!;
    const asked = /metrics=(\S+)/.exec(run)![1]!.split(',').sort();
    assert.deepEqual(asked, FLOORS.map((f) => f.metric).sort());
  });
  test('the file it saves is the file the judge reads, and the judge is the command in this package', () => {
    const save = steps.find((s) => s.run?.includes('metricKeys'))!.run!;
    const judge = steps.find((s) => s.run?.includes('quality-gate-check/src/cli.ts'))!.run!;
    assert.match(save, /--output scanner-report\.json/);
    assert.match(judge, /--report scanner-report\.json/);
    assert.ok(fs.existsSync(path.join(PKG, 'src/cli.ts')));
  });
});
