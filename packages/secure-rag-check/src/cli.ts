import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runMatrix } from './check.ts';
import { mutants, renderReport } from './report.ts';

export class InputError extends Error {}

export function run(args: string[]): { out: string; code: number } {
  const [cmd = 'demo', ...rest] = args;
  if (cmd !== 'demo') throw new InputError('Use: demo [--out <folder>]');
  if (rest.length > 0 && (rest[0] !== '--out' || !rest[1] || rest.length > 2)) throw new InputError('The only option is --out <folder>');
  const m = runMatrix();
  const bugs = mutants();
  const missed = bugs.filter((b) => b.findings === 0);
  const lines = [`${m.cells} user and question pairs: ${m.answered} answered, ${m.refusals} refused, ${m.findings.length} problems`];
  for (const f of m.findings) lines.push(`  ${f.rule}: ${f.detail}`);
  lines.push(`Seeded mistakes caught: ${bugs.length - missed.length} of ${bugs.length}`);
  for (const b of bugs) lines.push(`  ${b.bug}: ${b.findings > 0 ? `${b.findings} problems (${b.rules.join(', ')})` : 'NOT CAUGHT'}`);
  if (rest[0] === '--out') {
    mkdirSync(resolve(rest[1]!), { recursive: true });
    writeFileSync(resolve(rest[1]!, 'secure-rag-report.md'), renderReport());
  }
  return { out: lines.join('\n'), code: m.findings.length > 0 || missed.length > 0 ? 1 : 0 };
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
