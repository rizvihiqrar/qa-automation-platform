import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { makeRng } from '../src/rng.ts';
import { parseProfile, simulate } from '../src/simulate.ts';
import { InputError } from '../src/types.ts';
import { configOf } from './helpers.ts';

const config = configOf();
const profile = (raw: Record<string, unknown> = {}) => parseProfile({ baseRequests: 4000, ...raw }, config);

describe('seeded random numbers', () => {
  test('the same seed gives the same numbers', () => {
    const a = makeRng(7);
    const b = makeRng(7);
    assert.deepEqual([a.next(), a.next(), a.next()], [b.next(), b.next(), b.next()]);
  });
  test('another seed gives other numbers', () => assert.notEqual(makeRng(1).next(), makeRng(2).next()));
  test('numbers stay from 0 up to, not including, 1', () => {
    const r = makeRng(3);
    for (let i = 0; i < 2000; i += 1) {
      const n = r.next();
      assert.ok(n >= 0 && n < 1);
    }
  });
  test('int stays inside its bounds, both included', () => {
    const r = makeRng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i += 1) seen.add(r.int(1, 3));
    assert.deepEqual([...seen].sort(), [1, 2, 3]);
  });
  test('pick refuses an empty list', () => assert.throws(() => makeRng(1).pick([]), /empty list/));
});

describe('simulate', () => {
  test('the same seed gives the same observations', () => assert.deepEqual(simulate(config, profile(), 4), simulate(config, profile(), 4)));
  test('another seed gives other observations', () => assert.notDeepEqual(simulate(config, profile(), 4), simulate(config, profile(), 5)));
  test('one observation per stage, in order', () => assert.deepEqual(simulate(config, profile(), 1).map((o) => o.stage), ['5%', '25%', '50%', '100%']));
  test('requests follow the traffic share', () => assert.deepEqual(simulate(config, profile(), 1).map((o) => o.requests), [200, 1000, 2000, 4000]));
  test('a volume factor scales one stage', () => assert.equal(simulate(config, profile({ stages: { '5%': { volumeFactor: 0.4 } } }), 1)[0]?.requests, 80));
  test('an error rate of 0 gives no errors', () => assert.ok(simulate(config, profile({ defaults: { errorRate: 0 } }), 1).every((o) => o.errors === 0)));
  test('an error rate of 1 fails every request', () => assert.ok(simulate(config, profile({ defaults: { errorRate: 1 } }), 1).every((o) => o.errors === o.requests)));
  test('a slow rate of 1 makes every request slow', () => assert.ok(simulate(config, profile({ defaults: { slowRate: 1 } }), 1).every((o) => o.slow === o.requests)));
  test('errors and slow never exceed requests', () => assert.ok(simulate(config, profile({ defaults: { errorRate: 0.5, slowRate: 0.5 } }), 9).every((o) => o.errors <= o.requests && o.slow <= o.requests)));
  test('a stage setting beats the defaults', () => {
    const o = simulate(config, profile({ defaults: { errorRate: 0 }, stages: { '25%': { errorRate: 1 } } }), 1);
    assert.deepEqual(o.map((x) => x.errors === x.requests), [false, true, false, false]);
  });
  test('p95 stays within 5% of the setting', () => {
    for (const o of simulate(config, profile({ defaults: { p95Ms: 400 } }), 2)) assert.ok((o.p95Ms as number) >= 380 && (o.p95Ms as number) <= 420);
  });
  test('extras are passed through', () => assert.deepEqual(simulate(config, profile({ defaults: { extras: { timeouts: 2 } } }), 1)[0]?.extras, { timeouts: 2 }));
  test('an error rate near 0.5 lands near 0.5 on a big sample', () => {
    const o = simulate(configOf({}, [100]), parseProfile({ baseRequests: 20000, defaults: { errorRate: 0.5 } }, configOf({}, [100])), 3)[0];
    assert.ok(Math.abs((o?.errors ?? 0) / 20000 - 0.5) < 0.02);
  });
  test('no request count goes below 0', () => assert.ok(simulate(config, profile({ defaults: { volumeFactor: 0 } }), 1).every((o) => o.requests === 0)));
});

describe('a simulation profile', () => {
  const refuses = (raw: unknown, re: RegExp) => assert.throws(() => parseProfile(raw, config), (e: unknown) => e instanceof InputError && re.test(e.message));
  test('not an object', () => refuses(5, /must be an object/));
  test('baseRequests is required', () => refuses({}, /baseRequests/));
  test('baseRequests must be whole', () => refuses({ baseRequests: 10.5 }, /baseRequests/));
  test('baseRequests above a million is refused', () => refuses({ baseRequests: 2_000_000 }, /baseRequests/));
  test('baseRequests of 0 is refused', () => refuses({ baseRequests: 0 }, /baseRequests/));
  test('an error rate above 1 is refused', () => refuses({ baseRequests: 10, defaults: { errorRate: 2 } }, /errorRate/));
  test('a NaN slow rate is refused', () => refuses({ baseRequests: 10, defaults: { slowRate: Number.NaN } }, /slowRate/));
  test('a negative volume factor is refused', () => refuses({ baseRequests: 10, defaults: { volumeFactor: -1 } }, /volumeFactor/));
  test('a negative p95 is refused', () => refuses({ baseRequests: 10, defaults: { p95Ms: -1 } }, /p95Ms/));
  test('an unknown key is refused', () => refuses({ baseRequests: 10, defaults: { errorRat: 0.1 } }, /unknown key "errorRat"/));
  test('an unknown top-level key is refused', () => refuses({ baseRequests: 10, speed: 1 }, /unknown key "speed"/));
  test('a stage that is not in the config is refused', () => refuses({ baseRequests: 10, stages: { '7%': {} } }, /"7%" is not a stage/));
  test('stages must be an object', () => refuses({ baseRequests: 10, stages: [] }, /stages: must be an object/));
  test('a bad extra is refused', () => refuses({ baseRequests: 10, defaults: { extras: { timeouts: -1 } } }, /extras.timeouts/));
  test('good defaults are filled in', () => assert.deepEqual([profile().defaults.errorRate, profile().defaults.slowRate, profile().defaults.p95Ms], [0.003, 0.01, 400]));
});

describe('comments tell the truth', () => {
  test('the random number file talks about observations, not a database', async () => {
    const fs = await import('node:fs');
    assert.doesNotMatch(fs.readFileSync(new URL('../src/rng.ts', import.meta.url), 'utf8'), /database/);
  });
});
