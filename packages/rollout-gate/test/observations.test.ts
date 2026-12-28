import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkAgainstConfig, loadObservations, parseCsv, parseObservation, parseObservations } from '../src/observations.ts';
import { InputError } from '../src/types.ts';
import { PKG, configOf, tempDir, writeIn } from './helpers.ts';

const one = (raw: unknown) => {
  const problems: string[] = [];
  const o = parseObservation(raw, 'row', problems);
  return { o, problems };
};
const good = { stage: '25%', requests: 1000, errors: 5, slow: 10, p95Ms: 400 };

describe('one observation', () => {
  test('a good row is read', () => assert.deepEqual(one(good).o, { stage: '25%', requests: 1000, errors: 5, slow: 10, p95Ms: 400, extras: {} }));
  test('a numeric stage is kept as the number it is, in text', () => assert.equal(one({ ...good, stage: 25 }).o?.stage, '25'));
  test('a stage given as digits in text is kept as written', () => assert.equal(one({ ...good, stage: ' 25 ' }).o?.stage, '25'));
  test('a custom stage name is kept', () => assert.equal(one({ ...good, stage: 'everyone' }).o?.stage, 'everyone'));
  test('p95 may be left out', () => assert.equal(one({ stage: '5%', requests: 1, errors: 0, slow: 0 }).o?.p95Ms, null));
  test('p95 may be null', () => assert.equal(one({ ...good, p95Ms: null }).o?.p95Ms, null));
  test('numbers written as text are accepted', () => assert.equal(one({ ...good, requests: '1000', errors: '5' }).o?.requests, 1000));
  test('extras are read', () => assert.deepEqual(one({ ...good, extras: { timeouts: 3 } }).o?.extras, { timeouts: 3 }));
  test('zero requests are allowed, the engine holds on them', () => assert.equal(one({ stage: '5%', requests: 0, errors: 0, slow: 0 }).o?.requests, 0));

  const bad: Array<[string, Record<string, unknown>, RegExp]> = [
    ['NaN requests', { requests: Number.NaN }, /requests: must be a whole number/],
    ['negative requests', { requests: -1 }, /requests/],
    ['fractional requests', { requests: 10.5 }, /requests/],
    ['infinite requests', { requests: Infinity }, /requests/],
    ['empty-text requests', { requests: '' }, /requests/],
    ['words as requests', { requests: 'many' }, /requests/],
    ['null requests', { requests: null }, /requests/],
    ['NaN errors', { errors: Number.NaN }, /errors/],
    ['negative errors', { errors: -2 }, /errors/],
    ['NaN slow', { slow: Number.NaN }, /slow/],
    ['negative slow', { slow: -2 }, /slow/],
    ['errors above requests', { errors: 1001 }, /errors: 1001 is more than the 1000 requests/],
    ['slow above requests', { slow: 1001 }, /slow: 1001 is more than the 1000 requests/],
    ['negative p95', { p95Ms: -5 }, /p95Ms/],
    ['NaN p95', { p95Ms: Number.NaN }, /p95Ms/],
    ['words as p95', { p95Ms: 'fast' }, /p95Ms/],
    ['no stage', { stage: undefined }, /stage: must be a stage name/],
    ['an empty stage', { stage: '  ' }, /stage/],
    ['extras that are not an object', { extras: 5 }, /extras: must be an object/],
    ['a negative extra', { extras: { timeouts: -1 } }, /extras.timeouts/],
    ['a NaN extra', { extras: { timeouts: Number.NaN } }, /extras.timeouts/],
    ['a bad extra name', { extras: { '1x': 1 } }, /not a metric name/],
  ];
  for (const [name, change, re] of bad) {
    test(`refused: ${name}`, () => {
      const r = one({ ...good, ...change });
      assert.equal(r.o, null);
      assert.ok(r.problems.some((p) => re.test(p)), r.problems.join(' | '));
    });
  }
  test('a row that is not an object is refused', () => assert.match(one(5).problems[0] ?? '', /must be an object/));
  test('errors equal to requests is allowed', () => assert.equal(one({ ...good, errors: 1000 }).o?.errors, 1000));
});

describe('a list of observations', () => {
  test('a plain list', () => assert.equal(parseObservations([good, { ...good, stage: '50%' }]).length, 2));
  test('an object with an observations list', () => assert.equal(parseObservations({ observations: [good] }).length, 1));
  test('anything else is refused', () => assert.throws(() => parseObservations({ rows: [] }), /must be a list/));
  test('all bad rows are listed together', () => {
    try {
      parseObservations([{ ...good, requests: -1 }, { ...good, errors: -1 }]);
      assert.fail('should throw');
    } catch (e) {
      assert.deepEqual((e as InputError).problems.map((p) => p.slice(0, 15).replace(/\.$/, '')), ['observations[0]', 'observations[1]']);
    }
  });
  test('an empty list is allowed, the rollout then holds', () => assert.deepEqual(parseObservations([]), []));
});

describe('CSV', () => {
  const csv = 'stage,requests,errors,slow,p95Ms\n5%,200,2,3,397\n25%,1000,60,16,395\n';
  test('rows are read', () => assert.deepEqual(parseCsv(csv).map((o) => [o.stage, o.requests, o.errors, o.slow, o.p95Ms]), [['5%', 200, 2, 3, 397], ['25%', 1000, 60, 16, 395]]));
  test('Windows line endings are tolerated', () => assert.equal(parseCsv(csv.replace(/\n/g, '\r\n')).length, 2));
  test('a byte order mark is tolerated', () => assert.equal(parseCsv(`\uFEFF${csv}`).length, 2));
  test('blank lines are skipped', () => assert.equal(parseCsv(`${csv}\n\n`).length, 2));
  test('extra columns become extras', () => assert.deepEqual(parseCsv('stage,requests,errors,slow,timeouts\n5%,200,2,3,4\n')[0]?.extras, { timeouts: 4 }));
  test('p95Ms may be left blank', () => assert.equal(parseCsv('stage,requests,errors,slow,p95Ms\n5%,200,2,3,\n')[0]?.p95Ms, null));
  test('the p95Ms column may be absent', () => assert.equal(parseCsv('stage,requests,errors,slow\n5%,200,2,3\n')[0]?.p95Ms, null));
  test('columns may be in any order', () => assert.equal(parseCsv('slow,errors,stage,requests\n3,2,5%,200\n')[0]?.requests, 200));
  test('a blank extra cell is not a metric', () => assert.deepEqual(parseCsv('stage,requests,errors,slow,timeouts\n5%,200,2,3,\n')[0]?.extras, {}));
  test('an empty file is refused', () => assert.throws(() => parseCsv(''), /empty/));
  test('a missing column is refused', () => assert.throws(() => parseCsv('stage,requests,errors\n5%,1,0\n'), /no "slow" column/));
  test('a repeated column is refused', () => assert.throws(() => parseCsv('stage,requests,requests,errors,slow\n5%,1,1,0,0\n'), /repeats a column/));
  test('a header with no rows is refused', () => assert.throws(() => parseCsv('stage,requests,errors,slow\n'), /no rows/));
  test('a short row is refused with its row number', () => assert.throws(() => parseCsv('stage,requests,errors,slow\n5%,1,0\n'), /CSV row 2: 3 cells, the header has 4/));
  test('a bad number is refused with its row number', () => assert.throws(() => parseCsv('stage,requests,errors,slow\n5%,1,0,0\n25%,x,0,0\n'), /CSV row 3.requests/));
  test('NaN text is refused', () => assert.throws(() => parseCsv('stage,requests,errors,slow\n5%,NaN,0,0\n'), /requests/));
  test('a negative number is refused', () => assert.throws(() => parseCsv('stage,requests,errors,slow\n5%,100,-1,0\n'), /errors/));
});

describe('loading files', () => {
  test('a JSON file', () => assert.equal(loadObservations(writeIn(tempDir(), 'o.json', JSON.stringify([good]))).length, 1));
  test('a CSV file by its extension', () => assert.equal(loadObservations(writeIn(tempDir(), 'o.csv', 'stage,requests,errors,slow\n5%,1,0,0\n')).length, 1));
  test('an upper-case extension also reads as CSV', () => assert.equal(loadObservations(writeIn(tempDir(), 'o.CSV', 'stage,requests,errors,slow\n5%,1,0,0\n')).length, 1));
  test('a missing JSON file', () => assert.throws(() => loadObservations(`${PKG}nope.json`), /Cannot read the observations file/));
  test('a missing CSV file', () => assert.throws(() => loadObservations(`${PKG}nope.csv`), /Cannot read the observations file/));
  test('broken JSON', () => assert.throws(() => loadObservations(writeIn(tempDir(), 'o.json', '[')), /not valid JSON/));
});

describe('checking against the config', () => {
  const stage = (s: string) => ({ ...good, stage: s, extras: {} }) as never;
  test('known stages pass', () => assert.doesNotThrow(() => checkAgainstConfig(configOf(), [stage('5%'), stage('25%')])));
  test('an unknown stage is refused', () => assert.throws(() => checkAgainstConfig(configOf(), [stage('6%')]), /no such stage/));
  test('a repeated stage is refused', () => assert.throws(() => checkAgainstConfig(configOf(), [stage('5%'), stage('5%')]), /appears twice/));
});

describe('numeric stages match a name or a percent', () => {
  const named = { service: 'S', release: '1', stages: [
    { name: 'canary', percent: 5, gates: { maxErrorRate: 0.02, maxSlowShare: null, maxP95Ms: null, minRequests: 1, holdMargin: 0, custom: [] } },
    { name: '25', percent: 50, gates: { maxErrorRate: 0.02, maxSlowShare: null, maxP95Ms: null, minRequests: 1, holdMargin: 0, custom: [] } },
    { name: 'everyone', percent: 100, gates: { maxErrorRate: 0.02, maxSlowShare: null, maxP95Ms: null, minRequests: 1, holdMargin: 0, custom: [] } },
  ] };
  const row = (stage: string) => ({ stage, requests: 10, errors: 0, slow: 0, p95Ms: null, extras: {} });
  test('the number 5 finds the stage named canary with percent 5', () => assert.equal(checkAgainstConfig(named, [row('5')])[0]?.stage, 'canary'));
  test('the text "5" finds it too, through a file', () => assert.equal(checkAgainstConfig(named, parseObservations([{ stage: '5', requests: 10, errors: 0, slow: 0 }]))[0]?.stage, 'canary'));
  test('a CSV cell of 5 finds it', () => assert.equal(checkAgainstConfig(named, parseCsv('stage,requests,errors,slow\n5,10,0,0\n'))[0]?.stage, 'canary'));
  test('a stage named 25 is found by its name before any percent', () => assert.equal(checkAgainstConfig(named, [row('25')])[0]?.stage, '25'));
  test('a stage named 25 with percent 50 is also found by 50', () => assert.equal(checkAgainstConfig(named, [row('50')])[0]?.stage, '25'));
  test('the usual 25% name still works', () => assert.equal(checkAgainstConfig(configOf(), [row('25%')])[0]?.stage, '25%'));
  test('the number 25 finds the stage 25% by its percent', () => assert.equal(checkAgainstConfig(configOf(), [row('25')])[0]?.stage, '25%'));
  test('an unknown number gives a clear no-such-stage error', () => assert.throws(() => checkAgainstConfig(named, [row('7')]), /Observation for "7": no such stage. Stages are canary, 25, everyone./));
  test('a number given twice by name and percent appears twice', () => assert.throws(() => checkAgainstConfig(configOf(), [row('25'), row('25%')]), /appears twice/));
  test('an unknown name gives the same clear error', () => assert.throws(() => checkAgainstConfig(named, [row('beta')]), /"beta": no such stage/));
  test('a number with no match gives no stage even if its text is a name elsewhere', () => assert.throws(() => checkAgainstConfig(named, [row('5%')]), /no such stage/));
});
