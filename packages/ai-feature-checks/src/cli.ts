#!/usr/bin/env node
// ai-feature-checks: three offline checks for an AI feature, run on recorded output.
//   node src/cli.ts usage --calls <calls.json> --budget <budget.json> [--baseline <calls.json>] [--out <result.json>]
//   node src/cli.ts behaviour --cases <cases.json> --old <run.json> --new <run.json> --policy <policy.json> [--out <result.json>]
//   node src/cli.ts hygiene --dir <folder of experiments> [--out <result.json>]
// Exit codes: 0 every check passes, 1 a check fails, 2 bad input (unreadable file, unknown option or setting, a run that does not match).
// Nothing is written to an input file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InputError, parseArgs } from './common.ts';
import { checkUsage, parseBudget, parseCalls } from './usage.ts';
import type { UsageReport } from './usage.ts';
import { compareRuns, parseCases, parsePolicy, parseRun } from './behaviour.ts';
import type { BehaviourReport } from './behaviour.ts';
import { checkAll } from './hygiene.ts';
import type { ExperimentReport } from './hygiene.ts';

function readJson(file: string): unknown {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch (e) {
    throw new InputError(`Cannot read ${file}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
  }
  try { return JSON.parse(text); } catch { throw new InputError(`${file} is not valid JSON`); }
}
const need = (got: Map<string, string>, name: string): string => {
  const v = got.get(name);
  if (v === undefined) throw new InputError(`${name} is required`);
  return v;
};
// The result may not be written over a file the command reads.
function writeResult(out: string | undefined, value: unknown, got: Map<string, string>): void {
  if (out === undefined) return;
  for (const [name, file] of got) if (name !== '--out' && path.resolve(file) === path.resolve(out)) throw new InputError(`--out would overwrite the input ${name}`);
  try {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(value, null, 2)}\n`);
  } catch (e) {
    throw new InputError(`Cannot write ${out}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
  }
}

const dollars = (micro: number) => `$${(micro / 1e6).toFixed(6)}`;
export function usageSummary(r: UsageReport): string {
  const lines: string[] = [];
  for (const s of r.features) lines.push(`${s.feature}: ${s.calls} calls, ${s.errors} failed, p50 ${s.p50_latency_ms} ms, p95 ${s.p95_latency_ms} ms, longest answer ${s.max_tokens_out} tokens, ${dollars(s.avg_cost_microdollars)} per call, about $${s.monthly_cost_dollars.toFixed(2)} a month`);
  for (const b of r.breaches) lines.push(`  over: ${b.feature}, ${b.rule} is ${b.actual}, limit ${b.limit}${b.ids.length ? ` (${b.ids.join(', ')})` : ''}`);
  lines.push(r.passed ? '  within budget' : `  ${r.breaches.length} ${r.breaches.length === 1 ? 'limit' : 'limits'} exceeded`);
  return lines.join('\n');
}
export function behaviourSummary(r: BehaviourReport): string {
  const c = r.counts;
  const lines = [`${r.old_model} -> ${r.new_model}: pass rate ${r.old_pass_rate_percent}% -> ${r.new_pass_rate_percent}%; ${c.same} same, ${c.reworded} reworded, ${c.drift} drift, ${c.fixed} fixed, ${c.regression} regression, ${c['still-failing']} still failing`];
  for (const x of r.results) if (x.change === 'regression' || x.change === 'drift') lines.push(`  ${x.change}: ${x.id} (${x.tag}) ${x.why.join('; ')}`);
  for (const why of r.reasons) lines.push(`  blocked: ${why}`);
  lines.push(r.passed ? '  safe to switch' : '  do not switch');
  return lines.join('\n');
}
export function hygieneSummary(rs: ExperimentReport[]): string {
  const lines: string[] = [];
  for (const r of rs) {
    lines.push(`${r.name}: ${r.passed ? 'reproducible' : `${r.findings.length} ${r.findings.length === 1 ? 'problem' : 'problems'}`}`);
    for (const f of r.findings) lines.push(`  ${f.code}: ${f.message}`);
  }
  return lines.join('\n');
}

export function main(argv: string[]): number {
  const [command, ...rest] = argv;
  try {
    if (command === 'usage') {
      const got = parseArgs(rest, ['--calls', '--budget', '--baseline', '--out']);
      const budget = parseBudget(readJson(need(got, '--budget')));
      const calls = parseCalls(readJson(need(got, '--calls')), 'calls file');
      const baseline = got.has('--baseline') ? parseCalls(readJson(got.get('--baseline')!), 'baseline file') : undefined;
      const r = checkUsage(calls, budget, baseline);
      writeResult(got.get('--out'), r, got);
      console.log(usageSummary(r));
      return r.passed ? 0 : 1;
    }
    if (command === 'behaviour') {
      const got = parseArgs(rest, ['--cases', '--old', '--new', '--policy', '--out']);
      const cases = parseCases(readJson(need(got, '--cases')));
      const before = parseRun(readJson(need(got, '--old')), cases, 'old run');
      const after = parseRun(readJson(need(got, '--new')), cases, 'new run');
      const r = compareRuns(cases, before, after, parsePolicy(readJson(need(got, '--policy'))));
      writeResult(got.get('--out'), r, got);
      console.log(behaviourSummary(r));
      return r.passed ? 0 : 1;
    }
    if (command === 'hygiene') {
      const got = parseArgs(rest, ['--dir', '--out']);
      const rs = checkAll(need(got, '--dir'));
      writeResult(got.get('--out'), rs, got);
      console.log(hygieneSummary(rs));
      return rs.every((r) => r.passed) ? 0 : 1;
    }
    throw new InputError('Use one of: usage, behaviour, hygiene');
  } catch (e) {
    if (e instanceof InputError) { console.error(e.message); return 2; }
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
