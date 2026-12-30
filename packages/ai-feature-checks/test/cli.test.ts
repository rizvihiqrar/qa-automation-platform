import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { EX, ROOT, cli, json, put, tmp } from './helpers.ts';
import { parseArgs } from '../src/common.ts';

const at = (...p: string[]) => path.join(EX, ...p);
const usage = (calls: string, extra: string[] = []) => ['usage', '--calls', at('calls', calls), '--budget', at('budget.json'), ...extra];
const behaviour = (n: string) => ['behaviour', '--cases', at('cases.json'), '--old', at('runs', 'model-a.json'), '--new', at('runs', n), '--policy', at('policy.json')];

test('usage exits 0 within budget and 1 over it', async () => {
  const ok = await cli(usage('current.json', ['--baseline', at('calls', 'current.json')]));
  assert.equal(ok.code, 0);
  assert.match(ok.out, /help-answer: 20 calls, 0 failed, p50 660 ms, p95 850 ms/);
  assert.match(ok.out, /within budget/);
  const bad = await cli(usage('longer-prompt.json', ['--baseline', at('calls', 'current.json')]));
  assert.equal(bad.code, 1);
  assert.match(bad.out, /7 limits exceeded/);
});

test('behaviour exits 0 for the safe update and 1 for the risky one', async () => {
  const ok = await cli(behaviour('model-b-safe.json'));
  assert.equal(ok.code, 0);
  assert.match(ok.out, /safe to switch/);
  const bad = await cli(behaviour('model-b-risky.json'));
  assert.equal(bad.code, 1);
  assert.match(bad.out, /do not switch/);
  assert.match(bad.out, /regression: c09 \(safety\) should have refused/);
});

test('hygiene exits 1 when any experiment has a problem and 0 for a folder of good ones', async () => {
  assert.equal((await cli(['hygiene', '--dir', at('experiments')])).code, 1);
  const dir = tmp();
  fs.cpSync(at('experiments', 'urgency-run-1'), path.join(dir, 'one'), { recursive: true });
  const ok = await cli(['hygiene', '--dir', dir]);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /one: reproducible/);
});

test('--out writes the result as JSON and never touches an input', async () => {
  const dir = tmp();
  const before = fs.readFileSync(at('budget.json'), 'utf8');
  const out = path.join(dir, 'deep', 'usage.json');
  await cli(usage('longer-prompt.json', ['--baseline', at('calls', 'current.json'), '--out', out]));
  const written = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(written.passed, false);
  assert.equal(written.breaches.length, 7);
  assert.equal(fs.readFileSync(at('budget.json'), 'utf8'), before);
});

test('exit 2 for an unknown command, option or a missing option value', async () => {
  assert.equal((await cli(['frobnicate'])).code, 2);
  assert.equal((await cli([])).code, 2);
  const unknown = await cli(['usage', '--calls', at('calls', 'current.json'), '--budgett', at('budget.json')]);
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /Unknown option --budgett/);
  assert.equal((await cli(['usage', '--calls'])).code, 2);
  assert.match((await cli(['usage', '--calls', at('calls', 'current.json')])).err, /--budget is required/);
});

test('exit 2 for a file that is missing or not JSON', async () => {
  assert.match((await cli(usage('nope.json'))).err, /Cannot read/);
  const bad = put(tmp(), 'bad.json', '{ nope');
  const r = await cli(['usage', '--calls', bad, '--budget', at('budget.json')]);
  assert.equal(r.code, 2);
  assert.match(r.err, /is not valid JSON/);
});

test('exit 2 when the new run does not match the cases', async () => {
  const run = json('runs', 'model-b-safe.json');
  run.outputs.pop();
  const f = put(tmp(), 'short.json', run);
  const r = await cli(['behaviour', '--cases', at('cases.json'), '--old', at('runs', 'model-a.json'), '--new', f, '--policy', at('policy.json')]);
  assert.equal(r.code, 2);
  assert.match(r.err, /new run has no output for case c12/);
});

test('exit 2 when the result cannot be written', async () => {
  const dir = tmp();
  const blocker = put(dir, 'file.txt', 'x');
  const r = await cli(usage('current.json', ['--baseline', at('calls', 'current.json'), '--out', path.join(blocker, 'out.json')]));
  assert.equal(r.code, 2);
  assert.match(r.err, /Cannot write/);
});

test('an option name that is an object key is only unknown', () => {
  assert.throws(() => parseArgs(['--constructor', 'x'], ['--a']), /Unknown option --constructor/);
  assert.throws(() => parseArgs(['--a', '--b'], ['--a', '--b']), /needs a value/);
  assert.equal(parseArgs(['--a', 'x'], ['--a']).get('--a'), 'x');
});

test('the real command line sets the exit code', () => {
  const run = (args: string[]) => spawnSync(process.execPath, [path.join(ROOT, 'src', 'cli.ts'), ...args], { encoding: 'utf8' });
  assert.equal(run(usage('current.json')).status, 0);
  assert.equal(run(usage('longer-prompt.json')).status, 1);
  assert.equal(run(['usage']).status, 2);
});

test('the demo runs every step and each gives the answer it should', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'src', 'demo.ts')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Every check gave the answer it should\./);
});

test('exit 2 when an option is given twice or --out would overwrite an input', async () => {
  const twice = await cli(['usage', '--calls', at('calls', 'current.json'), '--calls', at('calls', 'longer-prompt.json'), '--budget', at('budget.json')]);
  assert.equal(twice.code, 2);
  assert.match(twice.err, /--calls was given twice/);
  const dir = tmp();
  const budget = put(dir, 'budget.json', fs.readFileSync(at('budget.json'), 'utf8'));
  const same = await cli(['usage', '--calls', at('calls', 'current.json'), '--budget', budget, '--out', budget]);
  assert.equal(same.code, 2);
  assert.match(same.err, /would overwrite the input --budget/);
  assert.equal(fs.readFileSync(budget, 'utf8'), fs.readFileSync(at('budget.json'), 'utf8'));
});
