import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { runRollout } from '../src/engine.ts';
import { loadScenarios, parseScenarios, runScenario } from '../src/scenarios.ts';
import { InputError } from '../src/types.ts';
import { SCENARIOS, rawConfig } from './helpers.ts';

const raw = JSON.parse(fs.readFileSync(SCENARIOS, 'utf8')) as { config: unknown; scenarios: Array<Record<string, unknown>> };
const scenarios = loadScenarios(SCENARIOS);
const named = (n: string) => scenarios.find((s) => s.name === n)!;
const expected = { outcome: 'completed', decisions: { '5%': 'CONTINUE', '100%': 'CONTINUE' } };
const tiny = (over: Record<string, unknown>) => ({ config: rawConfig({ stages: [{ percent: 5 }, { percent: 100 }] }), scenarios: [{ name: 'x', observations: [], expected, ...over }] });

describe('the seeded scenarios file', () => {
  test('has 6 scenarios', () => assert.equal(scenarios.length, 6));
  test('names are unique', () => assert.equal(new Set(scenarios.map((s) => s.name)).size, 6));
  test('covers a clean rollout, a spike, slow requests, too little traffic, the limit and no undo', () =>
    assert.deepEqual(scenarios.map((s) => s.name), ['clean-rollout', 'error-spike-at-25', 'slow-requests-at-50', 'too-little-traffic-at-5', 'exactly-at-limit-then-one-over', 'recovery-does-not-undo-rollback']));
  for (const s of scenarios) {
    test(`${s.name}: the engine says what the file expects`, () => assert.deepEqual(runScenario(s).mismatches, []));
    test(`${s.name}: every stage has an expected decision`, () => assert.deepEqual(Object.keys(s.expected.decisions), s.config.stages.map((x) => x.name)));
  }
  test('the same file gives the same observations every time', () => assert.deepEqual(loadScenarios(SCENARIOS).map((s) => s.observations), scenarios.map((s) => s.observations)));
  test('a spike scenario is a spike: 25% above the limit, 5% below it', () => {
    const r = runScenario(named('error-spike-at-25')).result;
    assert.ok((r.stages[0]?.observation?.errors ?? 99) / (r.stages[0]?.observation?.requests ?? 1) < 0.02);
    assert.ok((r.stages[1]?.observation?.errors ?? 0) / (r.stages[1]?.observation?.requests ?? 1) > 0.02);
  });
  test('too little traffic is below the minimum, and the result is HOLD not pass', () => {
    const r = runScenario(named('too-little-traffic-at-5')).result;
    assert.equal(r.stages[0]?.observation?.requests, 80);
    assert.equal(r.stages[0]?.decision, 'HOLD');
    assert.equal(r.rollback, null);
  });
  test('at the limit: 4 of 200 errors and 50 of 1000 slow continue, 41 of 2000 rolls back', () => {
    const r = runScenario(named('exactly-at-limit-then-one-over')).result;
    assert.deepEqual(r.stages.map((s) => s.decision), ['CONTINUE', 'CONTINUE', 'ROLLBACK', 'NOT REACHED']);
    assert.deepEqual([r.rollback?.observed, r.rollback?.limit], [0.0205, 0.02]);
  });
  test('recovery: the clean 50% and 100% numbers are ignored', () => {
    const r = runScenario(named('recovery-does-not-undo-rollback')).result;
    assert.equal(r.ignoredObservations, 2);
    assert.equal(r.trafficNewVersion, 0);
  });
  test('the clean rollout carries 100%', () => assert.equal(runScenario(named('clean-rollout')).result.trafficNewVersion, 100));
  test('the scenario with a margin of 0 overrides only the margin', () => {
    assert.equal(named('exactly-at-limit-then-one-over').config.stages[0]?.gates.holdMargin, 0);
    assert.equal(named('clean-rollout').config.stages[0]?.gates.holdMargin, 0.1);
    assert.equal(named('exactly-at-limit-then-one-over').config.stages[0]?.gates.maxErrorRate, 0.02);
  });
  test('with the 10% margin, exactly at the limit would hold instead', () => {
    const s = named('exactly-at-limit-then-one-over');
    const r = runRollout(named('clean-rollout').config, s.observations);
    assert.equal(r.stages[0]?.decision, 'HOLD');
  });
  test('the file holds no word that marks it as real', () => assert.doesNotMatch(fs.readFileSync(SCENARIOS, 'utf8'), /planted/i));
});

describe('the scenario runner notices a wrong expectation', () => {
  test('a wrong outcome is reported', () => {
    const s = structuredClone(scenarios[0]!);
    s.expected.outcome = 'held';
    assert.ok(runScenario(s).mismatches.some((m) => /outcome is completed, expected held/.test(m)));
  });
  test('a wrong stage decision is reported', () => {
    const s = structuredClone(scenarios[0]!);
    s.expected.decisions['25%'] = 'HOLD';
    assert.ok(runScenario(s).mismatches.some((m) => /stage 25% is CONTINUE, expected HOLD/.test(m)));
  });
  test('a wrong rollback gate is reported', () => {
    const s = structuredClone(scenarios[1]!);
    s.expected.rollbackGate = 'maxP95Ms';
    assert.ok(runScenario(s).mismatches.some((m) => /rollback gate is maxErrorRate, expected maxP95Ms/.test(m)));
  });
  test('a wrong rollback stage is reported', () => {
    const s = structuredClone(scenarios[1]!);
    s.expected.rollbackStage = '50%';
    assert.ok(runScenario(s).mismatches.some((m) => /rollback stage is 25%, expected 50%/.test(m)));
  });
});

describe('a bad scenarios file', () => {
  const refuses = (v: unknown, re: RegExp) => assert.throws(() => parseScenarios(v), (e: unknown) => e instanceof InputError && re.test(e.message));
  test('not an object', () => refuses([], /must be a JSON object/));
  test('no scenarios', () => refuses({ config: raw.config, scenarios: [] }, /at least one scenario/));
  test('a bad config is refused', () => refuses({ config: {}, scenarios: [{}] }, /config/));
  test('neither observations nor simulate', () => refuses(tiny({ observations: undefined }), /either "observations".*or "simulate"/));
  test('both observations and simulate', () => refuses(tiny({ simulate: { baseRequests: 10 } }), /not both/));
  test('a repeated name', () => refuses({ ...tiny({}), scenarios: [tiny({}).scenarios[0], tiny({}).scenarios[0]] }, /used twice/));
  test('a missing name', () => refuses(tiny({ name: '' }), /name: must be a name/));
  test('a bad seed', () => refuses(tiny({ seed: -1 }), /seed/));
  test('a bad expected outcome', () => refuses(tiny({ expected: { outcome: 'maybe', decisions: {} } }), /expected.outcome/));
  test('a missing expected decision', () => refuses(tiny({ expected: { outcome: 'completed', decisions: { '5%': 'CONTINUE' } } }), /no decision for stage 100%/));
  test('expected missing entirely', () => refuses(tiny({ expected: undefined }), /expected: must be an object/));
  test('a bad observation inside a scenario names the scenario row', () => refuses(tiny({ observations: [{ stage: '5%' }] }), /scenarios\[0\].*requests/));
  test('a bad simulate inside a scenario is refused', () => refuses(tiny({ observations: undefined, simulate: {} }), /baseRequests/));
  test('a bad defaults override is refused', () => refuses(tiny({ defaults: { holdMargin: 3 } }), /holdMargin/));
  test('a scenario that is not an object', () => refuses({ config: raw.config, scenarios: [5] }, /must be an object/));
  test('a missing file', () => assert.throws(() => loadScenarios('no-such-file.json'), /Cannot read the scenarios file/));
});
