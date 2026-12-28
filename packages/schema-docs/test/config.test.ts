import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DEFAULT_CONFIG, findColumn, findTable, parseConfig, parseDescriptions } from '../src/config.ts';
import { SchemaError } from '../src/meta.ts';

const bad = (fn: () => unknown, re: RegExp): void => assert.throws(fn, (e: Error) => e instanceof SchemaError && re.test(e.message));

describe('the settings file', () => {
  test('an empty object gives the defaults', () => assert.deepEqual(parseConfig('{}'), DEFAULT_CONFIG));
  test('the defaults are 3 rows and 40 characters', () => assert.deepEqual([DEFAULT_CONFIG.sampleRows, DEFAULT_CONFIG.maxCellLength], [3, 40]));
  test('reads the mask list', () => assert.deepEqual(parseConfig('{"mask":["email","phone"]}').mask, ['email', 'phone']));
  test('trims and de-duplicates mask entries', () => assert.deepEqual(parseConfig('{"mask":[" email ","email"]}').mask, ['email']));
  test('reads sample_rows', () => assert.equal(parseConfig('{"sample_rows":7}').sampleRows, 7));
  test('reads max_cell_length', () => assert.equal(parseConfig('{"max_cell_length":80}').maxCellLength, 80));
  test('allows sample_rows 0 for a structure-only dictionary', () => assert.equal(parseConfig('{"sample_rows":0}').sampleRows, 0));
  test('allows the top of the range, 50 rows and 500 characters', () => assert.deepEqual([parseConfig('{"sample_rows":50}').sampleRows, parseConfig('{"max_cell_length":500}').maxCellLength], [50, 500]));
  test('allows a byte order mark at the start', () => assert.deepEqual(parseConfig('\uFEFF{"mask":["a"]}').mask, ['a']));
  const refused: Array<[string, string, RegExp]> = [
    ['text that is not JSON', 'nope', /not valid JSON/],
    ['an empty file', '', /not valid JSON/],
    ['an array', '[]', /must be a JSON object/],
    ['null', 'null', /must be a JSON object/],
    ['a number', '5', /must be a JSON object/],
    ['an unknown key', '{"masks":[]}', /unknown setting "masks"/],
    ['the inherited name constructor', '{"constructor":1}', /unknown setting "constructor"/],
    ['the inherited name __proto__', '{"__proto__":{"mask":["x"]}}', /unknown setting "__proto__"/],
    ['the inherited name toString', '{"toString":1}', /unknown setting "toString"/],
    ['a mask that is not a list', '{"mask":"email"}', /list of column names/],
    ['a mask entry that is a number', '{"mask":[5]}', /every mask entry/],
    ['a blank mask entry', '{"mask":["  "]}', /every mask entry/],
    ['a mask entry that is too long', `{"mask":["${'x'.repeat(301)}"]}`, /every mask entry/],
    ['too many mask entries', `{"mask":${JSON.stringify(Array.from({ length: 501 }, (_, i) => `c${i}`))}}`, /more than 500/],
    ['sample_rows of 51', '{"sample_rows":51}', /sample_rows must be a whole number from 0 to 50/],
    ['negative sample_rows', '{"sample_rows":-1}', /sample_rows/],
    ['fractional sample_rows', '{"sample_rows":2.5}', /sample_rows/],
    ['sample_rows as text', '{"sample_rows":"3"}', /sample_rows/],
    ['max_cell_length of 4', '{"max_cell_length":4}', /max_cell_length/],
    ['max_cell_length of 501', '{"max_cell_length":501}', /max_cell_length/],
  ];
  for (const [name, text, re] of refused) test(`refuses ${name}`, () => bad(() => parseConfig(text), re));
  test('the message names the file it was given', () => bad(() => parseConfig('nope', 'the config x.json'), /the config x\.json is not valid JSON/));
  test('a config without a mask key does not see an inherited one', () => assert.deepEqual(parseConfig('{"sample_rows":1}').mask, []));
  test('parsing twice does not share the mask list', () => {
    const a = parseConfig('{}');
    a.mask.push('x');
    assert.deepEqual(parseConfig('{}').mask, []);
  });
});

describe('the descriptions file', () => {
  test('reads a table and a column description', () => {
    const d = parseDescriptions('{"orders":{"description":"Orders.","columns":{"id":"The id."}}}');
    assert.deepEqual([d.get('orders')?.description, d.get('orders')?.columns.get('id')], ['Orders.', 'The id.']);
  });
  test('an empty object is no descriptions', () => assert.equal(parseDescriptions('{}').size, 0));
  test('a table with only columns has no table description', () => assert.equal(parseDescriptions('{"t":{"columns":{"a":"x"}}}').get('t')?.description, null));
  test('a table with only a description has no column descriptions', () => assert.equal(parseDescriptions('{"t":{"description":"x"}}').get('t')?.columns.size, 0));
  test('trims whitespace', () => assert.equal(parseDescriptions('{"t":{"description":"  x  "}}').get('t')?.description, 'x'));
  test('a table called constructor is just a name', () => assert.equal(parseDescriptions('{"constructor":{"description":"x"}}').get('constructor')?.description, 'x'));
  test('a table called __proto__ is just a name', () => assert.equal(parseDescriptions('{"__proto__":{"description":"x"}}').get('__proto__')?.description, 'x'));
  test('a column called toString is just a name', () => assert.equal(parseDescriptions('{"t":{"columns":{"toString":"x"}}}').get('t')?.columns.get('toString'), 'x'));
  test('an unknown table is not found by an inherited name', () => assert.equal(parseDescriptions('{}').get('constructor'), undefined));
  test('keeps unicode', () => assert.equal(parseDescriptions('{"t":{"description":"日本語 \u{1F6B2}"}}').get('t')?.description, '日本語 \u{1F6B2}'));
  test('allows exactly 300 characters', () => assert.equal(parseDescriptions(`{"t":{"description":"${'x'.repeat(300)}"}}`).get('t')?.description?.length, 300));
  const refused: Array<[string, string, RegExp]> = [
    ['text that is not JSON', 'x', /not valid JSON/],
    ['an array', '[]', /must be a JSON object/],
    ['an entry that is a string', '{"t":"x"}', /must be an object/],
    ['an entry that is null', '{"t":null}', /must be an object/],
    ['an unknown key in an entry', '{"t":{"descripton":"x"}}', /unknown key "descripton"/],
    ['an inherited name as a key in an entry', '{"t":{"constructor":"x"}}', /unknown key "constructor"/],
    ['a description that is a number', '{"t":{"description":5}}', /must be text/],
    ['a blank description', '{"t":{"description":"  "}}', /is blank/],
    ['a description with a newline', '{"t":{"description":"a\\nb"}}', /one line/],
    ['a description with a tab', '{"t":{"description":"a\\tb"}}', /one line/],
    ['a description with a line separator', '{"t":{"description":"a\\u2028b"}}', /one line/],
    ['a description of 301 characters', `{"t":{"description":"${'x'.repeat(301)}"}}`, /longer than 300/],
    ['columns that are a list', '{"t":{"columns":[]}}', /"columns" of "t" must be an object/],
    ['a column description that is blank', '{"t":{"columns":{"a":""}}}', /is blank/],
    ['a column description that is null', '{"t":{"columns":{"a":null}}}', /must be text/],
  ];
  for (const [name, text, re] of refused) test(`refuses ${name}`, () => bad(() => parseDescriptions(text), re));
  test('refuses two tables that differ only in letter case', () => bad(() => parseDescriptions('{"Orders":{},"orders":{}}'), /same table to SQLite/));
  test('refuses two columns that differ only in letter case', () => bad(() => parseDescriptions('{"t":{"columns":{"Id":"x","id":"y"}}}'), /same column to SQLite/));
  test('allows the same column name in two tables', () => assert.equal(parseDescriptions('{"a":{"columns":{"id":"x"}},"b":{"columns":{"id":"y"}}}').size, 2));
  test('findTable and findColumn ignore letter case', () => {
    const d = parseDescriptions('{"Customers":{"description":"P.","columns":{"Email":"E."}}}');
    assert.equal(findTable(d, 'customers')?.description, 'P.');
    assert.equal(findColumn(findTable(d, 'CUSTOMERS') as NonNullable<ReturnType<typeof findTable>>, 'email'), 'E.');
  });
  test('findTable does not see inherited names', () => assert.equal(findTable(parseDescriptions('{}'), 'constructor'), undefined));
  test('the message names the table and column', () => bad(() => parseDescriptions('{"orders":{"columns":{"id":""}}}'), /"orders\.id"/));
});
