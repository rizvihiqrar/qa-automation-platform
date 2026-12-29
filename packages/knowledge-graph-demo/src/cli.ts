import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildGraph, describe, neighbors, path } from './graph.ts';
import { checkGraph, mutants, score } from './check.ts';

export class InputError extends Error {}

const esc = (s: string): string => s.replace(/[\\|`*_<>&]/g, (c) => `\\${c}`);

export function report(): string {
  const g = buildGraph();
  const out = ['# Knowledge Graph Report', '', `${g.nodes.length} entities, ${g.edges.length} relationships, ${g.skipped.length} sentences left out.`, '', '## Relationships And Where They Came From', '', '| From | Relationship | To | Source |', '|---|---|---|---|'];
  for (const e of g.edges) out.push(`| ${esc(e.from)} | ${e.rel} | ${esc(e.to)} | ${e.sources.map((s) => `${s.doc}: ${esc(s.sentence)}`).join('<br>')} |`);
  out.push('', '## Sentences Left Out', '', '| Document | Sentence | Why |', '|---|---|---|');
  for (const s of g.skipped) out.push(`| ${s.doc} | ${esc(s.sentence)} | ${esc(s.reason)} |`);
  const p = path(g, 'Priya Nair', 'Hamilton');
  out.push('', '## A Connected Question', '', 'How is Priya Nair connected to Hamilton?', '');
  for (const s of p ?? []) out.push(`- ${esc(describe(s))} (${s.edge.sources.map((x) => x.doc).join(', ')})`);
  return out.join('\n') + '\n';
}

export function run(args: string[]): { out: string; code: number } {
  const [cmd = 'demo', ...rest] = args;
  if (cmd !== 'demo') throw new InputError('Use: demo [--out <folder>]');
  if (rest.length > 0 && (rest[0] !== '--out' || !rest[1] || rest.length > 2)) throw new InputError('The only option is --out <folder>');
  const g = buildGraph();
  const s = score(g);
  const findings = checkGraph(g);
  const bugs = mutants();
  const missed = bugs.filter((b) => b.rules.length === 0);
  const lines = [`${g.nodes.length} entities, ${g.edges.length} relationships, ${g.skipped.length} sentences left out; precision ${s.precision.toFixed(2)}, recall ${s.recall.toFixed(2)}`];
  for (const f of findings) lines.push(`  ${f.rule}: ${f.detail}`);
  const p = path(g, 'Priya Nair', 'Hamilton');
  lines.push(`Priya Nair to Hamilton: ${p ? `${p.length} steps` : 'no path'}; neighbours of Pine Street Shop: ${neighbors(g, 'Pine Street Shop').length}`);
  lines.push(`Seeded mistakes caught: ${bugs.length - missed.length} of ${bugs.length}`);
  for (const b of bugs) lines.push(`  ${b.bug}: ${b.rules.length ? b.rules.join(', ') : 'NOT CAUGHT'}`);
  if (rest[0] === '--out') {
    mkdirSync(resolve(rest[1]!), { recursive: true });
    writeFileSync(resolve(rest[1]!, 'knowledge-graph-report.md'), report());
  }
  return { out: lines.join('\n'), code: findings.length > 0 || missed.length > 0 ? 1 : 0 };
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
