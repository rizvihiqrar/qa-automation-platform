// The CI check. Run it on every pull request: node src/check.ts
//
//  1. Every recorded run answered exactly the prompts in this repository (the SHA-256 of every rendered prompt matches).
//  2. The live prompt, feature/prompt.md, has a recorded run. Edit the prompt without recording a new run and this fails.
//  3. That run passes the gate against the baseline.
//  4. Noise runs (more answers to the baseline prompt, in noise/) answered a prompt that is in this repository, and the gate
//     does not block an unchanged prompt: each noise run, as a candidate, passes against the average of the others.
//  5. Every proposed change in candidates/ gets the verdict candidates/expected.json says it should (so the gate is
//     itself tested: a harmless rewording passes and a change that makes the answers worse is blocked).
import fs from 'node:fs';
import { loadNoiseRuns, loadQuestions, loadRuns, promptFiles, PKG, read, render, sha256 } from './data.ts';
import { gateByName, loadRules } from './gate.ts';
import { measureNoise, noiseRuns } from './noise.ts';
import path from 'node:path';

const problems: string[] = [];
const questions = loadQuestions();
const runs = loadRuns();
const files = promptFiles();
const byTemplate = new Map(files.map((f) => [sha256(f.text), f]));
if (byTemplate.size !== files.length) problems.push('two prompt files have identical text, so a run cannot tell them apart');
for (const [hash, n] of Object.entries(runs.reduce<Record<string, number>>((m, r) => ({ ...m, [r.template]: (m[r.template] ?? 0) + 1 }), {}))) {
  if (n > 1) problems.push(`${n} runs answered the same prompt (${hash.slice(0, 8)}): keep one, so the gate cannot pick a different one by accident`);
}

for (const run of runs) {
  const f = byTemplate.get(run.template);
  if (!f) {
    problems.push(`${run.name}: it answered a prompt that is not in this repository any more. Record a new run for the current prompt.`);
    continue;
  }
  for (const q of questions) {
    if (run.prompts[q.id] !== sha256(render(f.text, q))) problems.push(`${run.name}: ${q.id} was answered under a different prompt`);
  }
}

for (const run of loadNoiseRuns()) {
  const f = byTemplate.get(run.template);
  if (!f) {
    problems.push(`noise/${run.name}: it answered a prompt that is not in this repository`);
    continue;
  }
  for (const q of questions) {
    if (run.prompts[q.id] !== sha256(render(f.text, q))) problems.push(`noise/${run.name}: ${q.id} was answered under a different prompt`);
  }
}
const pool = noiseRuns();
if (pool) {
  const n = measureNoise(pool, questions, loadRules());
  console.log(`noise: ${pool.length} runs of the baseline prompt, severity spread ${n.severitySpread}, gate blocks ${n.falseAlarms.length} of ${n.comparisons} unchanged runs`);
  for (const a of n.falseAlarms) problems.push(`the gate blocks an unchanged prompt (${a.candidate}): ${a.why.join('; ')}. The rules are tighter than the noise.`);
}

const live = files[0]!;
const liveRun = runs.find((r) => r.template === sha256(live.text));
if (!liveRun) problems.push(`${live.file} has no recorded run. Record one (see README), then the gate can judge it.`);
else {
  const { verdict } = gateByName(liveRun.name);
  console.log(`live prompt: run ${liveRun.name}: ${verdict.pass ? 'PASS' : 'BLOCKED'}`);
  if (!verdict.pass) problems.push(`the live prompt is blocked by the gate: ${verdict.checks.filter((c) => !c.pass).map((c) => `${c.name} (${c.detail})`).join('; ')}`);
}

const expected = JSON.parse(read('candidates/expected.json')) as Record<string, 'pass' | 'block'>;
for (const f of files.slice(1)) {
  const want = expected[f.name];
  if (!want) {
    problems.push(`${f.file} has no expected verdict in candidates/expected.json`);
    continue;
  }
  const run = runs.find((r) => r.template === sha256(f.text));
  if (!run) {
    problems.push(`${f.file} has no recorded run`);
    continue;
  }
  const got = gateByName(run.name).verdict.pass ? 'pass' : 'block';
  console.log(`candidate ${f.name}: ${got} (expected ${want})`);
  if (got !== want) problems.push(`${f.name}: the gate said ${got}, expected ${want}`);
}
for (const name of Object.keys(expected)) {
  if (!fs.existsSync(path.join(PKG, 'candidates', `${name}.md`))) problems.push(`expected.json names ${name}, which has no prompt file`);
}

if (problems.length) {
  console.error('\n' + problems.map((p) => `  - ${p}`).join('\n'));
  process.exit(1);
}
console.log('check: every run matches its prompt, the live prompt passes, and the gate gives the expected verdicts');
