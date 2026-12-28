import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTable, showData, summarize, toJson } from '../src/report.ts';
import { validateText } from '../src/validate.ts';
import { specOf } from './helpers.ts';

const spec = specOf({ name: 'code', required: true, maxLength: 4 }, { name: 'qty', type: 'integer', min: 1 });
const FIXTURE = 'code\tqty\nAB\t2\n\t3\nTOOLONG\t0\nCD\tx\n';
const result = () => validateText(FIXTURE, spec, '\t', new Map());

test('the console table has the exact text, with the summary under it', () => {
  const expected = [
    'Row  Data     Problem',
    '---  -------  -------',
    '3    (empty)  Column "code" is required but is empty.',
    '4    TOOLONG  Column "code" is longer than 4 characters.',
    '4    0        Column "qty" must be at least 1.',
    '5    x        Column "qty" must be a whole number.',
    '',
    'Checked 4 rows against "Test Spec": 4 problems.',
    '  required: 1',
    '  maxLength: 1',
    '  integer: 1',
    '  min: 1',
  ].join('\n');
  assert.equal(formatTable(result(), 'Test Spec'), expected);
});
test('a clean file prints only the summary line', () => {
  const r = validateText('code\tqty\nAB\t2', spec, '\t', new Map());
  assert.equal(formatTable(r, 'Test Spec'), 'Checked 1 row against "Test Spec": 0 problems.');
});
test('one problem is singular', () => {
  const r = validateText('code\tqty\nAB\t0', spec, '\t', new Map());
  assert.match(formatTable(r, 'S'), /: 1 problem\.\n/);
});
test('the JSON report has the documented shape', () => {
  const json = toJson(result(), 'in.tsv', 'Test Spec');
  assert.deepEqual(Object.keys(json), ['file', 'spec', 'rows', 'errors', 'summary']);
  assert.equal(json.file, 'in.tsv');
  assert.equal(json.spec, 'Test Spec');
  assert.equal(json.rows, 4);
  assert.deepEqual(Object.keys(json.errors[0] ?? {}), ['row', 'column', 'value', 'rule', 'problem']);
  assert.deepEqual(json.errors[1], { row: 4, column: 'code', value: 'TOOLONG', rule: 'maxLength', problem: 'Column "code" is longer than 4 characters.' });
  assert.deepEqual(json.summary, { rows: 4, errors: 4, byRule: { required: 1, maxLength: 1, integer: 1, min: 1 } });
});
test('the JSON report survives a round trip through text', () => {
  const json = toJson(result(), 'in.tsv', 'Test Spec');
  assert.deepEqual(JSON.parse(JSON.stringify(json)), json);
});
test('the JSON report keeps the full value; only the table cuts it short', () => {
  const long = 'x'.repeat(50);
  const s = specOf({ name: 'a', maxLength: 5 }, { name: 'b' });
  const r = validateText(`a\tb\n${long}\tz`, s, '\t', new Map());
  assert.equal(toJson(r, 'f', 'S').errors[0]?.value, long);
  assert.match(formatTable(r, 'S'), /x{29}\u2026/);
});

test('Data shows (empty) for blank values', () => {
  assert.equal(showData(''), '(empty)');
  assert.equal(showData('   '), '(empty)');
});
test('Data keeps a value of exactly 30 characters whole', () => {
  assert.equal(showData('a'.repeat(30)), 'a'.repeat(30));
});
test('Data cuts 31 characters to 30, the last being an ellipsis', () => {
  const shown = showData('a'.repeat(31));
  assert.equal(shown.length, 30);
  assert.equal(shown, `${'a'.repeat(29)}\u2026`);
});
test('Data turns tabs and line breaks into spaces so a row stays on one line', () => {
  assert.equal(showData('a\tb\nc'), 'a b c');
});

test('--max-errors hides the rest and says how many', () => {
  const text = formatTable(result(), 'Test Spec', 2);
  assert.match(text, /Showing the first 2 of 4 problems; 2 hidden\./);
  assert.equal(text.split('\n').filter((l) => /^\d/.test(l)).length, 2);
});
test('nothing is hidden when the cap equals the number of problems', () => {
  assert.doesNotMatch(formatTable(result(), 'Test Spec', 4), /hidden/);
});
test('the summary still counts every problem when some are hidden', () => {
  assert.match(formatTable(result(), 'Test Spec', 1), /: 4 problems\./);
});
test('summarize counts by rule in the fixed rule order', () => {
  assert.deepEqual(Object.keys(summarize(result()).byRule), ['required', 'maxLength', 'integer', 'min']);
});
test('the table columns line up when a Row number is wide', () => {
  const s = specOf({ name: 'a', required: true }, { name: 'b' });
  const text = `a\tb\n${'x\ty\n'.repeat(98)}\ty\n`;
  const lines = formatTable(validateText(text, s, '\t', new Map()), 'S').split('\n');
  assert.equal(lines[0], 'Row  Data     Problem');
  assert.ok(lines[2]?.startsWith('100  (empty)  '));
});
