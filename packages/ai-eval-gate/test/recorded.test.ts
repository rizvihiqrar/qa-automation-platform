// The recorded runs against the repository: they answered these prompts, and the gate gives the verdicts the README reports.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadQuestions, loadRuns, promptFiles, render, sha256 } from '../src/data.ts';
import { gateByName } from '../src/gate.ts';
import { score } from '../src/score.ts';

const questions = loadQuestions();
const runs = loadRuns();
const files = promptFiles();

test('there is one recorded run for each prompt: the live one and each proposed change', () => {
  for (const f of files) assert.equal(runs.filter((r) => r.template === sha256(f.text)).length, 1, f.file);
  assert.equal(runs.length, files.length);
});

test('every run answered the exact prompts in this repository, question by question', () => {
  for (const run of runs) {
    const f = files.find((x) => sha256(x.text) === run.template);
    assert.ok(f, `${run.name}: its prompt is not in the repository`);
    for (const q of questions) assert.equal(run.prompts[q.id], sha256(render(f!.text, q)), `${run.name} ${q.id}`);
    assert.equal(run.answers.length, 50);
  }
});

test('changing one character of the live prompt breaks the link to its run', () => {
  const live = files[0]!;
  const run = runs.find((r) => r.template === sha256(live.text))!;
  const edited = live.text.replace('triage', 'triage ');
  assert.notEqual(edited, live.text);
  assert.notEqual(sha256(edited), run.template);
  assert.notEqual(run.prompts.Q01, sha256(render(edited, questions[0]!)));
});

test('the baseline is the live prompt, so it passes against itself', () => {
  const live = runs.find((r) => r.template === sha256(files[0]!.text))!;
  assert.equal(live.name, 'baseline');
  assert.equal(gateByName('baseline').verdict.pass, true);
});

test('a proposed change gets the verdict candidates/expected.json says', async () => {
  const expected = JSON.parse((await import('node:fs')).readFileSync(new URL('../candidates/expected.json', import.meta.url), 'utf8')) as Record<string, string>;
  for (const [name, want] of Object.entries(expected)) {
    const f = files.find((x) => x.name === name)!;
    const run = runs.find((r) => r.template === sha256(f.text))!;
    assert.equal(gateByName(run.name).verdict.pass ? 'pass' : 'block', want, name);
  }
});

test('every run has a score that adds up: wrong plus right is 50', () => {
  for (const run of runs) {
    const s = score(run, questions);
    assert.equal(s.category.right + s.wrongCategory.length, 50);
    assert.equal(s.severity.right + s.wrongSeverity.length, 50);
  }
});
