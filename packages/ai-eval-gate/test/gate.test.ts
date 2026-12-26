import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate, loadRules, type Rules } from '../src/gate.ts';
import type { Rate, Score } from '../src/score.ts';

const rules: Rules = { baseline: 'baseline', categoryFloor: 0.8, categoryMaxDrop: 1, severityMaxDrop: 7, securityMaxNewMisses: 0, maxBadFormat: 0 };
const rate = (right: number, n = 50): Rate => ({ right, n, rate: right / n, ci: { low: 0, high: 1 } });
const sc = (cat: number, sev: number, bad: string[] = []): Score => ({ run: 'x', n: 50, category: rate(cat), severity: rate(sev), perCategory: {} as Score['perCategory'], badFormat: bad, wrongCategory: [], wrongSeverity: [] });
const base = sc(46, 40);
const failed = (cand: Score, misses: string[] = []) => gate(base, cand, rules, misses).checks.filter((c) => !c.pass).map((c) => c.name);

test('an answer set as good as the baseline passes every check', () => {
  const v = gate(base, sc(46, 40), rules, []);
  assert.equal(v.pass, true);
  assert.equal(v.checks.length, 5);
});

test('a candidate that is slightly better, or loses exactly the allowed number, still passes', () => {
  assert.deepEqual(failed(sc(48, 43)), []);
  assert.deepEqual(failed(sc(45, 33)), []);
});

test('losing one more category question than allowed blocks, and only that check fails', () => {
  assert.deepEqual(failed(sc(44, 40)), ['category against baseline']);
});

test('losing one more severity question than allowed blocks, and only that check fails', () => {
  assert.deepEqual(failed(sc(46, 32)), ['severity against baseline']);
});

test('a reference that is an average is rounded to a whole question, so losing 1.1 questions from 49.1 is a loss of 1', () => {
  const avg = sc(49.1, 40.6);
  const v = (cand: Score) => gate(avg, cand, rules, []).checks.filter((c) => !c.pass).map((c) => c.name);
  assert.deepEqual(v(sc(48, 41)), []);
  assert.deepEqual(v(sc(47, 41)), ['category against baseline']);
  assert.deepEqual(v(sc(49, 33)), ['severity against baseline']);
});

test('falling under the floor blocks even when the baseline was also low', () => {
  const low = gate(sc(38, 40), sc(38, 40), rules, []);
  assert.equal(low.pass, false);
  assert.deepEqual(low.checks.filter((c) => !c.pass).map((c) => c.name), ['category floor']);
});

test('one security report that used to be right and is now wrong blocks, whatever the totals say', () => {
  assert.deepEqual(failed(sc(48, 43), ['Q33']), ['security reports']);
});

test('one badly formed reply blocks', () => {
  assert.deepEqual(failed(sc(46, 40, ['Q07'])), ['well-formed replies']);
});

test('the rules in gate.json are the ones this test file assumes, so a loosened rule is a visible change', () => {
  assert.deepEqual(loadRules(), rules);
});
