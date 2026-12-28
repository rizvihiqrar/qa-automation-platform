import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { makeRng } from '../src/rng.ts';

describe('rng', () => {
  test('the same seed gives the same numbers', () => { const a = makeRng(5); const b = makeRng(5); for (let i = 0; i < 20; i += 1) assert.equal(a.next(), b.next()); });
  test('different seeds differ', () => assert.notEqual(makeRng(1).next(), makeRng(2).next()));
  test('next stays in [0, 1)', () => { const r = makeRng(3); for (let i = 0; i < 1000; i += 1) { const x = r.next(); assert.ok(x >= 0 && x < 1); } });
  test('int stays in range and hits both ends', () => { const r = makeRng(4); const seen = new Set<number>(); for (let i = 0; i < 500; i += 1) seen.add(r.int(1, 3)); assert.deepEqual([...seen].sort(), [1, 2, 3]); });
  test('shuffle keeps every item once', () => assert.deepEqual(makeRng(9).shuffle([1, 2, 3, 4, 5, 6]).sort(), [1, 2, 3, 4, 5, 6]));
  test('shuffle does not change its input', () => { const a = [1, 2, 3]; makeRng(1).shuffle(a); assert.deepEqual(a, [1, 2, 3]); });
});
