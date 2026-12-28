#!/usr/bin/env node
// enablement-trackers onboarding --onboarding <file> [--json] [--out <folder>]
// enablement-trackers close --tasks <file> --calendar <file> --as-of YYYY-MM-DD [--signoff <id>] [--json] [--out <folder>]
// enablement-trackers health --questions <file> --answers <file> [--json] [--out <folder>]
// enablement-trackers all (all of the above) | enablement-trackers generate --out <folder> [--seed N] [--force]
// Exit codes: 0 clean, 1 problems or flags found, 2 bad input.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkClose, parseCalendar, parseTasks, type CloseResult } from './close.ts';
import { CsvError } from './csv.ts';
import { parseDay } from './dates.ts';
import { generateSample, problemCount as seededProblems, SAMPLE_AS_OF } from './generate.ts';
import { checkHealth, parseAnswers, parseQuestions, type HealthResult } from './health.ts';
import { checkOnboarding, parseOnboarding, type OnboardingResult } from './onboarding.ts';
import { closePage, healthPage, indexPage, navFor, onboardingPage, PAGE_FILES } from './pages.ts';
import { closeReport, formatAll, formatClose, formatHealth, formatOnboarding, healthReport, onboardingReport, problemCount } from './report.ts';
import { InputError } from './validate.ts';

export const SAMPLE_DIR = fileURLToPath(new URL('../examples/sample', import.meta.url));

export const USAGE = [
  'Usage:',
  '  enablement-trackers onboarding --onboarding <file> [--json] [--out <folder>]',
  '  enablement-trackers close --tasks <file> --calendar <file> --as-of <YYYY-MM-DD> [--signoff <id>] [--json] [--out <folder>]',
  '  enablement-trackers health --questions <file> --answers <file> [--json] [--out <folder>]',
  '  enablement-trackers all --onboarding <file> --tasks <file> --calendar <file> --questions <file> --answers <file> --as-of <YYYY-MM-DD> [--signoff <id>] [--json] [--out <folder>]',
  '  enablement-trackers generate --out <folder> [--seed <number>] [--force]',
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

export const MAX_FILE_BYTES = 5_000_000;

function readFile(file: string, what: string): string {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    throw new InputError(`The ${what} file ${file} does not exist.`);
  }
  if (!stat.isFile()) throw new InputError(`The ${what} path ${file} is not a file.`);
  if (stat.size > MAX_FILE_BYTES) throw new InputError(`The ${what} file ${file} is larger than ${MAX_FILE_BYTES} bytes.`);
  return fsGuard(`The ${what} file ${file} could not be read`, () => fs.readFileSync(file, 'utf8'));
}

function asOf(values: Map<string, string>): string {
  const v = need(values, '--as-of', 'the as-of date');
  if (parseDay(v) === null) throw new InputError(`--as-of "${v}" is not a real YYYY-MM-DD date.`);
  return v;
}

const loadOnboarding = (values: Map<string, string>): OnboardingResult => {
  const f = need(values, '--onboarding', 'the onboarding file');
  return checkOnboarding(parseOnboarding(readFile(f, 'onboarding'), `the onboarding file (${path.basename(f)})`));
};

function loadClose(values: Map<string, string>): CloseResult {
  const t = need(values, '--tasks', 'the tasks file');
  const c = need(values, '--calendar', 'the calendar file');
  const day = asOf(values);
  const calendar = parseCalendar(readFile(c, 'calendar'), `the calendar file (${path.basename(c)})`);
  const signoff = values.get('--signoff');
  return checkClose(parseTasks(readFile(t, 'tasks'), `the tasks file (${path.basename(t)})`), signoff === undefined ? calendar : { ...calendar, signoff }, day);
}

function loadHealth(values: Map<string, string>): HealthResult {
  const q = need(values, '--questions', 'the questions file');
  const a = need(values, '--answers', 'the answers file');
  const questions = parseQuestions(readFile(q, 'questions'), `the questions file (${path.basename(q)})`);
  return checkHealth(questions, parseAnswers(readFile(a, 'answers'), questions, `the answers file (${path.basename(a)})`));
}

const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`;

function emit(values: Map<string, string>, plain: Set<string>, text: string, report: Record<string, unknown>, pages: Record<string, string>, problems: number): Outcome {
  let out = plain.has('--json') ? json(report) : `${text}\n`;
  const folder = values.get('--out');
  if (folder !== undefined) {
    const names = fsGuard(`Could not write to --out ${folder}`, () => {
      fs.mkdirSync(folder, { recursive: true });
      const all: Record<string, string> = { ...pages, 'report.json': json(report) };
      for (const [name, body] of Object.entries(all)) fs.writeFileSync(path.join(folder, name), body);
      return Object.keys(all);
    });
    if (!plain.has('--json')) out += `\nWrote ${names.length} files to ${folder}: ${names.join(', ')}.\n`;
  }
  return { code: problems > 0 ? 1 : 0, stdout: out, stderr: '' };
}

const FLAGS = {
  onboarding: ['--onboarding', '--out'],
  close: ['--tasks', '--calendar', '--as-of', '--signoff', '--out'],
  health: ['--questions', '--answers', '--out'],
};

function doOnboarding(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, FLAGS.onboarding, ['--json']);
  const r = loadOnboarding(values);
  return emit(values, plain, formatOnboarding(r), onboardingReport(r), { [PAGE_FILES.onboarding]: onboardingPage(r, []) }, r.findings.length);
}

function doClose(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, FLAGS.close, ['--json']);
  const r = loadClose(values);
  return emit(values, plain, formatClose(r), closeReport(r), { [PAGE_FILES.close]: closePage(r, []) }, r.findings.length);
}

function doHealth(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, FLAGS.health, ['--json']);
  const r = loadHealth(values);
  return emit(values, plain, formatHealth(r), healthReport(r), { [PAGE_FILES.health]: healthPage(r, []) }, r.findings.length);
}

function doAll(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, [...new Set([...FLAGS.onboarding, ...FLAGS.close, ...FLAGS.health])], ['--json']);
  const parts = { onboarding: loadOnboarding(values), close: loadClose(values), health: loadHealth(values) };
  const nav = navFor(['index', 'onboarding', 'close', 'health']);
  const report = { onboarding: onboardingReport(parts.onboarding), close: closeReport(parts.close), health: healthReport(parts.health), total_problems: problemCount(parts) };
  const pages = {
    [PAGE_FILES.index]: indexPage(parts, nav), [PAGE_FILES.onboarding]: onboardingPage(parts.onboarding, nav),
    [PAGE_FILES.close]: closePage(parts.close, nav), [PAGE_FILES.health]: healthPage(parts.health, nav),
  };
  return emit(values, plain, formatAll(parts), report, pages, problemCount(parts));
}

function doGenerate(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, ['--out', '--seed'], ['--force']);
  const folder = need(values, '--out', 'the folder to write the sample files into');
  let seed: number | undefined;
  if (values.has('--seed')) {
    const s = values.get('--seed') as string;
    if (!/^\d{1,9}$/.test(s)) throw new UsageError('--seed needs a whole number, 0 to 999999999.');
    seed = Number(s);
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
  return { code: 0, stdout: `Wrote ${targets.length} files to ${folder}: ${n} seeded problems and ${sample.seeded.length - n} boundary cases, listed in seeded-problems.json. Use --as-of ${SAMPLE_AS_OF} with them.\n`, stderr: '' };
}

export function execute(argv: string[]): Outcome {
  try {
    const [command, ...rest] = argv;
    if (command === 'onboarding') return doOnboarding(rest);
    if (command === 'close') return doClose(rest);
    if (command === 'health') return doHealth(rest);
    if (command === 'all') return doAll(rest);
    if (command === 'generate') return doGenerate(rest);
    throw new UsageError(command === undefined ? 'Give a command: onboarding, close, health, all or generate.' : `Unknown command "${command}".`);
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, stdout: '', stderr: `${e.message}\n${USAGE}\n` };
    if (e instanceof InputError || e instanceof CsvError) return { code: 2, stdout: '', stderr: `${e.message}\n` };
    throw e;
  }
}

/** True when this file is the one being run, even if it was started through a symbolic link or a junction. The third argument is only for tests (it stands in for the real-path lookup). */
export function isEntryPoint(argv1: string | undefined, moduleUrl: string, realPath: (p: string) => string = fs.realpathSync): boolean {
  if (argv1 === undefined) return false;
  try {
    return realPath(argv1) === realPath(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isEntryPoint(process.argv[1], import.meta.url)) {
  const r = execute(process.argv.slice(2));
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  process.exitCode = r.code;
}
