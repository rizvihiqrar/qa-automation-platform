#!/usr/bin/env node
// import-check <import-file> --spec <spec-file> [--json <file>] [--scan-only] [--max-errors N] [--delimiter D]
// Exit codes: 0 no problems, 1 problems found, 2 the check could not run (bad spec, unreadable file, bad options).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_MAX_ERRORS, formatTable, toJson } from './report.ts';
import { loadSpec, SpecError, type Spec } from './spec.ts';
import { FileError, validateFile } from './validate.ts';

export interface Options {
  file: string;
  spec: string;
  json: string | null;
  scanOnly: boolean;
  maxErrors: number;
  delimiter: string | undefined;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export const USAGE = 'Usage: import-check <import-file> --spec <spec-file> [--json <file>] [--scan-only] [--max-errors N] [--delimiter tab|comma|C]';

export function parseArgs(argv: string[]): Options {
  const opts: Options = { file: '', spec: '', json: null, scanOnly: false, maxErrors: DEFAULT_MAX_ERRORS, delimiter: undefined };
  const value = (i: number, flag: string): string => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new UsageError(`${flag} needs a value.`);
    return v;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (a === '--spec') { opts.spec = value(i, a); i += 1; }
    else if (a === '--json') { opts.json = value(i, a); i += 1; }
    else if (a === '--delimiter') { opts.delimiter = value(i, a); i += 1; }
    else if (a === '--max-errors') {
      const v = value(i, a);
      if (!/^[1-9]\d*$/.test(v)) throw new UsageError('--max-errors needs a whole number of at least 1.');
      opts.maxErrors = Number(v);
      i += 1;
    } else if (a === '--scan-only') opts.scanOnly = true;
    else if (a.startsWith('--')) throw new UsageError(`Unknown option ${a}.`);
    else if (opts.file === '') opts.file = a;
    else throw new UsageError(`Only one import file at a time (got "${opts.file}" and "${a}").`);
  }
  if (opts.file === '') throw new UsageError('Give the import file to check.');
  if (opts.spec === '') throw new UsageError('Give the column spec with --spec <file>.');
  if (opts.scanOnly && opts.json !== null) throw new UsageError('--scan-only never writes a file, so it cannot be used with --json.');
  return opts;
}

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

const same = (a: string, b: string): boolean => {
  const norm = (f: string): string => {
    const r = path.resolve(f);
    try { return fs.realpathSync(r); } catch { return r; }
  };
  const x = norm(a);
  const y = norm(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/** --json must never overwrite an input: the import file, the spec or a lookup file. */
export function jsonTargetProblem(json: string, file: string, specFile: string, spec: Spec): string | null {
  if (same(json, file)) return 'The --json path is the import file; it would overwrite it. Choose another path.';
  if (same(json, specFile)) return 'The --json path is the spec file; it would overwrite it. Choose another path.';
  const specDir = path.dirname(path.resolve(specFile));
  for (const c of spec.columns) {
    if (c.lookup && same(json, path.resolve(specDir, c.lookup.file))) return `The --json path is the lookup file ${c.lookup.file}; it would overwrite it. Choose another path.`;
  }
  return null;
}

export function run(argv: string[], io: Io): number {
  try {
    const opts = parseArgs(argv);
    const spec = loadSpec(opts.spec);
    if (opts.json !== null) {
      const clash = jsonTargetProblem(opts.json, opts.file, opts.spec, spec);
      if (clash) throw new UsageError(clash);
    }
    const result = validateFile(opts.file, spec, path.dirname(path.resolve(opts.spec)), opts.delimiter);
    io.out(formatTable(result, spec.name, opts.maxErrors));
    if (opts.json !== null) {
      try {
        fs.writeFileSync(opts.json, `${JSON.stringify(toJson(result, opts.file, spec.name), null, 2)}\n`);
      } catch {
        throw new FileError(`Cannot write the JSON report to ${opts.json}.`);
      }
    }
    return result.errors.length > 0 ? 1 : 0;
  } catch (err) {
    if (err instanceof SpecError) io.err(`Spec problem:\n${err.problems.map((p) => `  - ${p}`).join('\n')}`);
    else if (err instanceof UsageError) io.err(`${err.message}\n${USAGE}`);
    else if (err instanceof FileError) io.err(err.message);
    else io.err(`Unexpected problem: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = run(process.argv.slice(2), { out: (t) => console.log(t), err: (t) => console.error(t) });
}
