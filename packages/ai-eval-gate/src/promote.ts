// Accept a proposed change: node src/promote.ts <candidate>
//
// The candidate must already have a recorded run that the gate passes. Promoting it:
//   1. keeps the old live prompt as candidates/before-<candidate>.md, so its recorded run still matches a file,
//   2. makes the candidate's text the live prompt, feature/prompt.md, and removes its candidate file,
//   3. points gate.json at the candidate's run as the new baseline,
//   4. rewrites candidates/expected.json: every other change is now judged against the new baseline, so its verdict can change.
// After that, npm run check passes with no new answers recorded, and the next edit is judged against what was accepted.
import fs from 'node:fs';
import path from 'node:path';
import { loadRuns, PKG, promptFiles, read, sha256 } from './data.ts';
import { gateByName } from './gate.ts';

export function promote(name: string): string {
  const files = promptFiles();
  const live = files[0]!;
  const cand = files.slice(1).find((f) => f.name === name);
  if (!cand) throw new Error(`no proposed change called ${name} in candidates/`);
  const run = loadRuns().find((r) => r.template === sha256(cand.text));
  if (!run) throw new Error(`${name} has no recorded run; record one first`);
  const { verdict } = gateByName(run.name);
  if (!verdict.pass) throw new Error(`${name} is blocked by the gate, so it cannot become the live prompt`);
  const oldRun = loadRuns().find((r) => r.template === sha256(live.text));
  if (!oldRun) throw new Error('the live prompt has no recorded run');

  const before = `before-${name}`;
  fs.writeFileSync(path.join(PKG, 'candidates', `${before}.md`), live.text);
  fs.writeFileSync(path.join(PKG, 'feature/prompt.md'), cand.text);
  fs.rmSync(path.join(PKG, cand.file));
  const rules = JSON.parse(read('gate.json'));
  rules.baseline = run.name;
  fs.writeFileSync(path.join(PKG, 'gate.json'), JSON.stringify(rules, null, 2) + '\n');
  // Every verdict is measured against the baseline, so a new baseline changes all of them.
  const expected: Record<string, string> = {};
  const runs = loadRuns();
  for (const f of promptFiles().slice(1)) {
    const r = runs.find((x) => x.template === sha256(f.text));
    if (r) expected[f.name] = gateByName(r.name).verdict.pass ? 'pass' : 'block';
  }
  fs.writeFileSync(path.join(PKG, 'candidates/expected.json'), JSON.stringify(expected, null, 2) + '\n');
  return `${name} is now the live prompt and ${run.name} is the baseline; the old prompt is candidates/${before}.md (${expected[before]})`;
}

if (process.argv[1]?.endsWith('promote.ts')) {
  const name = process.argv[2];
  if (!name) throw new Error('usage: node src/promote.ts <candidate>');
  console.log(promote(name));
}
