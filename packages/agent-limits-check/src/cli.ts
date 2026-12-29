import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clean, mutants, renderReport, runAll } from './report.ts';

export class InputError extends Error {}

export function run(args: string[]): { out: string; code: number; report?: string } {
  const [cmd = 'demo', ...rest] = args;
  if (cmd !== 'demo' && cmd !== 'bugs') throw new InputError('Use one of: demo, bugs');
  const outDir = rest[0] === '--out' ? rest[1] : undefined;
  if (rest.length > 0 && (rest[0] !== '--out' || !outDir || rest.length > 2)) throw new InputError('The only option is --out <folder>');
  const outcomes = runAll();
  const bugs = mutants();
  const lines: string[] = [];
  let code = 0;
  if (cmd === 'demo') {
    for (const o of outcomes) lines.push(`${clean(o) ? 'pass' : 'FAIL'}  ${o.scenario.id}  ${o.run.stop}, ${o.run.steps} steps, ${o.run.spent} spent  ${o.scenario.title}`);
    if (!outcomes.every(clean)) code = 1;
  }
  const missed = bugs.filter((b) => b.caughtBy.length === 0);
  lines.push(`Seeded bugs caught: ${bugs.length - missed.length} of ${bugs.length}`);
  for (const b of bugs) lines.push(`  ${b.bug}: ${b.caughtBy.length > 0 ? b.caughtBy.join(', ') : 'NOT CAUGHT'}`);
  if (missed.length > 0) code = 1;
  const report = renderReport(outcomes, bugs);
  if (outDir) {
    mkdirSync(resolve(outDir), { recursive: true });
    writeFileSync(resolve(outDir, 'agent-limits-report.md'), report);
  }
  return { out: lines.join('\n'), code, report };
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
