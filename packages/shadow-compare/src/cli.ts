#!/usr/bin/env node
// shadow-compare --requests <file> --old <baseUrl> --new <baseUrl> [--rules <file>] [--json out.json] [--scan-only] [--allow-writes] [--allow-remote] [--timeout ms]
// Exit codes: 0 no differences beyond the rules, 1 differences found, 2 bad input or a service could not be reached.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatTable, toJson } from './report.ts';
import { checkBase, replay, UnreachableError, type Fetcher } from './replay.ts';
import { InputError, loadRequests } from './requests.ts';
import { defaultRules, loadRules, RulesError } from './rules.ts';

export interface Options {
  requests: string;
  old: string;
  new: string;
  rules: string | null;
  json: string | null;
  scanOnly: boolean;
  allowWrites: boolean;
  allowRemote: boolean;
  timeoutMs: number;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export const USAGE = 'Usage: shadow-compare --requests <file> --old <baseUrl> --new <baseUrl> [--rules <file>] [--json <file>] [--scan-only] [--allow-writes] [--allow-remote] [--timeout <ms>]';

export function parseArgs(argv: string[]): Options {
  const o: Options = { requests: '', old: '', new: '', rules: null, json: null, scanOnly: false, allowWrites: false, allowRemote: false, timeoutMs: 10000 };
  const value = (i: number, flag: string): string => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new UsageError(`${flag} needs a value.`);
    return v;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (a === '--requests') { o.requests = value(i, a); i += 1; }
    else if (a === '--old') { o.old = value(i, a); i += 1; }
    else if (a === '--new') { o.new = value(i, a); i += 1; }
    else if (a === '--rules') { o.rules = value(i, a); i += 1; }
    else if (a === '--json') { o.json = value(i, a); i += 1; }
    else if (a === '--timeout') {
      const v = value(i, a);
      if (!/^[1-9]\d{0,6}$/.test(v)) throw new UsageError('--timeout needs a whole number of milliseconds, 1 or more.');
      o.timeoutMs = Number(v);
      i += 1;
    } else if (a === '--scan-only') o.scanOnly = true;
    else if (a === '--allow-writes') o.allowWrites = true;
    else if (a === '--allow-remote') o.allowRemote = true;
    else throw new UsageError(a.startsWith('--') ? `Unknown option ${a}.` : `Unexpected argument "${a}".`);
  }
  if (o.requests === '') throw new UsageError('Give the requests file with --requests <file>.');
  if (o.old === '') throw new UsageError('Give the live service with --old <baseUrl>.');
  if (o.new === '') throw new UsageError('Give the candidate service with --new <baseUrl>.');
  if (o.scanOnly && o.json !== null) throw new UsageError('--scan-only never writes a file, so it cannot be used with --json.');
  if (o.scanOnly && o.allowWrites) throw new UsageError('--scan-only sends only GET and HEAD, so it cannot be used with --allow-writes.');
  return o;
}

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

/** Fails early, before any request is sent, when the --json report could not be written. Creates nothing. */
export function checkWritable(file: string): void {
  const full = path.resolve(file);
  const dir = path.dirname(full);
  try {
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) throw new Error('is a folder');
    if (!fs.statSync(dir).isDirectory()) throw new Error('not a folder');
    fs.accessSync(dir, fs.constants.W_OK);
    if (fs.existsSync(full)) fs.accessSync(full, fs.constants.W_OK);
  } catch {
    throw new UsageError(`Cannot write the JSON report to ${file}: the folder is missing, the path is a folder, or it is not writable. Nothing was sent.`);
  }
}

const sameFile = (a: string, b: string): boolean => {
  const norm = (f: string): string => { const r = path.resolve(f); try { return fs.realpathSync(r); } catch { return r; } };
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

export async function run(argv: string[], io: Io, fetcher?: Fetcher): Promise<number> {
  try {
    const o = parseArgs(argv);
    const oldBase = checkBase(o.old, o.allowRemote, 'old');
    const newBase = checkBase(o.new, o.allowRemote, 'new');
    for (const [file, what] of [[o.requests, 'requests file'], [o.rules, 'rules file']] as const) {
      if (o.json !== null && file !== null && sameFile(o.json, file)) throw new UsageError(`The --json path is the ${what}; it would overwrite it. Choose another path.`);
    }
    if (o.json !== null) checkWritable(o.json);
    const requests = loadRequests(o.requests);
    const rules = o.rules === null ? defaultRules() : loadRules(o.rules);
    const result = await replay(requests, { oldBase, newBase, rules, allowWrites: o.allowWrites, scanOnly: o.scanOnly, timeoutMs: o.timeoutMs, ...(fetcher ? { fetcher } : {}) });
    io.out(formatTable(result));
    if (o.json !== null) {
      try { fs.writeFileSync(o.json, `${JSON.stringify(toJson(result, oldBase, newBase), null, 2)}\n`); } catch { throw new InputError([`Cannot write the JSON report to ${o.json}.`]); }
    }
    // Exit 1 also when nothing was compared: a run that sent no request must not look clean.
    return result.differences.length > 0 || result.compared === 0 ? 1 : 0;
  } catch (err) {
    if (err instanceof RulesError) io.err(err.message);
    else if (err instanceof UsageError) io.err(`${err.message}\n${USAGE}`);
    else if (err instanceof InputError) io.err(err.problems.length === 1 ? (err.problems[0] as string) : `Input problems:\n${err.problems.map((p) => `  - ${p}`).join('\n')}`);
    else if (err instanceof UnreachableError) io.err(err.message);
    else io.err(`Unexpected problem: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2), { out: (t) => console.log(t), err: (t) => console.error(t) });
}
