import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBudget, costOf, costPerCorrect, InputError, parseBudget } from '../src/budget.ts';
import type { Row } from '../src/budget.ts';

const row = (id: string, o: Partial<Row> = {}): Row => ({ id, latency_ms: 100, tokens_out: 10, cost_microdollars: 50, flagged: false, correct: true, ...o });

test('no limits means no breaches', () => {
  assert.deepEqual(checkBudget([row('a'), row('b')], {}), []);
});

test('exactly at a limit is inside it; one over is a breach, for every limit', () => {
  const rows = [row('a', { latency_ms: 900, tokens_out: 40, cost_microdollars: 600 }), row('b', { latency_ms: 100, cost_microdollars: 100 })];
  const at = { max_latency_ms: 900, max_average_latency_ms: 500, max_tokens_out: 40, max_question_cost_microdollars: 600, max_total_cost_microdollars: 700, max_flagged_answers: 0, min_correct: 2 };
  assert.deepEqual(checkBudget(rows, at), []);
  for (const [k, v] of Object.entries({ max_latency_ms: 899, max_average_latency_ms: 499, max_tokens_out: 39, max_question_cost_microdollars: 599, max_total_cost_microdollars: 699 })) {
    const b = checkBudget(rows, { ...at, [k]: v });
    assert.deepEqual(b.map((x) => x.rule), [k], k);
    assert.equal(b[0]!.limit, v);
  }
  assert.deepEqual(checkBudget([row('a', { correct: false })], { min_correct: 1 }).map((b) => b.rule), ['min_correct']);
  assert.deepEqual(checkBudget([row('a', { flagged: true })], { max_flagged_answers: 0 }).map((b) => b.rule), ['max_flagged_answers']);
});

test('a breach names the questions that caused it', () => {
  const rows = [row('q1', { latency_ms: 2000 }), row('q2'), row('q3', { latency_ms: 5000 })];
  const [b] = checkBudget(rows, { max_latency_ms: 900 });
  assert.deepEqual(b, { rule: 'max_latency_ms', limit: 900, actual: 5000, ids: ['q1', 'q3'] });
});

test('the average is rounded to a whole millisecond before it is compared', () => {
  const rows = [row('a', { latency_ms: 100 }), row('b', { latency_ms: 101 })]; // 100.5 rounds to 101
  assert.equal(checkBudget(rows, { max_average_latency_ms: 100 }).length, 1);
  assert.equal(checkBudget(rows, { max_average_latency_ms: 101 }).length, 0);
});

test('cost is whole microdollars worked out from the tokens, with no float error', () => {
  const pricing = { input_per_1k: 3000, output_per_1k: 15000 };
  assert.equal(costOf(1000, 1000, pricing), 18000);
  assert.equal(costOf(50, 15, pricing), 375);
  assert.equal(costOf(1, 1, pricing), 18);
  assert.equal(costOf(0, 0, pricing), 0);
  assert.equal(costOf(100, 100, undefined), 0);
  assert.equal(costOf(7, 3, { input_per_1k: 1, output_per_1k: 1 }), 0);
});

test('a budget is read strictly: unknown settings, negative or non-number limits and bad pricing are refused', () => {
  assert.deepEqual(parseBudget({ max_latency_ms: 5 }), { max_latency_ms: 5 });
  for (const bad of [[], null, 'x', { max_latnecy_ms: 5 }, { max_latency_ms: -1 }, { max_latency_ms: '5' }, { max_latency_ms: NaN }, { constructor: 1 }, { pricing: { input_per_1k: 1 } }, { pricing: { input_per_1k: 1.5, output_per_1k: 1 } }]) {
    assert.throws(() => parseBudget(bad), InputError, JSON.stringify(bad));
  }
});

test('cost per correct answer is the total divided by the correct count, rounded to a whole microdollar', () => {
  assert.equal(costPerCorrect(4300, 8), 538);
  assert.equal(costPerCorrect(4000, 12), 333);
  assert.equal(costPerCorrect(0, 5), 0);
});
test('with no correct answer there is no cost per correct answer', () => assert.equal(costPerCorrect(900, 0), null));
test('the cost per correct limit: exactly at it is fine, one over is a breach', () => {
  const rows = [
    { id: 'a', latency_ms: 1, tokens_out: 1, cost_microdollars: 300, flagged: false, correct: true },
    { id: 'b', latency_ms: 1, tokens_out: 1, cost_microdollars: 300, flagged: false, correct: false },
  ];
  assert.deepEqual(checkBudget(rows, { max_cost_per_correct_microdollars: 600 }), []);
  assert.equal(checkBudget(rows, { max_cost_per_correct_microdollars: 599 })[0]!.actual, 600);
});
test('a run with no correct answer breaks the cost per correct limit and names every question', () => {
  const rows = [{ id: 'a', latency_ms: 1, tokens_out: 1, cost_microdollars: 100, flagged: false, correct: false }];
  const b = checkBudget(rows, { max_cost_per_correct_microdollars: 1000000 });
  assert.equal(b.length, 1);
  assert.deepEqual(b[0]!.ids, ['a']);
});
test('the cost per correct limit needs a pricing setting', () => {
  assert.throws(() => parseBudget({ max_cost_per_correct_microdollars: 5 }), /needs a pricing setting/);
  assert.equal(parseBudget({ max_cost_per_correct_microdollars: 5, pricing: { input_per_1k: 1, output_per_1k: 1 } }).max_cost_per_correct_microdollars, 5);
});

test('the cost per correct limit compares the unrounded figure: 400.4 against 400 is over, and shows as 401', () => {
  const rows = [{ id: 'a', latency_ms: 1, tokens_out: 1, cost_microdollars: 4805, flagged: false, correct: true }, ...Array.from({ length: 11 }, (_, i) => ({ id: `r${i}`, latency_ms: 1, tokens_out: 1, cost_microdollars: 0, flagged: false, correct: true }))];
  const b = checkBudget(rows, { max_cost_per_correct_microdollars: 400 });
  assert.equal(b.length, 1);
  assert.equal(b[0]!.actual, 401);
  assert.deepEqual(checkBudget(rows, { max_cost_per_correct_microdollars: 401 }), []);
});
test('with no correct answer the breach says so instead of showing a cost', () => {
  const b = checkBudget([{ id: 'a', latency_ms: 1, tokens_out: 1, cost_microdollars: 900, flagged: false, correct: false }], { max_cost_per_correct_microdollars: 1000000 });
  assert.equal(b[0]!.note, 'no answer is correct');
});
