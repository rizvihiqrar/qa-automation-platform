import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { evaluateStage, judge, pct, round12 } from '../src/engine.ts';
import { obs, stageOf } from './helpers.ts';

describe('judge: equal to the limit is not a breach, one over is', () => {
  const ns = [200, 500, 1000, 2000, 4000];
  const limits = [0.01, 0.02, 0.03, 0.05, 0.07, 0.1, 0.15];
  for (const n of ns) {
    for (const limit of limits) {
      const k = Math.round(limit * n);
      test(`${k} of ${n} against ${limit}: at the limit passes`, () => assert.equal(judge(k / n, limit, 0), 'pass'));
      test(`${k + 1} of ${n} against ${limit}: one over breaches`, () => assert.equal(judge((k + 1) / n, limit, 0), 'breach'));
    }
  }
  test('zero against a limit of zero passes', () => assert.equal(judge(0, 0, 0), 'pass'));
  test('anything above a limit of zero breaches', () => assert.equal(judge(0.0001, 0, 0), 'breach'));
  test('floating point noise does not breach: 0.07 from 7 of 100', () => assert.equal(judge(7 / 100, 0.07, 0), 'pass'));
  test('round12 removes the noise', () => assert.equal(round12(0.1 + 0.2), 0.3));
});

describe('judge: the borderline margin', () => {
  test('inside the margin but not over is borderline', () => assert.equal(judge(0.019, 0.02, 0.1), 'borderline'));
  test('exactly at the limit is borderline when a margin is set', () => assert.equal(judge(0.02, 0.02, 0.1), 'borderline'));
  test('exactly at the edge of the margin passes', () => assert.equal(judge(0.018, 0.02, 0.1), 'pass'));
  test('just above the edge of the margin is borderline', () => assert.equal(judge(0.0181, 0.02, 0.1), 'borderline'));
  test('over the limit is a breach whatever the margin', () => assert.equal(judge(0.0201, 0.02, 0.5), 'breach'));
  test('a margin of 0 never gives borderline', () => assert.equal(judge(0.02, 0.02, 0), 'pass'));
  test('well below passes', () => assert.equal(judge(0.001, 0.02, 0.1), 'pass'));
});

describe('pct', () => {
  test('0.02 reads 2%', () => assert.equal(pct(0.02), '2%'));
  test('0.021 reads 2.1%', () => assert.equal(pct(0.021), '2.1%'));
  test('0 reads 0%', () => assert.equal(pct(0), '0%'));
  test('0.07 reads 7% with no float tail', () => assert.equal(pct(7 / 100), '7%'));
});

describe('error rate gate', () => {
  const stage = stageOf({ maxErrorRate: 0.02, maxSlowShare: null, maxP95Ms: null, minRequests: 100 });
  test('exactly at the limit continues', () => assert.equal(evaluateStage(stage, obs({ requests: 1000, errors: 20 })).decision, 'CONTINUE'));
  test('one over rolls back', () => assert.equal(evaluateStage(stage, obs({ requests: 1000, errors: 21 })).decision, 'ROLLBACK'));
  test('no errors continues', () => assert.equal(evaluateStage(stage, obs({ errors: 0 })).decision, 'CONTINUE'));
  test('every request failing rolls back', () => assert.equal(evaluateStage(stage, obs({ errors: 1000 })).decision, 'ROLLBACK'));
  test('the reason names the numbers', () => assert.match(evaluateStage(stage, obs({ errors: 30 })).reason, /error rate 3% is above the limit 2% \(30 of 1000 requests\)/));
  test('the check records the gate, value and limit', () => {
    const c = evaluateStage(stage, obs({ errors: 30 })).checks[0];
    assert.deepEqual([c?.gate, c?.observed, c?.limit, c?.status], ['maxErrorRate', 0.03, 0.02, 'breach']);
  });
  test('a limit of 0 means any error rolls back', () => assert.equal(evaluateStage(stageOf({ maxErrorRate: 0, maxSlowShare: null, maxP95Ms: null }), obs({ errors: 1 })).decision, 'ROLLBACK'));
  test('a limit of 0 and no errors continues', () => assert.equal(evaluateStage(stageOf({ maxErrorRate: 0, maxSlowShare: null, maxP95Ms: null }), obs({ errors: 0 })).decision, 'CONTINUE'));
});

describe('slow-request gate', () => {
  const stage = stageOf({ maxErrorRate: null, maxSlowShare: 0.05, maxP95Ms: null });
  test('exactly at the limit continues', () => assert.equal(evaluateStage(stage, obs({ requests: 1000, slow: 50 })).decision, 'CONTINUE'));
  test('one over rolls back', () => assert.equal(evaluateStage(stage, obs({ requests: 1000, slow: 51 })).decision, 'ROLLBACK'));
  test('the reason says slow-request share', () => assert.match(evaluateStage(stage, obs({ slow: 90 })).reason, /slow-request share 9% is above the limit 5%/));
  test('the gate name is maxSlowShare', () => assert.equal(evaluateStage(stage, obs({ slow: 90 })).checks[0]?.gate, 'maxSlowShare'));
  test('a switched-off gate is not checked', () => assert.equal(evaluateStage(stageOf({ maxSlowShare: null }), obs({ slow: 1000 })).decision, 'CONTINUE'));
});

describe('p95 gate', () => {
  const stage = stageOf({ maxErrorRate: null, maxSlowShare: null, maxP95Ms: 800 });
  test('exactly at the limit continues', () => assert.equal(evaluateStage(stage, obs({ p95Ms: 800 })).decision, 'CONTINUE'));
  test('one millisecond over rolls back', () => assert.equal(evaluateStage(stage, obs({ p95Ms: 801 })).decision, 'ROLLBACK'));
  test('a fraction over rolls back', () => assert.equal(evaluateStage(stage, obs({ p95Ms: 800.5 })).decision, 'ROLLBACK'));
  test('the reason is written in milliseconds', () => assert.match(evaluateStage(stage, obs({ p95Ms: 950 })).reason, /p95 950 ms is above the limit 800 ms/));
  test('a p95 that was not reported holds', () => {
    const ev = evaluateStage(stage, obs({ p95Ms: null }));
    assert.equal(ev.decision, 'HOLD');
    assert.match(ev.reason, /p95 was not reported/);
  });
  test('p95 of 0 continues', () => assert.equal(evaluateStage(stage, obs({ p95Ms: 0 })).decision, 'CONTINUE'));
});

describe('custom gate', () => {
  const stage = stageOf({ maxErrorRate: null, maxSlowShare: null, maxP95Ms: null, custom: [{ metric: 'timeouts', max: 10 }] });
  test('exactly at the limit continues', () => assert.equal(evaluateStage(stage, obs({ extras: { timeouts: 10 } })).decision, 'CONTINUE'));
  test('one over rolls back', () => assert.equal(evaluateStage(stage, obs({ extras: { timeouts: 11 } })).decision, 'ROLLBACK'));
  test('the gate name carries the metric', () => assert.equal(evaluateStage(stage, obs({ extras: { timeouts: 11 } })).checks[0]?.gate, 'custom:timeouts'));
  test('the reason names the metric', () => assert.match(evaluateStage(stage, obs({ extras: { timeouts: 12 } })).reason, /timeouts 12 is above the limit 10/));
  test('a metric that was not reported holds', () => assert.match(evaluateStage(stage, obs()).reason, /timeouts was not reported/));
  test('a metric on the prototype is not a reported metric', () => assert.equal(evaluateStage(stageOf({ maxErrorRate: null, maxSlowShare: null, maxP95Ms: null, custom: [{ metric: 'constructor', max: 1 }] }), obs()).decision, 'HOLD'));
  test('two custom gates are both checked', () => {
    const two = stageOf({ maxErrorRate: null, maxSlowShare: null, maxP95Ms: null, custom: [{ metric: 'a', max: 1 }, { metric: 'b', max: 1 }] });
    assert.equal(evaluateStage(two, obs({ extras: { a: 0, b: 2 } })).decision, 'ROLLBACK');
    assert.equal(evaluateStage(two, obs({ extras: { a: 2, b: 0 } })).decision, 'ROLLBACK');
    assert.equal(evaluateStage(two, obs({ extras: { a: 1, b: 1 } })).decision, 'CONTINUE');
  });
});

describe('minimum requests: too little data holds, it never passes', () => {
  const stage = stageOf({ minRequests: 200 });
  test('zero requests holds', () => assert.equal(evaluateStage(stage, obs({ requests: 0, errors: 0, slow: 0 })).decision, 'HOLD'));
  test('one request under the minimum holds', () => assert.equal(evaluateStage(stage, obs({ requests: 199, errors: 0, slow: 0 })).decision, 'HOLD'));
  test('exactly the minimum is decided', () => assert.equal(evaluateStage(stage, obs({ requests: 200, errors: 0, slow: 0 })).decision, 'CONTINUE'));
  test('the reason says how many were needed', () => assert.match(evaluateStage(stage, obs({ requests: 80 })).reason, /only 80 requests so far, 200 are needed/));
  test('a spike on too few requests still holds, it is not trusted either way', () => assert.equal(evaluateStage(stage, obs({ requests: 50, errors: 50 })).decision, 'HOLD'));
  test('too few requests give no checks', () => assert.deepEqual(evaluateStage(stage, obs({ requests: 5 })).checks, []));
  test('no observation at all holds', () => {
    const ev = evaluateStage(stage, null);
    assert.equal(ev.decision, 'HOLD');
    assert.match(ev.reason, /no observations for 25% yet/);
  });
});

describe('order of decisions', () => {
  test('a breach beats a borderline value', () => {
    const stage = stageOf({ holdMargin: 0.1 });
    assert.equal(evaluateStage(stage, obs({ errors: 19, slow: 60 })).decision, 'ROLLBACK');
  });
  test('a breach beats a missing p95', () => assert.equal(evaluateStage(stageOf(), obs({ errors: 100, p95Ms: null })).decision, 'ROLLBACK'));
  test('a missing p95 holds when nothing else is wrong', () => assert.equal(evaluateStage(stageOf(), obs({ p95Ms: null })).decision, 'HOLD'));
  test('borderline holds', () => {
    const ev = evaluateStage(stageOf({ holdMargin: 0.1 }), obs({ errors: 19 }));
    assert.equal(ev.decision, 'HOLD');
    assert.match(ev.reason, /borderline: error rate 1.9% is within 10% of the limit 2%/);
  });
  test('exactly at the limit holds when a margin is set', () => assert.equal(evaluateStage(stageOf({ holdMargin: 0.1 }), obs({ errors: 20 })).decision, 'HOLD'));
  test('exactly at the limit continues with no margin', () => assert.equal(evaluateStage(stageOf({ holdMargin: 0 }), obs({ errors: 20 })).decision, 'CONTINUE'));
  test('a value just under the margin edge continues', () => assert.equal(evaluateStage(stageOf({ holdMargin: 0.1 }), obs({ errors: 18 })).decision, 'CONTINUE'));
  test('the first breach names the rollback, the others are counted', () => {
    const ev = evaluateStage(stageOf(), obs({ errors: 100, slow: 500, p95Ms: 2000 }));
    assert.equal(ev.decision, 'ROLLBACK');
    assert.match(ev.reason, /^error rate/);
    assert.match(ev.reason, /2 more gates also breached/);
  });
  test('one other breach reads "1 more gate"', () => assert.match(evaluateStage(stageOf(), obs({ errors: 100, slow: 500 })).reason, /1 more gate also breached/));
  test('a clean stage says how many gates passed', () => assert.match(evaluateStage(stageOf(), obs()).reason, /all 3 gates passed with 1000 requests/));
  test('one gate reads "1 gate"', () => assert.match(evaluateStage(stageOf({ maxSlowShare: null, maxP95Ms: null }), obs()).reason, /all 1 gate passed/));
  test('checks come in the order error, slow, p95', () => assert.deepEqual(evaluateStage(stageOf(), obs()).checks.map((c) => c.gate), ['maxErrorRate', 'maxSlowShare', 'maxP95Ms']));
  test('a hold margin applies to p95 too', () => assert.equal(evaluateStage(stageOf({ holdMargin: 0.1, maxErrorRate: null, maxSlowShare: null }), obs({ p95Ms: 750 })).decision, 'HOLD'));
});
