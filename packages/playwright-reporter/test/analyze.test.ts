import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, nextHistory } from '../src/analyze.ts';
import type { HistoryEntry, TestRecord } from '../src/analyze.ts';

const rec = (id: string, outcome: TestRecord['outcome'], o: Partial<TestRecord> & { error?: string } = {}): TestRecord => {
  const { error, ...rest } = o;
  const attempts = outcome === 'failed' ? [{ status: 'failed', duration: 50, error: error ?? 'boom' }] : outcome === 'flaky' ? [{ status: 'failed', duration: 40, error: error ?? 'blip' }, { status: 'passed', duration: 40 }] : [{ status: 'passed', duration: 50 }];
  return { id, title: id, file: 'a.ts', project: '', outcome, duration: attempts.reduce((s, a) => s + a.duration, 0), attempts, ...rest };
};
const hist = (o: Partial<HistoryEntry> = {}): HistoryEntry => ({ at: '2026-01-01', total: 3, failed: 1, flaky: 0, durationMs: 300, tests: { a: 'passed', b: 'failed', c: 'passed' }, ...o });

test('totals and verdict: fail beats flaky beats pass', () => {
  assert.equal(analyze([rec('a', 'passed')]).verdict, 'pass');
  assert.equal(analyze([rec('a', 'passed'), rec('b', 'flaky')]).verdict, 'flaky');
  const a = analyze([rec('a', 'passed'), rec('b', 'flaky'), rec('c', 'failed'), rec('d', 'skipped')]);
  assert.equal(a.verdict, 'fail');
  assert.deepEqual(a.totals, { total: 4, passed: 1, failed: 1, flaky: 1, skipped: 1, durationMs: 50 + 80 + 50 + 50 });
});

test('an empty run is a pass with nothing in it', () => {
  const a = analyze([]);
  assert.equal(a.verdict, 'pass');
  assert.equal(a.totals.total, 0);
  assert.deepEqual([a.failures, a.flaky, a.slowest], [[], [], []]);
});

test('failures with one cause are one group, biggest group first', () => {
  const a = analyze([
    rec('t1', 'failed', { error: 'Timeout 5000ms exceeded' }),
    rec('t2', 'failed', { error: 'Timeout 300ms exceeded' }),
    rec('t3', 'failed', { error: 'Timeout 9ms exceeded' }),
    rec('t4', 'failed', { error: 'expect(received).toBe(expected)' }),
  ]);
  assert.deepEqual(a.failures.map((g) => [g.count, g.tests]), [[3, ['t1', 't2', 't3']], [1, ['t4']]]);
  assert.match(a.failures[0]!.hint, /wait ran out/);
});

test('a failure group uses the last attempt, a flaky test the first failed attempt', () => {
  const failed = rec('f', 'failed');
  failed.attempts = [{ status: 'failed', duration: 1, error: 'first problem' }, { status: 'failed', duration: 1, error: 'second problem' }];
  assert.equal(analyze([failed]).failures[0]!.example, 'second problem');
  const flaky = rec('g', 'flaky');
  flaky.attempts = [{ status: 'failed', duration: 1, error: 'first problem' }, { status: 'failed', duration: 1, error: 'other problem' }, { status: 'passed', duration: 1 }];
  const f = analyze([flaky]).flaky[0]!;
  assert.equal(f.signature, 'first problem');
  assert.equal(f.failedAttempts, 2);
});

test('a flaky test counts how many earlier runs it was flaky in', () => {
  const h = [hist({ tests: { x: 'flaky' } }), hist({ tests: { x: 'passed' } }), hist({ tests: { x: 'flaky' } }), hist({ tests: { y: 'passed' } })];
  const f = analyze([rec('x', 'flaky')], h).flaky[0]!;
  assert.deepEqual([f.flakyRuns, f.runsSeen], [3, 4]);
});

test('the slowest list is longest first, ties go by name, skipped tests are left out, and the limit is strict', () => {
  const a = analyze([rec('b', 'passed', { duration: 500 }), rec('a', 'passed', { duration: 500 }), rec('c', 'passed', { duration: 1000 }), rec('d', 'passed', { duration: 1001 }), rec('s', 'skipped', { duration: 9999 })], [], { slowMs: 1000, slowest: 4 });
  assert.deepEqual(a.slowest.map((s) => [s.id, s.slow]), [['d', true], ['c', false], ['a', false], ['b', false]]);
});

test('with no history there is no trend', () => {
  assert.equal(analyze([rec('a', 'passed')]).trend, null);
});

test('the trend names what is newly failing and what was fixed, and compares time', () => {
  const now = [rec('a', 'failed'), rec('b', 'passed'), rec('c', 'passed'), rec('new', 'failed')];
  const t = analyze(now, [hist()]).trend!;
  assert.deepEqual(t.newlyFailing, ['a', 'new']); // a new test that fails is newly failing too
  assert.deepEqual(t.fixed, ['b']);
  assert.equal(t.failedDelta, 1);
  assert.equal(t.durationPercent, -33); // 200 ms now against 300 ms before
  assert.equal(t.previousAt, '2026-01-01');
});

test('a test that was flaky before and fails now is newly failing', () => {
  const t = analyze([rec('a', 'failed')], [hist({ tests: { a: 'flaky' } })]).trend!;
  assert.deepEqual(t.newlyFailing, ['a']);
});

test('an earlier run of zero milliseconds does not divide by zero', () => {
  assert.equal(analyze([rec('a', 'passed')], [hist({ durationMs: 0 })]).trend!.durationPercent, 0);
});

test('a run that ended early is a fail even when no test failed, and a flaky or failed run keeps its own verdict', () => {
  const a = analyze([rec('a', 'passed')], [], { runStatus: 'failed' });
  assert.equal(a.verdict, 'fail');
  assert.equal(a.incomplete, 'failed');
  assert.equal(analyze([rec('a', 'passed')], [], { runStatus: 'passed' }).incomplete, null);
  assert.equal(analyze([rec('a', 'passed')]).incomplete, null);
  const flaky = analyze([rec('a', 'flaky')], [], { runStatus: 'failed' }); // failOnFlakyTests makes the run status failed
  assert.deepEqual([flaky.verdict, flaky.incomplete], ['flaky', null]);
  assert.equal(analyze([rec('a', 'failed')], [], { runStatus: 'interrupted' }).incomplete, null);
});

test('the analysis does not depend on the order the tests arrive in', () => {
  const tests = [rec('b', 'failed'), rec('a', 'failed'), rec('c', 'flaky')];
  assert.deepEqual(analyze(tests), analyze([...tests].reverse()));
});

test('history keeps only the newest runs', () => {
  let h: HistoryEntry[] = [];
  for (let i = 1; i <= 5; i++) h = nextHistory(h, [rec('a', 'passed')], `run ${i}`, 3);
  assert.deepEqual(h.map((e) => e.at), ['run 3', 'run 4', 'run 5']);
  assert.deepEqual(h[2]!.tests, { a: 'passed' });
});
