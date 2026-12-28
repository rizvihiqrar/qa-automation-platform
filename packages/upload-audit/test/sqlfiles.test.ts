import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { assertReadOnly, loadQueries, parseHeader, SqlError, stripSql, WRITE_WORDS } from '../src/sqlfiles.ts';
import { SQL_DIR, tempDir } from './helpers.ts';

const HEADER = '-- Title: T\n-- Kind: problem\n-- Finds: f\n-- Why: w\n';
const refused = (sql: string): string => { try { assertReadOnly(sql); } catch (e) { if (e instanceof SqlError) return e.message; throw e; } return ''; };

describe('write statements are refused', () => {
  const bad: Array<[string, string]> = [
    ['INSERT INTO t VALUES (1)', 'INSERT'],
    ['insert into t values (1)', 'INSERT'],
    ['INSERT OR REPLACE INTO t VALUES (1)', 'INSERT'],
    ['UPDATE t SET a = 1', 'UPDATE'],
    ['update t set a = 1 where b = 2', 'UPDATE'],
    ['DELETE FROM t', 'DELETE'],
    ['delete from t where a = 1', 'DELETE'],
    ['DROP TABLE t', 'DROP'],
    ['DROP INDEX i', 'DROP'],
    ['ALTER TABLE t ADD COLUMN c', 'ALTER'],
    ['CREATE TABLE t (a)', 'CREATE'],
    ['CREATE VIEW v AS SELECT 1', 'CREATE'],
    ['CREATE TEMP TABLE t AS SELECT 1', 'CREATE'],
    ["ATTACH DATABASE 'other.db' AS o", 'ATTACH'],
    ['DETACH DATABASE o', 'DETACH'],
    ['PRAGMA user_version = 5', 'PRAGMA'],
    ['PRAGMA writable_schema = 1', 'PRAGMA'],
    ['PRAGMA table_info(t)', 'PRAGMA'],
    ['VACUUM', 'VACUUM'],
    ['REINDEX', 'REINDEX'],
    ['ANALYZE', 'ANALYZE'],
    ['BEGIN', 'BEGIN'],
    ['COMMIT', 'COMMIT'],
    ['ROLLBACK', 'ROLLBACK'],
    ['SAVEPOINT s', 'SAVEPOINT'],
    ["SELECT load_extension('x')", 'LOAD_EXTENSION'],
    ['WITH x AS (SELECT 1) DELETE FROM t', 'DELETE'],
    ['WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x', 'INSERT'],
    ['WITH x AS (SELECT 1) UPDATE t SET a = 1', 'UPDATE'],
    ['SELECT 1; DROP TABLE t', 'DROP'],
    ['SELECT 1;\nINSERT INTO t VALUES (1)', 'INSERT'],
    ['SELECT * FROM t -- harmless\n; DELETE FROM t', 'DELETE'],
    ['/* a comment */ DELETE FROM t', 'DELETE'],
    ['SELECT 1 /* x */ ; /* y */ UPDATE t SET a=1', 'UPDATE'],
    ['SELECT\nDROP\nFROM t', 'DROP'],
    ['SELECT a FROM t WHERE a IN (SELECT 1) ; ATTACH ":memory:" AS m', 'ATTACH'],
    ['SeLeCt 1; dRoP table t', 'DROP'],
  ];
  for (const [sql, word] of bad) test(`refuses ${JSON.stringify(sql).slice(0, 60)}`, () => assert.match(refused(sql), new RegExp(word)));

  test('the write list is complete and every word on it is refused on its own', () => {
    const expected = ['INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'CREATE', 'ATTACH', 'DETACH', 'PRAGMA', 'VACUUM', 'REINDEX', 'ANALYZE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'LOAD_EXTENSION'];
    assert.deepEqual([...WRITE_WORDS], expected);
    for (const w of expected) assert.match(refused(`SELECT 1 FROM t ${w}`), /write word/, w);
  });
  test('two statements are refused even when both read', () => assert.match(refused('SELECT 1; SELECT 2'), /more than one/));
  test('a statement that starts with something else is refused', () => assert.match(refused('EXPLAIN SELECT 1'), /must start with SELECT or WITH/));
  test('REPLACE INTO is refused because it starts wrong', () => assert.match(refused('REPLACE INTO t VALUES (1)'), /REPLACE/));
  test('REPLACE INTO after a WITH is refused', () => assert.match(refused('WITH x AS (SELECT 1) REPLACE INTO t SELECT * FROM x'), /write word REPLACE/));
  test('REPLACE in any case is refused', () => assert.match(refused('SELECT 1 FROM t replace into u'), /write word REPLACE/));
  test('the replace() function with a space before the bracket is still allowed', () => assert.doesNotThrow(() => assertReadOnly("SELECT replace (a, 'x', 'y') FROM t")));
  test('REPLACE as a bare word is refused', () => assert.match(refused('SELECT 1 FROM t REPLACE'), /REPLACE/));
  test('text with no query is refused', () => assert.match(refused('-- only a comment\n'), /no query/));
  test('an empty file is refused', () => assert.match(refused(''), /no query/));
  test('a stray semicolon alone is refused', () => assert.match(refused(' ; ; '), /no query/));
  test('an unclosed comment is refused', () => assert.match(refused('SELECT 1 /* never closed'), /never closed/));
  test('an unclosed quote is refused', () => assert.match(refused("SELECT 'oops"), /never closed/));
});

describe('reading queries are allowed', () => {
  const good = [
    'SELECT 1',
    'select * from upload_lines',
    'SELECT 1;',
    'WITH a AS (SELECT 1) SELECT * FROM a',
    'WITH RECURSIVE d(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM d WHERE x < 5) SELECT x FROM d',
    "SELECT 'DROP TABLE t' AS note",
    "SELECT 'it''s an INSERT' AS note",
    'SELECT "update" FROM t',
    'SELECT [delete] FROM t',
    'SELECT `create` FROM t',
    'SELECT 1 -- DELETE FROM t\n',
    'SELECT /* DROP */ 1',
    'SELECT updated_at, created_by, inserted FROM t',
    "SELECT replace(name, 'a', 'b') FROM customers",
    'SELECT a FROM t -- trailing\n;\n',
    'SELECT count(*) AS dropped_rows FROM t',
  ];
  for (const sql of good) test(`allows ${JSON.stringify(sql).slice(0, 60)}`, () => assert.doesNotThrow(() => assertReadOnly(sql)));
});

describe('stripSql', () => {
  test('removes a line comment but keeps the next line', () => assert.equal(stripSql('a -- x\nb').replace(/\s+/g, ' '), 'a b'));
  test('removes a block comment', () => assert.equal(stripSql('a /* x */ b').replace(/\s+/g, ' '), 'a b'));
  test('blanks a string', () => assert.equal(stripSql("a 'DROP' b").replace(/\s+/g, ' '), 'a b'));
  test('a doubled quote stays inside the string', () => assert.equal(stripSql("x 'a''b DROP' y").replace(/\s+/g, ' '), 'x y'));
  test('a dash dash inside a string is not a comment', () => assert.equal(stripSql("'--' DROP").replace(/\s+/g, ' ').trim(), 'DROP'));
});

describe('the header', () => {
  test('reads all five keys', () => {
    const h = parseHeader(`${HEADER}-- Limits: l\nSELECT 1`);
    assert.deepEqual(h, { title: 'T', kind: 'problem', finds: 'f', why: 'w', limits: 'l' });
  });
  test('limits are optional', () => assert.equal(parseHeader(`${HEADER}SELECT 1`).limits, ''));
  test('kind may be summary', () => assert.equal(parseHeader(HEADER.replace('problem', 'summary')).kind, 'summary'));
  test('keys are not case sensitive', () => assert.equal(parseHeader(HEADER.replace('Title', 'TITLE')).title, 'T'));
  for (const key of ['Title', 'Kind', 'Finds', 'Why']) {
    test(`a missing ${key} is named in the error`, () => {
      const without = HEADER.split('\n').filter((l) => !l.startsWith(`-- ${key}:`)).join('\n');
      assert.throws(() => parseHeader(without), new RegExp(key));
    });
  }
  test('a blank value counts as missing', () => assert.throws(() => parseHeader(HEADER.replace('Finds: f', 'Finds:')), /Finds/));
  test('a bad kind is refused', () => assert.throws(() => parseHeader(HEADER.replace('problem', 'maybe')), /problem or summary/));
  test('an unknown key is refused', () => assert.throws(() => parseHeader(`${HEADER}-- Colour: red\n`), /Colour/));
  test('a repeated key is refused', () => assert.throws(() => parseHeader(`${HEADER}-- Why: again\n`), /twice/));
  test('a comment that is not Key: value is refused', () => assert.throws(() => parseHeader(`${HEADER}-- just chatting\n`), /not in the form/));
  test('the header stops at the first SQL line', () => assert.equal(parseHeader(`${HEADER}SELECT 1\n-- Title: later`).title, 'T'));
  test('windows line endings are fine', () => assert.equal(parseHeader(HEADER.replaceAll('\n', '\r\n')).title, 'T'));
});

describe('the shipped pack', () => {
  const files = fs.readdirSync(SQL_DIR).filter((f) => f.endsWith('.sql')).sort();
  test('has 8 query files', () => assert.equal(files.length, 8));
  for (const f of files) {
    const sql = fs.readFileSync(path.join(SQL_DIR, f), 'utf8');
    test(`${f} says what it finds and why, and only reads`, () => {
      const h = parseHeader(sql);
      assert.ok(h.finds.length > 20 && h.why.length > 20);
      assert.doesNotThrow(() => assertReadOnly(sql));
    });
  }
  test('loads all of them in name order', () => {
    const names = loadQueries(SQL_DIR).map((q) => q.name);
    assert.deepEqual(names, files.map((f) => f.slice(0, -4)));
  });
  test('six are problem checks and two are summaries', () => {
    const q = loadQueries(SQL_DIR);
    assert.equal(q.filter((x) => x.kind === 'problem').length, 6);
    assert.equal(q.filter((x) => x.kind === 'summary').length, 2);
  });
  test('titles are in Title Case', () => {
    for (const q of loadQueries(SQL_DIR)) assert.match(q.title, /^([A-Z][a-z]*)( [A-Z][a-z]*)*$/, q.title);
  });
});

describe('loading a folder', () => {
  const folder = (files: Record<string, string>): string => {
    const dir = tempDir();
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    return dir;
  };
  test('a missing folder is an error', () => assert.throws(() => loadQueries(path.join(tempDir(), 'nope')), /does not exist/));
  test('a folder with no .sql files is an error', () => assert.throws(() => loadQueries(folder({ 'a.txt': 'x' })), /No \.sql files/));
  test('one bad file refuses the whole folder and names the file', () => {
    const dir = folder({ 'good.sql': `${HEADER}SELECT 1`, 'bad.sql': `${HEADER}DELETE FROM t` });
    assert.throws(() => loadQueries(dir), (e: Error) => /bad\.sql: it contains the write word DELETE/.test(e.message) && /nothing was executed/.test(e.message) && !/good\.sql/.test(e.message));
  });
  test('every bad file is listed, not only the first', () => {
    const dir = folder({ 'a.sql': `${HEADER}DROP TABLE t`, 'b.sql': `${HEADER}UPDATE t SET a = 1` });
    assert.throws(() => loadQueries(dir), /a\.sql[\s\S]*b\.sql/);
  });
  test('a file with no header is refused', () => assert.throws(() => loadQueries(folder({ 'a.sql': 'SELECT 1' })), /missing/));
  test('a write hidden after a harmless first query is refused', () => {
    assert.throws(() => loadQueries(folder({ 'a.sql': `${HEADER}SELECT 1;\nDELETE FROM uploads;` })), /more than one|DELETE/);
  });
  test('file names with capitals, spaces or dots are refused', () => {
    for (const n of ['Bad.sql', 'bad name.sql', 'bad.name.sql', '-bad.sql', 'bad--x.sql']) {
      assert.throws(() => loadQueries(folder({ [n]: `${HEADER}SELECT 1` })), /file name/, n);
    }
  });
  test('files that are not .sql are ignored', () => {
    const dir = folder({ 'a.sql': `${HEADER}SELECT 1`, 'notes.md': 'DROP TABLE x' });
    assert.deepEqual(loadQueries(dir).map((q) => q.name), ['a']);
  });
});
