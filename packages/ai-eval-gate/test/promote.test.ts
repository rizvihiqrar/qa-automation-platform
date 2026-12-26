// Accepting a change, and the CI check's refusals, run against a throwaway copy of the data folders.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadQuestions, render } from '../src/data.ts';

// A Windows checkout may turn line endings into CRLF, and promote writes them as LF: compare the text, not the bytes.
const lf = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const REAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function copy(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-gate-'));
  for (const d of ['feature', 'candidates', 'eval', 'runs']) fs.cpSync(path.join(REAL, d), path.join(dir, d), { recursive: true });
  fs.copyFileSync(path.join(REAL, 'gate.json'), path.join(dir, 'gate.json'));
  return dir;
}
const run = (dir: string, script: string, ...args: string[]) =>
  spawnSync(process.execPath, [path.join(REAL, 'src', script), ...args], { env: { ...process.env, AI_EVAL_GATE_DIR: dir }, encoding: 'utf8' });

test('promoting a passing change makes it the live prompt and CI still passes with no new answers', () => {
  const dir = copy();
  const before = lf(path.join(dir, 'feature/prompt.md'));
  const out = run(dir, 'promote.ts', 'trimmed');
  assert.equal(out.status, 0, out.stderr);
  assert.equal(lf(path.join(dir, 'feature/prompt.md')), lf(path.join(REAL, 'candidates/trimmed.md')));
  assert.equal(lf(path.join(dir, 'candidates/before-trimmed.md')), before);
  assert.ok(!fs.existsSync(path.join(dir, 'candidates/trimmed.md')));
  assert.equal(JSON.parse(lf(path.join(dir, 'gate.json'))).baseline, 'trimmed');
  const check = run(dir, 'check.ts');
  assert.equal(check.status, 0, check.stdout + check.stderr);
});

test('after promotion the old prompt is judged against the new baseline: it lost 8 severity answers, so it is blocked', () => {
  const dir = copy();
  run(dir, 'promote.ts', 'trimmed');
  assert.equal(JSON.parse(lf(path.join(dir, 'candidates/expected.json')))['before-trimmed'], 'block');
});

test('a blocked change cannot be promoted, and neither can a change that does not exist', () => {
  const dir = copy();
  const blocked = run(dir, 'promote.ts', 'friendly');
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /blocked by the gate/);
  assert.match(run(dir, 'promote.ts', 'nope').stderr, /no proposed change called nope/);
  assert.match(lf(path.join(dir, 'feature/prompt.md')), /You triage bug reports/);
});

test('two runs for the same prompt fail the check, so the gate cannot pick a different one by accident', () => {
  const dir = copy();
  const baseline = JSON.parse(lf(path.join(dir, 'runs/baseline.json')));
  fs.writeFileSync(path.join(dir, 'runs/baseline-again.json'), JSON.stringify({ ...baseline, name: 'baseline-again' }));
  const check = run(dir, 'check.ts');
  assert.notEqual(check.status, 0);
  assert.match(check.stderr, /2 runs answered the same prompt/);
});

test('two prompt files with the same text fail the check', () => {
  const dir = copy();
  fs.copyFileSync(path.join(dir, 'feature/prompt.md'), path.join(dir, 'candidates/copy.md'));
  const check = run(dir, 'check.ts');
  assert.notEqual(check.status, 0);
  assert.match(check.stderr, /identical text/);
});

test('a report with a dollar sign reaches the prompt as written', () => {
  const q = { ...loadQuestions()[0]!, report: 'Checkout shows $$ and $& instead of the price.' };
  assert.ok(render('Report: {{report}}', q).endsWith('Checkout shows $$ and $& instead of the price.'));
});
