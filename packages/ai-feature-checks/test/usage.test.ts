import test from 'node:test';
import assert from 'node:assert/strict';
import { json, clone } from './helpers.ts';
import { InputError } from '../src/common.ts';
import { callCost, checkUsage, featureStats, parseBudget, parseCalls, percentile } from '../src/usage.ts';
import type { Call } from '../src/usage.ts';

const budget = () => parseBudget(json('budget.json'));
const current = () => parseCalls(json('calls', 'current.json'));
const longer = () => parseCalls(json('calls', 'longer-prompt.json'));
const call = (o: Partial<Call> = {}): Call => ({ id: 'x1', feature: 'help-answer', model: 'mock-small-2026-03-01', tokens_in: 1000, tokens_out: 100, latency_ms: 500, ok: true, ...o });

test('percentile is the nearest rank: the smallest value at least p percent of the calls are at or under', () => {
  const v = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  assert.equal(percentile(v, 50), 50);
  assert.equal(percentile(v, 95), 100);
  assert.equal(percentile(v, 90), 90);
  assert.equal(percentile([7], 95), 7);
  assert.equal(percentile(Array.from({ length: 20 }, (_, i) => i + 1), 95), 19);
});

test('a call costs its tokens times the price per million tokens, in whole microdollars', () => {
  assert.equal(callCost(call(), budget()), 1000 * 3 + 100 * 15);
  assert.equal(callCost(call({ tokens_in: 0, tokens_out: 0 }), budget()), 0);
  assert.equal(callCost(call({ model: 'mock-large-2026-03-01' }), budget()), 1000 * 5 + 100 * 25);
});

test('a model with no price is bad input, not a free call', () => {
  assert.throws(() => callCost(call({ model: 'mock-unknown' }), budget()), InputError);
});

test('stats per feature: counts, errors, tokens, latency and cost', () => {
  const [help, ticket] = featureStats(current(), budget());
  assert.equal(help!.feature, 'help-answer');
  assert.equal(help!.calls, 20);
  assert.equal(ticket!.calls, 20);
  assert.equal(help!.errors, 0);
  assert.equal(help!.p95_latency_ms, 850);
  assert.equal(help!.avg_cost_microdollars, 3725);
  assert.equal(help!.monthly_cost_dollars, 223.5);
  assert.equal(ticket!.avg_cost_microdollars, 12034);
});

test('a failed call still counts for cost and latency', () => {
  const b = budget();
  const [s] = featureStats([call({ id: 'a' }), call({ id: 'b', ok: false, latency_ms: 4000 })], b);
  assert.equal(s!.errors, 1);
  assert.equal(s!.error_rate_percent, 50);
  assert.equal(s!.total_cost_microdollars, 2 * 4500);
  assert.equal(s!.p95_latency_ms, 4000);
});

test('the current calls are within budget, with and without a baseline', () => {
  assert.equal(checkUsage(current(), budget()).passed, true);
  assert.equal(checkUsage(current(), budget(), current()).passed, true);
});

test('the longer prompt breaks seven limits and names the calls behind them', () => {
  const r = checkUsage(longer(), budget(), current());
  assert.equal(r.passed, false);
  assert.deepEqual(r.breaches.map((b) => b.rule), ['p95 latency (ms)', 'tokens out in one call', 'average cost per call (microdollars)', 'projected monthly cost ($)', 'error rate (%)', 'p95 latency rise (%)', 'average cost per call rise (%)']);
  assert.deepEqual(r.breaches.find((b) => b.rule === 'tokens out in one call')!.ids, ['h05']);
  assert.deepEqual(r.breaches.find((b) => b.rule === 'error rate (%)')!.ids, ['h12', 'h18']);
  assert.ok(r.breaches.every((b) => b.feature === 'help-answer'));
});

test('exactly at a limit passes and one over fails', () => {
  const b = budget();
  b.limits['help-answer'] = { max_tokens_out_per_call: 100 };
  b.limits['ticket-summary'] = {};
  b.calls_per_day['ticket-summary'] = 1;
  const at = [call(), { ...call({ id: 'x2', feature: 'ticket-summary', model: 'mock-large-2026-03-01' }) }];
  assert.equal(checkUsage(at, b).passed, true);
  at[0]!.tokens_out = 101;
  assert.equal(checkUsage(at, b).passed, false);
});

test('a limit that is not set is not checked', () => {
  const b = budget();
  b.limits['help-answer'] = {};
  assert.equal(checkUsage(longer(), b).breaches.filter((x) => x.feature === 'help-answer').length, 0);
});

test('a baseline needs max_increase_percent, so it cannot be silently ignored', () => {
  const b = budget();
  delete b.max_increase_percent;
  assert.throws(() => checkUsage(current(), b, current()), /max_increase_percent/);
});

test('a rise under the allowed percentage passes', () => {
  const b = budget();
  b.max_increase_percent = 500;
  const r = checkUsage(longer(), b, current());
  assert.equal(r.breaches.filter((x) => x.rule.includes('rise')).length, 0);
});

test('a feature with calls but no limits, or limits but no calls, is bad input', () => {
  const b = budget();
  delete b.limits['ticket-summary'];
  assert.throws(() => checkUsage(current(), b), /limits has no entry for feature ticket-summary/);
  const c = budget();
  c.limits['voice-notes'] = {};
  assert.throws(() => checkUsage(current(), c), /voice-notes, which has no calls/);
  const d = budget();
  delete d.calls_per_day['help-answer'];
  assert.throws(() => checkUsage(current(), d), /calls_per_day has no entry/);
});

test('an unknown setting in the budget or the calls is bad input', () => {
  const raw = clone(json('budget.json'));
  raw.limits['help-answer'].max_p95_latency = 5;
  assert.throws(() => parseBudget(raw), /unknown setting max_p95_latency/);
  assert.throws(() => parseBudget({ ...json('budget.json'), extra: 1 }), /unknown setting extra/);
  const calls = clone(json('calls', 'current.json'));
  calls.calls[0].latency = 5;
  assert.throws(() => parseCalls(calls), /unknown setting latency/);
});

test('bad numbers and duplicate ids are bad input', () => {
  const c = clone(json('calls', 'current.json'));
  c.calls[0].tokens_out = -1;
  assert.throws(() => parseCalls(c), /tokens_out/);
  const d = clone(json('calls', 'current.json'));
  d.calls[1].id = d.calls[0].id;
  assert.throws(() => parseCalls(d), /appears twice/);
  const e = clone(json('calls', 'current.json'));
  e.calls[0].ok = 'yes';
  assert.throws(() => parseCalls(e), /true or false/);
  assert.throws(() => parseCalls({ calls: [] }), /no calls/);
  const f = clone(json('budget.json'));
  f.pricing['mock-small-2026-03-01'].in_per_million = 'free';
  assert.throws(() => parseBudget(f), /number/);
});

test('a model or feature named like an Object property is not found by accident', () => {
  const b = budget();
  assert.throws(() => callCost(call({ model: 'toString' }), b), /No price for model toString/);
  b.limits['constructor'] = {};
  assert.throws(() => checkUsage([call({ feature: 'constructor' })], b), /calls_per_day has no entry for feature constructor/);
  assert.throws(() => checkUsage([call({ feature: 'valueOf' })], b), /calls_per_day has no entry for feature valueOf/);
});

test('a feature that is not in the baseline is bad input, and a rise from 0 is a breach', () => {
  const b = budget();
  assert.throws(() => checkUsage(current(), b, current().filter((c) => c.feature === 'help-answer')), /baseline has no calls for feature ticket-summary/);
  const zero = current().map((c) => (c.feature === 'help-answer' ? { ...c, tokens_in: 0, tokens_out: 0 } : c));
  const r = checkUsage(current(), b, zero);
  assert.ok(r.breaches.some((x) => x.rule === 'average cost per call rose from 0'));
});
