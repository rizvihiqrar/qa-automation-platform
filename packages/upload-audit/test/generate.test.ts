import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { DEFAULT_SEED, DRIFT_PARTS, GAP_DAYS, generate, NON_WORKING_DAYS, PARTS, PERIOD_END, PERIOD_START, workingDays } from '../src/generate.ts';
import { EXAMPLES, sharedDb, tempDir } from './helpers.ts';

const open = (file: string): DatabaseSync => new DatabaseSync(file, { readOnly: true });
const all = (file: string, sql: string): Array<Record<string, unknown>> => { const db = open(file); try { return db.prepare(sql).all().map((r) => ({ ...r })); } finally { db.close(); } };
const count = (file: string, table: string): number => Number(all(file, `SELECT count(*) AS n FROM ${table}`)[0]?.n);
const dump = (file: string): string => ['meta', 'customers', 'catalogue', 'non_working_days', 'work_orders', 'uploads', 'upload_lines'].map((t) => JSON.stringify(all(file, `SELECT * FROM ${t} ORDER BY 1, 2`))).join('\n');
const byQuery = (seeded: Array<{ query: string }>, q: string): number => seeded.filter((s) => s.query === q).length;

describe('the generator is repeatable', () => {
  test('the same seed builds the same data', () => {
    const a = path.join(tempDir(), 'a.db');
    const b = path.join(tempDir(), 'b.db');
    generate(a, { seed: 11 });
    generate(b, { seed: 11 });
    assert.equal(dump(a), dump(b));
  });
  test('a different seed builds different data', () => {
    const a = path.join(tempDir(), 'a.db');
    const b = path.join(tempDir(), 'b.db');
    generate(a, { seed: 11 });
    generate(b, { seed: 12 });
    assert.notEqual(dump(a), dump(b));
  });
  test('the default seed is the one the checked-in list was made with', () => {
    const f = path.join(tempDir(), 'd.db');
    const list = generate(f);
    assert.equal(all(f, "SELECT value FROM meta WHERE key = 'seed'")[0]?.value, String(DEFAULT_SEED));
    assert.deepEqual(list, JSON.parse(fs.readFileSync(path.join(EXAMPLES, 'seeded-problems.json'), 'utf8')));
  });
  test('generating again over the same file replaces it', () => {
    const f = path.join(tempDir(), 'r.db');
    generate(f, { seed: 1 });
    generate(f, { seed: 1 });
    assert.equal(count(f, 'uploads'), workingDays().length - GAP_DAYS.length);
    assert.ok(count(f, 'upload_lines') > 100);
  });
  test('it creates the folder it writes into', () => {
    const f = path.join(tempDir(), 'deep', 'er', 'x.db');
    generate(f, { problems: false });
    assert.ok(fs.existsSync(f));
  });
});

describe('the seeded problem list', () => {
  const { seeded, file } = sharedDb(true);
  test('twenty problems in six kinds, counted per kind', () => {
    assert.equal(seeded.length, 20);
    assert.deepEqual(
      ['upload-gaps', 'late-entries', 'duplicate-lines', 'cost-drift', 'closed-order-charges', 'row-count-mismatch'].map((q) => byQuery(seeded, q)),
      [3, 5, 4, 2, 4, 2],
    );
  });
  test('every entry has a query, a key and a plain sentence', () => {
    for (const s of seeded) {
      assert.ok(s.query && s.key && s.what.length > 10, JSON.stringify(s));
      assert.ok(!/planted/i.test(s.what));
    }
  });
  test('keys are unique within a query', () => {
    assert.equal(new Set(seeded.map((s) => `${s.query}|${s.key}`)).size, seeded.length);
  });
  test('the list is sorted by query then key', () => {
    const keys = seeded.map((s) => `${s.query}\u0000${s.key}`);
    assert.deepEqual(keys, [...keys].sort());
  });
  test('line keys point at lines that exist', () => {
    const ids = new Set(all(file, 'SELECT id FROM upload_lines').map((r) => String(r.id)));
    for (const s of seeded.filter((x) => x.query === 'late-entries' || x.query === 'closed-order-charges')) assert.ok(ids.has(s.key), s.key);
    for (const s of seeded.filter((x) => x.query === 'duplicate-lines')) for (const id of s.key.split(',')) assert.ok(ids.has(id), s.key);
  });
  test('duplicate keys name two different lines', () => {
    for (const s of seeded.filter((x) => x.query === 'duplicate-lines')) assert.equal(new Set(s.key.split(',')).size, 2);
  });
  test('gap keys are the listed gap days and have no upload', () => {
    const days = seeded.filter((s) => s.query === 'upload-gaps').map((s) => s.key);
    assert.deepEqual(days, [...GAP_DAYS].sort());
    const uploaded = new Set(all(file, 'SELECT substr(uploaded_at, 1, 10) AS d FROM uploads').map((r) => r.d));
    for (const d of days) assert.ok(!uploaded.has(d));
  });
  test('row-count keys are file names of uploads that exist', () => {
    const names = new Set(all(file, 'SELECT file_name FROM uploads').map((r) => r.file_name));
    for (const s of seeded.filter((x) => x.query === 'row-count-mismatch')) assert.ok(names.has(s.key));
  });
  test('drift keys are the drift parts in March', () => {
    assert.deepEqual(seeded.filter((s) => s.query === 'cost-drift').map((s) => s.key), [...DRIFT_PARTS].sort().map((p) => `${p} 2026-03`));
  });
  test('the visible text says seeded, never planted', () => {
    assert.ok(!/planted/i.test(fs.readFileSync(path.join(EXAMPLES, 'seeded-problems.json'), 'utf8')));
  });
});

describe('a clean database', () => {
  const clean = sharedDb(false);
  test('seeds nothing and lists nothing', () => assert.deepEqual(clean.seeded, []));
  test('has an upload on every working day', () => {
    const uploaded = new Set(all(clean.file, 'SELECT substr(uploaded_at, 1, 10) AS d FROM uploads').map((r) => r.d));
    for (const d of workingDays()) assert.ok(uploaded.has(d), d);
  });
  test('has the same orders as the one with problems', () => {
    assert.deepEqual(all(clean.file, 'SELECT * FROM work_orders ORDER BY id'), all(sharedDb(true).file, 'SELECT * FROM work_orders ORDER BY id'));
  });
  test('every upload row count equals its lines', () => {
    assert.deepEqual(all(clean.file, 'SELECT u.id FROM uploads u WHERE u.rows <> (SELECT count(*) FROM upload_lines l WHERE l.upload_id = u.id)'), []);
  });
});

describe('the data itself', () => {
  const { file } = sharedDb(true);
  test('the working days skip weekends and the stat holidays', () => {
    const days = workingDays();
    assert.ok(days.every((d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())));
    for (const [h] of NON_WORKING_DAYS) assert.ok(!days.includes(h));
    assert.equal(days[0], PERIOD_START);
    assert.ok((days.at(-1) as string) <= PERIOD_END);
  });
  test('no upload on a weekend or a holiday', () => {
    const holidays = new Set(NON_WORKING_DAYS.map(([d]) => d));
    for (const r of all(file, 'SELECT substr(uploaded_at, 1, 10) AS d, strftime(\'%w\', uploaded_at) AS w FROM uploads')) {
      assert.ok(r.w !== '0' && r.w !== '6');
      assert.ok(!holidays.has(String(r.d)));
    }
  });
  test('the holidays are in the table', () => assert.deepEqual(all(file, 'SELECT day FROM non_working_days ORDER BY day').map((r) => r.day), NON_WORKING_DAYS.map(([d]) => d)));
  test('there are customers, parts, orders, uploads and lines', () => {
    assert.equal(count(file, 'customers'), 24);
    assert.equal(count(file, 'catalogue'), PARTS.length);
    for (const t of ['work_orders', 'uploads', 'upload_lines']) assert.ok(count(file, t) > 50, t);
  });
  test('line ids run from 1 with no hole', () => {
    const r = all(file, 'SELECT min(id) AS lo, max(id) AS hi, count(*) AS n FROM upload_lines')[0] as { lo: number; hi: number; n: number };
    assert.equal(r.lo, 1);
    assert.equal(r.hi, r.n);
  });
  test('every line points at an upload and an order that exist', () => {
    assert.deepEqual(all(file, 'SELECT l.id FROM upload_lines l LEFT JOIN uploads u ON u.id = l.upload_id LEFT JOIN work_orders w ON w.id = l.work_order_id WHERE u.id IS NULL OR w.id IS NULL'), []);
  });
  test('file names are unique and carry the upload date', () => {
    for (const r of all(file, 'SELECT file_name, substr(uploaded_at, 1, 10) AS d FROM uploads')) assert.equal(r.file_name, `lines-${String(r.d).replaceAll('-', '')}.csv`);
  });
  test('uploaded_at is in the evening', () => {
    for (const r of all(file, 'SELECT substr(uploaded_at, 12, 2) AS h FROM uploads')) assert.equal(r.h, '18');
  });
  test('three upload accounts are used', () => assert.equal(count(file, '(SELECT DISTINCT uploaded_by FROM uploads)'), 3));
  test('every closed order has a closed_at and every open one has none', () => {
    assert.deepEqual(all(file, "SELECT id FROM work_orders WHERE (status = 'closed') <> (closed_at IS NOT NULL)"), []);
  });
  test('the database refuses a closed order with no closed time', () => {
    const f = path.join(tempDir(), 'c.db');
    generate(f, { problems: false });
    const db = new DatabaseSync(f);
    assert.throws(() => db.exec("INSERT INTO work_orders VALUES ('WO-X', 'C-001', '2026-01-05', 'x', 'closed', NULL)"), /CHECK/);
    db.close();
  });
  test('the database refuses a status that is not open or closed', () => {
    const f = path.join(tempDir(), 'c.db');
    generate(f, { problems: false });
    const db = new DatabaseSync(f);
    assert.throws(() => db.exec("INSERT INTO work_orders VALUES ('WO-X', 'C-001', '2026-01-05', 'x', 'pending', NULL)"), /CHECK/);
    db.close();
  });
  test('costs of normal lines stay within 3 percent of the baseline', () => {
    const rows = all(sharedDb(false).file, 'SELECT l.cost_cents * 1.0 / l.qty / c.baseline_cost_cents AS ratio FROM upload_lines l JOIN catalogue c USING (part_code)');
    for (const r of rows) assert.ok(Math.abs(Number(r.ratio) - 1) <= 0.031, String(r.ratio));
  });
  test('the made-up company is named in the meta table', () => {
    assert.equal(all(file, "SELECT value FROM meta WHERE key = 'company'")[0]?.value, 'Tasklane Field Services');
  });
  test('the sample text does not reuse the name of the earlier dataset', () => {
    const text = dump(file);
    assert.ok(!text.includes('Cedar Ridge'));
  });
});
