import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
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
