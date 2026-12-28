// Opens a SQLite file read-only and reads its structure from the catalogue. Only the built-in PRAGMA table functions are used, with the table name as a bound value; no SQL from a user ever runs.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { byName, quoteIdent, truncate } from './text.ts';

/** Bad input: a missing or unreadable file, or a file that is not a database. The command line turns it into exit code 2. */
export class SchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaError';
  }
}

const SQLITE_HEADER = 'SQLite format 3\0';

/** Opens an existing SQLite file for reading only. A write through this handle fails. */
export function openReadOnly(dbPath: string): DatabaseSync {
  let head: Buffer;
  let emptyFile = false;
  try {
    if (!fs.statSync(dbPath).isFile()) throw new SchemaError(`The database path ${dbPath} is not a file.`);
    const fd = fs.openSync(dbPath, 'r');
    head = Buffer.alloc(16);
    try {
      emptyFile = fs.fstatSync(fd).size === 0;
      fs.readSync(fd, head, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    if (e instanceof SchemaError) throw e;
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new SchemaError(`The database ${dbPath} does not exist. Build the made-up one with: schema-docs sample --out <folder>`);
    throw new SchemaError(`The database ${dbPath} could not be read: ${code ?? (e as Error).message}`);
  }
  // A file of zero bytes is a valid, empty SQLite database.
  if (!emptyFile && head.toString('latin1') !== SQLITE_HEADER) throw new SchemaError(`${dbPath} is not a SQLite database file.`);
  try {
    return new DatabaseSync(dbPath, { readOnly: true });
  } catch (e) {
    throw new SchemaError(`The database ${dbPath} could not be opened: ${(e as Error).message}`);
  }
}

export interface Column {
  name: string;
  /** The declared type, or an empty string when none was declared. */
  type: string;
  notNull: boolean;
  /** The default as written in the schema, such as 'open' or 0 or CURRENT_TIMESTAMP; null when there is none. */
  default: string | null;
  /** Position in the primary key, 1 and up; 0 when the column is not part of it. */
  pk: number;
  generated: boolean;
}

export interface ForeignKey {
  table: string;
  from: string[];
  /** The columns referenced; when the key names none, the primary key of the target if the target exists. */
  to: string[];
  onUpdate: string;
  onDelete: string;
  targetExists: boolean;
}

export type IndexKind = 'index' | 'unique constraint' | 'primary key';

export interface IndexInfo {
  name: string;
  unique: boolean;
  kind: IndexKind;
  partial: boolean;
  /** Key columns in order; an expression shows as <expression>. */
  columns: string[];
}

export interface TableInfo {
  name: string;
  kind: 'table' | 'view';
  withoutRowid: boolean;
  strict: boolean;
  columns: Column[];
  foreignKeys: ForeignKey[];
  indexes: IndexInfo[];
}

export interface Metadata {
  tables: TableInfo[];
}

const KINDS: Record<string, IndexKind> = { c: 'index', u: 'unique constraint', pk: 'primary key' };

type Row = Record<string, unknown>;

const all = (db: DatabaseSync, sql: string, ...args: string[]): Row[] => db.prepare(sql).all(...args) as Row[];

/** Reads every table and view in the main schema, in name order, with its columns, foreign keys and indexes. */
export function readMetadata(db: DatabaseSync): Metadata {
  try {
    return read(db);
  } catch (e) {
    if (e instanceof SchemaError) throw e;
    throw new SchemaError(`The database structure could not be read: ${(e as Error).message}`);
  }
}

function read(db: DatabaseSync): Metadata {
  const list = all(db, "SELECT name, type, wr, strict FROM pragma_table_list WHERE schema = 'main' AND type IN ('table', 'view', 'virtual')").filter((r) => !String(r.name).startsWith('sqlite_'));
  const tables: TableInfo[] = [];
  for (const entry of list) {
    const name = String(entry.name);
    const columns: Column[] = all(db, 'SELECT name, type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(?) ORDER BY cid', name)
      .filter((c) => Number(c.hidden) !== 1)
      .map((c) => ({ name: String(c.name), type: String(c.type ?? ''), notNull: Number(c.notnull) === 1, default: c.dflt_value === null || c.dflt_value === undefined ? null : String(c.dflt_value), pk: Number(c.pk), generated: Number(c.hidden) >= 2 }));
    const fkRows = all(db, 'SELECT id, seq, "table", "from", "to", on_update, on_delete FROM pragma_foreign_key_list(?) ORDER BY id, seq', name);
    const grouped = new Map<number, Row[]>();
    for (const r of fkRows) grouped.set(Number(r.id), [...(grouped.get(Number(r.id)) ?? []), r]);
    const foreignKeys: ForeignKey[] = [...grouped.values()].map((rows) => ({
      table: String((rows[0] as Row).table),
      from: rows.map((r) => String(r.from)),
      to: rows.every((r) => r.to === null) ? [] : rows.map((r) => String(r.to)),
      onUpdate: String((rows[0] as Row).on_update),
      onDelete: String((rows[0] as Row).on_delete),
      targetExists: false,
    }));
    const indexes: IndexInfo[] = all(db, 'SELECT name, "unique", origin, partial FROM pragma_index_list(?) ORDER BY seq', name).map((ix) => ({
      name: String(ix.name),
      unique: Number(ix.unique) === 1,
      kind: KINDS[String(ix.origin)] ?? 'index',
      partial: Number(ix.partial) === 1,
      columns: all(db, 'SELECT name FROM pragma_index_xinfo(?) WHERE key = 1 ORDER BY seqno', String(ix.name)).map((c) => (c.name === null ? '<expression>' : String(c.name))),
    }));
    tables.push({ name, kind: entry.type === 'view' ? 'view' : 'table', withoutRowid: Number(entry.wr) === 1, strict: Number(entry.strict) === 1, columns, foreignKeys, indexes });
  }
  tables.sort((a, b) => byName(a.name, b.name));
  const byLower = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  for (const t of tables) {
    for (const fk of t.foreignKeys) {
      const target = byLower.get(fk.table.toLowerCase());
      fk.targetExists = target !== undefined;
      if (fk.to.length === 0 && target !== undefined) fk.to = target.columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    }
  }
  return { tables };
}

export type SampleValue = string | null;

export interface Samples {
  columns: string[];
  /** True for each column whose values were replaced by ***. */
  masked: boolean[];
  rows: SampleValue[][];
}

/** A stored value as text. Integers keep every digit, reals keep a decimal point, blobs show only their size. */
export function formatValue(v: unknown, truncateText: (s: string) => string): SampleValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return Number.isInteger(v) && Math.abs(v) < 1e21 ? v.toFixed(1) : String(v);
  if (v instanceof Uint8Array) return `<blob ${v.length} bytes>`;
  return truncateText(String(v));
}

/**
 * Reads the first rows of a table. Values of a masked column are replaced by *** here, as the row is read, so they cannot reach a document, a JSON report or an error.
 * The cut is made inside SQLite: a text column is read as its first 4 * (limit + 1) bytes (enough for limit + 1 characters of any width, and safe for text with a NUL in it) and a blob column as its length, so a huge value is never copied into JavaScript.
 */
export function readSamples(db: DatabaseSync, table: TableInfo, count: number, isMasked: (column: string) => boolean, limit: number): Samples {
  const columns = table.columns.map((c) => c.name);
  const masked = columns.map((c) => isMasked(c));
  if (columns.length === 0 || count === 0) return { columns, masked, rows: [] };
  // Two result columns per column: its storage type, then the value (text cut, blob as its size, nothing for a masked column).
  const parts = columns.map((c, i) => (masked[i] === true ? 'NULL, NULL' : `typeof(${quoteIdent(c)}), CASE typeof(${quoteIdent(c)}) WHEN 'text' THEN substr(CAST(${quoteIdent(c)} AS BLOB), 1, ?) WHEN 'blob' THEN length(${quoteIdent(c)}) ELSE ${quoteIdent(c)} END`));
  const args: number[] = [];
  columns.forEach((_, i) => { if (masked[i] !== true) args.push(4 * (limit + 1)); });
  let raw: unknown[][];
  try {
    const stmt = db.prepare(`SELECT ${parts.join(', ')} FROM ${quoteIdent(table.name)} LIMIT ?`);
    stmt.setReadBigInts(true);
    stmt.setReturnArrays(true);
    raw = stmt.all(...args, count) as unknown as unknown[][];
  } catch (e) {
    throw new SchemaError(`Could not read sample rows from ${table.name}: ${(e as Error).message}`);
  }
  const cell = (r: unknown[], i: number): SampleValue => {
    if (masked[i] === true) return '***';
    const type = r[2 * i];
    const v = r[2 * i + 1];
    if (type === 'blob') return `<blob ${String(v)} bytes>`;
    if (type === 'text' && (v === null || v === undefined)) return '';
    if (type === 'text' && v instanceof Uint8Array) return truncate(new TextDecoder().decode(v), limit).text;
    return formatValue(v, (t) => truncate(t, limit).text);
  };
  return { columns, masked, rows: raw.map((r) => columns.map((_, i) => cell(r, i))) };
}
