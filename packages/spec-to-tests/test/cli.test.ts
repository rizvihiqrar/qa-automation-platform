import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const spec = fileURLToPath(new URL('../examples/spec.md', import.meta.url));
const approvals = fileURLToPath(new URL('../examples/approvals.json', import.meta.url));
const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: tmpdir() });
const dir = (): string => mkdtempSync(join(tmpdir(), 'stt-'));

test('draft writes the cases to a file and says how many', () => {
  const d = dir();
  const r = run('draft', '--spec', spec, '--out', join(d, 'drafts.json'));
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Drafted 13 cases/);
  assert.equal(JSON.parse(readFileSync(join(d, 'drafts.json'), 'utf8')).length, 13);
});

test('the gate is blocked without approvals: exit code 1, a log, and no plan', () => {
  const d = dir();
  run('draft', '--spec', spec, '--out', join(d, 'drafts.json'));
  const r = run('gate', '--drafts', join(d, 'drafts.json'), '--out', join(d, 'out'));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Blocked: 13 of 13/);
  assert.ok(!existsSync(join(d, 'out', 'approved-tests.md')));
  assert.equal(JSON.parse(readFileSync(join(d, 'out', 'approval-log.json'), 'utf8')).blocked, true);
});

test('with every case decided the gate releases the approved plan and the log: exit code 0', () => {
  const d = dir();
  run('draft', '--spec', spec, '--out', join(d, 'drafts.json'));
  const r = run('gate', '--drafts', join(d, 'drafts.json'), '--approvals', approvals, '--out', join(d, 'out'));
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Released 12 of 13 cases\. 1 question for the spec owner \(R6\)/);
  assert.match(readFileSync(join(d, 'out', 'approved-tests.md'), 'utf8'), /# Approved Test Plan/);
  const log = JSON.parse(readFileSync(join(d, 'out', 'approval-log.json'), 'utf8'));
  assert.equal(log.log.length, 13);
  assert.equal(log.questions[0].requirement, 'R6');
});

test('bad input is exit code 2 with a clear message: unknown option, missing value, missing file, bad approvals, unknown command', () => {
  const d = dir();
  assert.equal(run('draft', '--oops', 'x').status, 2);
  assert.match(run('draft', '--spec').stderr, /--spec needs a value/);
  assert.match(run('draft', '--spec', join(d, 'nope.md'), '--out', join(d, 'o.json')).stderr, /Cannot read/);
  run('draft', '--spec', spec, '--out', join(d, 'drafts.json'));
  writeFileSync(join(d, 'bad.json'), '[{"test":"R1-T1","decision":"approve","by":"stub-drafter","at":"2026-01-01T00:00:00Z"}]');
  const r = run('gate', '--drafts', join(d, 'drafts.json'), '--approvals', join(d, 'bad.json'), '--out', join(d, 'out'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cannot decide its own cases/);
  assert.equal(run('frobnicate').status, 2);
  assert.match(run('gate', '--out', join(d, 'o')).stderr, /--drafts is required/);
});

test('the demo shows the gate blocking and then releasing, and exits 0, from any folder', () => {
  const r = run('demo');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /1\. Draft, and no approvals yet:\nBlocked: 13 of 13/);
  assert.match(r.stdout, /Released 12 of 13 cases/);
});

test('an empty, broken or malformed drafts file is bad input (exit code 2), never a release', () => {
  const d = dir();
  for (const [name, text] of [['empty.json', '[]'], ['broken.json', '{ nope'], ['junk.json', '[{"a":1}]'], ['object.json', '{}']] as const) {
    writeFileSync(join(d, name), text);
    const r = run('gate', '--drafts', join(d, name), '--out', join(d, 'out'));
    assert.equal(r.status, 2, name);
    assert.ok(!existsSync(join(d, 'out', 'approved-tests.md')), name);
  }
});

test('a plan from an earlier run is removed when the next run is blocked', () => {
  const d = dir();
  run('draft', '--spec', spec, '--out', join(d, 'drafts.json'));
  assert.equal(run('gate', '--drafts', join(d, 'drafts.json'), '--approvals', approvals, '--out', join(d, 'out')).status, 0);
  assert.ok(existsSync(join(d, 'out', 'approved-tests.md')));
  const r = run('gate', '--drafts', join(d, 'drafts.json'), '--out', join(d, 'out')); // decisions removed
  assert.equal(r.status, 1);
  assert.ok(!existsSync(join(d, 'out', 'approved-tests.md')));
});
