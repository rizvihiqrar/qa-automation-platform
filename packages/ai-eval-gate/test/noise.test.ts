// Run-to-run noise: the same prompt answered again, and what that means for the gate.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadNoiseRuns, loadQuestions, loadRuns, promptFiles, render, sha256, type Question, type Run } from '../src/data.ts';
import { gate, gateByName, loadRules, newMisses, referenceRuns, type Rules } from '../src/gate.ts';
import { measureNoise, noiseRuns } from '../src/noise.ts';
import { meanScore, score } from '../src/score.ts';

const q = (id: string, category: Question['category'], severity: Question['severity']): Question => ({ id, report: `Report ${id}.`, category, severity });
const qs = [q('Q01', 'crash', 'major'), q('Q02', 'security', 'blocker'), q('Q03', 'ui', 'minor'), q('Q04', 'data', 'major')];
const J = (category: string, severity: string) => JSON.stringify({ category, severity });
const run = (name: string, replies: string[]): Run => ({ name, model: 'm', how: '', template: 't', prompts: {}, answers: replies.map((reply, i) => ({ id: qs[i]!.id, reply })) });
const rules: Rules = { baseline: 'a', categoryFloor: 0, categoryMaxDrop: 1, severityMaxDrop: 1, securityMaxNewMisses: 0, maxBadFormat: 0 };

const right = [J('crash', 'major'), J('security', 'blocker'), J('ui', 'minor'), J('data', 'major')];
const oneWrongSeverity = [J('crash', 'minor'), J('security', 'blocker'), J('ui', 'minor'), J('data', 'major')];

test('identical runs show no spread, no changed answers and no false alarms', () => {
  const r = measureNoise([run('a', right), run('b', right), run('c', right)], qs, rules);
  assert.equal(r.categorySpread, 0);
  assert.equal(r.severitySpread, 0);
  assert.deepEqual(r.flipped, []);
  assert.equal(r.falseAlarms.length, 0);
  assert.equal(r.comparisons, 3);
});

test('an answer that changes between runs is listed with what each run said', () => {
  const r = measureNoise([run('a', right), run('b', oneWrongSeverity), run('c', right)], qs, rules);
  assert.equal(r.severitySpread, 1);
  assert.deepEqual(r.flipped, [{ id: 'Q01', field: 'severity', answers: ['major', 'minor', 'major'] }]);
});

test('a rule tighter than the noise is caught: it would block a prompt that did not change', () => {
  const swing = [J('crash', 'minor'), J('security', 'minor'), J('ui', 'blocker'), J('data', 'blocker')];
  const r = measureNoise([run('a', right), run('b', swing), run('c', right)], qs, { ...rules, severityMaxDrop: 1 });
  assert.ok(r.falseAlarms.length >= 1);
  assert.match(r.falseAlarms[0]!.why.join(' '), /severity against baseline/);
});

test('the reference is the average of the runs, so one unlucky run does not set the bar', () => {
  const ref = meanScore([run('a', right), run('b', right), run('c', oneWrongSeverity)].map((r) => score(r, qs)), 'avg');
  assert.ok(Math.abs(ref.severity.right - (4 + 4 + 3) / 3) < 1e-9);
  assert.equal(ref.category.right, 4);
  const worse = score(run('x', oneWrongSeverity), qs);
  // the average is 3.67, which counts as 4 whole questions, so 3 right loses 1 and a one-question rule passes (a loss of 2 would not)
  assert.equal(gate(ref, worse, rules, []).pass, true);
  assert.equal(gate(ref, score(run('y', [J('crash', 'minor'), J('security', 'blocker'), J('ui', 'blocker'), J('data', 'major')]), qs), rules, []).pass, false);
});

test('a security miss counts only when the unchanged prompt got that report right every time', () => {
  const missesSecurity = [J('crash', 'major'), J('other', 'blocker'), J('ui', 'minor'), J('data', 'major')];
  const luckyOnce = run('lucky', right);
  const usuallyWrong = run('wrong', missesSecurity);
  assert.deepEqual(newMisses([luckyOnce], run('c', missesSecurity), qs, 'security'), ['Q02']);
  assert.deepEqual(newMisses([luckyOnce, usuallyWrong], run('c', missesSecurity), qs, 'security'), []);
});

// ---- the recorded repeats ----
const questions = loadQuestions();
const live = promptFiles()[0]!;
const noise = loadNoiseRuns();

test('the repeats are real answers to the live baseline prompt, question by question', () => {
  assert.ok(noise.length >= 6, 'at least six repeats were recorded');
  for (const r of noise) {
    assert.equal(r.template, sha256(live.text), r.name);
    for (const x of questions) assert.equal(r.prompts[x.id], sha256(render(live.text, x)), `${r.name} ${x.id}`);
    assert.equal(r.answers.length, 50);
  }
  assert.equal(new Set(noise.map((r) => r.name)).size, noise.length, 'no repeat is recorded twice under one name');
});

test('the gate does not block the unchanged prompt, whichever of its runs is the candidate', () => {
  const pool = noiseRuns()!;
  assert.equal(pool.length, noise.length + 1);
  const r = measureNoise(pool, questions, loadRules());
  assert.deepEqual(r.falseAlarms, []);
});

test('the severity rule is set from the measured noise: at least the biggest drop an unchanged run showed', () => {
  const pool = noiseRuns()!;
  const scores = pool.map((r) => score(r, questions));
  let biggest = 0;
  for (let j = 0; j < pool.length; j++) {
    const others = scores.filter((_, i) => i !== j);
    biggest = Math.max(biggest, Math.round(meanScore(others, 'o').severity.right) - scores[j]!.severity.right);
  }
  assert.ok(loadRules().severityMaxDrop >= biggest, `rule ${loadRules().severityMaxDrop} against measured ${biggest}`);
  assert.ok(loadRules().severityMaxDrop - biggest <= 2, 'and not much looser than the noise, or the gate would miss real losses');
});

test('the reference for the live baseline is its run plus every repeat', () => {
  const refs = referenceRuns(loadRules(), loadRuns());
  assert.equal(refs.length, noise.length + 1);
  const { base } = gateByName('baseline');
  assert.ok(base.run.includes(`mean of ${noise.length + 1} runs`), base.run);
});

// ---- promotion keeps the checks green when repeats exist ----
const REAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('after promoting a change the old repeats stay valid, and the check still passes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-gate-noise-'));
  for (const d of ['feature', 'candidates', 'eval', 'runs', 'noise']) fs.cpSync(path.join(REAL, d), path.join(dir, d), { recursive: true });
  fs.copyFileSync(path.join(REAL, 'gate.json'), path.join(dir, 'gate.json'));
  const go = (script: string, ...args: string[]) => spawnSync(process.execPath, [path.join(REAL, 'src', script), ...args], { env: { ...process.env, AI_EVAL_GATE_DIR: dir }, encoding: 'utf8' });
  const p = go('promote.ts', 'trimmed');
  assert.equal(p.status, 0, p.stderr);
  const c = go('check.ts');
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.ok(!/noise:/.test(c.stdout), 'the old repeats belong to the old prompt, so they no longer feed the reference');
});

test('a repeat answered under an edited prompt is refused by the check', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-gate-noise-'));
  for (const d of ['feature', 'candidates', 'eval', 'runs', 'noise']) fs.cpSync(path.join(REAL, d), path.join(dir, d), { recursive: true });
  fs.copyFileSync(path.join(REAL, 'gate.json'), path.join(dir, 'gate.json'));
  const f = path.join(dir, 'noise', fs.readdirSync(path.join(dir, 'noise'))[0]!);
  const r = JSON.parse(fs.readFileSync(f, 'utf8'));
  r.prompts.Q01 = '0'.repeat(64);
  fs.writeFileSync(f, JSON.stringify(r));
  const c = spawnSync(process.execPath, [path.join(REAL, 'src', 'check.ts')], { env: { ...process.env, AI_EVAL_GATE_DIR: dir }, encoding: 'utf8' });
  assert.equal(c.status, 1);
  assert.match(c.stderr, /Q01 was answered under a different prompt/);
});
