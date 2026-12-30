// Runs every check on the built-in recorded examples. Exits 0 when each one gives the answer it is meant to
// (the good cases pass, the faulty ones fail), so a quiet change in a check shows up here.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from './cli.ts';

const EX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const at = (...p: string[]) => path.join(EX, ...p);
const steps: { title: string; args: string[]; expect: number }[] = [
  { title: '1. Cost and speed, the current prompt', args: ['usage', '--calls', at('calls', 'current.json'), '--budget', at('budget.json'), '--baseline', at('calls', 'current.json')], expect: 0 },
  { title: '2. Cost and speed, after a longer prompt', args: ['usage', '--calls', at('calls', 'longer-prompt.json'), '--budget', at('budget.json'), '--baseline', at('calls', 'current.json')], expect: 1 },
  { title: '3. Model update, only rewording', args: ['behaviour', '--cases', at('cases.json'), '--old', at('runs', 'model-a.json'), '--new', at('runs', 'model-b-safe.json'), '--policy', at('policy.json')], expect: 0 },
  { title: '4. Model update, answers got worse', args: ['behaviour', '--cases', at('cases.json'), '--old', at('runs', 'model-a.json'), '--new', at('runs', 'model-b-risky.json'), '--policy', at('policy.json')], expect: 1 },
  { title: '5. Experiment records', args: ['hygiene', '--dir', at('experiments')], expect: 1 },
];
let ok = true;
for (const s of steps) {
  console.log(`\n${s.title}`);
  const code = main(s.args);
  const right = code === s.expect;
  ok &&= right;
  console.log(`  exit ${code}${right ? '' : `, expected ${s.expect}`}`);
}
console.log(ok ? '\nEvery check gave the answer it should.' : '\nA check gave the wrong answer.');
process.exitCode = ok ? 0 : 1;
