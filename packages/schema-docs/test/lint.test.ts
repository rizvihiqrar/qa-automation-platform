import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseDescriptions, type Descriptions } from '../src/config.ts';
import { buildDictionary } from '../src/dictionary.ts';
import { lint, RULES, type Finding } from '../src/lint.ts';
import { readMetadata } from '../src/meta.ts';
import { cfg, memDb } from './helpers.ts';

function run(statements: string[], opts: { mask?: string[]; descriptions?: Descriptions } = {}): Finding[] {
  const db = memDb(statements);
  try {
    const meta = readMetadata(db);
    const descriptions = opts.descriptions ?? new Map();
    const dict = buildDictionary(meta, { title: 't', config: cfg({ mask: opts.mask ?? [] }), descriptions, db: null });
    return lint(meta, dict, descriptions);
  } finally { db.close(); }
}
const only = (f: Finding[], rule: string): string[] => f.filter((x) => x.rule === rule).map((x) => x.key);
const ALL_DOCS = (cols: Record<string, string[]>): Descriptions => parseDescriptions(JSON.stringify(Object.fromEntries(Object.entries(cols).map(([t, c]) => [t, { description: 'x', columns: Object.fromEntries(c.map((n) => [n, 'x'])) }]))));

describe('no-primary-key', () => {
  test('flags a table with no primary key', () => assert.deepEqual(only(run(['CREATE TABLE t (a)']), 'no-primary-key'), ['t']));
  test('accepts an integer primary key', () => assert.deepEqual(only(run(['CREATE TABLE t (id INTEGER PRIMARY KEY)']), 'no-primary-key'), []));
  test('accepts a text primary key', () => assert.deepEqual(only(run(['CREATE TABLE t (k TEXT PRIMARY KEY)']), 'no-primary-key'), []));
  test('accepts a composite primary key', () => assert.deepEqual(only(run(['CREATE TABLE t (a, b, PRIMARY KEY (a, b))']), 'no-primary-key'), []));
  test('accepts a WITHOUT ROWID table', () => assert.deepEqual(only(run(['CREATE TABLE t (k TEXT PRIMARY KEY) WITHOUT ROWID']), 'no-primary-key'), []));
  test('does not ask a view for one', () => assert.deepEqual(only(run(['CREATE TABLE t (id INTEGER PRIMARY KEY)', 'CREATE VIEW v AS SELECT id FROM t']), 'no-primary-key'), []));
  test('a composite primary key does not need its first column to be position 1 in table order', () => assert.deepEqual(only(run(['CREATE TABLE t (a, b, PRIMARY KEY (b, a))']), 'no-primary-key'), []));
  test('a unique index is not a primary key', () => assert.deepEqual(only(run(['CREATE TABLE t (a UNIQUE)']), 'no-primary-key'), ['t']));
  test('flags each table with none, in name order', () => assert.deepEqual(only(run(['CREATE TABLE b (x)', 'CREATE TABLE a (x)']), 'no-primary-key'), ['a', 'b']));
});

describe('foreign-key-without-index', () => {
  const P = 'CREATE TABLE p (id INTEGER PRIMARY KEY)';
  test('flags a foreign key column with no index', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (id INTEGER PRIMARY KEY, p_id REFERENCES p (id))']), 'foreign-key-without-index'), ['c.p_id']));
  test('accepts a plain index on the column', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (id INTEGER PRIMARY KEY, p_id REFERENCES p (id))', 'CREATE INDEX i ON c (p_id)']), 'foreign-key-without-index'), []));
  test('accepts a unique index on the column', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (id INTEGER PRIMARY KEY, p_id UNIQUE REFERENCES p (id))']), 'foreign-key-without-index'), []));
  test('accepts a composite index that starts with the column', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (id INTEGER PRIMARY KEY, p_id REFERENCES p (id), d)', 'CREATE INDEX i ON c (p_id, d)']), 'foreign-key-without-index'), []));
  test('flags a composite index that has the column second', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (id INTEGER PRIMARY KEY, p_id REFERENCES p (id), d)', 'CREATE INDEX i ON c (d, p_id)']), 'foreign-key-without-index'), ['c.p_id']));
  test('accepts a key that is the whole primary key', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (p_id INTEGER PRIMARY KEY REFERENCES p (id))']), 'foreign-key-without-index'), []));
  test('accepts a key that starts the composite primary key', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (p_id REFERENCES p (id), n, PRIMARY KEY (p_id, n))']), 'foreign-key-without-index'), []));
  test('flags a key that is only the second column of the primary key', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (n, p_id REFERENCES p (id), PRIMARY KEY (n, p_id))']), 'foreign-key-without-index'), ['c.p_id']));
  test('accepts a two-column key covered by a two-column index in either order', () => assert.deepEqual(only(run(['CREATE TABLE p (a, b, PRIMARY KEY (a, b))', 'CREATE TABLE c (x, y, FOREIGN KEY (x, y) REFERENCES p (a, b))', 'CREATE INDEX i ON c (y, x)']), 'foreign-key-without-index'), []));
  test('flags a two-column key covered only by an index on the first column', () => assert.deepEqual(only(run(['CREATE TABLE p (a, b, PRIMARY KEY (a, b))', 'CREATE TABLE c (x, y, FOREIGN KEY (x, y) REFERENCES p (a, b))', 'CREATE INDEX i ON c (x)']), 'foreign-key-without-index'), ['c.x,y']));
  test('a partial index does not count', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (id INTEGER PRIMARY KEY, p_id REFERENCES p (id), z)', 'CREATE INDEX i ON c (p_id) WHERE z > 0']), 'foreign-key-without-index'), ['c.p_id']));
  test('accepts a self reference with an index', () => assert.deepEqual(only(run(['CREATE TABLE e (id INTEGER PRIMARY KEY, boss REFERENCES e (id))', 'CREATE INDEX i ON e (boss)']), 'foreign-key-without-index'), []));
  test('flags a self reference without one', () => assert.deepEqual(only(run(['CREATE TABLE e (id INTEGER PRIMARY KEY, boss REFERENCES e (id))']), 'foreign-key-without-index'), ['e.boss']));
  test('matches column names without regard to letter case', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (id INTEGER PRIMARY KEY, P_ID REFERENCES p (id))', 'CREATE INDEX i ON c (p_id)']), 'foreign-key-without-index'), []));
  test('two keys, one indexed, one not', () => assert.deepEqual(only(run([P, 'CREATE TABLE c (id INTEGER PRIMARY KEY, a REFERENCES p (id), b REFERENCES p (id))', 'CREATE INDEX i ON c (a)']), 'foreign-key-without-index'), ['c.b']));
});

describe('foreign-key-to-missing-table', () => {
  test('flags a key to a table that is not there', () => assert.deepEqual(only(run(['CREATE TABLE c (x REFERENCES ghosts (id))']), 'foreign-key-to-missing-table'), ['c.x']));
  test('accepts a key to a table that is there', () => assert.deepEqual(only(run(['CREATE TABLE p (id PRIMARY KEY)', 'CREATE TABLE c (x REFERENCES p (id))']), 'foreign-key-to-missing-table'), []));
  test('does not call a key to a view missing, because the name exists', () => assert.equal(only(run(['CREATE TABLE t (id PRIMARY KEY)', 'CREATE VIEW v AS SELECT id FROM t', 'CREATE TABLE c (x REFERENCES v (id))']), 'foreign-key-to-missing-table').length, 0));
  test('accepts a self reference', () => assert.deepEqual(only(run(['CREATE TABLE e (id PRIMARY KEY, b REFERENCES e (id))']), 'foreign-key-to-missing-table'), []));
  test('names a composite key with all its columns', () => assert.deepEqual(only(run(['CREATE TABLE c (x, y, FOREIGN KEY (x, y) REFERENCES ghosts (a, b))']), 'foreign-key-to-missing-table'), ['c.x,y']));
});

describe('documentation rules', () => {
  test('flags a table with no description', () => assert.deepEqual(only(run(['CREATE TABLE t (a)']), 'undocumented-table'), ['t']));
  test('flags a column with no description', () => assert.deepEqual(only(run(['CREATE TABLE t (a, b)'], { descriptions: parseDescriptions('{"t":{"description":"x","columns":{"a":"x"}}}') }), 'undocumented-column'), ['t.b']));
  test('flags every column when there is no descriptions file at all', () => assert.deepEqual(only(run(['CREATE TABLE t (a, b)']), 'undocumented-column'), ['t.a', 't.b']));
  test('accepts a fully described table', () => assert.deepEqual(run(['CREATE TABLE t (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ t: ['a'] }) }), []));
  test('also asks a view for descriptions', () => assert.deepEqual(only(run(['CREATE TABLE t (a PRIMARY KEY)', 'CREATE VIEW v AS SELECT a FROM t'], { descriptions: ALL_DOCS({ t: ['a'] }) }), 'undocumented-table'), ['v']));
  test('flags a described table that no longer exists', () => assert.deepEqual(only(run(['CREATE TABLE t (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ t: ['a'], gone: ['x'] }) }), 'stale-description'), ['gone']));
  test('flags a described column that no longer exists', () => assert.deepEqual(only(run(['CREATE TABLE t (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ t: ['a', 'old'] }) }), 'stale-description'), ['t.old']));
  test('a table called constructor is not confused with an inherited name', () => assert.deepEqual(only(run(['CREATE TABLE "constructor" (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ constructor: ['a'] }) }), 'undocumented-table'), []));
  test('a table with capital letters is described by its exact name', () => assert.deepEqual(only(run(['CREATE TABLE "Orders" (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ Orders: ['a'] }) }), 'undocumented-table'), []));
  test('a description under another letter case still counts, as SQLite sees the same table', () => {
    const f = run(['CREATE TABLE "Orders" (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ orders: ['a'] }) });
    assert.deepEqual([only(f, 'undocumented-table'), only(f, 'undocumented-column'), only(f, 'stale-description')], [[], [], []]);
  });
  test('Customers in the file matches customers in the database', () => assert.deepEqual(run(['CREATE TABLE customers (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ Customers: ['a'] }) }), []));
  test('a column described as Email matches the column email', () => assert.deepEqual(only(run(['CREATE TABLE t (id PRIMARY KEY, email)'], { descriptions: ALL_DOCS({ t: ['ID', 'Email'] }), mask: ['email'] }), 'undocumented-column'), []));
  test('a column described as Email is not reported as a stale description', () => assert.deepEqual(only(run(['CREATE TABLE t (id PRIMARY KEY, email)'], { descriptions: ALL_DOCS({ t: ['ID', 'Email'] }) }), 'stale-description'), []));
  test('a real mismatch still reports a stale table, in the name as written', () => assert.deepEqual(only(run(['CREATE TABLE t (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ t: ['a'], Orderz: ['x'] }) }), 'stale-description'), ['Orderz']));
  test('a real mismatch still reports a stale column, in the name as written', () => assert.deepEqual(only(run(['CREATE TABLE t (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ T: ['a', 'Gone'] }) }), 'stale-description'), ['T.Gone']));
  test('letter case folding is only A to Z, as in SQLite', () => assert.deepEqual(only(run(['CREATE TABLE "École" (a PRIMARY KEY)'], { descriptions: ALL_DOCS({ école: ['a'] }) }), 'stale-description'), ['école']));
  test('a column called __proto__ can be described', () => assert.deepEqual(only(run(['CREATE TABLE t ("__proto__" PRIMARY KEY)'], { descriptions: ALL_DOCS({ t: ['__proto__'] }) }), 'undocumented-column'), []));
});

describe('unmasked-sensitive-column', () => {
  test('flags an email column that is not masked', () => assert.deepEqual(only(run(['CREATE TABLE t (email)']), 'unmasked-sensitive-column'), ['t.email']));
  test('does not flag it when it is masked by bare name', () => assert.deepEqual(only(run(['CREATE TABLE t (email)'], { mask: ['email'] }), 'unmasked-sensitive-column'), []));
  test('does not flag it when it is masked as table.column', () => assert.deepEqual(only(run(['CREATE TABLE t (email)'], { mask: ['t.email'] }), 'unmasked-sensitive-column'), []));
  test('flags it when only another table is masked', () => assert.deepEqual(only(run(['CREATE TABLE t (email)'], { mask: ['other.email'] }), 'unmasked-sensitive-column'), ['t.email']));
  test('flags phone, birthday and ssn in one table', () => assert.deepEqual(only(run(['CREATE TABLE t (phone, birthday, ssn, name)']), 'unmasked-sensitive-column'), ['t.birthday', 't.phone', 't.ssn']));
  test('flags a camelCase column', () => assert.deepEqual(only(run(['CREATE TABLE t (homePhone)']), 'unmasked-sensitive-column'), ['t.homePhone']));
  test('does not flag a harmless look-alike', () => assert.deepEqual(only(run(['CREATE TABLE t (telephony_notes, sinister, basin)']), 'unmasked-sensitive-column'), []));
  test('also checks the columns of a view', () => assert.deepEqual(only(run(['CREATE TABLE t (id PRIMARY KEY, email)', 'CREATE VIEW v AS SELECT email FROM t'], { mask: ['t.email'] }), 'unmasked-sensitive-column'), ['v.email']));
});

describe('the findings as a whole', () => {
  test('a clean database has none', () => assert.deepEqual(run(['CREATE TABLE t (id INTEGER PRIMARY KEY)'], { descriptions: ALL_DOCS({ t: ['id'] }) }), []));
  test('an empty database has none', () => assert.deepEqual(run([]), []));
  test('there are seven rules and each has a name', () => assert.equal(new Set(RULES).size, 7));
  test('findings are sorted by rule order, then key', () => {
    const f = run(['CREATE TABLE b (email)', 'CREATE TABLE a (phone)']);
    const order = f.map((x) => `${RULES.indexOf(x.rule)}:${x.key}`);
    assert.deepEqual(order, [...order].sort((x, y) => Number(x.split(':')[0]) - Number(y.split(':')[0]) || (x.split(':')[1] as string).localeCompare(y.split(':')[1] as string)));
  });
  test('every finding has a rule, a key, a table and a sentence', () => {
    for (const f of run(['CREATE TABLE a (phone, boss REFERENCES ghosts (id))'])) {
      assert.ok(RULES.includes(f.rule));
      assert.ok(f.key.startsWith('a'));
      assert.equal(f.table, 'a');
      assert.match(f.message, /\.$/);
    }
  });
  test('the same input gives the same findings', () => assert.deepEqual(run(['CREATE TABLE a (phone)']), run(['CREATE TABLE a (phone)'])));
});
