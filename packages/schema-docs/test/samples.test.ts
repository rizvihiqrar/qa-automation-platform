import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { formatValue, readSamples } from '../src/meta.ts';
import { memDb, metaOf, cfg, dictOf } from './helpers.ts';
import { maskMatcher } from '../src/config.ts';


function sample(statements: string[], name: string, count = 3, masked: string[] = [], limit = 40): ReturnType<typeof readSamples> {
  const db = memDb(statements);
  try {
    const t = metaOf(statements).tables.find((x) => x.name === name);
    if (t === undefined) throw new Error('no table');
    return readSamples(db, t, count, (c) => masked.includes(c), limit);
  } finally { db.close(); }
}

describe('sample rows', () => {
  const T = ['CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)', "INSERT INTO t VALUES (1, 'a'), (2, 'b'), (3, 'c'), (4, 'd'), (5, 'e')"];
  test('reads the first 3 rows by default count', () => assert.deepEqual(sample(T, 't').rows, [['1', 'a'], ['2', 'b'], ['3', 'c']]));
  test('reads fewer rows when the table has fewer', () => assert.equal(sample(T, 't', 50).rows.length, 5));
  test('reads exactly one row', () => assert.deepEqual(sample(T, 't', 1).rows, [['1', 'a']]));
  test('count 0 reads no rows', () => assert.deepEqual(sample(T, 't', 0).rows, []));
  test('an empty table gives no rows and still has its columns', () => assert.deepEqual(sample(['CREATE TABLE e (a, b)'], 'e'), { columns: ['a', 'b'], masked: [false, false], rows: [] }));
  test('reads a view', () => assert.deepEqual(sample([...T, 'CREATE VIEW vw AS SELECT v FROM t WHERE id > 3'], 'vw').rows, [['d'], ['e']]));
  test('reads a WITHOUT ROWID table', () => assert.deepEqual(sample(['CREATE TABLE w (k TEXT PRIMARY KEY, v) WITHOUT ROWID', "INSERT INTO w VALUES ('a', 1)"], 'w').rows, [['a', '1']]));
  test('reads a table whose column is named like a keyword', () => assert.deepEqual(sample(['CREATE TABLE k ("select" TEXT, "from" TEXT)', "INSERT INTO k VALUES ('x', 'y')"], 'k').rows, [['x', 'y']]));
  test('reads a table whose name has spaces and quotes', () => assert.deepEqual(sample(['CREATE TABLE "a ""b"" c" (x)', 'INSERT INTO "a ""b"" c" VALUES (7)'], 'a "b" c').rows, [['7']]));
  test('reads a column called __proto__ without losing the value', () => assert.deepEqual(sample(['CREATE TABLE p ("__proto__" TEXT, "constructor" TEXT)', "INSERT INTO p VALUES ('one', 'two')"], 'p').rows, [['one', 'two']]));
  test('reads a view with two columns of the same name', () => assert.deepEqual(sample(['CREATE TABLE d (a)', 'INSERT INTO d VALUES (1)', 'CREATE VIEW dv AS SELECT a, a FROM d'], 'dv').rows.length, 1));
  test('reads unicode text whole', () => assert.deepEqual(sample(['CREATE TABLE u (x)', "INSERT INTO u VALUES ('日本語 \u{1F6B2}')"], 'u').rows, [['日本語 \u{1F6B2}']]));
});

describe('values', () => {
  const one = (literal: string): string | null => (sample(['CREATE TABLE v (x)', `INSERT INTO v VALUES (${literal})`], 'v').rows[0] as Array<string | null>)[0] ?? null;
  test('NULL stays null', () => assert.equal(one('NULL'), null));
  test('an integer keeps its digits', () => assert.equal(one('42'), '42'));
  test('a negative integer', () => assert.equal(one('-7'), '-7'));
  test('the largest 64-bit integer keeps every digit', () => assert.equal(one('9223372036854775807'), '9223372036854775807'));
  test('the smallest 64-bit integer keeps every digit', () => assert.equal(one('-9223372036854775808'), '-9223372036854775808'));
  test('a real with a fraction', () => assert.equal(one('9.5'), '9.5'));
  test('a whole-number real keeps a decimal point', () => assert.equal(one('5.0'), '5.0'));
  test('a tiny real', () => assert.equal(one('0.000001'), '0.000001'));
  test('an infinite real', () => assert.equal(one('1e999'), 'Infinity'));
  test('a blob shows only its size', () => assert.equal(one("x'00ff10'"), '<blob 3 bytes>'));
  test('an empty blob', () => assert.equal(one("x''"), '<blob 0 bytes>'));
  test('an empty string stays empty', () => assert.equal(one("''"), ''));
  test('the text NULL is not null', () => assert.equal(one("'NULL'"), 'NULL'));
  test('text with a newline keeps it for the writers to escape', () => assert.equal(one("'a' || char(10) || 'b'"), 'a\nb'));
  test('text with a NUL byte survives', () => assert.equal(one("'a' || char(0) || 'b'"), 'a\u0000b'));
  test('a very long text is cut at 40 with an ellipsis', () => assert.equal(one("printf('%.*c', 200, 'x')"), `${'x'.repeat(40)}\u2026`));
  test('text of exactly 40 characters is not cut', () => assert.equal(one("printf('%.*c', 40, 'x')"), 'x'.repeat(40)));
  test('text of 41 characters is cut', () => assert.equal(one("printf('%.*c', 41, 'x')"), `${'x'.repeat(40)}\u2026`));
  test('a custom limit is used', () => assert.equal(sample(['CREATE TABLE v (x)', "INSERT INTO v VALUES ('abcdefghij')"], 'v', 3, [], 5).rows[0]?.[0], 'abcde\u2026'));
  test('a megabyte of text is cut, not carried', () => assert.equal(one("printf('%.*c', 1000000, 'y')")?.length, 41));
  for (const [input, want] of [[null, null], [5n, '5'], [2.5, '2.5'], [3, '3.0'], [-0, '0.0'], [1e21, '1e+21'], [new Uint8Array(4), '<blob 4 bytes>'], ['hi', 'hi']] as const) {
    test(`formatValue of ${String(input)} is ${String(want)}`, () => assert.equal(formatValue(input, (s) => s), want));
  }
  test('formatValue of undefined is null', () => assert.equal(formatValue(undefined, (s) => s), null));
});

describe('very large values are cut inside SQLite', () => {
  const big = (n: number): string => `replace(hex(zeroblob(${n})), '0', 'x')`;
  test('a 20 megabyte text value is cut at 40 characters', () => {
    const t0 = Date.now();
    assert.equal(sample(['CREATE TABLE v (x)', `INSERT INTO v VALUES (${big(10_000_000)})`], 'v').rows[0]?.[0], `${'x'.repeat(40)}\u2026`);
    assert.ok(Date.now() - t0 < 20_000);
  });
  test('the statement cuts text and measures blobs inside SQLite, and selects nothing for a masked column', () => {
    const stmts = ['CREATE TABLE v (t TEXT, b BLOB, m TEXT, n INTEGER)'];
    const real = memDb(stmts);
    let seen = '';
    const spy = { prepare: (sql: string) => { seen = sql; return real.prepare(sql); } } as unknown as Parameters<typeof readSamples>[0];
    readSamples(spy, metaOf(stmts).tables[0] as NonNullable<ReturnType<typeof metaOf>['tables'][number]>, 3, (c) => c === 'm', 40);
    real.close();
    assert.match(seen, /substr\(CAST\("t" AS BLOB\), 1, \?\)/);
    assert.match(seen, /WHEN 'blob' THEN length\("b"\)/);
    assert.doesNotMatch(seen, /"m"/);
  });
  test('a 20 megabyte blob shows only its size', () => assert.equal(sample(['CREATE TABLE v (x)', 'INSERT INTO v VALUES (zeroblob(20000000))'], 'v').rows[0]?.[0], '<blob 20000000 bytes>'));
  test('a masked huge value is not selected at all', () => assert.equal(sample(['CREATE TABLE v (x)', `INSERT INTO v VALUES (${big(10_000_000)})`], 'v', 3, ['x']).rows[0]?.[0], '***'));
  test('text of 40 four-byte characters is not cut', () => assert.equal(sample(['CREATE TABLE v (x)', "INSERT INTO v VALUES (replace(hex(zeroblob(40)), '00', char(128690)))"], 'v').rows[0]?.[0], '\u{1F6B2}'.repeat(40)));
  test('text of 41 four-byte characters is cut at 40', () => assert.equal(sample(['CREATE TABLE v (x)', "INSERT INTO v VALUES (replace(hex(zeroblob(41)), '00', char(128690)))"], 'v').rows[0]?.[0], `${'\u{1F6B2}'.repeat(40)}\u2026`));
  test('multi-byte text just over the limit is cut on a character boundary', () => assert.equal(sample(['CREATE TABLE v (x)', "INSERT INTO v VALUES (replace(hex(zeroblob(50)), '00', char(233)))"], 'v', 3, [], 10).rows[0]?.[0], `${'\u00e9'.repeat(10)}\u2026`));
  test('text with a NUL in it keeps what follows the NUL', () => assert.equal(sample(['CREATE TABLE v (x)', "INSERT INTO v VALUES ('a' || char(0) || 'b')"], 'v').rows[0]?.[0], 'a\u0000b'));
  test('a number stored in a text-affinity column keeps its digits', () => assert.equal(sample(['CREATE TABLE v (x TEXT)', 'INSERT INTO v VALUES (12345)'], 'v').rows[0]?.[0], '12345'));
  test('a column value that is an integer is not cut by the text limit', () => assert.equal(sample(['CREATE TABLE v (x)', 'INSERT INTO v VALUES (123456789012345678)'], 'v', 3, [], 5).rows[0]?.[0], '123456789012345678'));
});

describe('masking', () => {
  const C = ['CREATE TABLE c (id INTEGER PRIMARY KEY, email TEXT, note TEXT)', "INSERT INTO c VALUES (1, 'ada@example.test', 'hello'), (2, NULL, 'x')"];
  test('a masked column shows *** in every row', () => assert.deepEqual(sample(C, 'c', 3, ['email']).rows.map((r) => r[1]), ['***', '***']));
  test('a masked NULL also shows ***, so it does not give away that the value is empty', () => assert.equal(sample(C, 'c', 3, ['email']).rows[1]?.[1], '***'));
  test('other columns are untouched', () => assert.deepEqual(sample(C, 'c', 3, ['email']).rows.map((r) => r[2]), ['hello', 'x']));
  test('the masked flags line up with the columns', () => assert.deepEqual(sample(C, 'c', 3, ['email']).masked, [false, true, false]));
  test('the raw value is nowhere in the result', () => assert.doesNotMatch(JSON.stringify(sample(C, 'c', 3, ['email'])), /ada@example/));
  test('masking every column leaves only ***', () => assert.deepEqual(sample(C, 'c', 3, ['id', 'email', 'note']).rows.flat().filter((v) => v !== '***'), []));
  test('a masked blob shows ***, not its size', () => assert.equal(sample(['CREATE TABLE b (x)', "INSERT INTO b VALUES (x'0102')"], 'b', 3, ['x']).rows[0]?.[0], '***'));
  test('a masked long text shows ***, not a cut of it', () => assert.equal(sample(['CREATE TABLE b (x)', "INSERT INTO b VALUES (printf('%.*c', 100, 'z'))"], 'b', 3, ['x']).rows[0]?.[0], '***'));
  test('a column not listed is not masked, so a forgotten phone shows', () => assert.equal(sample(['CREATE TABLE b (phone)', "INSERT INTO b VALUES ('555-0100')"], 'b').rows[0]?.[0], '555-0100'));
  const m = (mask: string[], table: string, column: string): boolean => maskMatcher(cfg({ mask }), table)(column);
  test('a bare name masks the column in any table', () => assert.deepEqual([m(['email'], 'a', 'email'), m(['email'], 'b', 'email')], [true, true]));
  test('a qualified name masks only that table', () => assert.deepEqual([m(['a.email'], 'a', 'email'), m(['a.email'], 'b', 'email')], [true, false]));
  test('the match ignores letter case', () => assert.deepEqual([m(['EMAIL'], 'a', 'Email'), m(['A.Email'], 'a', 'EMAIL')], [true, true]));
  test('a name that only contains the word does not match', () => assert.equal(m(['email'], 'a', 'email_verified'), false));
  test('an empty mask list masks nothing', () => assert.equal(m([], 'a', 'email'), false));
  test('inherited names are not on the list', () => assert.deepEqual([m([], 'a', 'constructor'), m([], 'a', '__proto__'), m(['x'], 'a', 'toString')], [false, false, false]));
  test('a column literally named constructor can be masked', () => assert.equal(m(['constructor'], 'a', 'constructor'), true));
  test('the dictionary masks a default value that is a literal', () => {
    const d = dictOf(["CREATE TABLE t (email TEXT DEFAULT 'a@b.test', n TEXT DEFAULT 'x')"], { config: { mask: ['email'] } });
    assert.deepEqual(d.tables[0]?.columns.map((c) => c.default), ['***', "'x'"]);
  });
  test('the dictionary keeps a masked column with no default as no default', () => assert.equal(dictOf(['CREATE TABLE t (email TEXT)'], { config: { mask: ['email'] } }).tables[0]?.columns[0]?.default, null));
  test('the dictionary never contains a masked value anywhere', () => {
    const d = dictOf(C, { config: { mask: ['email'] } });
    assert.doesNotMatch(JSON.stringify(d), /ada@example/);
  });
});
