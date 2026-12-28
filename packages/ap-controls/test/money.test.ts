import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addDays, daysBetween, isRealDay, parseDay } from '../src/dates.ts';
import { formatCents, InputError, MAX_PRICE_CENTS, parseCents, parseWhole } from '../src/money.ts';

describe('parseCents: money is whole cents', () => {
  const good: Array<[string, number]> = [['12.50', 1250], ['12.5', 1250], ['12', 1200], ['0', 0], ['0.00', 0], ['0.01', 1], ['0.10', 10], ['0.1', 10], ['19.99', 1999], [' 7.25 ', 725], ['999999.99', 99999999], ['1234.56', 123456]];
  for (const [text, cents] of good) test(`${JSON.stringify(text)} is ${cents} cents`, () => assert.equal(parseCents(text, 'x'), cents));
  // 0.1 + 0.2 is 0.30000000000000004 as a float; in cents it is exactly 30
  test('0.10 and 0.20 add to exactly 30 cents', () => assert.equal(parseCents('0.10', 'x') + parseCents('0.20', 'x'), 30));
  test('19.99 times 3 is exactly 5997 cents', () => assert.equal(parseCents('19.99', 'x') * 3, 5997));
  const bad = ['', '-1', '+1', '$5', '5$', '1,000.00', '1.234', '1.', '.5', '1e3', 'NaN', 'Infinity', '12.5.0', 'abc', '1 000', '1000000.00', '0x10', '--1'];
  for (const text of bad) test(`${JSON.stringify(text)} is refused`, () => assert.throws(() => parseCents(text, 'file row 2, column unit_price'), InputError));
  test('the error names where it happened', () => assert.throws(() => parseCents('x', 'invoices row 7, column unit_price'), /invoices row 7, column unit_price: "x" is not an amount/));
  test('the largest price is accepted', () => assert.equal(parseCents('999999.99', 'x'), MAX_PRICE_CENTS));
});

describe('parseWhole', () => {
  for (const [text, n] of [['0', 0], ['7', 7], [' 12 ', 12], ['007', 7], ['9999999', 9999999]] as const) test(`${JSON.stringify(text)} is ${n}`, () => assert.equal(parseWhole(text, 'x'), n));
  for (const text of ['', '-1', '1.5', '1.0', 'NaN', 'ten', '1e2', '10000000', '1,000', '+3']) test(`${JSON.stringify(text)} is refused`, () => assert.throws(() => parseWhole(text, 'x'), InputError));
  test('a custom ceiling is honoured', () => assert.throws(() => parseWhole('11', 'x', 10), /more than 10/));
});

describe('formatCents', () => {
  for (const [c, text] of [[0, '0.00'], [5, '0.05'], [100, '1.00'], [1250, '12.50'], [-1250, '-12.50'], [-5, '-0.05'], [99999999, '999999.99']] as const) test(`${c} is ${text}`, () => assert.equal(formatCents(c), text));
  test('formatting then parsing gives the same cents', () => { for (const c of [0, 1, 99, 100, 101, 123456]) assert.equal(parseCents(formatCents(c), 'x'), c); });
});

describe('dates', () => {
  for (const d of ['2026-03-31', '2028-02-29', '2026-12-31', '2026-01-01']) test(`${d} is a real day`, () => assert.ok(isRealDay(d)));
  for (const d of ['', '2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-3-31', '31/03/2026', '2026-03-31T00:00:00Z', 'soon', ' 2026-03-31', '2026-03-32']) test(`${JSON.stringify(d)} is not a real day`, () => assert.equal(parseDay(d), null));
  test('daysBetween counts days', () => assert.equal(daysBetween('2026-03-31', '2026-04-30'), 30));
  test('daysBetween is negative backwards', () => assert.equal(daysBetween('2026-03-31', '2026-03-19'), -12));
  test('daysBetween across a daylight saving change is still whole days', () => assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2));
  test('daysBetween on the same day is 0', () => assert.equal(daysBetween('2026-03-31', '2026-03-31'), 0));
  test('daysBetween refuses a bad date', () => assert.throws(() => daysBetween('2026-03-31', '2026-02-30'), /real/));
  test('addDays crosses a year end', () => assert.equal(addDays('2026-12-31', 1), '2027-01-01'));
  test('addDays knows a leap year', () => assert.equal(addDays('2028-02-28', 1), '2028-02-29'));
  test('addDays goes backwards', () => assert.equal(addDays('2026-03-01', -1), '2026-02-28'));
  test('addDays refuses a bad date', () => assert.throws(() => addDays('nope', 1), /real/));
});
