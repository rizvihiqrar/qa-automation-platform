import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { InputError } from '../src/validate.ts';
import { addDays, businessDayDate, businessDaysThrough, firstBusinessDayOnOrAfter, isBusinessDay, isWeekend, parseDay, weekday } from '../src/dates.ts';

const none = new Set<string>();
describe('parseDay', () => {
  for (const ok of ['2027-01-08', '2028-02-29', '2000-02-29']) test(`accepts ${ok}`, () => assert.notEqual(parseDay(ok), null));
  for (const bad of ['2027-02-29', '2026-02-30', '2027-13-01', '2027-1-8', '2027/01/08', 'soon', '', '2027-01-08T00:00', '2100-02-29']) test(`refuses "${bad}"`, () => assert.equal(parseDay(bad), null));
});
describe('the supported years', () => {
  for (const ok of ['1900-01-01', '2200-12-31']) test(`accepts ${ok}, the edge of the range`, () => assert.notEqual(parseDay(ok), null));
  for (const bad of ['1899-12-31', '2201-01-01', '0001-01-01', '9999-12-31', '0000-01-01']) test(`refuses ${bad}, outside 1900 to 2200`, () => assert.equal(parseDay(bad), null));
  test('addDays past the last supported day is an InputError, not a crash', () => assert.throws(() => addDays('2200-12-31', 1), InputError));
  test('addDays before the first supported day is an InputError', () => assert.throws(() => addDays('1900-01-01', -1), InputError));
  test('a business day number that runs past the last year is an InputError', () => assert.throws(() => businessDayDate('2200-12-20', 60, none), /outside the years 1900 to 2200/));
  test('a close that starts on the last day and needs day 2 is an InputError', () => assert.throws(() => businessDayDate('2200-12-30', 5, none), InputError));
  test('the first business day search past the last year is an InputError', () => assert.throws(() => firstBusinessDayOnOrAfter('2200-12-31', new Set(['2200-12-31'])), InputError));
  test('the last supported day itself still works', () => assert.equal(businessDayDate('2200-12-30', 2, none), '2200-12-31'));
});
describe('calendar arithmetic', () => {
  test('addDays crosses a month', () => assert.equal(addDays('2027-01-31', 1), '2027-02-01'));
  test('addDays crosses a year', () => assert.equal(addDays('2026-12-31', 1), '2027-01-01'));
  test('addDays goes backward', () => assert.equal(addDays('2027-03-01', -1), '2027-02-28'));
  test('addDays across the March daylight saving change does not move a day', () => assert.equal(addDays('2027-03-13', 1), '2027-03-14'));
  test('addDays refuses a bad date', () => assert.throws(() => addDays('nope', 1), /Not a real/));
  test('weekday: 2027-01-08 is a Friday', () => assert.equal(weekday('2027-01-08'), 5));
  test('weekday: 2027-01-03 is a Sunday', () => assert.equal(weekday('2027-01-03'), 0));
  test('Saturday and Sunday are weekends', () => { assert.ok(isWeekend('2027-01-02')); assert.ok(isWeekend('2027-01-03')); });
  test('Monday to Friday are not weekends', () => { for (const d of ['04', '05', '06', '07', '08']) assert.ok(!isWeekend(`2027-01-${d}`)); });
});
describe('business days', () => {
  test('a weekday is a business day', () => assert.ok(isBusinessDay('2027-01-05', none)));
  test('a weekend day is not', () => assert.ok(!isBusinessDay('2027-01-02', none)));
  test('a holiday on a weekday is not', () => assert.ok(!isBusinessDay('2027-01-05', new Set(['2027-01-05']))));
  test('a holiday on a weekend changes nothing', () => assert.equal(businessDayDate('2027-01-01', 2, new Set(['2027-01-02'])), '2027-01-04'));
  test('business day 1 is the start when the start is a weekday', () => assert.equal(businessDayDate('2027-03-01', 1, none), '2027-03-01'));
  test('business day 1 moves from a Saturday to the Monday', () => assert.equal(businessDayDate('2027-01-02', 1, none), '2027-01-04'));
  test('business day 1 moves past a holiday Monday', () => assert.equal(businessDayDate('2027-01-02', 1, new Set(['2027-01-04'])), '2027-01-05'));
  test('business day 5 from a Monday is the Friday', () => assert.equal(businessDayDate('2027-03-01', 5, none), '2027-03-05'));
  test('business day 6 from a Monday skips the weekend', () => assert.equal(businessDayDate('2027-03-01', 6, none), '2027-03-08'));
  test('a holiday is skipped', () => assert.equal(businessDayDate('2027-03-01', 3, new Set(['2027-03-02'])), '2027-03-04'));
  test('two holidays in a row and a weekend are skipped', () => assert.equal(businessDayDate('2026-12-29', 3, new Set(['2026-12-31', '2027-01-01'])), '2027-01-04'));
  test('the sample close: day 7 is 2027-01-08', () => assert.equal(businessDayDate('2026-12-29', 7, new Set(['2026-12-31', '2027-01-01'])), '2027-01-08'));
  test('the sample close: day 12 is 2027-01-15', () => assert.equal(businessDayDate('2026-12-29', 12, new Set(['2026-12-31', '2027-01-01'])), '2027-01-15'));
  test('business day 0 is refused', () => assert.throws(() => businessDayDate('2027-03-01', 0, none), /starts at 1/));
  test('a fractional business day is refused', () => assert.throws(() => businessDayDate('2027-03-01', 1.5, none), /starts at 1/));
  test('firstBusinessDayOnOrAfter keeps a weekday', () => assert.equal(firstBusinessDayOnOrAfter('2027-03-03', none), '2027-03-03'));
  test('firstBusinessDayOnOrAfter moves a Sunday', () => assert.equal(firstBusinessDayOnOrAfter('2027-01-03', none), '2027-01-04'));
  test('businessDaysThrough is 0 before the close starts', () => assert.equal(businessDaysThrough('2027-03-01', '2027-02-26', none), 0));
  test('businessDaysThrough counts the start day itself', () => assert.equal(businessDaysThrough('2027-03-01', '2027-03-01', none), 1));
  test('businessDaysThrough on a Saturday is the Friday count', () => assert.equal(businessDaysThrough('2027-03-01', '2027-03-06', none), 5));
  test('businessDaysThrough on the last supported day does not step past it', () => assert.equal(businessDaysThrough('2200-12-30', '2200-12-31', none), 2));
  test('businessDaysThrough skips holidays', () => assert.equal(businessDaysThrough('2026-12-29', '2027-01-08', new Set(['2026-12-31', '2027-01-01'])), 7));
  test('businessDaysThrough and businessDayDate agree for 30 days', () => { const h = new Set(['2027-03-17']); for (let n = 1; n <= 30; n += 1) assert.equal(businessDaysThrough('2027-03-01', businessDayDate('2027-03-01', n, h), h), n); });
  test('every business day number is later than the one before', () => { let prev = ''; for (let n = 1; n <= 40; n += 1) { const d = businessDayDate('2027-03-01', n, none); assert.ok(d > prev); prev = d; } });
});
