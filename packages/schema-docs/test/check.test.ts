import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { compareDictionaries, firstDifferentLine, formatDifference, normalizeLineEndings, parseBlocks, sameBytes, splitRow } from '../src/check.ts';
import { parseDescriptions, type Descriptions } from '../src/config.ts';
import { renderMarkdown } from '../src/markdown.ts';
import { dictOf, SHOP } from './helpers.ts';

const DESC = parseDescriptions('{"customers":{"description":"People.","columns":{"id":"The id.","name":"The name.","email":"The address."}},"orders":{"description":"Orders.","columns":{"id":"The order.","customer_id":"Who.","total":"How much."}}}');
const make = (statements: string[], descriptions: Descriptions = DESC): string => renderMarkdown(dictOf(statements, { descriptions }));
const base = make(SHOP);
const keys = (saved: string, fresh: string): string[] => compareDictionaries(saved, fresh).map((d) => d.key);

describe('bytes and line endings', () => {
  test('identical text has no differences', () => assert.deepEqual(compareDictionaries(base, base), []));
  test('CRLF text is the same bytes as LF text', () => assert.equal(sameBytes(Buffer.from(base.replaceAll('\n', '\r\n')), Buffer.from(base)), true));
  test('a lone carriage return is not forgiven', () => assert.equal(sameBytes(Buffer.from('a\rb'), Buffer.from('ab')), false));
  test('a trailing space is not forgiven', () => assert.equal(sameBytes(Buffer.from('a \n'), Buffer.from('a\n')), false));
  test('a missing final newline is not forgiven', () => assert.equal(sameBytes(Buffer.from('a'), Buffer.from('a\n')), false));
  test('a byte order mark is not forgiven', () => assert.equal(sameBytes(Buffer.from('\uFEFFa'), Buffer.from('a')), false));
  test('a change of letter case is not forgiven', () => assert.equal(sameBytes(Buffer.from('Abc'), Buffer.from('abc')), false));
  test('a different character is found', () => assert.equal(sameBytes(Buffer.from('abc'), Buffer.from('abd')), false));
  test('normalizing leaves text with no CRLF alone', () => assert.equal(normalizeLineEndings(Buffer.from('a\nb\n')).toString(), 'a\nb\n'));
  test('normalizing handles an empty buffer', () => assert.equal(normalizeLineEndings(Buffer.alloc(0)).length, 0));
  test('the CRLF copy of a real dictionary compares with no differences', () => assert.deepEqual(compareDictionaries(base.replaceAll('\n', '\r\n'), base), []));
  test('firstDifferentLine finds the line, counting from 1', () => assert.equal(firstDifferentLine('a\nb\nc', 'a\nX\nc'), 2));
  test('firstDifferentLine is 0 for equal text', () => assert.equal(firstDifferentLine('a\nb', 'a\r\nb'), 0));
  test('firstDifferentLine sees an added last line', () => assert.equal(firstDifferentLine('a', 'a\nb'), 2));
});

describe('splitting a row', () => {
  test('splits plain cells', () => assert.deepEqual(splitRow('| a | b | c |'), ['a', 'b', 'c']));
  test('keeps an escaped pipe inside its cell', () => assert.deepEqual(splitRow('| a\\|b | c |'), ['a\\|b', 'c']));
  test('keeps an escaped backslash before a real separator', () => assert.deepEqual(splitRow('| a\\\\ | c |'), ['a\\\\', 'c']));
  test('keeps empty cells', () => assert.deepEqual(splitRow('| a |  |  | d |'), ['a', '', '', 'd']));
  test('handles a single cell', () => assert.deepEqual(splitRow('| a |'), ['a']));
});

describe('parsing blocks', () => {
  test('finds the global sections and one block per table section', () => {
    const b = parseBlocks(base);
    assert.deepEqual(b.filter((x) => x.table === null).map((x) => x.section), ['Title', 'Overview', 'Relationships', 'Tables']);
    assert.deepEqual([...new Set(b.filter((x) => x.table !== null).map((x) => x.table))], ['customers', 'orders']);
  });
  test('a heading inside the diagram fence is not a heading', () => {
    const b = parseBlocks('# T\n\n## Relationships\n\n```text\n### fake\n```\n\n## Tables\n');
    assert.equal(b.some((x) => x.table === 'fake'), false);
  });
});

describe('what the check reports', () => {
  test('a new table is reported as added', () => assert.deepEqual(keys(base, make([...SHOP, 'CREATE TABLE extra (a)'])).filter((k) => k === 'extra'), ['extra']));
  test('an added table says it is in the database but not the checked-in file', () => assert.match(compareDictionaries(base, make([...SHOP, 'CREATE TABLE extra (a)'])).find((d) => d.key === 'extra')?.summary ?? '', /in the database but not in the checked-in file/));
  test('a removed table is reported as removed', () => assert.deepEqual(compareDictionaries(make([...SHOP, 'CREATE TABLE extra (a)']), base).filter((d) => d.key === 'extra').map((d) => d.kind), ['removed']));
  test('a renamed column is reported as renamed, with both names', () => {
    const fresh = make(['CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, mail TEXT)', ...SHOP.slice(1, 3), 'CREATE TABLE zz (a)'].filter((x) => !x.startsWith('CREATE TABLE zz')), parseDescriptions('{"customers":{"description":"People.","columns":{"id":"The id.","name":"The name.","mail":"The address."}},"orders":{"description":"Orders.","columns":{"id":"The order.","customer_id":"Who.","total":"How much."}}}'));
    const d = compareDictionaries(base, fresh).find((x) => x.kind === 'renamed');
    assert.match(d?.summary ?? '', /column email was renamed mail/);
  });
  test('a changed type is reported with both types', () => {
    const fresh = make(SHOP.map((s) => s.replace('total REAL', 'total TEXT')));
    const d = compareDictionaries(base, fresh).find((x) => x.name === 'total');
    assert.match(d?.summary ?? '', /Type: REAL -> TEXT/);
    assert.equal(d?.kind, 'changed');
  });
  test('a removed index is reported as removed', () => {
    const d = compareDictionaries(base, make(SHOP.filter((s) => !s.startsWith('CREATE INDEX')))).find((x) => x.section === 'Indexes');
    assert.deepEqual([d?.kind, d?.name, d?.key], ['removed', 'idx_orders_customer', 'orders / Indexes / idx_orders_customer']);
  });
  test('an added index is reported as added', () => {
    const d = compareDictionaries(base, make([...SHOP, 'CREATE INDEX extra_idx ON orders (total)'])).find((x) => x.name === 'extra_idx');
    assert.equal(d?.kind, 'added');
  });
  test('a description that goes missing is flagged with a hint', () => {
    const fresh = make(SHOP, parseDescriptions('{"customers":{"description":"People.","columns":{"id":"The id.","name":"The name."}},"orders":{"description":"Orders.","columns":{"id":"The order.","customer_id":"Who.","total":"How much."}}}'));
    const d = compareDictionaries(base, fresh).find((x) => x.name === 'email');
    assert.equal(d?.hint, 'description now missing');
    assert.match(formatDifference(d as NonNullable<typeof d>), /\[description now missing\]$/);
  });
  test('a description that appears is flagged with a hint', () => {
    const d = compareDictionaries(make(SHOP, parseDescriptions('{}')), base).find((x) => x.name === 'email');
    assert.equal(d?.hint, 'description added');
  });
  test('a changed table description is reported under Details', () => {
    const fresh = make(SHOP, parseDescriptions('{"customers":{"description":"Someone else.","columns":{"id":"The id.","name":"The name.","email":"The address."}},"orders":{"description":"Orders.","columns":{"id":"The order.","customer_id":"Who.","total":"How much."}}}'));
    assert.deepEqual(keys(base, fresh).filter((k) => k.includes('Details')), ['customers / Details / Description']);
  });
  test('a table that loses its description is flagged with a hint', () => {
    const fresh = make(SHOP, parseDescriptions('{"customers":{"columns":{"id":"The id.","name":"The name.","email":"The address."}},"orders":{"description":"Orders.","columns":{"id":"The order.","customer_id":"Who.","total":"How much."}}}'));
    assert.equal(compareDictionaries(base, fresh).find((x) => x.key === 'customers / Details / Description')?.hint, 'description now missing');
  });
  test('a changed NOT NULL is reported as a change of Required', () => {
    const d = compareDictionaries(base, make(SHOP.map((s) => s.replace('name TEXT NOT NULL', 'name TEXT')))).find((x) => x.name === 'name');
    assert.match(d?.summary ?? '', /Required: Yes -> No/);
  });
  test('a changed default is reported as a change of Default', () => {
    const d = compareDictionaries(base, make(SHOP.map((s) => s.replace('total REAL', 'total REAL DEFAULT 0')))).find((x) => x.name === 'total');
    assert.match(d?.summary ?? '', /Default: \(blank\) -> 0/);
  });
  test('a changed foreign key action is reported under Foreign Keys', () => {
    const d = compareDictionaries(base, make(SHOP.map((s) => s.replace('REFERENCES customers (id)', 'REFERENCES customers (id) ON DELETE CASCADE')))).find((x) => x.section === 'Foreign Keys');
    assert.match(d?.summary ?? '', /On Delete: NO ACTION -> CASCADE/);
  });
  test('changed sample rows are reported once per table', () => {
    const fresh = make([...SHOP, "INSERT INTO customers VALUES (3, 'Cleo', NULL)"].map((s) => s));
    assert.deepEqual(keys(base, fresh), ['customers / Sample Rows']);
  });
  test('a change in the table heading counts changes the Overview too', () => assert.ok(keys(base, make([...SHOP, 'CREATE TABLE extra (a)'])).includes('Overview')));
  test('relationships that changed are reported', () => assert.ok(keys(base, make(SHOP.map((s) => s.replace(' REFERENCES customers (id)', '')))).includes('Relationships')));
  test('a changed title is reported', () => assert.deepEqual(keys(base, base.replace('# Data Dictionary: test', '# Data Dictionary: other')), ['Title']));
  test('a column added to a table is reported as added', () => {
    const d = compareDictionaries(base, make([...SHOP, 'ALTER TABLE orders ADD COLUMN extra TEXT'])).find((x) => x.name === 'extra');
    assert.equal(d?.kind, 'added');
  });
  test('a reordered column is not hidden: the sample header changes', () => assert.ok(keys(base, make([...SHOP, 'ALTER TABLE orders ADD COLUMN extra TEXT'])).includes('orders / Sample Rows')));
  test('every difference has a key, a kind and a readable line', () => {
    for (const d of compareDictionaries(base, make([...SHOP, 'CREATE TABLE extra (a)', 'CREATE INDEX x ON orders (total)']))) {
      assert.ok(d.key.length > 0);
      assert.ok(['added', 'removed', 'changed', 'renamed'].includes(d.kind));
      assert.ok(formatDifference(d).startsWith('  '));
    }
  });
  test('the difference list has no duplicates', () => {
    const k = keys(base, make([...SHOP, 'CREATE TABLE extra (a)']));
    assert.equal(new Set(k).size, k.length);
  });
  test('two columns renamed at once are not both called renames of each other when their types differ', () => {
    const fresh = make(SHOP.map((s) => s.replace('total REAL', 'sum_total INTEGER')));
    assert.ok(compareDictionaries(base, fresh).every((d) => d.kind !== 'renamed'));
  });
  test('a long value in a difference is shortened', () => {
    const longDesc = parseDescriptions(JSON.stringify({ customers: { description: 'x'.repeat(250) } }));
    const d = compareDictionaries(make(SHOP, longDesc), make(SHOP, parseDescriptions('{}'))).find((x) => x.key === 'customers / Details / Description');
    assert.ok((d?.summary.length ?? 0) < 200);
  });
  test('a hostile name in a difference shows as an escape, on one line', () => {
    const fresh = make([...SHOP, 'CREATE TABLE "x\ny" (a)']);
    for (const d of compareDictionaries(base, fresh)) assert.doesNotMatch(formatDifference(d), /\n./);
  });
});
