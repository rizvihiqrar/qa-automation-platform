import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkGate, evaluate, parseGate, parseReport } from '../src/gate.ts';
import { failedIds, read, realGate, reportRaw } from './helpers.ts';

describe('the real files', () => {
  test('use mock names only: the project key, the name and no real organization or token', () => {
    const text = read('data/scanner-report.json') + read('data/quality-gate.json') + read('sonar-project.properties');
    assert.match(text, /mock-org_mock-platform/);
    assert.doesNotMatch(text, /sqp_|squ_|sqa_|[0-9a-f]{40}/, 'no token or hash that looks real');
  });
  test('the report holds one measure for every condition in the gate', () => {
    const m = parseReport(read('data/scanner-report.json'));
    for (const c of realGate()) assert.ok(m.has(c.metric), c.metric);
    assert.equal(reportRaw().component.measures.length, 9);
  });
  test('the gate names each condition with a unique id', () => {
    const ids = realGate().map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe('the flawed report', () => {
  test('fails exactly the nine conditions, each for its own number', () => {
    const f = evaluate(realGate(), parseReport(read('examples/scanner-report.flawed.json')));
    assert.deepEqual(failedIds(f), ['QG-1', 'QG-2', 'QG-3', 'QG-4', 'QG-5', 'QG-6', 'QG-7', 'QG-8', 'QG-9']);
    assert.match(f[0]!.detail, /new_coverage is 61/);
    assert.match(f[1]!.detail, /new_duplicated_lines_density is 7\.4/);
    assert.match(f[4]!.detail, /new_violations is 9/);
    assert.match(f[6]!.detail, /new_reliability_rating is 3/);
  });
});

describe('the loosened gate', () => {
  test('fails the policy for seven of the nine and keeps GP-3 and GP-9', () => {
    const gate = parseGate(read('examples/quality-gate.loosened.json'));
    assert.deepEqual(failedIds(checkGate(gate)), ['GP-1', 'GP-2', 'GP-4', 'GP-5', 'GP-6', 'GP-7', 'GP-8']);
  });
});
