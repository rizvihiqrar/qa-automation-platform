// Opens the database read-only, runs each checked query and writes one CSV per query plus a manifest.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { toCsv, type Cell } from './csv.ts';
import type { Kind, QueryFile } from './sqlfiles.ts';
import { assertReadOnly } from './sqlfiles.ts';

export class RunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunError';
  }
}

const SQLITE_HEADER = 'SQLite format 3\0';

/** Opens an existing SQLite file for reading only. A write through this handle fails. */
export function openReadOnly(dbPath: string): DatabaseSync {
  if (!fs.existsSync(dbPath) || !fs.statSync(dbPath).isFile()) throw new RunError(`The database ${dbPath} does not exist. Build one with: upload-audit generate --db ${dbPath}`);
  const fd = fs.openSync(dbPath, 'r');
  const head = Buffer.alloc(16);
  try {
    fs.readSync(fd, head, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (head.toString('latin1') !== SQLITE_HEADER) throw new RunError(`${dbPath} is not a SQLite database file.`);
  return new DatabaseSync(dbPath, { readOnly: true });
}

export interface QueryResult {
  name: string;
  title: string;
  kind: Kind;
  finds: string;
  why: string;
  limits: string;
  columns: string[];
  rows: Array<Record<string, Cell>>;
}

export function runQuery(db: DatabaseSync, query: QueryFile): QueryResult {
  assertReadOnly(query.sql);
  let columns: string[];
  let rows: Array<Record<string, Cell>>;
  try {
    const stmt = db.prepare(query.sql);
    columns = stmt.columns().map((c) => c.name);
    rows = stmt.all().map((r) => ({ ...r }) as Record<string, Cell>);
  } catch (e) {
    throw new RunError(`${query.name}: ${(e as Error).message}`);
  }
  if (query.kind === 'problem' && columns[0] !== 'ref') throw new RunError(`${query.name}: a problem query must return "ref" as its first column (the key of what it found).`);
  return { name: query.name, title: query.title, kind: query.kind, finds: query.finds, why: query.why, limits: query.limits, columns, rows };
}

export function runAll(db: DatabaseSync, queries: QueryFile[], only: string[] | null = null): QueryResult[] {
  let chosen = queries;
  if (only !== null) {
    const unknown = only.filter((n) => !queries.some((q) => q.name === n));
    if (unknown.length > 0) throw new RunError(`No query named ${unknown.join(', ')}. Known: ${queries.map((q) => q.name).join(', ')}.`);
    chosen = queries.filter((q) => only.includes(q.name));
  }
  return chosen.map((q) => runQuery(db, q));
}

export interface Meta {
  company: string;
  periodStart: string;
  periodEnd: string;
}

export function readMeta(db: DatabaseSync): Meta {
  const out: Meta = { company: 'Unnamed database', periodStart: '', periodEnd: '' };
  try {
    for (const r of db.prepare('SELECT key, value FROM meta').all()) {
      if (r.key === 'company') out.company = String(r.value);
      if (r.key === 'period_start') out.periodStart = String(r.value);
      if (r.key === 'period_end') out.periodEnd = String(r.value);
    }
  } catch {
    // No meta table: the defaults stand.
  }
  return out;
}

export interface ManifestQuery {
  name: string;
  title: string;
  kind: Kind;
  finds: string;
  why: string;
  limits: string;
  columns: string[];
  rows: number;
}

export interface Manifest {
  company: string;
  periodStart: string;
  periodEnd: string;
  queries: ManifestQuery[];
}

export const MANIFEST_FILE = 'index.json';

/** Writes one CSV per query and index.json. Returns the manifest. */
export function writeOutputs(results: QueryResult[], meta: Meta, outDir: string): Manifest {
  fs.mkdirSync(outDir, { recursive: true });
  const queries: ManifestQuery[] = [];
  for (const r of results) {
    fs.writeFileSync(path.join(outDir, `${r.name}.csv`), toCsv(r.columns, r.rows));
    queries.push({ name: r.name, title: r.title, kind: r.kind, finds: r.finds, why: r.why, limits: r.limits, columns: r.columns, rows: r.rows.length });
  }
  const manifest: Manifest = { company: meta.company, periodStart: meta.periodStart, periodEnd: meta.periodEnd, queries };
  fs.writeFileSync(path.join(outDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}
