import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { parseCsv } from '../src/csv.ts';
import { MANIFEST_FILE, openReadOnly, readMeta, RunError, runAll, runQuery, writeOutputs, type Manifest } from '../src/runner.ts';
import type { QueryFile } from '../src/sqlfiles.ts';
import { Hand, queries, sharedDb, tempDir } from './helpers.ts';

const fake = (sql: string, over: Partial<QueryFile> = {}): QueryFile => ({ name: 'fake', file: 'fake.sql', sql, title: 'Fake', kind: 'summary', finds: 'f', why: 'w', limits: '', ...over });
const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

describe('opening the database', () => {
  test('a missing file is a clear error and is not created', () => {
    const f = path.join(tempDir(), 'missing.db');
    assert.throws(() => openReadOnly(f), (e: Error) => e instanceof RunError && /does not exist/.test(e.message));
    assert.equal(fs.existsSync(f), false);
  });
  test('a folder is not a database', () => assert.throws(() => openReadOnly(tempDir()), /does not exist/));
  test('a text file is not a database', () => {
    const f = path.join(tempDir(), 'x.db');
    fs.writeFileSync(f, 'hello, I am not a database at all');
    assert.throws(() => openReadOnly(f), /not a SQLite database/);
  });
  test('an empty file is not a database', () => {
    const f = path.join(tempDir(), 'e.db');
    fs.writeFileSync(f, '');
    assert.throws(() => openReadOnly(f), /not a SQLite database/);
  });
  test('the real database opens and reads', () => {
    const db = openReadOnly(sharedDb(true).file);
    assert.ok(Number(db.prepare('SELECT count(*) AS n FROM uploads').get()?.n) > 0);
    db.close();
  });
});

describe('the handle cannot write', () => {
  const attempts: Array<[string, string]> = [
    ['INSERT', "INSERT INTO customers VALUES ('C-999', 'X', 'Y')"],
    ['UPDATE', "UPDATE uploads SET rows = 0"],
    ['DELETE', 'DELETE FROM upload_lines'],
    ['DROP TABLE', 'DROP TABLE upload_lines'],
    ['CREATE TABLE', 'CREATE TABLE evil (a)'],
    ['ALTER TABLE', 'ALTER TABLE uploads ADD COLUMN x'],
    ['CREATE INDEX', 'CREATE INDEX i ON uploads(rows)'],
    ['PRAGMA user_version', 'PRAGMA user_version = 9'],
  ];
  for (const [label, sql] of attempts) {
    test(`${label} fails with a read-only error`, () => {
      const db = openReadOnly(sharedDb(true).file);
      try {
        assert.throws(() => db.exec(sql), /readonly|read-only|read only/i);
      } finally {
        db.close();
      }
    });
  }
  test('after every attempt the file is byte for byte the same', () => {
    const f = sharedDb(true).file;
    const before = sha(f);
    const db = openReadOnly(f);
    for (const [, sql] of attempts) { try { db.exec(sql); } catch { /* expected */ } }
    db.close();
    assert.equal(sha(f), before);
  });
  test('running the whole pack leaves the file unchanged', () => {
    const f = sharedDb(true).file;
    const before = sha(f);
    const db = openReadOnly(f);
    runAll(db, queries());
    db.close();
    assert.equal(sha(f), before);
    assert.deepEqual(fs.readdirSync(path.dirname(f)).sort(), ['shared.db']);
  });
});

describe('running a query', () => {
  const db = (): DatabaseSync => openReadOnly(sharedDb(true).file);
  test('returns the column names and the rows', () => {
    const d = db();
    const r = runQuery(d, fake('SELECT 1 AS a, 2 AS b'));
    d.close();
    assert.deepEqual(r.columns, ['a', 'b']);
    assert.deepEqual(r.rows, [{ a: 1, b: 2 }]);
  });
  test('an empty result still has its columns', () => {
    const d = db();
    const r = runQuery(d, fake('SELECT id, file_name FROM uploads WHERE 1 = 0'));
    d.close();
    assert.deepEqual(r.columns, ['id', 'file_name']);
    assert.deepEqual(r.rows, []);
  });
  test('a problem query must start with ref', () => {
    const d = db();
    assert.throws(() => runQuery(d, fake('SELECT 1 AS a', { kind: 'problem' })), /"ref" as its first column/);
    d.close();
  });
  test('a problem query that starts with ref is accepted', () => {
    const d = db();
    assert.equal(runQuery(d, fake("SELECT 'x' AS ref", { kind: 'problem' })).rows.length, 1);
    d.close();
  });
  test('a write query is refused again at run time, even if built by hand', () => {
    const d = db();
    assert.throws(() => runQuery(d, fake('DELETE FROM upload_lines')), /write word DELETE/);
    d.close();
  });
  test('a bad column name is a run error that names the query', () => {
    const d = db();
    assert.throws(() => runQuery(d, fake('SELECT nope FROM uploads')), (e: Error) => e instanceof RunError && /^fake: /.test(e.message));
    d.close();
  });
  test('null stays null', () => {
    const d = db();
    assert.deepEqual(runQuery(d, fake('SELECT NULL AS a')).rows, [{ a: null }]);
    d.close();
  });
  test('the result rows are plain objects', () => {
    const d = db();
    assert.equal(Object.getPrototypeOf(runQuery(d, fake('SELECT 1 AS a')).rows[0]), Object.prototype);
    d.close();
  });
  test('the query metadata is carried to the result', () => {
    const d = db();
    const r = runQuery(d, fake('SELECT 1 AS a', { title: 'My Title', finds: 'ff', why: 'ww', limits: 'll' }));
    d.close();
    assert.deepEqual([r.name, r.title, r.kind, r.finds, r.why, r.limits], ['fake', 'My Title', 'summary', 'ff', 'ww', 'll']);
  });
});

describe('running the pack', () => {
  const d = (): DatabaseSync => openReadOnly(sharedDb(true).file);
  test('runs all 8 in name order', () => {
    const db = d();
    const names = runAll(db, queries()).map((r) => r.name);
    db.close();
    assert.equal(names.length, 8);
    assert.deepEqual(names, [...names].sort());
  });
  test('--only runs just the named ones', () => {
    const db = d();
    const names = runAll(db, queries(), ['upload-gaps', 'cost-drift']).map((r) => r.name);
    db.close();
    assert.deepEqual(names, ['cost-drift', 'upload-gaps']);
  });
  test('an unknown name is an error that lists the known ones', () => {
    const db = d();
    assert.throws(() => runAll(db, queries(), ['upload-gap']), /No query named upload-gap\. Known: .*upload-gaps/);
    db.close();
  });
  test('a name that is only partly right is still unknown', () => {
    const db = d();
    assert.throws(() => runAll(db, queries(), ['upload-gaps', 'nope']), /nope/);
    db.close();
  });
});

describe('the metadata', () => {
  test('is read from the meta table', () => {
    const db = openReadOnly(sharedDb(true).file);
    const m = readMeta(db);
    db.close();
    assert.deepEqual(m, { company: 'Tasklane Field Services', periodStart: '2026-01-05', periodEnd: '2026-04-10' });
  });
  test('falls back when there is no meta table', () => {
    const f = path.join(tempDir(), 'bare.db');
    const w = new DatabaseSync(f);
    w.exec('CREATE TABLE x (a)');
    w.close();
    const db = openReadOnly(f);
    assert.equal(readMeta(db).company, 'Unnamed database');
    db.close();
  });
});

describe('writing the output', () => {
  const run = (): { dir: string; manifest: Manifest; names: string[] } => {
    const db = openReadOnly(sharedDb(true).file);
    const results = runAll(db, queries());
    const meta = readMeta(db);
    db.close();
    const dir = path.join(tempDir(), 'out', 'nested');
    return { dir, manifest: writeOutputs(results, meta, dir), names: results.map((r) => r.name) };
  };
  test('one CSV per query and an index', () => {
    const { dir, names } = run();
    assert.deepEqual(fs.readdirSync(dir).sort(), [MANIFEST_FILE, ...names.map((n) => `${n}.csv`)].sort());
  });
  test('each CSV has the columns of the query and a row per finding', () => {
    const { dir, manifest } = run();
    for (const q of manifest.queries) {
      const csv = parseCsv(fs.readFileSync(path.join(dir, `${q.name}.csv`), 'utf8'));
      assert.deepEqual(csv.columns, q.columns);
      assert.equal(csv.rows.length, q.rows);
    }
  });
  test('the manifest on disk equals what was returned', () => {
    const { dir, manifest } = run();
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, MANIFEST_FILE), 'utf8')), manifest);
  });
  test('the manifest names the company and the period', () => {
    const { manifest } = run();
    assert.equal(manifest.company, 'Tasklane Field Services');
    assert.equal(manifest.periodStart, '2026-01-05');
  });
  test('an empty result writes a header-only CSV', () => {
    const h = new Hand().upload(1, '2026-01-05 18:00:00', 0).done();
    const db = openReadOnly(h);
    const results = runAll(db, queries(), ['late-entries']);
    db.close();
    const dir = tempDir();
    writeOutputs(results, { company: 'c', periodStart: '', periodEnd: '' }, dir);
    assert.equal(fs.readFileSync(path.join(dir, 'late-entries.csv'), 'utf8').split('\r\n').length, 2);
    assert.equal(parseCsv(fs.readFileSync(path.join(dir, 'late-entries.csv'), 'utf8')).rows.length, 0);
  });
  test('the output folder is created when it is missing', () => {
    const { dir } = run();
    assert.ok(fs.statSync(dir).isDirectory());
  });
});
