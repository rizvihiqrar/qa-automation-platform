import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loadConfig, parseConfig } from '../src/config.ts';
import { InputError } from '../src/types.ts';
import { PKG, parsed, rawConfig, tempDir, writeIn } from './helpers.ts';

const refuses = (raw: unknown, re: RegExp, override?: unknown) => assert.throws(() => parseConfig(raw, override), (e: unknown) => e instanceof InputError && re.test(e.message));

describe('a good config', () => {
  test('stages get default names from their percent', () => assert.deepEqual(parsed().stages.map((s) => s.name), ['5%', '25%', '100%']));
  test('defaults are merged into every stage', () => assert.ok(parsed().stages.every((s) => s.gates.maxErrorRate === 0.02 && s.gates.minRequests === 100)));
  test('a stage can override a default', () => {
    const c = parsed({ stages: [{ percent: 5, gates: { maxErrorRate: 0.5 } }, { percent: 100 }] });
    assert.deepEqual(c.stages.map((s) => s.gates.maxErrorRate), [0.5, 0.02]);
  });
  test('null switches a default gate off', () => {
    const c = parsed({ defaults: { maxErrorRate: 0.02, maxSlowShare: 0.05, minRequests: 1 }, stages: [{ percent: 100, gates: { maxSlowShare: null } }] });
    assert.deepEqual([c.stages[0]?.gates.maxErrorRate, c.stages[0]?.gates.maxSlowShare], [0.02, null]);
  });
  test('holdMargin defaults to 0', () => assert.equal(parsed().stages[0]?.gates.holdMargin, 0));
  test('custom gates are read', () => assert.deepEqual(parsed({ defaults: { minRequests: 1, custom: [{ metric: 'timeouts', max: 3 }] } }).stages[0]?.gates.custom, [{ metric: 'timeouts', max: 3 }]));
  test('a stage custom list replaces the default list', () => {
    const c = parsed({ defaults: { minRequests: 1, custom: [{ metric: 'a', max: 1 }] }, stages: [{ percent: 100, gates: { custom: [{ metric: 'b', max: 2 }] } }] });
    assert.deepEqual(c.stages[0]?.gates.custom, [{ metric: 'b', max: 2 }]);
  });
  test('an explicit stage name is kept', () => assert.equal(parsed({ stages: [{ percent: 100, name: 'everyone' }] }).stages[0]?.name, 'everyone'));
  test('percent may be a fraction such as 2.5', () => assert.equal(parsed({ stages: [{ percent: 2.5 }, { percent: 100 }] }).stages[0]?.name, '2.5%'));
  test('the defaults override beats the file defaults', () => assert.equal(parseConfig(rawConfig(), { holdMargin: 0.2 }).stages[0]?.gates.holdMargin, 0.2));
  test('the service and release are kept', () => assert.deepEqual([parsed().service, parsed().release], ['Test Service', '1.0.0']));
  test('limits of exactly 0 and 1 are allowed', () => assert.equal(parsed({ defaults: { maxErrorRate: 1, maxSlowShare: 0, minRequests: 1 } }).stages[0]?.gates.maxSlowShare, 0));
  test('a single stage at 100 is a valid rollout', () => assert.equal(parsed({ stages: [{ percent: 100 }] }).stages.length, 1));
});

describe('stage order and the last stage', () => {
  test('stages must go up', () => refuses(rawConfig({ stages: [{ percent: 25 }, { percent: 5 }, { percent: 100 }] }), /not above the stage before it \(25\)/));
  test('the same percent twice is refused', () => refuses(rawConfig({ stages: [{ percent: 25 }, { percent: 25 }, { percent: 100 }] }), /not above the stage before it/));
  test('the last stage must be 100', () => refuses(rawConfig({ stages: [{ percent: 5 }, { percent: 50 }] }), /last stage must be 100/));
  test('a percent above 100 is refused', () => refuses(rawConfig({ stages: [{ percent: 150 }] }), /above 0 and at most 100/));
  test('a percent of 0 is refused', () => refuses(rawConfig({ stages: [{ percent: 0 }, { percent: 100 }] }), /above 0 and at most 100/));
  test('a negative percent is refused', () => refuses(rawConfig({ stages: [{ percent: -5 }, { percent: 100 }] }), /above 0 and at most 100/));
  test('NaN percent is refused', () => refuses(rawConfig({ stages: [{ percent: Number.NaN }, { percent: 100 }] }), /above 0 and at most 100/));
  test('a text percent is refused', () => refuses(rawConfig({ stages: [{ percent: '5' }, { percent: 100 }] }), /above 0 and at most 100/));
  test('no stages is refused', () => refuses(rawConfig({ stages: [] }), /at least one stage/));
  test('stages that are not a list are refused', () => refuses(rawConfig({ stages: 'x' }), /at least one stage/));
  test('a stage that is not an object is refused', () => refuses(rawConfig({ stages: [5, { percent: 100 }] }), /stages\[0\]: must be an object/));
  test('a repeated stage name is refused', () => refuses(rawConfig({ stages: [{ percent: 5, name: 'a' }, { percent: 100, name: 'a' }] }), /"a" is used twice/));
  test('an empty stage name is refused', () => refuses(rawConfig({ stages: [{ percent: 100, name: ' ' }] }), /name: must be a non-empty text/));
});

describe('gate values', () => {
  const bad: Array<[string, Record<string, unknown>, RegExp]> = [
    ['error rate above 1', { maxErrorRate: 1.5 }, /maxErrorRate: must be a number from 0 to 1/],
    ['error rate negative', { maxErrorRate: -0.01 }, /maxErrorRate/],
    ['error rate NaN', { maxErrorRate: Number.NaN }, /maxErrorRate/],
    ['error rate as text', { maxErrorRate: '2%' }, /maxErrorRate/],
    ['slow share above 1', { maxSlowShare: 2 }, /maxSlowShare/],
    ['slow share negative', { maxSlowShare: -1 }, /maxSlowShare/],
    ['p95 negative', { maxP95Ms: -1 }, /maxP95Ms/],
    ['p95 NaN', { maxP95Ms: Number.NaN }, /maxP95Ms/],
    ['p95 infinite', { maxP95Ms: Infinity }, /maxP95Ms/],
    ['minRequests 0', { minRequests: 0 }, /minRequests: must be a whole number, 1 or more/],
    ['minRequests fractional', { minRequests: 10.5 }, /minRequests/],
    ['minRequests negative', { minRequests: -5 }, /minRequests/],
    ['holdMargin 1', { holdMargin: 1 }, /holdMargin/],
    ['holdMargin negative', { holdMargin: -0.1 }, /holdMargin/],
    ['custom not a list', { custom: {} }, /custom: must be a list/],
    ['custom item not an object', { custom: [3] }, /custom\[0\]: must be an object/],
    ['custom with a bad metric', { custom: [{ metric: '1a', max: 1 }] }, /metric: must be a name/],
    ['custom with a negative max', { custom: [{ metric: 'a', max: -1 }] }, /max: must be a number, 0 or more/],
    ['custom with NaN max', { custom: [{ metric: 'a', max: Number.NaN }] }, /max/],
    ['custom with an unknown key', { custom: [{ metric: 'a', max: 1, extra: 1 }] }, /unknown key "extra"/],
    ['an unknown gate key', { maxErrors: 0.1 }, /unknown key "maxErrors"\. Known keys: maxErrorRate/],
  ];
  for (const [name, gates, re] of bad) test(`refused: ${name}`, () => refuses(rawConfig({ defaults: { minRequests: 1, maxErrorRate: 0.1, ...gates } }), re));
  test('gates that are not an object are refused', () => refuses(rawConfig({ stages: [{ percent: 100, gates: 3 }] }), /gates: must be an object/));
  test('a stage with no gate at all is refused', () => refuses(rawConfig({ defaults: { minRequests: 1 }, stages: [{ percent: 100 }] }), /has no gate/));
  test('switching off the only gate leaves no gate', () => refuses(rawConfig({ stages: [{ percent: 100, gates: { maxErrorRate: null } }] }), /has no gate/));
  test('a missing minRequests is refused', () => refuses(rawConfig({ defaults: { maxErrorRate: 0.1 } }), /no minRequests/));
  test('a bad defaults override is refused', () => refuses(rawConfig(), /defaults override.holdMargin/, { holdMargin: 5 }));
});

describe('the top level', () => {
  test('not an object', () => refuses([], /must be a JSON object/));
  test('null', () => refuses(null, /must be a JSON object/));
  test('no service', () => refuses(rawConfig({ service: '' }), /config.service/));
  test('no release', () => refuses(rawConfig({ release: undefined }), /config.release/));
  test('an unknown top-level key', () => refuses(rawConfig({ stage: [] }), /unknown key "stage"/));
  test('every problem is listed at once', () => {
    try {
      parseConfig({ service: '', release: '', stages: [{ percent: 500 }] });
      assert.fail('should throw');
    } catch (e) {
      assert.ok((e as InputError).problems.length >= 3);
    }
  });
});

describe('loadConfig', () => {
  test('loads the example config from the scenarios file shape', () => {
    const dir = tempDir();
    const file = writeIn(dir, 'c.json', JSON.stringify(rawConfig()));
    assert.equal(loadConfig(file).stages.length, 3);
  });
  test('a missing file is an input error', () => assert.throws(() => loadConfig(`${PKG}nope.json`), /Cannot read the config file/));
  test('bad JSON is an input error', () => assert.throws(() => loadConfig(writeIn(tempDir(), 'c.json', '{')), /not valid JSON/));
  test('a byte order mark is tolerated', () => assert.equal(loadConfig(writeIn(tempDir(), 'c.json', `\uFEFF${JSON.stringify(rawConfig())}`)).release, '1.0.0'));
});

describe('a scenario defaults override beats a stage that sets the same gate', () => {
  const raw = rawConfig({ stages: [{ percent: 5, gates: { maxErrorRate: 0.5 } }, { percent: 100 }] });
  test('without an override the stage keeps its own value', () => assert.equal(parseConfig(raw).stages[0]?.gates.maxErrorRate, 0.5));
  test('a tighter override wins over the stage value', () => assert.deepEqual(parseConfig(raw, { maxErrorRate: 0.01 }).stages.map((s) => s.gates.maxErrorRate), [0.01, 0.01]));
  test('an override of one gate leaves the stage values of other gates', () => {
    const c = parseConfig(rawConfig({ stages: [{ percent: 100, gates: { maxSlowShare: 0.3 } }] }), { maxErrorRate: 0.01 });
    assert.deepEqual([c.stages[0]?.gates.maxErrorRate, c.stages[0]?.gates.maxSlowShare], [0.01, 0.3]);
  });
  test('an override of null switches the gate off even where a stage sets it', () => {
    const c = parseConfig(rawConfig({ defaults: { minRequests: 1, maxErrorRate: 0.1, maxSlowShare: 0.2 }, stages: [{ percent: 100, gates: { maxSlowShare: 0.3 } }] }), { maxSlowShare: null });
    assert.equal(c.stages[0]?.gates.maxSlowShare, null);
  });
  test('an override of minRequests wins too', () => assert.equal(parseConfig(rawConfig({ stages: [{ percent: 100, gates: { minRequests: 5 } }] }), { minRequests: 50 }).stages[0]?.gates.minRequests, 50));
  test('in a scenarios file the override beats a stage that sets the gate', async () => {
    const { parseScenarios } = await import('../src/scenarios.ts');
    const file = {
      config: rawConfig({ stages: [{ percent: 5, gates: { maxErrorRate: 0.5 } }, { percent: 100 }] }),
      scenarios: [{ name: 'tight', defaults: { maxErrorRate: 0.01 }, observations: [{ stage: '5%', requests: 1000, errors: 50, slow: 0 }], expected: { outcome: 'rolled-back', rollbackStage: '5%', rollbackGate: 'maxErrorRate', decisions: { '5%': 'ROLLBACK', '100%': 'NOT REACHED' } } }],
    };
    const { runScenario } = await import('../src/scenarios.ts');
    const s = parseScenarios(file)[0]!;
    assert.equal(s.config.stages[0]?.gates.maxErrorRate, 0.01);
    assert.deepEqual(runScenario(s).mismatches, []);
  });
});
