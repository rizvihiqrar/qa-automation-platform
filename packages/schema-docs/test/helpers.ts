import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, type Config, type Descriptions } from '../src/config.ts';
import { buildDictionary, type Dictionary } from '../src/dictionary.ts';
import { readMetadata, type Metadata } from '../src/meta.ts';

export const PKG = fileURLToPath(new URL('..', import.meta.url));
export const CLI = path.join(PKG, 'src', 'cli.ts');
export const EXAMPLES = path.join(PKG, 'examples');
export const SAMPLE = path.join(EXAMPLES, 'sample');

export function tempDir(prefix = 'schema-docs-'): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

/** A fresh in-memory database with the given statements run. Foreign key checks are off so tests can declare keys to missing tables. */
export function memDb(statements: string[] = []): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = OFF');
  for (const s of statements) db.exec(s);
  return db;
}

export function metaOf(statements: string[]): Metadata {
  const db = memDb(statements);
  try {
    return readMetadata(db);
  } finally {
    db.close();
  }
}

export function table(statements: string[], name: string): Metadata['tables'][number] {
  const t = metaOf(statements).tables.find((x) => x.name === name);
  if (t === undefined) throw new Error(`no table ${name}`);
  return t;
}

export const cfg = (over: Partial<Config> = {}): Config => ({ ...DEFAULT_CONFIG, mask: [], ...over });

export function dictOf(statements: string[], opts: { config?: Partial<Config>; descriptions?: Descriptions; title?: string } = {}): Dictionary {
  const db = memDb(statements);
  try {
    return buildDictionary(readMetadata(db), { title: opts.title ?? 'test', config: cfg(opts.config), descriptions: opts.descriptions ?? new Map(), db });
  } finally {
    db.close();
  }
}

/** Writes a database file with the given statements and returns its path. */
export function fileDb(dir: string, statements: string[], name = 'test.db'): string {
  const file = path.join(dir, name);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = OFF');
  for (const s of statements) db.exec(s);
  db.close();
  return file;
}

export const SHOP = [
  'CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT)',
  'CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id), total REAL)',
  'CREATE INDEX idx_orders_customer ON orders (customer_id)',
  "INSERT INTO customers VALUES (1, 'Ada', 'ada@example.test'), (2, 'Bram', NULL)",
  'INSERT INTO orders VALUES (1, 1, 9.5)',
];
