// The recorded incident runs against the repository: they answered these prompts, and the gate gives the verdicts the README reports.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gateByName, loadNoiseRuns, loadRuns, loadWindows, promptFiles, rd, render, sha256 } from '../src/incident.ts';

const windows = loadWindows();
const runs = loadRuns();
const files = promptFiles();

test('there is one recorded run for each prompt: the live one and each proposed change', () => {
  for (const f of files) assert.equal(runs.filter((r) => r.template === sha256(f.text)).length, 1, f.file);
  assert.equal(runs.length, files.length);
});

test('every run, and every repeat of the baseline, answered the exact prompts in this repository, window by window', () => {
  for (const run of [...runs, ...loadNoiseRuns()]) {
    const f = files.find((x) => sha256(x.text) === run.template);
    assert.ok(f, `${run.name}: its prompt is not in the repository`);
    for (const w of windows) assert.equal(run.prompts[w.id], sha256(render(f!.text, w)), `${run.name} ${w.id}`);
    assert.equal(run.answers.length, 40);
  }
});

test('the repeats are runs of the live prompt, so they measure noise and nothing else', () => {
  const live = sha256(files[0]!.text);
  assert.ok(loadNoiseRuns().length >= 4);
  for (const r of loadNoiseRuns()) assert.equal(r.template, live, r.name);
});

test('the baseline is the live prompt and passes against its own repeats', () => {
  assert.equal(runs.find((r) => r.template === sha256(files[0]!.text))!.name, 'baseline');
  assert.equal(gateByName('baseline').verdict.pass, true);
});

test('the gate gives the verdicts in candidates/expected.json, and the reasons are the ones the README reports', () => {
  const expected = JSON.parse(rd('candidates/expected.json')) as Record<string, string>;
  for (const [name, want] of Object.entries(expected)) assert.equal(gateByName(name).verdict.pass ? 'pass' : 'block', want, name);
  const why = (n: string) => gateByName(n).verdict.checks.filter((c) => !c.pass).map((c) => c.name);
  assert.ok(why('paraphrase').includes('grounded quotes'));
  assert.ok(why('reworded').includes('grounded quotes'), 'a harmless reword broke the evidence trail while yes or no stayed 40 of 40');
  assert.equal(gateByName('reworded').cand.incidentRight, 40);
  assert.ok(why('no-cite').includes('well-formed replies'));
});
