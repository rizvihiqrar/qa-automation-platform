import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { openReadOnly, readMetadata, SchemaError } from '../src/meta.ts';
import { fileDb, memDb, metaOf, SHOP, table, tempDir } from './helpers.ts';

describe('tables and views', () => {
  test('an empty database has no tables', () => assert.deepEqual(metaOf([]).tables, []));
  test('tables are listed in name order', () => assert.deepEqual(metaOf(['CREATE TABLE b (x)', 'CREATE TABLE a (x)', 'CREATE TABLE c (x)']).tables.map((t) => t.name), ['a', 'b', 'c']));
  test('uppercase names sort before lowercase, the same on every machine', () => assert.deepEqual(metaOf(['CREATE TABLE alpha (x)', 'CREATE TABLE Zeta (x)']).tables.map((t) => t.name), ['Zeta', 'alpha']));
  test('a view is listed as a view', () => assert.equal(table(['CREATE TABLE t (a)', 'CREATE VIEW v AS SELECT a FROM t'], 'v').kind, 'view'));
  test('a view has its columns', () => assert.deepEqual(table(['CREATE TABLE t (a, b)', 'CREATE VIEW v AS SELECT a, b AS bee FROM t'], 'v').columns.map((c) => c.name), ['a', 'bee']));
  test('a view has no foreign keys or indexes', () => {
    const v = table(['CREATE TABLE t (a)', 'CREATE VIEW v AS SELECT a FROM t'], 'v');
    assert.deepEqual([v.foreignKeys.length, v.indexes.length], [0, 0]);
  });
  test('a table is listed as a table', () => assert.equal(table(['CREATE TABLE t (a)'], 't').kind, 'table'));
  test('internal sqlite tables are left out', () => assert.deepEqual(metaOf(['CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT)']).tables.map((t) => t.name), ['t']));
  test('a WITHOUT ROWID table is marked', () => assert.equal(table(['CREATE TABLE t (k TEXT PRIMARY KEY) WITHOUT ROWID'], 't').withoutRowid, true));
  test('an ordinary table is not marked WITHOUT ROWID', () => assert.equal(table(['CREATE TABLE t (k TEXT PRIMARY KEY)'], 't').withoutRowid, false));
  test('a STRICT table is marked', () => assert.equal(table(['CREATE TABLE t (k TEXT) STRICT'], 't').strict, true));
  test('an ordinary table is not strict', () => assert.equal(table(['CREATE TABLE t (k TEXT)'], 't').strict, false));
  test('a table that is both strict and without rowid has both marks', () => {
    const t = table(['CREATE TABLE t (k TEXT PRIMARY KEY) WITHOUT ROWID, STRICT'], 't');
    assert.deepEqual([t.withoutRowid, t.strict], [true, true]);
  });
  test('a temporary table is not part of the main schema', () => assert.deepEqual(metaOf(['CREATE TEMP TABLE scratch (x)']).tables, []));
  test('a virtual table is listed with its columns', () => assert.deepEqual(table(['CREATE VIRTUAL TABLE docs USING fts5(title, body)'], 'docs').columns.map((c) => c.name), ['title', 'body']));
  test('a table with a hidden-only layout shows no columns without failing', () => assert.ok(metaOf(['CREATE VIRTUAL TABLE docs USING fts5(title)']).tables.length >= 1));
});

describe('names', () => {
  const names = ['order lines', 'a"quote', "it's", 'tab\there', 'ünï', '日本語', 'constructor', '__proto__', 'toString', 'a.b', 'select', '--x', '1st', 'a|b', 'a`b'];
  for (const n of names) {
    test(`reads the table called ${JSON.stringify(n)}`, () => {
      const q = `"${n.replaceAll('"', '""')}"`;
      const t = table([`CREATE TABLE ${q} (${q} TEXT, "id col" INTEGER PRIMARY KEY)`], n);
      assert.deepEqual(t.columns.map((c) => c.name), [n, 'id col']);
    });
  }
  test('a view with a quoted name is read', () => assert.equal(table(['CREATE TABLE t (a)', 'CREATE VIEW "my view" AS SELECT a FROM t'], 'my view').kind, 'view'));
  test('an index with a quoted name is read', () => assert.equal(table(['CREATE TABLE t (a)', 'CREATE INDEX "my idx" ON t (a)'], 't').indexes[0]?.name, 'my idx'));
});

describe('columns', () => {
  test('reads the declared type', () => assert.equal(table(['CREATE TABLE t (a VARCHAR(20))'], 't').columns[0]?.type, 'VARCHAR(20)'));
  test('a column with no declared type has an empty type', () => assert.equal(table(['CREATE TABLE t (a)'], 't').columns[0]?.type, ''));
  test('reads NOT NULL', () => assert.deepEqual(table(['CREATE TABLE t (a TEXT NOT NULL, b TEXT)'], 't').columns.map((c) => c.notNull), [true, false]));
  test('reads a text default as written', () => assert.equal(table(["CREATE TABLE t (a TEXT DEFAULT 'open')"], 't').columns[0]?.default, "'open'"));
  test('reads a number default', () => assert.equal(table(['CREATE TABLE t (a INTEGER DEFAULT 0)'], 't').columns[0]?.default, '0'));
  test('reads an expression default', () => assert.equal(table(['CREATE TABLE t (a TEXT DEFAULT CURRENT_TIMESTAMP)'], 't').columns[0]?.default, 'CURRENT_TIMESTAMP'));
  test('no default is null', () => assert.equal(table(['CREATE TABLE t (a TEXT)'], 't').columns[0]?.default, null));
  test('a default of NULL is the text NULL', () => assert.equal(table(['CREATE TABLE t (a TEXT DEFAULT NULL)'], 't').columns[0]?.default, 'NULL'));
  test('columns keep their table order', () => assert.deepEqual(table(['CREATE TABLE t (z, y, x)'], 't').columns.map((c) => c.name), ['z', 'y', 'x']));
  test('a single primary key has position 1', () => assert.deepEqual(table(['CREATE TABLE t (a INTEGER PRIMARY KEY, b)'], 't').columns.map((c) => c.pk), [1, 0]));
  test('a composite primary key has positions in key order, not column order', () => assert.deepEqual(table(['CREATE TABLE t (a, b, c, PRIMARY KEY (c, a))'], 't').columns.map((c) => c.pk), [2, 0, 1]));
  test('a generated virtual column is marked', () => assert.equal(table(['CREATE TABLE t (a INTEGER, b INTEGER GENERATED ALWAYS AS (a * 2) VIRTUAL)'], 't').columns[1]?.generated, true));
  test('a generated stored column is marked', () => assert.equal(table(['CREATE TABLE t (a INTEGER, b INTEGER GENERATED ALWAYS AS (a * 2) STORED)'], 't').columns[1]?.generated, true));
  test('an ordinary column is not generated', () => assert.equal(table(['CREATE TABLE t (a INTEGER)'], 't').columns[0]?.generated, false));
  test('a table with one column is read', () => assert.equal(table(['CREATE TABLE t (only_one)'], 't').columns.length, 1));
  test('a table with 300 columns is read whole', () => {
    const cols = Array.from({ length: 300 }, (_, i) => `c${i} INTEGER`).join(', ');
    assert.equal(table([`CREATE TABLE wide (${cols})`], 'wide').columns.length, 300);
  });
});

describe('foreign keys', () => {
  test('reads a single-column key', () => {
    const fk = table(SHOP, 'orders').foreignKeys[0];
    assert.deepEqual([fk?.table, fk?.from, fk?.to, fk?.targetExists], ['customers', ['customer_id'], ['id'], true]);
  });
  test('reads a composite key as one key with two columns', () => {
    const t = table(['CREATE TABLE p (a, b, PRIMARY KEY (a, b))', 'CREATE TABLE c (x, y, FOREIGN KEY (x, y) REFERENCES p (a, b))'], 'c');
    assert.equal(t.foreignKeys.length, 1);
    assert.deepEqual([t.foreignKeys[0]?.from, t.foreignKeys[0]?.to], [['x', 'y'], ['a', 'b']]);
  });
  test('keeps two separate keys apart', () => {
    const t = table(['CREATE TABLE p (a PRIMARY KEY)', 'CREATE TABLE q (b PRIMARY KEY)', 'CREATE TABLE c (x REFERENCES p (a), y REFERENCES q (b))'], 'c');
    assert.deepEqual(t.foreignKeys.map((f) => f.table).sort(), ['p', 'q']);
  });
  test('reads a self-referencing key', () => {
    const fk = table(['CREATE TABLE emp (id INTEGER PRIMARY KEY, boss INTEGER REFERENCES emp (id))'], 'emp').foreignKeys[0];
    assert.deepEqual([fk?.table, fk?.targetExists], ['emp', true]);
  });
  test('a key to a missing table says so', () => assert.equal(table(['CREATE TABLE c (x REFERENCES ghosts (id))'], 'c').foreignKeys[0]?.targetExists, false));
  test('a key with no target column uses the primary key of the target', () => {
    const t = table(['CREATE TABLE p (a, b, PRIMARY KEY (b, a))', 'CREATE TABLE c (x, y, FOREIGN KEY (x, y) REFERENCES p)'], 'c');
    assert.deepEqual(t.foreignKeys[0]?.to, ['b', 'a']);
  });
  test('a key with no target column and a missing target has no target columns', () => assert.deepEqual(table(['CREATE TABLE c (x REFERENCES ghosts)'], 'c').foreignKeys[0]?.to, []));
  test('reads the delete and update actions', () => {
    const fk = table(['CREATE TABLE p (a PRIMARY KEY)', 'CREATE TABLE c (x REFERENCES p (a) ON DELETE CASCADE ON UPDATE SET NULL)'], 'c').foreignKeys[0];
    assert.deepEqual([fk?.onDelete, fk?.onUpdate], ['CASCADE', 'SET NULL']);
  });
  test('the default actions read as NO ACTION', () => assert.deepEqual([table(SHOP, 'orders').foreignKeys[0]?.onDelete, table(SHOP, 'orders').foreignKeys[0]?.onUpdate], ['NO ACTION', 'NO ACTION']));
  test('a target is found whatever its letter case', () => assert.equal(table(['CREATE TABLE Parent (a PRIMARY KEY)', 'CREATE TABLE c (x REFERENCES parent (a))'], 'c').foreignKeys[0]?.targetExists, true));
});

describe('indexes', () => {
  test('reads a plain index', () => {
    const ix = table(SHOP, 'orders').indexes[0];
    assert.deepEqual([ix?.name, ix?.kind, ix?.unique, ix?.columns, ix?.partial], ['idx_orders_customer', 'index', false, ['customer_id'], false]);
  });
  test('reads a unique index', () => assert.equal(table(['CREATE TABLE t (a)', 'CREATE UNIQUE INDEX u ON t (a)'], 't').indexes[0]?.unique, true));
  test('reads a unique constraint', () => {
    const ix = table(['CREATE TABLE t (a, b UNIQUE)'], 't').indexes[0];
    assert.deepEqual([ix?.kind, ix?.unique, ix?.columns], ['unique constraint', true, ['b']]);
  });
  test('reads a composite index in key order', () => assert.deepEqual(table(['CREATE TABLE t (a, b, c)', 'CREATE INDEX i ON t (c, a)'], 't').indexes[0]?.columns, ['c', 'a']));
  test('reads a partial index', () => assert.equal(table(['CREATE TABLE t (a, b)', 'CREATE INDEX i ON t (a) WHERE b > 0'], 't').indexes[0]?.partial, true));
  test('shows an expression index as <expression>', () => assert.deepEqual(table(['CREATE TABLE t (a)', 'CREATE INDEX i ON t (lower(a))'], 't').indexes[0]?.columns, ['<expression>']));
  test('a text primary key on an ordinary table has an automatic index', () => {
    const ix = table(['CREATE TABLE t (k TEXT PRIMARY KEY)'], 't').indexes[0];
    assert.deepEqual([ix?.kind, ix?.columns], ['primary key', ['k']]);
  });
  test('an integer primary key has no index of its own', () => assert.deepEqual(table(['CREATE TABLE t (id INTEGER PRIMARY KEY)'], 't').indexes, []));
  test('a WITHOUT ROWID table lists its primary key index', () => assert.equal(table(['CREATE TABLE t (k TEXT PRIMARY KEY) WITHOUT ROWID'], 't').indexes[0]?.kind, 'primary key'));
  test('a descending index still lists its column', () => assert.deepEqual(table(['CREATE TABLE t (a)', 'CREATE INDEX i ON t (a DESC)'], 't').indexes[0]?.columns, ['a']));
  test('a covering index with an included key column keeps only key columns', () => assert.deepEqual(table(['CREATE TABLE t (a, b)', 'CREATE UNIQUE INDEX i ON t (a, b)'], 't').indexes[0]?.columns, ['a', 'b']));
});

describe('opening the file read-only', () => {
  const dir = tempDir();
  const file = fileDb(dir, SHOP);
  test('opens a real database and reads it', () => {
    const db = openReadOnly(file);
    try { assert.equal(readMetadata(db).tables.length, 2); } finally { db.close(); }
  });
  for (const sql of ['INSERT INTO customers VALUES (9, \'x\', NULL)', 'UPDATE customers SET name = \'x\'', 'DELETE FROM customers', 'DROP TABLE customers', 'CREATE TABLE z (a)', 'ALTER TABLE customers ADD COLUMN q', 'CREATE INDEX zi ON customers (name)', 'PRAGMA user_version = 5', 'VACUUM']) {
    test(`a write fails on the handle: ${sql.slice(0, 22)}`, () => {
      const db = openReadOnly(file);
      try { assert.throws(() => db.exec(sql), /readonly|read-only|attempt to write/i); } finally { db.close(); }
    });
  }
  test('the file is byte for byte the same after a full read', () => {
    const before = fs.readFileSync(file);
    const db = openReadOnly(file);
    readMetadata(db);
    db.close();
    assert.ok(before.equals(fs.readFileSync(file)));
  });
  test('a missing file is a SchemaError that says it does not exist', () => assert.throws(() => openReadOnly(path.join(dir, 'nope.db')), (e: Error) => e instanceof SchemaError && /does not exist/.test(e.message)));
  test('a folder is a SchemaError', () => assert.throws(() => openReadOnly(dir), (e: Error) => e instanceof SchemaError && /not a file/.test(e.message)));
  test('a text file is a SchemaError', () => {
    const f = path.join(dir, 'x.db');
    fs.writeFileSync(f, 'this is not a database at all');
    assert.throws(() => openReadOnly(f), (e: Error) => e instanceof SchemaError && /not a SQLite database/.test(e.message));
  });
  test('an empty file is a valid empty database with no tables', () => {
    const f = path.join(dir, 'empty.db');
    fs.writeFileSync(f, '');
    const db = openReadOnly(f);
    try { assert.deepEqual(readMetadata(db).tables, []); } finally { db.close(); }
  });
  test('reading an empty file does not change it', () => {
    const f = path.join(dir, 'empty2.db');
    fs.writeFileSync(f, '');
    const db = openReadOnly(f);
    readMetadata(db);
    db.close();
    assert.equal(fs.statSync(f).size, 0);
  });
  test('a file of a few bytes that is not a database is still refused', () => {
    const f = path.join(dir, 'tiny.db');
    fs.writeFileSync(f, 'x');
    assert.throws(() => openReadOnly(f), SchemaError);
  });
  test('a database header followed by junk is a SchemaError when read, never a stack trace', () => {
    const f = path.join(dir, 'junk.db');
    fs.writeFileSync(f, Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(200, 7)]));
    assert.throws(() => { const db = openReadOnly(f); try { readMetadata(db); } finally { db.close(); } }, SchemaError);
  });
  test('an in-memory database has no foreign key surprises', () => assert.deepEqual(readMetadata(memDb(['CREATE TABLE t (a)'])).tables.map((t) => t.name), ['t']));
  test('a database file is opened without creating a journal file', () => {
    const db = openReadOnly(file);
    readMetadata(db);
    db.close();
    assert.deepEqual(fs.readdirSync(dir).filter((n) => n.endsWith('-journal') || n.endsWith('-wal')), []);
  });
  test('the opened handle is a DatabaseSync', () => {
    const db = openReadOnly(file);
    try { assert.ok(db instanceof DatabaseSync); } finally { db.close(); }
  });
});
