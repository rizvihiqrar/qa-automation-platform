// The checks. One function reads the text of an import file and a spec and returns every
// problem found, in file order. It never throws on odd content: a short row, a long row or an
// unclosed quote is a problem on that row. It throws FileError or SpecError only when the
// check cannot run at all (no header, header does not match, too many rows, lookup missing).
import fs from 'node:fs';
import path from 'node:path';
import { delimiterFor, parseDelimited } from './delimited.ts';
import { messages, type RuleName } from './messages.ts';
import { headerProblems, parseDateFormat, SpecError, type Column, type Spec } from './spec.ts';

export const MAX_ROWS = 50_000;

export class FileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileError';
  }
}

export interface Problem {
  row: number;
  column: string;
  value: string;
  rule: RuleName;
  problem: string;
}

export interface Result {
  rows: number;
  errors: Problem[];
}

export type Lookups = Map<string, Set<string>>;

const NUMBER = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;
const INTEGER = /^[+-]?\d+$/;

export function isRealDate(format: string, value: string): boolean {
  const f = parseDateFormat(format);
  if (!f) return false;
  const part = (token: string): string => (token === 'YYYY' ? '(\\d{4})' : '(\\d{2})');
  const sep = f.separator.replace(/[.]/g, '\\.');
  const re = new RegExp(`^${f.order.map(part).join(sep)}$`);
  const m = re.exec(value);
  if (!m) return false;
  const get = (token: string): number => Number(m[f.order.indexOf(token as 'YYYY') + 1]);
  const year = get('YYYY');
  const month = get('MM');
  const day = get('DD');
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] as number;
  return day <= days;
}

/** Loads each lookup file the spec names (paths are relative to the spec file) into a set of values. */
export function loadLookups(spec: Spec, specDir: string): Lookups {
  const out: Lookups = new Map();
  const cache = new Map<string, Set<string>>();
  for (const c of spec.columns) {
    if (!c.lookup) continue;
    const full = path.resolve(specDir, c.lookup.file);
    const key = `${full}\u0000${c.lookup.column}`;
    let values = cache.get(key);
    if (!values) {
      let text: string;
      try {
        text = fs.readFileSync(full, 'utf8');
      } catch {
        throw new SpecError([`Column "${c.name}": cannot read the lookup file ${c.lookup.file}.`]);
      }
      let d: string;
      try {
        d = delimiterFor(full);
      } catch {
        throw new SpecError([`Column "${c.name}": the lookup file ${c.lookup.file} must end in .csv, .tsv or .txt so its delimiter is known.`]);
      }
      const records = parseDelimited(text, d);
      const header = (records[0]?.fields ?? []).map((h) => h.trim());
      const at = header.indexOf(c.lookup.column);
      if (at < 0) throw new SpecError([`Column "${c.name}": the lookup file ${c.lookup.file} has no column "${c.lookup.column}".`]);
      values = new Set(records.slice(1).map((r) => (r.fields[at] ?? '').trim()).filter((v) => v !== ''));
      cache.set(key, values);
    }
    out.set(c.name, values);
  }
  return out;
}

const clean = (s: string): string => s.trim();

function checkCell(c: Column, value: string, lookups: Lookups): Array<{ rule: RuleName; problem: string }> {
  const out: Array<{ rule: RuleName; problem: string }> = [];
  const add = (rule: RuleName, problem: string): void => { out.push({ rule, problem }); };
  if (value === '') {
    if (c.required) add('required', messages.required(c));
    return out; // an empty optional field is skipped by every other rule
  }
  if (c.maxLength !== undefined && value.length > c.maxLength) add('maxLength', messages.maxLength(c));
  if (c.type === 'number' || c.type === 'integer') {
    const isInt = INTEGER.test(value);
    const okShape = c.type === 'integer' ? isInt : NUMBER.test(value);
    const n = okShape ? Number(value) : NaN;
    if (!Number.isFinite(n)) add(c.type === 'integer' ? 'integer' : 'number', c.type === 'integer' ? messages.integer(c) : messages.number(c));
    else {
      if (c.min !== undefined && n < c.min) add('min', messages.min(c));
      if (c.max !== undefined && n > c.max) add('max', messages.max(c));
      if (c.notZero && n === 0) add('notZero', messages.notZero(c));
    }
  }
  if (c.type === 'date' && !isRealDate(c.dateFormat ?? 'YYYY-MM-DD', value)) add('date', messages.date(c));
  if (c.oneOf && !c.oneOf.includes(value)) add('oneOf', messages.oneOf(c));
  if (c.lookup) {
    const set = lookups.get(c.name);
    if (!set || !set.has(value)) add('lookup', messages.lookup(c));
  }
  return out;
}

export function validateText(text: string, spec: Spec, delimiter: string, lookups: Lookups): Result {
  const records = parseDelimited(text, delimiter);
  const header = records[0];
  if (!header) throw new FileError('The import file is empty: it has no header line.');
  const bad = headerProblems(spec, header.fields);
  if (bad.length) throw new SpecError(bad);
  const body = records.slice(1);
  if (body.length > MAX_ROWS) throw new FileError(`The import file has ${body.length} rows; the limit is ${MAX_ROWS}.`);

  const errors: Problem[] = [];
  const firstSeen: Array<Map<string, number>> = spec.columns.map(() => new Map());
  const width = spec.columns.length;
  for (const rec of body) {
    if (rec.unclosedQuote) {
      errors.push({ row: rec.line, column: '', value: rec.fields.join(delimiter), rule: 'quote', problem: messages.quote() });
      continue;
    }
    if (rec.fields.length !== width) {
      errors.push({
        row: rec.line, column: '', value: rec.fields.join(delimiter), rule: 'columns',
        problem: messages.columns(width, rec.fields.length),
      });
      continue;
    }
    spec.columns.forEach((c, i) => {
      const value = clean(rec.fields[i] ?? '');
      for (const e of checkCell(c, value, lookups)) errors.push({ row: rec.line, column: c.name, value, rule: e.rule, problem: e.problem });
      if (c.unique && value !== '') {
        const seen = firstSeen[i] as Map<string, number>;
        const first = seen.get(value);
        if (first === undefined) seen.set(value, rec.line);
        else errors.push({ row: rec.line, column: c.name, value, rule: 'unique', problem: messages.unique(c, first) });
      }
    });
  }
  return { rows: body.length, errors };
}

/** Reads the files and checks. Throws FileError or SpecError when the check cannot run. */
export function validateFile(importFile: string, spec: Spec, specDir: string, delimiter?: string): Result {
  let text: string;
  try {
    text = fs.readFileSync(importFile, 'utf8');
  } catch {
    throw new FileError(`Cannot read the import file ${importFile}.`);
  }
  let d: string;
  try {
    d = delimiterFor(importFile, delimiter, spec.delimiter);
  } catch (err) {
    throw new FileError(err instanceof Error ? err.message : String(err));
  }
  return validateText(text, spec, d, loadLookups(spec, specDir));
}
