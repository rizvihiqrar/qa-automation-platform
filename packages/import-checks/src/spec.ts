// The column spec: what an import file may hold, one entry per column. A spec is written
// in YAML or JSON; both load into the same shape, and loadSpec refuses anything it does not
// understand, so a typo in a spec fails loudly instead of quietly checking nothing.
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

export const MAX_COLUMNS = 100;

export type ColumnType = 'text' | 'number' | 'integer' | 'date';

export interface Column {
  name: string;
  label?: string;
  description?: string;
  required: boolean;
  maxLength?: number;
  type: ColumnType;
  min?: number;
  max?: number;
  dateFormat?: string;
  oneOf?: string[];
  lookup?: { file: string; column: string };
  notZero: boolean;
  unique: boolean;
  example?: string;
}

export interface Spec {
  name: string;
  description?: string;
  delimiter: 'tab' | 'comma';
  columns: Column[];
}

export class SpecError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(problems.join('\n'));
    this.name = 'SpecError';
    this.problems = problems;
  }
}

const TOP_KEYS = new Set(['name', 'description', 'delimiter', 'columns']);
const COLUMN_KEYS = new Set([
  'name', 'label', 'description', 'required', 'maxLength', 'type', 'min', 'max',
  'dateFormat', 'oneOf', 'lookup', 'notZero', 'unique', 'example',
]);
const TYPES = new Set(['text', 'number', 'integer', 'date']);

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isScalar = (v: unknown): v is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof v);

// A date format is the three tokens YYYY, MM and DD once each, in any order, with an
// optional single separator (- / .) between them, for example YYYYMMDD or DD/MM/YYYY.
export function parseDateFormat(format: string): { order: Array<'YYYY' | 'MM' | 'DD'>; separator: string } | null {
  const m = /^(YYYY|MM|DD)([-/.]?)(YYYY|MM|DD)\2(YYYY|MM|DD)$/.exec(format);
  if (!m) return null;
  const order = [m[1], m[3], m[4]] as Array<'YYYY' | 'MM' | 'DD'>;
  if (new Set(order).size !== 3) return null;
  return { order, separator: m[2] ?? '' };
}

export function validateSpec(raw: unknown): Spec {
  const problems: string[] = [];
  if (!isPlain(raw)) throw new SpecError(['The spec must be a mapping with a name and a list of columns.']);

  for (const key of Object.keys(raw)) if (!TOP_KEYS.has(key)) problems.push(`Unknown spec setting "${key}".`);
  const name = raw.name;
  if (typeof name !== 'string' || name.trim() === '') problems.push('The spec has no name.');
  if (raw.description !== undefined && typeof raw.description !== 'string') problems.push('The spec description must be text.');
  let delimiter: 'tab' | 'comma' = 'tab';
  if (raw.delimiter !== undefined) {
    if (raw.delimiter === 'tab' || raw.delimiter === 'comma') delimiter = raw.delimiter;
    else problems.push('The spec delimiter must be "tab" or "comma".');
  }

  const columns: Column[] = [];
  const rawColumns = raw.columns;
  if (!Array.isArray(rawColumns) || rawColumns.length === 0) {
    problems.push('The spec needs a columns list with at least one column.');
  } else if (rawColumns.length > MAX_COLUMNS) {
    problems.push(`The spec has ${rawColumns.length} columns; the limit is ${MAX_COLUMNS}.`);
  } else {
    const seen = new Set<string>();
    rawColumns.forEach((c: unknown, i: number) => {
      const where = `Column ${i + 1}`;
      if (!isPlain(c)) { problems.push(`${where} must be a mapping.`); return; }
      const cname = typeof c.name === 'string' ? c.name.trim() : '';
      const tag = cname ? `Column "${cname}"` : where;
      if (cname === '') problems.push(`${where} has no name.`);
      else if (seen.has(cname)) problems.push(`${tag} appears twice in the spec.`);
      else seen.add(cname);
      for (const key of Object.keys(c)) if (!COLUMN_KEYS.has(key)) problems.push(`${tag} has an unknown rule "${key}".`);

      const type = c.type === undefined ? 'text' : c.type;
      if (typeof type !== 'string' || !TYPES.has(type)) problems.push(`${tag} has an unknown type "${String(type)}". Use text, number, integer or date.`);
      const t = (typeof type === 'string' && TYPES.has(type) ? type : 'text') as ColumnType;
      const numeric = t === 'number' || t === 'integer';

      for (const flag of ['required', 'notZero', 'unique'] as const) {
        if (c[flag] !== undefined && typeof c[flag] !== 'boolean') problems.push(`${tag}: "${flag}" must be true or false.`);
      }
      if (c.notZero === true && !numeric) problems.push(`${tag}: "notZero" only applies to number and integer columns.`);
      if (c.maxLength !== undefined && !(typeof c.maxLength === 'number' && Number.isInteger(c.maxLength) && c.maxLength >= 1)) {
        problems.push(`${tag}: "maxLength" must be a whole number of at least 1.`);
      }
      for (const bound of ['min', 'max'] as const) {
        if (c[bound] === undefined) continue;
        if (typeof c[bound] !== 'number' || !Number.isFinite(c[bound])) problems.push(`${tag}: "${bound}" must be a number.`);
        else if (!numeric) problems.push(`${tag}: "${bound}" only applies to number and integer columns.`);
      }
      if (typeof c.min === 'number' && typeof c.max === 'number' && c.min > c.max) problems.push(`${tag}: min (${c.min}) is greater than max (${c.max}).`);
      if (c.dateFormat !== undefined) {
        if (t !== 'date') problems.push(`${tag}: "dateFormat" only applies to date columns.`);
        else if (typeof c.dateFormat !== 'string' || !parseDateFormat(c.dateFormat)) {
          problems.push(`${tag}: dateFormat "${String(c.dateFormat)}" is not valid. Use YYYY, MM and DD once each, for example YYYYMMDD or YYYY-MM-DD.`);
        }
      }
      let oneOf: string[] | undefined;
      if (c.oneOf !== undefined) {
        if (!Array.isArray(c.oneOf) || c.oneOf.length === 0 || !c.oneOf.every(isScalar)) {
          problems.push(`${tag}: "oneOf" must be a non-empty list of values.`);
        } else oneOf = c.oneOf.map(String);
      }
      let lookup: Column['lookup'];
      if (c.lookup !== undefined) {
        const l = c.lookup;
        if (!isPlain(l) || typeof l.file !== 'string' || typeof l.column !== 'string' || !l.file || !l.column
          || Object.keys(l).some((k) => k !== 'file' && k !== 'column')) {
          problems.push(`${tag}: "lookup" needs a file and a column, nothing else.`);
        } else lookup = { file: l.file, column: l.column };
      }
      if (c.label !== undefined && typeof c.label !== 'string') problems.push(`${tag}: "label" must be text.`);
      if (c.description !== undefined && typeof c.description !== 'string') problems.push(`${tag}: "description" must be text.`);
      if (c.example !== undefined && !isScalar(c.example)) problems.push(`${tag}: "example" must be a single value.`);

      const col: Column = { name: cname, required: c.required === true, type: t, notZero: c.notZero === true, unique: c.unique === true };
      if (typeof c.label === 'string') col.label = c.label;
      if (typeof c.description === 'string') col.description = c.description;
      if (typeof c.maxLength === 'number') col.maxLength = c.maxLength;
      if (typeof c.min === 'number') col.min = c.min;
      if (typeof c.max === 'number') col.max = c.max;
      if (t === 'date') col.dateFormat = typeof c.dateFormat === 'string' ? c.dateFormat : 'YYYY-MM-DD';
      if (oneOf) col.oneOf = oneOf;
      if (lookup) col.lookup = lookup;
      if (isScalar(c.example)) col.example = String(c.example);
      columns.push(col);
    });
  }

  if (problems.length) throw new SpecError(problems);
  const spec: Spec = { name: (name as string).trim(), delimiter, columns };
  if (typeof raw.description === 'string') spec.description = raw.description.trim();
  return spec;
}

// Reads a .yaml, .yml or .json spec. Anything else, or text that does not parse, is a SpecError.
export function loadSpec(file: string): Spec {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new SpecError([`Cannot read the spec file ${file}.`]);
  }
  return parseSpecText(text, path.extname(file).toLowerCase(), file);
}

export function parseSpecText(text: string, ext: string, label = 'the spec'): Spec {
  if (ext !== '.yaml' && ext !== '.yml' && ext !== '.json') throw new SpecError([`${label} must be a .yaml, .yml or .json file.`]);
  let raw: unknown;
  try {
    raw = ext === '.json' ? JSON.parse(text.replace(/^\uFEFF/, '')) : parseYaml(text);
  } catch (err) {
    const why = err instanceof Error ? err.message.split('\n')[0] : 'unreadable';
    throw new SpecError([`${label} is not valid ${ext === '.json' ? 'JSON' : 'YAML'}: ${why}`]);
  }
  return validateSpec(raw);
}

// The header line of an import file must match the spec's column names, in order.
export function headerProblems(spec: Spec, header: string[]): string[] {
  const names = spec.columns.map((c) => c.name);
  const got = header.map((h) => h.trim());
  if (got.length === names.length && got.every((h, i) => h === names[i])) return [];
  const problems = [`The header line does not match the spec: expected ${names.length} columns (${names.join(', ')}) but found ${got.length} (${got.join(', ')}).`];
  const firstDiff = names.findIndex((n, i) => got[i] !== n);
  if (firstDiff >= 0 && got.length === names.length) problems.push(`The first difference is column ${firstDiff + 1}: expected "${names[firstDiff]}", found "${got[firstDiff]}".`);
  return problems;
}
