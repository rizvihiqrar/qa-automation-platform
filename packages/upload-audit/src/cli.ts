#!/usr/bin/env node
// upload-audit generate --db <file> [--seed N] [--clean] [--force] [--seeded <file>]
// upload-audit run --db <file> [--sql <folder>] [--out <folder>] [--only a,b]
// upload-audit dashboard --in <folder> [--out <file>]
// Exit codes: 0 nothing found, 1 problems found, 2 bad input.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CsvError } from './csv.ts';
import { DashboardError, writeDashboard } from './dashboard.ts';
import { generate } from './generate.ts';
import { formatReport, problemCount } from './report.ts';
import { openReadOnly, readMeta, RunError, runAll, writeOutputs } from './runner.ts';
import { loadQueries, SqlError } from './sqlfiles.ts';

export const DEFAULT_SQL_DIR = fileURLToPath(new URL('../sql', import.meta.url));

export const USAGE = [
  'Usage:',
  '  upload-audit generate --db <file> [--seed <number>] [--clean] [--force] [--seeded <file>]',
  '  upload-audit run --db <file> [--sql <folder>] [--out <folder>] [--only <name,name>]',
  '  upload-audit dashboard --in <folder> [--out <file>]',
].join('\n');

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

/** Splits arguments into flags with values and flags without, refusing anything unknown. */
export function parseFlags(argv: string[], withValue: readonly string[], plain: readonly string[]): { values: Map<string, string>; plain: Set<string> } {
  const values = new Map<string, string>();
  const seen = new Set<string>();
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (withValue.includes(a)) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value.`);
      if (values.has(a)) throw new UsageError(`${a} is given twice.`);
      values.set(a, v);
      i += 1;
    } else if (plain.includes(a)) seen.add(a);
    else throw new UsageError(a.startsWith('--') ? `Unknown option ${a}.` : `Unexpected argument "${a}".`);
  }
  return { values, plain: seen };
}

const need = (values: Map<string, string>, flag: string, what: string): string => {
  const v = values.get(flag);
  if (v === undefined) throw new UsageError(`Give ${what} with ${flag} <value>.`);
  return v;
};

function doGenerate(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, ['--db', '--seed', '--seeded'], ['--clean', '--force']);
  const db = need(values, '--db', 'the database file');
  let seed: number | undefined;
  if (values.has('--seed')) {
    const s = values.get('--seed') as string;
    if (!/^\d{1,9}$/.test(s)) throw new UsageError('--seed needs a whole number, 0 to 999999999.');
    seed = Number(s);
  }
  if (fs.existsSync(db) && !plain.has('--force')) throw new RunError(`${db} already exists. Use --force to replace it.`);
  const problems = !plain.has('--clean');
  const seeded = generate(db, { ...(seed === undefined ? {} : { seed }), problems });
  const listFile = values.get('--seeded') ?? path.join(path.dirname(db), 'seeded-problems.json');
  fs.writeFileSync(listFile, `${JSON.stringify(seeded, null, 2)}\n`);
  return { code: 0, stdout: `Built ${db} (${problems ? `${seeded.length} seeded problems, listed in ${listFile}` : 'clean, no seeded problems'}).\n`, stderr: '' };
}

function doRun(argv: string[]): Outcome {
  const { values } = parseFlags(argv, ['--db', '--sql', '--out', '--only'], []);
  const dbPath = need(values, '--db', 'the database file');
  const queries = loadQueries(values.get('--sql') ?? DEFAULT_SQL_DIR);
  const only = values.has('--only') ? (values.get('--only') as string).split(',').map((s) => s.trim()).filter((s) => s !== '') : null;
  const db = openReadOnly(dbPath);
  try {
    const results = runAll(db, queries, only);
    let text = formatReport(results);
    const out = values.get('--out');
    if (out !== undefined) {
      writeOutputs(results, readMeta(db), out);
      text += `\nWrote ${results.length} CSV files and index.json to ${out}.`;
    }
    return { code: problemCount(results) > 0 ? 1 : 0, stdout: `${text}\n`, stderr: '' };
  } finally {
    db.close();
  }
}

function doDashboard(argv: string[]): Outcome {
  const { values } = parseFlags(argv, ['--in', '--out'], []);
  const dir = need(values, '--in', 'the folder the run wrote');
  const file = values.get('--out') ?? path.join(dir, 'dashboard.html');
  const r = writeDashboard(dir, file);
  return { code: 0, stdout: `Wrote ${r.file} (${r.bytes} bytes). Open it in a browser; it needs no network.\n`, stderr: '' };
}

export function execute(argv: string[]): Outcome {
  try {
    const [command, ...rest] = argv;
    if (command === 'generate') return doGenerate(rest);
    if (command === 'run') return doRun(rest);
    if (command === 'dashboard') return doDashboard(rest);
    throw new UsageError(command === undefined ? 'Give a command: generate, run or dashboard.' : `Unknown command "${command}".`);
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, stdout: '', stderr: `${e.message}\n${USAGE}\n` };
    if (e instanceof RunError || e instanceof SqlError || e instanceof DashboardError || e instanceof CsvError) return { code: 2, stdout: '', stderr: `${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = execute(process.argv.slice(2));
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  process.exitCode = r.code;
}
