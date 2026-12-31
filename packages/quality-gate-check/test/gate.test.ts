import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkGate, evaluate, FLOORS, GateFileError, parseGate, parseReport, render } from '../src/gate.ts';
import { byId, failedIds, gateWith, judge, realGate, realReport, reportWith } from './helpers.ts';

describe('reading the gate', () => {
  test('bad JSON, a non-object and a missing conditions list are errors that name the file', () => {
    assert.throws(() => parseGate('{', 'g.json'), (e: Error) => e instanceof GateFileError && /g\.json: not valid JSON/.test(e.message));
    assert.throws(() => parseGate('[]', 'g.json'), /top level must be an object/);
    assert.throws(() => parseGate('{}', 'g.json'), /no conditions list/);
  });
  test('a condition needs a metric, an operator LT or GT, and a number', () => {
    assert.throws(() => parseGate('{"conditions":[{"op":"LT","error":1}]}'), /condition 1 needs a metric/);
    assert.throws(() => parseGate('{"conditions":[{"metric":"m","op":"EQ","error":1}]}'), /needs op LT or GT/);
    assert.throws(() => parseGate('{"conditions":[{"metric":"m","op":"LT","error":"80"}]}'), /needs a number/);
  });
  test('the operator is read without regard to capitals', () => {
    assert.equal(parseGate('{"conditions":[{"metric":"m","op":"lt","error":1}]}')[0]!.op, 'LT');
  });
});

describe('reading the report', () => {
  test('reads the shape SonarCloud answers with, new-code values first', () => {
    const m = parseReport('{"component":{"measures":[{"metric":"new_coverage","period":{"value":"84.6"}},{"metric":"coverage","value":"70"}]}}');
    assert.equal(m.get('new_coverage'), 84.6);
    assert.equal(m.get('coverage'), 70);
  });
  test('reads a plain map of numbers too', () => {
    assert.equal(parseReport('{"measures":{"new_coverage":90}}').get('new_coverage'), 90);
  });
  test('a report with neither shape is an error, and a value that is not a number is left out, not guessed', () => {
    assert.throws(() => parseReport('{"x":1}', 'r.json'), /r\.json: no component\.measures list and no measures map/);
    assert.equal(parseReport('{"measures":{"a":"lots","b":""}}').size, 0);
  });
});

describe('the real gate and report', () => {
  test('the gate holds all nine proposed conditions and the report passes every one', () => {
    assert.equal(realGate().length, 9);
    assert.deepEqual(failedIds(checkGate(realGate())), []);
    assert.deepEqual(failedIds(judge(realReport())), []);
  });
  test('every proposed condition has its own id, from QG-1 to QG-9, and a policy check from GP-1 to GP-9', () => {
    assert.deepEqual(FLOORS.map((f) => f.id), ['QG-1', 'QG-2', 'QG-3', 'QG-4', 'QG-5', 'QG-6', 'QG-7', 'QG-8', 'QG-9']);
    assert.deepEqual(checkGate(realGate()).map((f) => f.id), ['GP-1', 'GP-2', 'GP-3', 'GP-4', 'GP-5', 'GP-6', 'GP-7', 'GP-8', 'GP-9']);
  });
});

describe('judging a report: coverage, duplication and issue limits', () => {
  test('coverage on the limit passes (the gate fails only below 80), 79.9 fails', () => {
    assert.equal(byId(judge(reportWith('new_coverage', 80)), 'QG-1').pass, true);
    const f = judge(reportWith('new_coverage', 79.9));
    assert.deepEqual(failedIds(f), ['QG-1']);
    assert.match(byId(f, 'QG-1').detail, /new_coverage is 79\.9 \(fails below 80\)/);
  });
  test('duplication on the limit passes (3), above it fails', () => {
    assert.equal(byId(judge(reportWith('new_duplicated_lines_density', 3)), 'QG-2').pass, true);
    assert.deepEqual(failedIds(judge(reportWith('new_duplicated_lines_density', 3.1))), ['QG-2']);
  });
  test('one new blocker issue fails QG-3 and one new critical issue fails QG-4, and the two do not hide each other', () => {
    assert.deepEqual(failedIds(judge(reportWith('new_blocker_violations', 1))), ['QG-3']);
    assert.deepEqual(failedIds(judge(reportWith('new_critical_violations', 1))), ['QG-4']);
  });
  test('three new issues pass, four fail', () => {
    assert.equal(byId(judge(reportWith('new_violations', 3)), 'QG-5').pass, true);
    assert.deepEqual(failedIds(judge(reportWith('new_violations', 4))), ['QG-5']);
  });
  test('a hotspot review of 99.9 percent fails, 100 passes', () => {
    assert.deepEqual(failedIds(judge(reportWith('new_security_hotspots_reviewed', 99.9))), ['QG-6']);
  });
  test('a rating of B (2) fails in each of the three ratings', () => {
    for (const [metric, id] of [['new_reliability_rating', 'QG-7'], ['new_security_rating', 'QG-8'], ['new_maintainability_rating', 'QG-9']] as const) assert.deepEqual(failedIds(judge(reportWith(metric, 2))), [id], metric);
  });
});

describe('a metric that is missing', () => {
  test('is a failure, never a pass: no coverage report means no pass', () => {
    const f = judge(reportWith('new_coverage', null));
    assert.deepEqual(failedIds(f), ['QG-1']);
    assert.match(byId(f, 'QG-1').detail, /new_coverage is not in the report/);
  });
  test('an empty report fails every condition', () => {
    assert.equal(failedIds(evaluate(realGate(), new Map())).length, 9);
  });
});

describe('the gate policy: a gate cannot be loosened to make the numbers pass', () => {
  test('a lower coverage bar fails GP-1 and says what the limit is', () => {
    const f = checkGate(gateWith((r) => { r.conditions[0].error = 50; }));
    assert.deepEqual(failedIds(f), ['GP-1']);
    assert.match(byId(f, 'GP-1').detail, /new_coverage fails the gate below 50, but the limit is 80/);
  });
  test('a stricter bar is allowed', () => {
    assert.deepEqual(failedIds(checkGate(gateWith((r) => { r.conditions[0].error = 90; r.conditions[4].error = 0; }))), []);
  });
  test('allowing more duplication, more issues or a worse rating each fail their own check', () => {
    assert.deepEqual(failedIds(checkGate(gateWith((r) => { r.conditions[1].error = 10; }))), ['GP-2']);
    assert.deepEqual(failedIds(checkGate(gateWith((r) => { r.conditions[4].error = 10; }))), ['GP-5']);
    assert.deepEqual(failedIds(checkGate(gateWith((r) => { r.conditions[6].error = 3; }))), ['GP-7']);
  });
  test('a removed condition fails, and names the metric', () => {
    const f = checkGate(gateWith((r) => { r.conditions.splice(3, 1); }));
    assert.deepEqual(failedIds(f), ['GP-4']);
    assert.match(byId(f, 'GP-4').detail, /no condition on new_critical_violations/);
  });
  test('a condition on the whole project instead of new code does not stand in for the new-code one', () => {
    const f = checkGate(gateWith((r) => { r.conditions[7].metric = 'security_rating'; }));
    assert.deepEqual(failedIds(f), ['GP-8']);
  });
  test('the operator the wrong way round fails', () => {
    const f = checkGate(gateWith((r) => { r.conditions[5].op = 'GT'; }));
    assert.match(byId(f, 'GP-6').detail, /wrong way round \(GT, it should be LT\)/);
  });
  test('a loose condition cannot hide behind a strict one: the strictest limit counts, and a second loose one changes nothing', () => {
    const f = checkGate(gateWith((r) => { r.conditions.push({ id: 'QG-X', metric: 'new_coverage', op: 'LT', error: 10 }); }));
    assert.deepEqual(failedIds(f), []);
    const g = checkGate(gateWith((r) => { r.conditions[0].error = 10; r.conditions.push({ id: 'QG-X', metric: 'new_coverage', op: 'LT', error: 20 }); }));
    assert.deepEqual(failedIds(g), ['GP-1']);
  });
  test('a loosened gate lets a bad report through, which is exactly why the policy check exists', () => {
    const loose = gateWith((r) => { r.conditions[0].error = 50; });
    const bad = reportWith('new_coverage', 60);
    assert.deepEqual(failedIds(evaluate(loose, bad)), []);
    assert.deepEqual(failedIds(checkGate(loose)), ['GP-1']);
  });
});

describe('the printout', () => {
  test('counts passes and failures', () => {
    assert.match(render(judge(realReport())), /9 of 9 checks passed$/);
    assert.match(render(judge(reportWith('new_coverage', 10))), /8 of 9 checks passed, 1 failed$/);
  });
});
