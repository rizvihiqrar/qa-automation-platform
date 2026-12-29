import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mutants, runAll } from './check.ts';
import { tracePage } from './trace.ts';

export class InputError extends Error {}

export function run(args: string[]): { out: string; code: number } {
  const [cmd = 'demo', ...rest] = args;
  if (cmd !== 'demo') throw new InputError('Use: demo [--out <folder>]');
  if (rest.length > 0 && (rest[0] !== '--out' || !rest[1] || rest.length > 2)) throw new InputError('The only option is --out <folder>');
  const outcomes = runAll();
  const bugs = mutants();
  const lines = outcomes.map((o) => `${o.findings.length === 0 ? 'pass' : 'FAIL'}  ${o.scenario.id}  ${o.run.status}, ${o.run.steps.length} steps  ${o.scenario.title}`);
  for (const o of outcomes) for (const f of o.findings) lines.push(`  ${f.rule}: ${f.detail}`);
  const missed = bugs.filter((b) => b.rules.length === 0);
  lines.push(`Seeded mistakes caught: ${bugs.length - missed.length} of ${bugs.length}`);
  for (const b of bugs) lines.push(`  ${b.bug}: ${b.rules.length ? b.rules.join(', ') : 'NOT CAUGHT'}`);
  if (rest[0] === '--out') {
    mkdirSync(resolve(rest[1]!), { recursive: true });
    for (const o of outcomes) writeFileSync(resolve(rest[1]!, `trace-${o.scenario.id}.html`), tracePage(o.run));
  }
  return { out: lines.join('\n'), code: outcomes.some((o) => o.findings.length > 0) || missed.length > 0 ? 1 : 0 };
}

if (import.meta.main) {
  try {
    const r = run(process.argv.slice(2));
    console.log(r.out);
    process.exitCode = r.code;
  } catch (e) {
    if (!(e instanceof InputError)) throw e;
    console.error(e.message);
    process.exitCode = 2;
  }
}
