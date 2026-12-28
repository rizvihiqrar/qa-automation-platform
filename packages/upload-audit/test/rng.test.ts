import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addDays, clock, daysBetween, isWeekend, pad, toTime, weekday } from '../src/dates.ts';
import { makeRng } from '../src/rng.ts';

describe('seeded random numbers', () => {
  const take = (seed: number, n = 8): number[] => { const r = makeRng(seed); return Array.from({ length: n }, () => r.next()); };
  test('the same seed gives the same numbers', () => assert.deepEqual(take(7), take(7)));
  test('a different seed gives different numbers', () => assert.notDeepEqual(take(7), take(8)));
  test('seed 0 works', () => assert.equal(take(0).length, 8));
  test('next stays from 0 up to but not including 1', () => {
    for (const n of take(3, 2000)) assert.ok(n >= 0 && n < 1);
  });
  test('int stays inside the range and reaches both ends', () => {
    const r = makeRng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i += 1) seen.add(r.int(2, 5));
    assert.deepEqual([...seen].sort(), [2, 3, 4, 5]);
  });
  test('int with equal ends returns that number', () => assert.equal(makeRng(1).int(4, 4), 4));
  test('pick reaches every item', () => {
    const r = makeRng(9);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) seen.add(r.pick(['a', 'b', 'c']));
    assert.equal(seen.size, 3);
  });
  test('pick from an empty list is an error', () => assert.throws(() => makeRng(1).pick([]), /empty/));
});

describe('calendar helpers', () => {
  test('addDays crosses a month end', () => assert.equal(addDays('2026-01-31', 1), '2026-02-01'));
  test('addDays crosses a year end', () => assert.equal(addDays('2026-12-31', 1), '2027-01-01'));
  test('addDays goes backwards', () => assert.equal(addDays('2026-03-01', -1), '2026-02-28'));
  test('addDays knows a leap year', () => assert.equal(addDays('2028-02-28', 1), '2028-02-29'));
  test('weekday: 2026-01-05 is a Monday', () => assert.equal(weekday('2026-01-05'), 1));
  test('weekend days are Saturday and Sunday only', () => {
    assert.deepEqual(['2026-01-09', '2026-01-10', '2026-01-11', '2026-01-12'].map(isWeekend), [false, true, true, false]);
  });
  test('daysBetween counts calendar days', () => assert.equal(daysBetween('2026-01-05', '2026-01-12'), 7));
  test('daysBetween is negative backwards', () => assert.equal(daysBetween('2026-01-12', '2026-01-05'), -7));
  test('toTime refuses text that is not a date', () => assert.throws(() => toTime('2026-1-5'), /YYYY-MM-DD/));
  test('pad fills to the width', () => { assert.equal(pad(5), '05'); assert.equal(pad(5, 3), '005'); assert.equal(pad(123, 2), '123'); });
  test('clock formats seconds', () => { assert.equal(clock(0), '00:00:00'); assert.equal(clock(9 * 3600 + 5 * 60 + 7), '09:05:07'); assert.equal(clock(86399), '23:59:59'); });
});
