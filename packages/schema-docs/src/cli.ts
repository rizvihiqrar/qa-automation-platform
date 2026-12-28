#!/usr/bin/env node
// schema-docs generate --db <file> --out <folder> [--config <file>] [--descriptions <file>] [--samples <n>] [--title <text>] [--no-html] [--json]
// schema-docs check    (same options) | schema-docs lint --db <file> [--config <file>] [--descriptions <file>] [--json]
// schema-docs sample --out <folder> [--seed <n>] [--force]
// Exit codes: 0 clean, 1 problems found or the docs are out of date, 2 bad input.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compareDictionaries, firstDifferentLine, formatDifference, sameBytes, type Difference } from './check.ts';
import { DEFAULT_CONFIG, MAX_SAMPLE_ROWS, parseConfig, parseDescriptions, wholeInRange, type Config, type Descriptions } from './config.ts';
import { buildDictionary, NEEDS_DESCRIPTION, type Dictionary } from './dictionary.ts';
import { DEFAULT_SEED, SAMPLE_CONFIG, SAMPLE_DB, SAMPLE_DESCRIPTIONS, SAMPLE_FILES, SAMPLE_TITLE, SEEDED, writeSample } from './generate.ts';
import { renderHtml } from './html.ts';
import { lint, RULES, type Finding } from './lint.ts';
import { renderMarkdown } from './markdown.ts';
import { openReadOnly, readMetadata, SchemaError, type Metadata } from './meta.ts';
import { plural, visible } from './text.ts';

export const DICTIONARY_FILE = 'data-dictionary.md';
export const PAGE_FILE = 'data-dictionary.html';

export const USAGE = [
  'Usage:',
  '  schema-docs generate --db <file> --out <folder> [--config <file>] [--descriptions <file>] [--samples <n>] [--title <text>] [--no-html] [--json]',
  '  schema-docs check --db <file> --out <folder> [the options above]',
  '  schema-docs lint --db <file> [--config <file>] [--descriptions <file>] [--samples <n>] [--json]',
  '  schema-docs sample --out <folder> [--seed <number>] [--force]',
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

/** Splits arguments into flags with values and flags without, refusing anything unknown or given twice. */
export function parseFlags(argv: string[], withValue: readonly string[], plain: readonly string[]): { values: Map<string, string>; plain: Set<string> } {
  const values = new Map<string, string>();
  const seen = new Set<string>();
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (withValue.includes(a)) {
      const v = argv[i + 1];
      if (v === undefined) throw new UsageError(`${a} needs a value.`);
      if (values.has(a)) throw new UsageError(`${a} is given twice.`);
      values.set(a, v);
      i += 1;
    } else if (plain.includes(a)) {
      if (seen.has(a)) throw new UsageError(`${a} is given twice.`);
      seen.add(a);
    } else throw new UsageError(a.startsWith('--') ? `Unknown option ${a}.` : `Unexpected argument "${a}".`);
  }
  return { values, plain: seen };
}

const need = (values: Map<string, string>, flag: string, what: string): string => {
  const v = values.get(flag);
  if (v === undefined) throw new UsageError(`Give ${what} with ${flag} <value>.`);
  return v;
};

/** Runs a file system call and turns any operating system error (permission, a file where a folder should be, a full disk) into a SchemaError, so it exits 2 and never looks like a finding. */
export function fsGuard<T>(what: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof SchemaError) throw e;
    const code = (e as NodeJS.ErrnoException).code;
    throw new SchemaError(`${what}: ${code === undefined ? (e as Error).message : `${code}, ${(e as Error).message}`}`);
  }
}

function readText(file: string, what: string): string {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    throw new SchemaError(`The ${what} file ${file} does not exist.`);
  }
  if (!stat.isFile()) throw new SchemaError(`The ${what} path ${file} is not a file.`);
  return fsGuard(`The ${what} file ${file} could not be read`, () => fs.readFileSync(file, 'utf8'));
}

const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`;

interface Loaded {
  config: Config;
  descriptions: Descriptions;
  meta: Metadata;
  dict: Dictionary;
  title: string;
}

const COMMON = ['--db', '--config', '--descriptions', '--samples', '--title'];

function load(values: Map<string, string>, withSamples: boolean): Loaded {
  const dbFile = need(values, '--db', 'the database file');
  const config = values.has('--config') ? parseConfig(readText(values.get('--config') as string, 'config'), `the config ${values.get('--config')}`) : { ...DEFAULT_CONFIG, mask: [] };
  if (values.has('--samples')) {
    const s = values.get('--samples') as string;
    if (!/^\d{1,3}$/.test(s)) throw new UsageError(`--samples needs a whole number, 0 to ${MAX_SAMPLE_ROWS}.`);
    config.sampleRows = wholeInRange(Number(s), '--samples', 0, MAX_SAMPLE_ROWS);
  }
  const descriptions: Descriptions = values.has('--descriptions') ? parseDescriptions(readText(values.get('--descriptions') as string, 'descriptions'), `the descriptions file ${values.get('--descriptions')}`) : new Map();
  const title = values.get('--title') ?? path.basename(dbFile).replace(/\.[^.]*$/, '');
  const db = openReadOnly(dbFile);
  try {
    const meta = readMetadata(db);
    const dict = buildDictionary(meta, { title, config, descriptions, db: withSamples ? db : null });
    return { config, descriptions, meta, dict, title };
  } finally {
    db.close();
  }
}

function summaryLines(d: Dictionary): string[] {
  const c = d.counts;
  return [
    `${plural(c.tables, 'table')}, ${plural(c.views, 'view')}, ${plural(c.columns, 'column')}, ${plural(c.foreignKeys, 'foreign key')}, ${plural(c.indexes, 'index', 'indexes')}.`,
    `${NEEDS_DESCRIPTION}: ${plural(c.undocumentedColumns, 'column')} and ${plural(c.undocumentedTables, 'table or view', 'tables or views')}. Columns masked in samples: ${c.maskedColumns}.`,
  ];
}

function doGenerate(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, [...COMMON, '--out'], ['--no-html', '--json']);
  const folder = need(values, '--out', 'the folder to write the dictionary into');
  const l = load(values, true);
  const files: Array<[string, string]> = [[DICTIONARY_FILE, renderMarkdown(l.dict)]];
  if (!plain.has('--no-html')) files.push([PAGE_FILE, renderHtml(l.dict)]);
  fsGuard(`Could not write to --out ${folder}`, () => {
    fs.mkdirSync(folder, { recursive: true });
    for (const [name, text] of files) fs.writeFileSync(path.join(folder, name), text);
  });
  const names = files.map(([n]) => n);
  if (plain.has('--json')) return { code: 0, stdout: json({ ok: true, files: names, counts: l.dict.counts, dictionary: l.dict }), stderr: '' };
  return { code: 0, stdout: `${[`Wrote ${names.join(' and ')} to ${folder}.`, ...summaryLines(l.dict)].join('\n')}\n`, stderr: '' };
}

interface FileResult {
  file: string;
  status: 'ok' | 'missing' | 'differs';
}

function doCheck(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, [...COMMON, '--out'], ['--no-html', '--json']);
  const folder = need(values, '--out', 'the folder that holds the checked-in dictionary');
  const l = load(values, true);
  const expected: Array<[string, string]> = [[DICTIONARY_FILE, renderMarkdown(l.dict)]];
  if (!plain.has('--no-html')) expected.push([PAGE_FILE, renderHtml(l.dict)]);
  const results: FileResult[] = [];
  const differences: Difference[] = [];
  for (const [name, fresh] of expected) {
    const file = path.join(folder, name);
    if (!fs.existsSync(file)) { results.push({ file: name, status: 'missing' }); differences.push({ key: name, kind: 'added', table: null, section: name, name, summary: `${name} is not in ${folder}. Run schema-docs generate to write it`, hint: null }); continue; }
    if (!fs.statSync(file).isFile()) throw new SchemaError(`${file} is not a file.`);
    const saved = fsGuard(`The checked-in file ${file} could not be read`, () => fs.readFileSync(file));
    if (sameBytes(saved, Buffer.from(fresh, 'utf8'))) { results.push({ file: name, status: 'ok' }); continue; }
    results.push({ file: name, status: 'differs' });
    if (name === DICTIONARY_FILE) {
      const found = compareDictionaries(saved.toString('utf8'), fresh);
      if (found.length > 0) differences.push(...found);
      else differences.push({ key: name, kind: 'changed', table: null, section: name, name, summary: `${name} differs from the fresh dictionary at line ${firstDifferentLine(saved.toString('utf8'), fresh)}`, hint: null });
    } else differences.push({ key: name, kind: 'changed', table: null, section: name, name, summary: `${name} differs from the page the database would make now, first at line ${firstDifferentLine(saved.toString('utf8'), fresh)}`, hint: null });
  }
  const ok = results.every((r) => r.status === 'ok');
  if (plain.has('--json')) return { code: ok ? 0 : 1, stdout: json({ ok, up_to_date: ok, files: results, difference_count: differences.length, differences }), stderr: '' };
  if (ok) return { code: 0, stdout: `The dictionary in ${folder} is up to date: ${results.map((r) => r.file).join(' and ')} match what the database would write now.\n`, stderr: '' };
  const lines = [`The dictionary in ${folder} is out of date: ${plural(differences.length, 'difference')}.`, ...differences.map(formatDifference), `Run schema-docs generate with the same options to update it.`];
  return { code: 1, stdout: `${lines.join('\n')}\n`, stderr: '' };
}

function doLint(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, COMMON, ['--json']);
  const l = load(values, false);
  const findings = lint(l.meta, l.dict, l.descriptions);
  const byRule = Object.fromEntries(RULES.map((r) => [r, findings.filter((f) => f.rule === r).length]));
  if (plain.has('--json')) return { code: findings.length > 0 ? 1 : 0, stdout: json({ ok: findings.length === 0, finding_count: findings.length, by_rule: byRule, findings }), stderr: '' };
  return { code: findings.length > 0 ? 1 : 0, stdout: formatLint(findings, l.dict), stderr: '' };
}

export function formatLint(findings: Finding[], d: Dictionary): string {
  const out: string[] = [];
  for (const rule of RULES) {
    const list = findings.filter((f) => f.rule === rule);
    if (list.length === 0) continue;
    out.push(`${rule}: ${list.length}`);
    for (const f of list) out.push(`  ${visible(f.key).padEnd(34)}  ${visible(f.message)}`);
    out.push('');
  }
  out.push(findings.length === 0 ? `Lint: nothing to report in ${plural(d.counts.tables + d.counts.views, 'table or view', 'tables and views')}.` : `Lint: ${plural(findings.length, 'finding')} in ${plural(d.counts.tables + d.counts.views, 'table or view', 'tables and views')}, ${RULES.filter((r) => findings.some((f) => f.rule === r)).length} of ${RULES.length} rules.`);
  return `${out.join('\n')}\n`;
}

function doSample(argv: string[]): Outcome {
  const { values, plain } = parseFlags(argv, ['--out', '--seed'], ['--force']);
  const folder = need(values, '--out', 'the folder to write the sample into');
  let seed = DEFAULT_SEED;
  if (values.has('--seed')) {
    const s = values.get('--seed') as string;
    if (!/^\d{1,9}$/.test(s)) throw new UsageError('--seed needs a whole number, 0 to 999999999.');
    seed = Number(s);
  }
  if (!plain.has('--force')) {
    const existing = SAMPLE_FILES.map((f) => path.join(folder, f)).find((f) => fs.existsSync(f));
    if (existing !== undefined) throw new SchemaError(`${existing} already exists, and sample would replace it. Use --force to replace the sample files, or pick an empty folder.`);
  }
  const result = fsGuard(`Could not write to --out ${folder}`, () => writeSample(folder, seed, (db) => {
    const meta = readMetadata(db);
    const d = buildDictionary(meta, { title: SAMPLE_TITLE, config: parseConfig(JSON.stringify(SAMPLE_CONFIG)), descriptions: parseDescriptions(JSON.stringify(SAMPLE_DESCRIPTIONS)), db });
    return { markdown: renderMarkdown(d), html: renderHtml(d) };
  }));
  return { code: 0, stdout: `Wrote ${result.files.length} files to ${folder}: ${result.files.join(', ')}.\n`, stderr: '' };
}

export function execute(argv: string[]): Outcome {
  try {
    const [command, ...rest] = argv;
    if (command === 'generate') return doGenerate(rest);
    if (command === 'check') return doCheck(rest);
    if (command === 'lint') return doLint(rest);
    if (command === 'sample') return doSample(rest);
    throw new UsageError(command === undefined ? 'Give a command: generate, check, lint or sample.' : `Unknown command "${command}".`);
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, stdout: '', stderr: `${e.message}\n${USAGE}\n` };
    if (e instanceof SchemaError) return { code: 2, stdout: '', stderr: `${e.message}\n` };
    throw e;
  }
}

export const SEEDED_COUNT = SEEDED.filter((s) => s.kind === 'problem').length;

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = execute(process.argv.slice(2));
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  process.exitCode = r.code;
}
