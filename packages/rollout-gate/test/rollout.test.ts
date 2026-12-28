import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { RolloutClosedError, RolloutState, runRollout } from '../src/engine.ts';
import { InputError } from '../src/types.ts';
import { clean, configOf, obs } from './helpers.ts';

const allClean = () => ['5%', '25%', '50%', '100%'].map((s) => clean(s));
const spike = (stage: string) => clean(stage, { errors: 60 });

describe('a rollout that completes', () => {
  const r = runRollout(configOf(), allClean());
  test('the outcome is completed', () => assert.equal(r.outcome, 'completed'));
  test('the exit code is 0', () => assert.equal(r.exitCode, 0));
  test('the new version carries 100%', () => assert.equal(r.trafficNewVersion, 100));
  test('every stage says CONTINUE', () => assert.deepEqual(r.stages.map((s) => s.decision), ['CONTINUE', 'CONTINUE', 'CONTINUE', 'CONTINUE']));
  test('there is no rollback record', () => assert.equal(r.rollback, null));
  test('nothing was ignored', () => assert.equal(r.ignoredObservations, 0));
  test('the service and release are copied through', () => assert.deepEqual([r.service, r.release], ['Test Service', '1.0.0']));
  test('observations may arrive in any order', () => assert.equal(runRollout(configOf(), allClean().reverse()).outcome, 'completed'));
  test('a single-stage rollout at 100% completes', () => assert.equal(runRollout(configOf({}, [100]), [clean('100%')]).outcome, 'completed'));
});

describe('a rollback', () => {
  const r = runRollout(configOf(), [clean('5%'), spike('25%'), clean('50%'), clean('100%')]);
  test('the outcome is rolled-back, exit 1', () => assert.deepEqual([r.outcome, r.exitCode], ['rolled-back', 1]));
  test('traffic on the new version is back to 0%', () => assert.equal(r.trafficNewVersion, 0));
  test('the record names the stage and gate', () => assert.deepEqual([r.rollback?.stage, r.rollback?.percent, r.rollback?.gate], ['25%', 25, 'maxErrorRate']));
  test('the record holds what was seen against the limit', () => assert.deepEqual([r.rollback?.observed, r.rollback?.limit], [0.06, 0.02]));
  test('the record says where the traffic went', () => assert.deepEqual([r.rollback?.trafficNewVersion, r.rollback?.trafficPreviousVersion], [0, 100]));
  test('the reason is in plain words', () => assert.match(r.rollback?.reason ?? '', /error rate 6% is above the limit 2%/));
  test('later stages are NOT REACHED', () => assert.deepEqual(r.stages.map((s) => s.decision), ['CONTINUE', 'ROLLBACK', 'NOT REACHED', 'NOT REACHED']));
  test('later observations are counted as ignored', () => assert.equal(r.ignoredObservations, 2));
  test('the not-reached reason names the rollback stage', () => assert.match(r.stages[2]?.reason ?? '', /rolled back at 25%/));
  test('a rollback at the first stage leaves the rest unreached', () => {
    const first = runRollout(configOf(), [spike('5%')]);
    assert.deepEqual(first.stages.map((s) => s.decision), ['ROLLBACK', 'NOT REACHED', 'NOT REACHED', 'NOT REACHED']);
  });
  test('a rollback at 100% is still a rollback', () => {
    const last = runRollout(configOf(), [clean('5%'), clean('25%'), clean('50%'), spike('100%')]);
    assert.deepEqual([last.outcome, last.trafficNewVersion, last.rollback?.stage], ['rolled-back', 0, '100%']);
  });
  test('several breaches are all listed, the first names the rollback', () => {
    const many = runRollout(configOf(), [clean('5%', { errors: 100, slow: 500, p95Ms: 2000 })]);
    assert.deepEqual(many.rollback?.breaches, ['maxErrorRate', 'maxSlowShare', 'maxP95Ms']);
    assert.equal(many.rollback?.gate, 'maxErrorRate');
  });
  test('a slow-request breach names maxSlowShare', () => assert.equal(runRollout(configOf(), [clean('5%', { slow: 90 })]).rollback?.gate, 'maxSlowShare'));
  test('a p95 breach names maxP95Ms', () => assert.equal(runRollout(configOf(), [clean('5%', { p95Ms: 900 })]).rollback?.gate, 'maxP95Ms'));
});

describe('a gate that recovers does not undo an earlier rollback', () => {
  const r = runRollout(configOf(), [clean('5%'), spike('25%'), clean('50%'), clean('100%')]);
  test('the later clean stages stay NOT REACHED', () => assert.equal(r.stages.filter((s) => s.decision === 'CONTINUE').length, 1));
  test('the outcome stays rolled-back', () => assert.equal(r.outcome, 'rolled-back'));
  test('the state refuses the next stage after a rollback', () => {
    const state = new RolloutState(configOf());
    state.submit(clean('5%'));
    state.submit(spike('25%'));
    assert.throws(() => state.submit(clean('50%')), RolloutClosedError);
    assert.throws(() => state.submit(clean('50%')), /rolled back at 25%.*final/);
  });
  test('the state refuses a clean resubmit of the same stage', () => {
    const state = new RolloutState(configOf());
    state.submit(spike('5%'));
    assert.throws(() => state.submit(clean('5%')), /final/);
    assert.equal(state.outcome, 'rolled-back');
  });
  test('the rollback record is not changed by the refused submit', () => {
    const state = new RolloutState(configOf());
    state.submit(spike('5%'));
    const before = JSON.stringify(state.rollback);
    try { state.submit(clean('25%')); } catch { /* expected */ }
    assert.equal(JSON.stringify(state.rollback), before);
  });
});

describe('a rollout on hold', () => {
  const thin = runRollout(configOf(), [clean('5%'), clean('25%', { requests: 20, errors: 0, slow: 0 })]);
  test('the outcome is held, exit 1', () => assert.deepEqual([thin.outcome, thin.exitCode], ['held', 1]));
  test('the new version keeps the traffic of the stage on hold', () => assert.equal(thin.trafficNewVersion, 25));
  test('there is no rollback', () => assert.equal(thin.rollback, null));
  test('later stages are NOT REACHED', () => assert.deepEqual(thin.stages.map((s) => s.decision), ['CONTINUE', 'HOLD', 'NOT REACHED', 'NOT REACHED']));
  test('the not-reached reason names the hold', () => assert.match(thin.stages[2]?.reason ?? '', /an earlier stage is on hold/));
  test('a stage with no observation at all holds', () => {
    const r = runRollout(configOf(), [clean('5%')]);
    assert.deepEqual(r.stages.map((s) => s.decision), ['CONTINUE', 'HOLD', 'NOT REACHED', 'NOT REACHED']);
    assert.match(r.stages[1]?.reason ?? '', /no observations for 25% yet/);
  });
  test('no observations at all hold at the first stage', () => assert.deepEqual([runRollout(configOf(), []).outcome, runRollout(configOf(), []).trafficNewVersion], ['held', 5]));
  test('zero requests at the first stage hold', () => assert.equal(runRollout(configOf(), [clean('5%', { requests: 0, errors: 0, slow: 0 })]).outcome, 'held'));
  test('a hold counts the later observations as ignored', () => assert.equal(runRollout(configOf(), [clean('5%', { requests: 1 }), clean('25%')]).ignoredObservations, 1));
});

describe('stages go in order, one at a time', () => {
  test('a later stage first is refused', () => {
    const state = new RolloutState(configOf());
    assert.throws(() => state.submit(clean('25%')), /Stage 25% is not next. The rollout is at 5%/);
  });
  test('an unknown stage is refused', () => assert.throws(() => new RolloutState(configOf()).submit(clean('7%')), /No stage called 7%/));
  test('going back to a finished stage is refused', () => {
    const state = new RolloutState(configOf());
    state.submit(clean('5%'));
    assert.throws(() => state.submit(clean('5%')), /not next/);
  });
  test('a hold accepts more data for the same stage', () => {
    const state = new RolloutState(configOf());
    assert.equal(state.submit(clean('5%', { requests: 10, errors: 0, slow: 0 })).decision, 'HOLD');
    assert.equal(state.outcome, 'held');
    assert.equal(state.submit(clean('5%')).decision, 'CONTINUE');
    assert.equal(state.outcome, 'in-progress');
  });
  test('a held stage still blocks the next one', () => {
    const state = new RolloutState(configOf());
    state.submit(clean('5%', { requests: 10, errors: 0, slow: 0 }));
    assert.throws(() => state.submit(clean('25%')), /not next/);
  });
  test('a held stage can then roll back', () => {
    const state = new RolloutState(configOf());
    state.submit(clean('5%', { requests: 10, errors: 0, slow: 0 }));
    assert.equal(state.submit(spike('5%')).decision, 'ROLLBACK');
    assert.equal(state.outcome, 'rolled-back');
  });
  test('nextStage follows the rollout', () => {
    const state = new RolloutState(configOf());
    assert.equal(state.nextStage?.name, '5%');
    state.submit(clean('5%'));
    assert.equal(state.nextStage?.name, '25%');
  });
  test('the stage list of a finished rollout has no next stage', () => {
    const state = new RolloutState(configOf({}, [100]));
    state.submit(clean('100%'));
    assert.equal(state.nextStage, null);
  });
});

describe('100% reached', () => {
  test('after the last stage the outcome is completed', () => {
    const state = new RolloutState(configOf());
    for (const s of allClean()) state.submit(s);
    assert.equal(state.outcome, 'completed');
  });
  test('nothing is accepted after 100%', () => {
    const state = new RolloutState(configOf());
    for (const s of allClean()) state.submit(s);
    assert.throws(() => state.submit(clean('100%')), /already reached 100%/);
  });
  test('holdForData after the end is refused', () => {
    const state = new RolloutState(configOf({}, [100]));
    state.submit(clean('100%'));
    assert.throws(() => state.holdForData(), RolloutClosedError);
  });
  test('a fresh state is in progress', () => assert.equal(new RolloutState(configOf()).outcome, 'in-progress'));
});

describe('observations are checked against the config', () => {
  test('an observation for an unknown stage is refused', () => assert.throws(() => runRollout(configOf(), [clean('7%')]), InputError));
  test('the message lists the stages', () => assert.throws(() => runRollout(configOf(), [clean('7%')]), /no such stage. Stages are 5%, 25%, 50%, 100%/));
  test('a stage given twice is refused', () => assert.throws(() => runRollout(configOf(), [clean('5%'), clean('5%')]), /appears twice/));
  test('every problem is listed together', () => {
    try {
      runRollout(configOf(), [clean('7%'), clean('8%')]);
      assert.fail('should throw');
    } catch (e) {
      assert.equal((e as InputError).problems.length, 2);
    }
  });
  test('stage names can be custom', () => {
    const config = { ...configOf({}, [100]), stages: [{ ...configOf({}, [100]).stages[0]!, name: 'everyone' }] };
    assert.equal(runRollout(config, [obs({ stage: 'everyone' })]).outcome, 'completed');
  });
});

describe('numeric stages in a whole rollout', () => {
  const base = configOf({}, [5, 100]);
  const custom = { ...base, stages: [{ ...base.stages[0]!, name: 'canary' }, { ...base.stages[1]!, name: 'everyone' }] };
  test('observations given by percent run a rollout with custom names', () => {
    const r = runRollout(custom, [clean('5'), clean('100')]);
    assert.deepEqual([r.outcome, r.stages.map((s) => s.name)], ['completed', ['canary', 'everyone']]);
  });
  test('a rollback by a numeric stage is named by the stage name', () => assert.equal(runRollout(custom, [clean('5', { errors: 60 })]).rollback?.stage, 'canary'));
  test('an unknown number is an input error', () => assert.throws(() => runRollout(custom, [clean('7')]), /no such stage/));
});
