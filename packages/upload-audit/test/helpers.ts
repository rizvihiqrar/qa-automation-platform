import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { generate, type SeededProblem } from '../src/generate.ts';
import { openReadOnly, runQuery, type QueryResult } from '../src/runner.ts';
import { SCHEMA } from '../src/schema.ts';
import { loadQueries, type QueryFile } from '../src/sqlfiles.ts';

export const PKG = fileURLToPath(new URL('..', import.meta.url));
export const CLI = path.join(PKG, 'src', 'cli.ts');
export const SQL_DIR = path.join(PKG, 'sql');
export const EXAMPLES = path.join(PKG, 'examples');

export function tempDir(prefix = 'upload-audit-'): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

const cache = new Map<string, { file: string; seeded: SeededProblem[] }>();

/** The generated database, built once per test file and shared (tests only read it). */
export function sharedDb(problems: boolean): { file: string; seeded: SeededProblem[] } {
  const key = String(problems);
  let hit = cache.get(key);
  if (!hit) {
    const file = path.join(tempDir(), 'shared.db');
    hit = { file, seeded: generate(file, { problems }) };
    cache.set(key, hit);
  }
  return hit;
}

export const queries = (): QueryFile[] => loadQueries(SQL_DIR);

export function queryNamed(name: string): QueryFile {
  const q = queries().find((x) => x.name === name);
  if (!q) throw new Error(`no query ${name}`);
  return q;
}

/** Runs one shipped query against a database file, read-only. */
export function runNamed(dbFile: string, name: string): QueryResult {
  const db = openReadOnly(dbFile);
  try {
    return runQuery(db, queryNamed(name));
  } finally {
    db.close();
  }
}

export const refs = (r: QueryResult): string[] => r.rows.map((row) => String(row.ref));

export interface LineInput {
  id: number;
  upload: number;
  order: string;
  part?: string;
  qty?: number;
  amount?: number;
  cost?: number;
  at: string;
}

/** A small hand-made database for boundary tests: customer C-1, parts P-1 (baseline 1000) and P-2 (baseline 500). */
export class Hand {
  readonly file: string;
  readonly db: DatabaseSync;
  constructor() {
    this.file = path.join(tempDir(), 'hand.db');
    this.db = new DatabaseSync(this.file);
    this.db.exec(SCHEMA);
    this.db.exec("INSERT INTO customers VALUES ('C-1', 'Test Customer', 'Testville')");
    this.db.exec("INSERT INTO catalogue VALUES ('P-1', 'Part one', 1000), ('P-2', 'Part two', 500)");
  }
  order(id: string, workDate: string, status: 'open' | 'closed' = 'open', closedAt: string | null = null): this {
    this.db.prepare('INSERT INTO work_orders VALUES (?, ?, ?, ?, ?, ?)').run(id, 'C-1', workDate, 'Job', status, closedAt);
    return this;
  }
  upload(id: number, at: string, rows: number, by = 'dispatch-a'): this {
    this.db.prepare('INSERT INTO uploads VALUES (?, ?, ?, ?, ?)').run(id, `lines-${id}.csv`, at, rows, by);
    return this;
  }
  line(l: LineInput): this {
    this.db.prepare('INSERT INTO upload_lines VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(l.id, l.upload, l.order, l.part ?? 'P-1', l.qty ?? 1, l.amount ?? 1400, l.cost ?? 1000, l.at);
    return this;
  }
  holiday(day: string): this {
    this.db.prepare('INSERT INTO non_working_days VALUES (?, ?)').run(day, 'Holiday');
    return this;
  }
  /** Closes the writer and returns the file, ready for read-only use. */
  done(): string {
    this.db.close();
    return this.file;
  }
}
