// The CI check for the incident eval set (node src/incident-cli.ts check).
//
//  1. incident/merged.txt and incident/windows.json are exactly what the raw logs in incident/raw/ produce. The labels are
//     mechanical, so nobody can have edited an answer by hand.
//  2. Every recorded run, and every noise run, answered the exact prompts in this repository.
//  3. The live prompt has a recorded run and the gate passes it.
//  4. The gate does not block an unchanged prompt: each run of the baseline prompt passes against the average of the others.
//  5. Every proposed change in incident/candidates/ gets the verdict candidates/expected.json says it should.
import fs from 'node:fs';
import path from 'node:path';
import { PKG } from './data.ts';
import { DIR, gateByName, loadNoiseRuns, loadRuns, loadRules, loadWindows, measureNoise, promptFiles, rd, rebuilt, referenceRuns, render, sha256, type Run } from './incident.ts';

const problems: string[] = [];
const windows = loadWindows();
const runs = loadRuns();
const files = promptFiles();
const byTemplate = new Map(files.map((f) => [sha256(f.text), f]));
if (byTemplate.size !== files.length) problems.push('two prompt files have identical text, so a run cannot tell them apart');

const fresh = rebuilt();
if (fresh.merged !== rd('merged.txt').replace(/\r\n/g, '\n')) problems.push('incident/merged.txt is not what incident/raw/ produces: run node src/incident-cli.ts build');
if (fresh.windows !== rd('windows.json').replace(/\r\n/g, '\n')) problems.push('incident/windows.json is not what incident/raw/ produces: run node src/incident-cli.ts build');

for (const [hash, n] of Object.entries(runs.reduce<Record<string, number>>((m, r) => ({ ...m, [r.template]: (m[r.template] ?? 0) + 1 }), {}))) {
  if (n > 1) problems.push(`${n} runs answered the same prompt (${hash.slice(0, 8)}): keep one`);
}
const matches = (run: Run, label: string) => {
  const f = byTemplate.get(run.template);
  if (!f) return problems.push(`${label}${run.name}: it answered a prompt that is not in this repository any more`);
  for (const w of windows) if (run.prompts[w.id] !== sha256(render(f.text, w))) problems.push(`${label}${run.name}: ${w.id} was answered under a different prompt`);
};
for (const r of runs) matches(r, '');
for (const r of loadNoiseRuns()) {
  matches(r, 'noise/');
  if (r.template !== sha256(files[0]!.text)) problems.push(`noise/${r.name}: a repeat must answer the live prompt, or it is silently left out of the reference`);
}

const rules = loadRules();
const refs = referenceRuns(rules, runs);
if (refs.length > 1) {
  const n = measureNoise(refs, windows, rules);
  console.log(`incident noise: ${refs.length} runs of the baseline prompt, incident spread ${n.incidentSpread}, gate blocks ${n.falseAlarms.length} of ${n.comparisons} unchanged runs`);
  for (const a of n.falseAlarms) problems.push(`the gate blocks an unchanged prompt (${a.candidate}): ${a.why.join('; ')}. The rules are tighter than the noise.`);
} else problems.push('the baseline prompt has no noise runs, so the allowed losses are guesses');

const live = files[0]!;
const liveRun = runs.find((r) => r.template === sha256(live.text));
if (!liveRun) problems.push(`${live.file} has no recorded run`);
else {
  const { verdict } = gateByName(liveRun.name);
  console.log(`incident live prompt: run ${liveRun.name}: ${verdict.pass ? 'PASS' : 'BLOCKED'}`);
  if (!verdict.pass) problems.push(`the live incident prompt is blocked: ${verdict.checks.filter((c) => !c.pass).map((c) => `${c.name} (${c.detail})`).join('; ')}`);
}

const expected = JSON.parse(rd('candidates/expected.json')) as Record<string, 'pass' | 'block'>;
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
  console.log(`incident candidate ${f.name}: ${got} (expected ${want})`);
  if (got !== want) problems.push(`${f.name}: the gate said ${got}, expected ${want}`);
}
for (const name of Object.keys(expected)) if (!fs.existsSync(path.join(PKG, DIR, 'candidates', `${name}.md`))) problems.push(`expected.json names ${name}, which has no prompt file`);

if (problems.length) {
  console.error('\n' + problems.map((p) => `  - ${p}`).join('\n'));
  process.exit(1);
}
console.log('incident check: logs rebuild exactly, every run matches its prompt, the live prompt passes, and the gate gives the expected verdicts');
