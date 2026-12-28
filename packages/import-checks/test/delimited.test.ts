import { test } from 'node:test';
import assert from 'node:assert/strict';
import { delimiterFor, parseDelimited } from '../src/delimited.ts';
import { validateText } from '../src/validate.ts';
import { fired, specOf } from './helpers.ts';

const fields = (text: string, d = '\t') => parseDelimited(text, d).map((r) => r.fields);

test('a tab-delimited file splits on tabs', () => {
  assert.deepEqual(fields('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
});
test('a comma-delimited file splits on commas', () => {
  assert.deepEqual(fields('a,b\n1,2', ','), [['a', 'b'], ['1', '2']]);
});
test('a byte order mark is dropped', () => {
  assert.deepEqual(fields('\uFEFFa\tb\n1\t2')[0], ['a', 'b']);
});
test('CRLF line ends give the same rows as LF', () => {
  assert.deepEqual(fields('a\tb\r\n1\t2\r\n'), fields('a\tb\n1\t2\n'));
});
test('a lone CR also ends a line', () => {
  assert.deepEqual(fields('a\tb\r1\t2'), [['a', 'b'], ['1', '2']]);
});
test('no final line end is fine and a final line end adds no row', () => {
  assert.equal(fields('a\tb\n1\t2').length, 2);
  assert.equal(fields('a\tb\n1\t2\n').length, 2);
});
test('a quoted field may hold a comma', () => {
  assert.deepEqual(fields('a,b\n"x,y",2', ',')[1], ['x,y', '2']);
});
test('a quoted field may hold a tab', () => {
  assert.deepEqual(fields('a\tb\n"x\ty"\t2')[1], ['x\ty', '2']);
});
test('a doubled quote inside quotes is one quote', () => {
  assert.deepEqual(fields('a\n"say ""hi"""')[1], ['say "hi"']);
});
test('a quoted field may hold a line break, and later rows keep their true line numbers', () => {
  const recs = parseDelimited('a,b\n"x\ny",2\nlast,3', ',');
  assert.deepEqual(recs.map((r) => r.line), [1, 2, 4]);
  assert.equal(recs[1]?.fields[0], 'x\ny');
});
test('a quote in the middle of a field is an ordinary character', () => {
  assert.deepEqual(fields('a\tb\n5" pipe\t2')[1], ['5" pipe', '2']);
});
test('a quote that never closes is flagged on its record and does not throw', () => {
  const recs = parseDelimited('a,b\n"open,2\nmore', ',');
  assert.equal(recs.length, 2);
  assert.equal(recs[1]?.unclosedQuote, true);
});
test('blank lines are skipped but still counted in line numbers', () => {
  const recs = parseDelimited('a\tb\n\n1\t2\n   \n3\t4\n', '\t');
  assert.deepEqual(recs.map((r) => r.line), [1, 3, 5]);
});
test('a line of only delimiters is a row of empty fields, not a blank line', () => {
  assert.deepEqual(fields('a\tb\n\t')[1], ['', '']);
});
test('an empty file has no records', () => {
  assert.deepEqual(parseDelimited('', '\t'), []);
  assert.deepEqual(parseDelimited('\uFEFF', '\t'), []);
});
test('trailing empty fields are kept', () => {
  assert.deepEqual(fields('a\tb\tc\n1\t\t')[1], ['1', '', '']);
});

test('the delimiter follows the file extension', () => {
  assert.equal(delimiterFor('x.tsv'), '\t');
  assert.equal(delimiterFor('x.txt'), '\t');
  assert.equal(delimiterFor('x.csv'), ',');
  assert.equal(delimiterFor('X.CSV'), ',');
});
test('--delimiter overrides the extension', () => {
  assert.equal(delimiterFor('x.csv', 'tab'), '\t');
  assert.equal(delimiterFor('x.tsv', 'comma'), ',');
  assert.equal(delimiterFor('x.dat', ';'), ';');
});
test('an unknown extension with no override is an error that says what to do', () => {
  assert.throws(() => delimiterFor('x.dat'), /--delimiter/);
  assert.throws(() => delimiterFor('x.csv', 'ab'), /not one character/);
});

const two = specOf({ name: 'a', required: true }, { name: 'b', required: true });
test('too few columns is a row problem, not a crash', () => {
  const r = validateText('a\tb\n1', two, '\t', new Map());
  assert.deepEqual(fired(r), ['2:columns']);
  assert.equal(r.errors[0]?.problem, 'The row has 1 column but the spec has 2.');
});
test('too many columns is a row problem, not a crash', () => {
  const r = validateText('a\tb\n1\t2\t3', two, '\t', new Map());
  assert.equal(r.errors[0]?.problem, 'The row has 3 columns but the spec has 2.');
});
test('a ragged row is not also checked cell by cell', () => {
  const r = validateText('a\tb\n\t', two, '\t', new Map());
  assert.deepEqual(fired(r), ['2:required', '2:required']);
  const short = validateText('a\tb\n', two, '\t', new Map());
  assert.deepEqual(fired(short), []);
});
test('an unclosed quote is reported as a row problem', () => {
  const r = validateText('a\tb\n"oops\t2', two, '\t', new Map());
  assert.deepEqual(fired(r), ['2:quote']);
});
test('a file with a BOM, CRLF, quoted tabs and blank lines is checked as one file', () => {
  const text = '\uFEFFa\tb\r\n\r\n"x\ty"\t2\r\n\r\n\t3\r\n';
  const r = validateText(text, two, '\t', new Map());
  assert.equal(r.rows, 2);
  assert.deepEqual(fired(r), ['5:required']);
});
test('an empty file is a file error', () => {
  assert.throws(() => validateText('', two, '\t', new Map()), /no header line/);
});
test('a header-only file has zero rows and no problems', () => {
  const r = validateText('a\tb\n', two, '\t', new Map());
  assert.equal(r.rows, 0);
  assert.deepEqual(r.errors, []);
});
test('a header that does not match the spec stops the check', () => {
  assert.throws(() => validateText('a\tc\n1\t2', two, '\t', new Map()), /header line does not match/);
});
test('a file over the row limit is refused', () => {
  const text = `a\tb\n${'1\t2\n'.repeat(50_001)}`;
  assert.throws(() => validateText(text, two, '\t', new Map()), /limit is 50000/);
});
test('a file at the row limit is checked', () => {
  const text = `a\tb\n${'1\t2\n'.repeat(50_000)}`;
  assert.equal(validateText(text, two, '\t', new Map()).rows, 50_000);
});
