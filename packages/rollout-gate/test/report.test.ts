import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { runRollout } from '../src/engine.ts';
import { formatTable, toJson } from '../src/report.ts';
import { formatDemo, runDemo } from '../src/demo.ts';
import { clean, configOf } from './helpers.ts';

const rolled = runRollout(configOf(), [clean('5%'), clean('25%', { errors: 60 }), clean('50%'), clean('100%')]);
const done = runRollout(configOf(), ['5%', '25%', '50%', '100%'].map((s) => clean(s)));
const held = runRollout(configOf(), [clean('5%', { requests: 10 })]);

describe('the console table', () => {
  const t = formatTable(rolled);
  const lines = t.split('\n');
  test('the header has the seven columns', () => assert.match(lines[0] ?? '', /^Stage +Requests +Errors +Slow +p95 +Decision +Why$/));
  test('one row per stage', () => assert.equal(lines.filter((l) => /^(5|25|50|100)% /.test(l)).length, 4));
  test('shows errors with their share', () => assert.match(t, /60 \(6%\)/));
  test('shows ROLLBACK and CONTINUE', () => assert.ok(t.includes('ROLLBACK') && t.includes('CONTINUE')));
  test('an unreached stage shows dashes', () => assert.match(lines.find((l) => l.startsWith('50%')) ?? '', /-  +-  +-  +-  +NOT REACHED/));
  test('the summary line says the outcome and the traffic', () => assert.match(t, /Test Service 1.0.0: ROLLED-BACK. New version carries 0% of the traffic./));
  test('the rollback line says stage, gate, seen and limit', () => assert.match(t, /Automatic rollback at 25%: gate maxErrorRate, saw 0.06, limit 0.02./));
  test('the rollback line says traffic went back and no later stage can start', () => assert.match(t, /back to 100% on the previous version and 0% on the new one. No later stage can start./));
  test('ignored observations are counted', () => assert.match(t, /2 observations for later stages were ignored./));
  test('one ignored observation reads in the singular', () => assert.match(formatTable(runRollout(configOf({}, [5, 100]), [clean('5%', { errors: 60 }), clean('100%')])), /1 observation for later stages was ignored./));
  test('a completed rollout has no rollback line and no ignored line', () => {
    const d = formatTable(done);
    assert.match(d, /COMPLETED. New version carries 100% of the traffic./);
    assert.doesNotMatch(d, /Automatic rollback|ignored/);
  });
  test('a held rollout says held and the traffic it keeps', () => assert.match(formatTable(held), /HELD. New version carries 5% of the traffic./));
  test('a missing p95 shows a dash, not a number', () => assert.match(formatTable(runRollout(configOf(), [clean('5%', { p95Ms: null })])), /5%\s+1000\s+1 \(0.1%\)\s+5 \(0.5%\)\s+-\s+HOLD/));
  test('zero requests do not divide by zero', () => assert.match(formatTable(runRollout(configOf(), [clean('5%', { requests: 0, errors: 0, slow: 0 })])), /0 \(0%\)/));
  test('the table is plain text with no colour codes', () => assert.doesNotMatch(t, /\u001b/));
});

describe('the JSON report', () => {
  const j = JSON.parse(toJson(rolled)) as Record<string, unknown>;
  test('has the top-level keys', () => assert.deepEqual(Object.keys(j).sort(), ['exitCode', 'ignoredObservations', 'outcome', 'release', 'rollback', 'service', 'stages', 'trafficNewVersion']));
  test('has one entry per stage with a decision and a reason', () => {
    const stages = j.stages as Array<Record<string, unknown>>;
    assert.equal(stages.length, 4);
    assert.ok(stages.every((s) => typeof s.decision === 'string' && typeof s.reason === 'string'));
  });
  test('the rollback record has the stage, gate, seen and limit', () => {
    const r = j.rollback as Record<string, unknown>;
    assert.deepEqual([r.stage, r.gate, r.observed, r.limit, r.trafficNewVersion, r.trafficPreviousVersion], ['25%', 'maxErrorRate', 0.06, 0.02, 0, 100]);
  });
  test('a completed rollout has rollback null', () => assert.equal((JSON.parse(toJson(done)) as { rollback: unknown }).rollback, null));
  test('ends with a newline', () => assert.ok(toJson(done).endsWith('}\n')));
  test('NOT REACHED stages carry a null observation', () => assert.equal(((j.stages as Array<{ observation: unknown }>)[2])?.observation, null));
});

describe('the demo', () => {
  const runs = runDemo();
  const text = formatDemo(runs);
  test('runs all 6 scenarios', () => assert.equal(runs.length, 6));
  test('every scenario agrees with its expectation', () => assert.ok(runs.every((r) => r.mismatches.length === 0)));
  test('prints one line per scenario', () => assert.equal(runs.filter((r) => text.includes(r.scenario.name)).length, 6));
  test('prints the error spike table under the list', () => assert.match(text, /Scenario error-spike-at-25:\nStage/));
  test('says "as expected" six times', () => assert.equal(text.split('as expected').length - 1, 6));
  test('the outcomes in the demo are 1 completed, 1 held, 4 rolled back', () => {
    const count = (o: string) => runs.filter((r) => r.result.outcome === o).length;
    assert.deepEqual([count('completed'), count('held'), count('rolled-back')], [1, 1, 4]);
  });
  test('a mismatch would be printed loudly', () => {
    const broken = runDemo();
    broken[0]!.mismatches.push('outcome is x');
    assert.match(formatDemo(broken), /MISMATCH: outcome is x/);
  });
});

describe('the demo names a missing scenario clearly', () => {
  test('a shown scenario that does not exist throws an error naming it', () => {
    assert.throws(() => formatDemo(runDemo(), 'nope'), (e: unknown) => e instanceof Error && !(e instanceof TypeError) && /"nope"/.test(e.message) && /Scenarios: clean-rollout/.test(e.message));
  });
  test('a scenario other than the default can be shown', () => assert.match(formatDemo(runDemo(), 'slow-requests-at-50'), /Scenario slow-requests-at-50:\nStage/));
});
