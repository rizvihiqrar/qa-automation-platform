// The two small JSON files: the settings (which columns to mask, how many sample rows) and the descriptions (one line per table and column).
import { SchemaError } from './meta.ts';
import { foldName } from './text.ts';

export interface Config {
  /** Column names to mask in sample rows: "email" for any table, or "customers.email" for one. Compared without regard to case. */
  mask: string[];
  sampleRows: number;
  maxCellLength: number;
}

export const DEFAULT_CONFIG: Config = { mask: [], sampleRows: 3, maxCellLength: 40 };
export const MAX_SAMPLE_ROWS = 50;
export const MIN_CELL = 5;
export const MAX_CELL = 500;
const KEYS = ['mask', 'sample_rows', 'max_cell_length'];
const MAX_MASK_ENTRIES = 500;
const MAX_NAME = 300;

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new SchemaError(`${what} is not valid JSON.`);
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function wholeInRange(v: unknown, name: string, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new SchemaError(`${name} must be a whole number from ${lo} to ${hi}.`);
  return v;
}

export function parseConfig(text: string, what = 'the config'): Config {
  const data = parseJson(text, what);
  if (!isObject(data)) throw new SchemaError(`${what} must be a JSON object such as { "mask": ["email"] }.`);
  for (const key of Object.keys(data)) if (!KEYS.includes(key)) throw new SchemaError(`${what} has an unknown setting "${key}". Known settings: ${KEYS.join(', ')}.`);
  const cfg: Config = { ...DEFAULT_CONFIG, mask: [] };
  if (Object.hasOwn(data, 'mask')) {
    const m = data.mask;
    if (!Array.isArray(m)) throw new SchemaError(`${what}: mask must be a list of column names.`);
    if (m.length > MAX_MASK_ENTRIES) throw new SchemaError(`${what}: mask has more than ${MAX_MASK_ENTRIES} entries.`);
    for (const entry of m) {
      if (typeof entry !== 'string' || entry.trim() === '' || entry.length > MAX_NAME) throw new SchemaError(`${what}: every mask entry must be a column name, up to ${MAX_NAME} characters.`);
    }
    cfg.mask = [...new Set((m as string[]).map((e) => e.trim()))];
  }
  if (Object.hasOwn(data, 'sample_rows')) cfg.sampleRows = wholeInRange(data.sample_rows, `${what}: sample_rows`, 0, MAX_SAMPLE_ROWS);
  if (Object.hasOwn(data, 'max_cell_length')) cfg.maxCellLength = wholeInRange(data.max_cell_length, `${what}: max_cell_length`, MIN_CELL, MAX_CELL);
  return cfg;
}

/** Whether a column is on the mask list, by bare name or as table.column. */
export function maskMatcher(cfg: Config, table: string): (column: string) => boolean {
  const list = new Set(cfg.mask.map((m) => m.toLowerCase()));
  return (column) => list.has(column.toLowerCase()) || list.has(`${table}.${column}`.toLowerCase());
}

export interface TableDescription {
  description: string | null;
  columns: Map<string, string>;
}

export type Descriptions = Map<string, TableDescription>;

const MAX_DESCRIPTION = 300;

function oneLine(v: unknown, where: string): string {
  if (typeof v !== 'string') throw new SchemaError(`${where} must be text.`);
  const t = v.trim();
  if (t === '') throw new SchemaError(`${where} is blank. Write a sentence, or remove the entry.`);
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(t)) throw new SchemaError(`${where} must be one line with no control characters.`);
  if (t.length > MAX_DESCRIPTION) throw new SchemaError(`${where} is longer than ${MAX_DESCRIPTION} characters.`);
  return t;
}

/** Reads descriptions.json: { "orders": { "description": "...", "columns": { "id": "..." } } }. Names are kept in a Map, so a table called constructor or __proto__ is just a name. */
export function parseDescriptions(text: string, what = 'the descriptions file'): Descriptions {
  const data = parseJson(text, what);
  if (!isObject(data)) throw new SchemaError(`${what} must be a JSON object with one entry per table.`);
  const out: Descriptions = new Map();
  const folded = new Map<string, string>();
  for (const [table, entry] of Object.entries(data)) {
    const earlier = folded.get(foldName(table));
    if (earlier !== undefined) throw new SchemaError(`${what}: "${earlier}" and "${table}" are the same table to SQLite, which ignores letter case in names. Keep one.`);
    folded.set(foldName(table), table);
    if (!isObject(entry)) throw new SchemaError(`${what}: the entry for "${table}" must be an object with "description" and "columns".`);
    for (const key of Object.keys(entry)) if (key !== 'description' && key !== 'columns') throw new SchemaError(`${what}: "${table}" has an unknown key "${key}". Use "description" and "columns".`);
    const t: TableDescription = { description: null, columns: new Map() };
    if (Object.hasOwn(entry, 'description')) t.description = oneLine(entry.description, `${what}: the description of "${table}"`);
    if (Object.hasOwn(entry, 'columns')) {
      const cols = entry.columns;
      if (!isObject(cols)) throw new SchemaError(`${what}: "columns" of "${table}" must be an object of column name to description.`);
      const seenCols = new Map<string, string>();
      for (const [col, d] of Object.entries(cols)) {
        const earlierCol = seenCols.get(foldName(col));
        if (earlierCol !== undefined) throw new SchemaError(`${what}: "${table}.${earlierCol}" and "${table}.${col}" are the same column to SQLite, which ignores letter case in names. Keep one.`);
        seenCols.set(foldName(col), col);
        t.columns.set(col, oneLine(d, `${what}: the description of "${table}.${col}"`));
      }
    }
    out.set(table, t);
  }
  return out;
}

const tableIndex = new WeakMap<Descriptions, Map<string, TableDescription>>();
const columnIndex = new WeakMap<Map<string, string>, Map<string, string>>();

/** Finds the description of a table the way SQLite finds a table: letter case does not matter. */
export function findTable(d: Descriptions, name: string): TableDescription | undefined {
  let idx = tableIndex.get(d);
  if (idx === undefined) {
    idx = new Map([...d].map(([k, v]) => [foldName(k), v] as const));
    tableIndex.set(d, idx);
  }
  return idx.get(foldName(name));
}

/** Finds the description of a column, ignoring letter case. */
export function findColumn(t: TableDescription, name: string): string | undefined {
  let idx = columnIndex.get(t.columns);
  if (idx === undefined) {
    idx = new Map([...t.columns].map(([k, v]) => [foldName(k), v] as const));
    columnIndex.set(t.columns, idx);
  }
  return idx.get(foldName(name));
}
