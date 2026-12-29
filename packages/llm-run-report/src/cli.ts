#!/usr/bin/env node
// llm-run-report: check one run of a question set, write a report, and exit 1 when the run is over budget.
//   node src/cli.ts report --run <run.json> --questions <questions.json> --source <source.md> [--budget <budget.json>] [--out <folder>]
//   node src/cli.ts stub --profile steady|inventive|slow --questions <questions.json> --source <source.md> --out <run.json>
// Exit codes: 0 within budget, 1 over budget, 2 bad input (a file that cannot be read, a run that does not match the questions,
// an unknown option or budget setting). Nothing is written to an input file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InputError, parseBudget } from './budget.ts';
import type { Budget } from './budget.ts';
import { buildReport, dollars, dollarsFine, parseQuestions, parseRun, toCsv, toHtml } from './report.ts';
import type { Report } from './report.ts';
import { PROFILES, stubRun } from './stub.ts';
import type { Profile } from './stub.ts';

function readFile(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  } catch (e) {
    throw new InputError(`Cannot read ${file}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
  }
}
function readJson(file: string): unknown {
  try {
    return JSON.parse(readFile(file));
  } catch (e) {
    if (e instanceof InputError) throw e;
    throw new InputError(`${file} is not valid JSON`);
  }
}

// Options come in pairs. A name is looked up in a list, never as a key on an object, so --constructor is only unknown.
export function parseArgs(argv: string[], known: string[]): Map<string, string> {
  const got = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i] ?? '';
    if (!known.includes(name)) throw new InputError(`Unknown option ${name}. Use ${known.join(', ')}.`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new InputError(`${name} needs a value`);
    got.set(name, value);
  }
  return got;
}
const need = (got: Map<string, string>, name: string): string => {
  const v = got.get(name);
  if (v === undefined) throw new InputError(`${name} is required`);
  return v;
};

// A folder or file that cannot be written is bad input (exit 2), never "over budget" (exit 1).
function writing<T>(target: string, work: () => T): T {
  try {
    return work();
  } catch (e) {
    throw new InputError(`Cannot write ${target}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
  }
}

export function writePack(report: Report, out: string): void {
  writing(out, () => {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
    fs.writeFileSync(path.join(out, 'results.csv'), toCsv(report));
    fs.writeFileSync(path.join(out, 'report.html'), toHtml(report));
  });
}

export function summary(r: Report): string {
  const lines = [`${r.model}: ${r.correct} of ${r.questions} correct, ${r.flagged} with an unsupported statement, average ${r.average_latency_ms} ms (slowest ${r.max_latency_ms} ms), cost ${dollars(r.total_cost_microdollars)} (${r.cost_per_correct_microdollars === null ? 'no correct answer' : `${dollarsFine(r.cost_per_correct_microdollars)} per correct answer`})`];
  for (const b of r.breaches) lines.push(`  over budget: ${b.rule} ${b.note ? `has ${b.note}` : `is ${b.actual}`}, limit ${b.limit}${b.ids.length ? ` (${b.ids.join(', ')})` : ''}`);
  lines.push(r.budget_passed ? '  within budget' : `  ${r.breaches.length} ${r.breaches.length === 1 ? 'limit' : 'limits'} exceeded`);
  return lines.join('\n');
}

export function main(argv: string[]): number {
  const [command, ...rest] = argv;
  try {
    if (command === 'report') {
      const got = parseArgs(rest, ['--run', '--questions', '--source', '--budget', '--out']);
      const questions = parseQuestions(readJson(need(got, '--questions')));
      const run = parseRun(readJson(need(got, '--run')), questions);
      const budget: Budget = got.has('--budget') ? parseBudget(readJson(got.get('--budget')!)) : {};
      const report = buildReport(run, questions, readFile(need(got, '--source')), budget);
      if (got.has('--out')) writePack(report, got.get('--out')!);
      console.log(summary(report));
      return report.budget_passed ? 0 : 1;
    }
    if (command === 'stub') {
      const got = parseArgs(rest, ['--profile', '--questions', '--source', '--out']);
      const profile = need(got, '--profile');
      if (!(PROFILES as readonly string[]).includes(profile)) throw new InputError(`--profile must be one of ${PROFILES.join(', ')}`);
      const questions = parseQuestions(readJson(need(got, '--questions')));
      const run = stubRun(questions, readFile(need(got, '--source')), profile as Profile);
      const target = need(got, '--out');
      writing(target, () => {
        fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
        fs.writeFileSync(target, `${JSON.stringify(run, null, 2)}\n`);
      });
      console.log(`Wrote ${run.answers.length} answers from ${run.model} to ${got.get('--out')}`);
      return 0;
    }
    throw new InputError('Use "report" or "stub". Example: node src/cli.ts report --run run.json --questions questions.json --source source.md');
  } catch (e) {
    if (!(e instanceof InputError)) throw e;
    console.error(`llm-run-report: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
