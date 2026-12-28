import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRealDate, validateText } from '../src/validate.ts';
import { checkValues, fired, specOf } from './helpers.ts';

// Each rule on its own: a pass and a fail, and the edge on each side of the limit.

test('required: a value passes', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', required: true }, ['x'])), []);
});
test('required: an empty value fails', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', required: true }, ['x', ''])), ['3:required']);
});
test('required: whitespace only counts as empty', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', required: true }, ['   ', ' \t '])), ['2:required', '3:required']);
});
test('not required: an empty value is skipped by every other rule', () => {
  const col = { name: 'a', type: 'number', min: 5, maxLength: 1, oneOf: ['9'], notZero: true, unique: true };
  assert.deepEqual(fired(checkValues(col, ['', '', '  '])), []);
});

test('maxLength: exactly the limit passes', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', maxLength: 5 }, ['12345'])), []);
});
test('maxLength: one over fails', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', maxLength: 5 }, ['123456'])), ['2:maxLength']);
});
test('maxLength: counts characters after trimming the ends', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', maxLength: 5 }, ['  12345  '])), []);
});

test('number: whole, decimal, signed and leading-point values pass', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', type: 'number' }, ['5', '5.25', '-3', '+2', '.5', '0'])), []);
});
for (const bad of ['abc', '1e3', '1,5', '5.', '--1', '1 2', '$5', 'NaN', 'Infinity', '0x10', '1.2.3']) {
  test(`number: "${bad}" fails`, () => {
    assert.deepEqual(fired(checkValues({ name: 'a', type: 'number' }, [bad])), ['2:number']);
  });
}
test('number: a value too long for a number fails instead of becoming Infinity', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', type: 'number' }, ['9'.repeat(400)])), ['2:number']);
});
test('integer: whole numbers pass and a decimal fails', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', type: 'integer' }, ['7', '-7', '0', '7.0'])), ['5:integer']);
});

test('min and max are inclusive', () => {
  const col = { name: 'a', type: 'number', min: 1, max: 10 };
  assert.deepEqual(fired(checkValues(col, ['1', '10'])), []);
});
test('min: just under fails', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', type: 'number', min: 1 }, ['0.99'])), ['2:min']);
});
test('max: just over fails', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', type: 'number', max: 10 }, ['10.01'])), ['2:max']);
});
test('min and max work with negative bounds', () => {
  const col = { name: 'a', type: 'integer', min: -5, max: -1 };
  assert.deepEqual(fired(checkValues(col, ['-5', '-1', '-6', '0'])), ['4:min', '5:max']);
});
test('min and max are not checked when the value is not a number', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', type: 'number', min: 1, max: 2 }, ['abc'])), ['2:number']);
});

test('notZero: zero in any spelling fails, others pass', () => {
  const col = { name: 'a', type: 'number', notZero: true };
  assert.deepEqual(fired(checkValues(col, ['0', '0.0', '-0', '+0', '.0', '1', '-1', '0.01'])), ['2:notZero', '3:notZero', '4:notZero', '5:notZero', '6:notZero']);
});

const date = (format: string) => ({ name: 'd', type: 'date', dateFormat: format });
test('date: a normal date passes in each layout', () => {
  assert.deepEqual(fired(checkValues(date('YYYYMMDD'), ['20260115'])), []);
  assert.deepEqual(fired(checkValues(date('YYYY-MM-DD'), ['2026-01-15'])), []);
  assert.deepEqual(fired(checkValues(date('DD/MM/YYYY'), ['15/01/2026'])), []);
  assert.deepEqual(fired(checkValues(date('MM.DD.YYYY'), ['01.15.2026'])), []);
});
test('date: the layout must match exactly', () => {
  assert.deepEqual(fired(checkValues(date('YYYYMMDD'), ['2026-01-15', '2026115', '202601150', '2026011a'])), ['2:date', '3:date', '4:date', '5:date']);
});
test('date: 29 February passes in a leap year only', () => {
  assert.equal(isRealDate('YYYYMMDD', '20240229'), true);
  assert.equal(isRealDate('YYYYMMDD', '20250229'), false);
});
test('date: century years follow the 100 and 400 rules', () => {
  assert.equal(isRealDate('YYYYMMDD', '20000229'), true);
  assert.equal(isRealDate('YYYYMMDD', '19000229'), false);
});
test('date: 31 April fails and 30 April passes', () => {
  assert.equal(isRealDate('YYYYMMDD', '20260431'), false);
  assert.equal(isRealDate('YYYYMMDD', '20260430'), true);
});
test('date: month 13, month 00 and day 00 fail', () => {
  assert.equal(isRealDate('YYYYMMDD', '20261301'), false);
  assert.equal(isRealDate('YYYYMMDD', '20260001'), false);
  assert.equal(isRealDate('YYYYMMDD', '20260100'), false);
});
test('date: 31 December passes and 32 January fails', () => {
  assert.equal(isRealDate('YYYYMMDD', '20261231'), true);
  assert.equal(isRealDate('YYYYMMDD', '20260132'), false);
});
test('date: an unusable format never matches', () => {
  assert.equal(isRealDate('nonsense', '20260101'), false);
});
test('date: a column with no dateFormat defaults to YYYY-MM-DD', () => {
  const spec = specOf({ name: 'd', type: 'date' });
  assert.equal(spec.columns[0]?.dateFormat, 'YYYY-MM-DD');
});

test('oneOf: a listed value passes, an unlisted one fails', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', oneOf: ['J', 'W'] }, ['J', 'W', 'X'])), ['4:oneOf']);
});
test('oneOf: is case-sensitive', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', oneOf: ['J'] }, ['j'])), ['2:oneOf']);
});
test('oneOf: numbers in the list are matched as text', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', oneOf: [1, 2] }, ['1', '3'])), ['3:oneOf']);
});

test('lookup: a value in the lookup set passes and one outside fails', () => {
  const lookups = new Map([['a', new Set(['C10', 'C20'])]]);
  const col = { name: 'a', lookup: { file: 'codes.csv', column: 'code' } };
  assert.deepEqual(fired(checkValues(col, ['C10', 'C99', 'c10'], lookups)), ['3:lookup', '4:lookup']);
});
test('lookup: with no lookup loaded every value fails (never a crash)', () => {
  const col = { name: 'a', lookup: { file: 'codes.csv', column: 'code' } };
  assert.deepEqual(fired(checkValues(col, ['C10'])), ['2:lookup']);
});

test('unique: a repeat points at the first row', () => {
  const r = checkValues({ name: 'a', unique: true }, ['x', 'y', 'x']);
  assert.deepEqual(fired(r), ['4:unique']);
  assert.match(r.errors[0]?.problem ?? '', /repeats the value on row 2\./);
});
test('unique: three copies each point at the first', () => {
  const r = checkValues({ name: 'a', unique: true }, ['x', 'x', 'x']);
  assert.deepEqual(r.errors.map((e) => e.problem.match(/row (\d+)/)?.[1]), ['2', '2']);
});
test('unique: is case-sensitive', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', unique: true }, ['x', 'X'])), []);
});
test('unique: empty values never count as repeats', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', unique: true }, ['', '', ' '])), []);
});
test('unique: ignores spaces around the value', () => {
  assert.deepEqual(fired(checkValues({ name: 'a', unique: true }, ['x', ' x '])), ['3:unique']);
});

test('one value can break two rules and both are reported, in a fixed order', () => {
  const r = checkValues({ name: 'a', type: 'number', min: 10, notZero: true }, ['0']);
  assert.deepEqual(fired(r), ['2:min', '2:notZero']);
});
test('a failing column does not stop the other columns of the row being checked', () => {
  const spec = specOf({ name: 'a', required: true }, { name: 'b', type: 'number' });
  const r = validateText('a\tb\n\tx', spec, '\t', new Map());
  assert.deepEqual(fired(r), ['2:required', '2:number']);
});
test('rows are numbered from the header as line 1', () => {
  const r = checkValues({ name: 'a', required: true }, ['ok', 'ok', '']);
  assert.equal(r.errors[0]?.row, 4);
  assert.equal(r.rows, 3);
});
test('the problem sentence names the column and the rule', () => {
  const r = checkValues({ name: 'qty', type: 'number', min: 1 }, ['0']);
  assert.equal(r.errors[0]?.problem, 'Column "qty" must be at least 1.');
  assert.equal(r.errors[0]?.column, 'qty');
  assert.equal(r.errors[0]?.value, '0');
});
