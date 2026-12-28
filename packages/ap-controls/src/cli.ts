#!/usr/bin/env node
// ap-controls match --po <file> --receipts <file> --invoices <file> [--config <file>] [--qty-tolerance N] [--price-tolerance-cents N] [--json] [--out <folder>]
// ap-controls vendors --vendors <file> --as-of YYYY-MM-DD [--config <file>] [--warn-days N] [--json] [--out <folder>]
// ap-controls check (all of the above) | ap-controls generate --out <folder> [--seed N] [--force]
// Exit codes: 0 clean, 1 exceptions or holds found, 2 bad input.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runCheck } from './check.ts';
import { DEFAULT_CONFIG, parseConfig, wholeSetting, type Config } from './config.ts';
import { CsvError } from './csv.ts';
import { parseDay } from './dates.ts';
import { generateSample, problemCount as seededProblems, SAMPLE_AS_OF } from './generate.ts';
import { loadInvoices, loadPoLines, loadReceipts, loadVendors } from './inputs.ts';
import { threeWayMatch } from './match.ts';
import { InputError, parseWhole } from './money.ts';
import { checkReport, formatCheck, formatMatch, formatVendors, matchReport, problemCount, vendorReport, writeOutputs } from './report.ts';
import { checkVendors } from './vendors.ts';

export const SAMPLE_DIR = fileURLToPath(new URL('../examples/sample', import.meta.url));

export const USAGE = [
  'Usage:',
  '  ap-controls match --po <file> --receipts <file> --invoices <file> [--config <file>] [--qty-tolerance <n>] [--price-tolerance-cents <n>] [--json] [--out <folder>]',
  '  ap-controls vendors --vendors <file> --as-of <YYYY-MM-DD> [--config <file>] [--warn-days <n>] [--json] [--out <folder>]',
  '  ap-controls check --po <file> --receipts <file> --invoices <file> --vendors <file> --as-of <YYYY-MM-DD> [the options above]',
  '  ap-controls generate --out <folder> [--seed <number>] [--force]',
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

/** Runs a file system call and turns any operating system error (permission, a file where a folder should be, a full disk) into an InputError, so it exits 2 and never looks like a finding. */
export function fsGuard<T>(what: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof InputError) throw e;
    const code = (e as NodeJS.ErrnoException).code;
    throw new InputError(`${what}: ${code === undefined ? (e as Error).message : `${code}, ${(e as Error).message}`}`);
  }
}

function readFile(file: string, what: string): string {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    throw new InputError(`The ${what} file ${file} does not exist.`);
  }
  if (!stat.isFile()) throw new InputError(`The ${what} path ${file} is not a file.`);
  return fsGuard(`The ${what} file ${file} could not be read`, () => fs.readFileSync(file, 'utf8'));
}

function settings(values: Map<string, string>): Config {
  const cfg = values.has('--config') ? parseConfig(readFile(values.get('--config') as string, 'config'), 'the config') : { ...DEFAULT_CONFIG };
  const flag = (name: string, field: keyof Config, max: number): void => {
    const v = values.get(name);
    if (v === undefined) return;
    if (!/^\d{1,8}$/.test(v)) throw new UsageError(`${name} needs a whole number.`);
    cfg[field] = wholeSetting(Number(v), name, max);
  };
  flag('--qty-tolerance', 'quantityTolerance', 9_999_999);
  flag('--price-tolerance-cents', 'priceToleranceCents', 99_999_999);
  flag('--warn-days', 'expiryWarningDays', 3650);
  return cfg;
}

function asOf(values: Map<string, string>): string {
  const v = need(values, '--as-of', 'the as-of date');
  if (parseDay(v) === null) throw new InputError(`--as-of "${v}" is not a real YYYY-MM-DD date.`);
  return v;
}

const MATCH_FLAGS = ['--po', '--receipts', '--invoices', '--config', '--qty-tolerance', '--price-tolerance-cents', '--out'];
const VENDOR_FLAGS = ['--vendors', '--as-of', '--config', '--warn-days', '--out'];

function loadMatchFiles(values: Map<string, string>): { pos: ReturnType<typeof loadPoLines>; receipts: ReturnType<typeof loadReceipts>; invoices: ReturnType<typeof loadInvoices> } {
  const po = need(values, '--po', 'the purchase order file');
  const rc = need(values, '--receipts', 'the receipts file');
  const iv = need(values, '--invoices', 'the invoices file');
  return {
    pos: loadPoLines(readFile(po, 'purchase order'), `purchase orders (${path.basename(po)})`),
    receipts: loadReceipts(readFile(rc, 'receipts'), `receipts (${path.basename(rc)})`),
    invoices: loadInvoices(readFile(iv, 'invoices'), `invoices (${path.basename(iv)})`),
  };
}

const loadVendorFile = (values: Map<string, string>): ReturnType<typeof loadVendors> => {
  const f = need(values, '--vendors', 'the vendor file');
  return loadVendors(readFile(f, 'vendor'), `vendors (${path.basename(f)})`);
};

const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`;

function emit(values: Map<string, string>, plain: Set<string>, text: string, report: Record<string, unknown>, parts: Omit<Parameters<typeof writeOutputs>[1], 'report'>, exitCode: number): Outcome {
  let out = plain.has('--json') ? json(report) : `${text}\n`;
  const folder = values.get('--out');
  if (folder !== undefined) {
    const files = fsGuard(`Could not write to --out ${folder}`, () => writeOutputs(folder, { ...parts, report }));
    if (!plain.has('--json')) out += `\nWrote ${files.length} files to ${folder}: ${files.join(', ')}.\n`;
  }
  return { code: exitCode, stdout: out, stderr: '' };
}

function doMatch(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, MATCH_FLAGS, ['--json']);
  const cfg = settings(values);
  const f = loadMatchFiles(values);
  const m = threeWayMatch(f.pos, f.receipts, f.invoices, cfg);
  return emit(values, plain, formatMatch(m), matchReport(m, cfg), { match: m }, m.exceptions.length > 0 ? 1 : 0);
}

function doVendors(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, VENDOR_FLAGS, ['--json']);
  const cfg = settings(values);
  const day = asOf(values);
  const v = checkVendors(loadVendorFile(values), day, cfg.expiryWarningDays);
  return emit(values, plain, formatVendors(v), vendorReport(v), { vendors: v }, v.held.length > 0 ? 1 : 0);
}

function doCheck(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, [...new Set([...MATCH_FLAGS, ...VENDOR_FLAGS])], ['--json']);
  const cfg = settings(values);
  const day = asOf(values);
  const files = { ...loadMatchFiles(values), vendors: loadVendorFile(values) };
  const c = runCheck(files, day, cfg);
  return emit(values, plain, formatCheck(c), checkReport(c, cfg), { match: c.match, vendors: c.vendors, heldPayments: c.heldPayments }, problemCount(c) > 0 ? 1 : 0);
}

function doGenerate(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, ['--out', '--seed'], ['--force']);
  const folder = need(values, '--out', 'the folder to write the sample files into');
  let seed: number | undefined;
  if (values.has('--seed')) {
    const s = values.get('--seed') as string;
    if (!/^\d{1,9}$/.test(s)) throw new UsageError('--seed needs a whole number, 0 to 999999999.');
    seed = parseWhole(s, '--seed', 999_999_999);
  }
  const sample = generateSample(seed);
  const targets = [...Object.keys(sample.files), 'seeded-problems.json'].map((f) => path.join(folder, f));
  const existing = targets.filter((t) => fs.existsSync(t));
  if (existing.length > 0 && !plain.has('--force')) throw new InputError(`${existing[0]} already exists. Use --force to replace it.`);
  fsGuard(`Could not write to --out ${folder}`, () => {
    fs.mkdirSync(folder, { recursive: true });
    for (const [name, text] of Object.entries(sample.files)) fs.writeFileSync(path.join(folder, name), text);
    fs.writeFileSync(path.join(folder, 'seeded-problems.json'), json(sample.seeded));
  });
  const n = seededProblems(sample.seeded);
  return { code: 0, stdout: `Wrote ${targets.length} files to ${folder}: ${n} seeded problems and ${sample.seeded.length - n} boundary cases, listed in seeded-problems.json. Use --as-of ${SAMPLE_AS_OF} and --config ap-config.json with them.\n`, stderr: '' };
}

export function execute(argv: string[]): Outcome {
  try {
    const [command, ...rest] = argv;
    if (command === 'match') return doMatch(rest);
    if (command === 'vendors') return doVendors(rest);
    if (command === 'check') return doCheck(rest);
    if (command === 'generate') return doGenerate(rest);
    throw new UsageError(command === undefined ? 'Give a command: match, vendors, check or generate.' : `Unknown command "${command}".`);
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, stdout: '', stderr: `${e.message}\n${USAGE}\n` };
    if (e instanceof InputError || e instanceof CsvError) return { code: 2, stdout: '', stderr: `${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = execute(process.argv.slice(2));
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  process.exitCode = r.code;
}
