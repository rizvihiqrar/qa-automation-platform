import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, dollars, parseQuestions, parseRun, toCsv, toHtml } from '../src/report.ts';
import { InputError, parseBudget } from '../src/budget.ts';
import { stubRun, bestSentence, answerFor, tokensOf } from '../src/stub.ts';
import { BUDGET, QUESTIONS, SOURCE, run } from './helpers.ts';

const questions = parseQuestions(QUESTIONS);
const budget = parseBudget(BUDGET);
const report = (name: string) => buildReport(parseRun(run(name), questions), questions, SOURCE, budget);

test('the steady run is 12 of 12 correct and within budget', () => {
  const r = report('steady');
  assert.equal(r.correct, 12);
  assert.equal(r.flagged, 0);
  assert.equal(r.budget_passed, true);
  assert.deepEqual(r.breaches, []);
  assert.deepEqual(r.lines.map((l) => l.verdict), Array(12).fill('correct'));
});

test('the inventive run has exactly four unsupported answers, one for each rule, and each is named', () => {
  const r = report('inventive');
  assert.equal(r.correct, 8);
  assert.deepEqual(r.lines.filter((l) => !l.correct).map((l) => [l.id, l.verdict, l.flags.map((f) => f.reason)]), [
    ['q02', 'wrong and unsupported', ['number-not-in-source']],
    ['q06', 'unsupported', ['name-not-in-source']],
    ['q11', 'wrong and unsupported', ['no-source-sentence']],
    ['q12', 'wrong and unsupported', ['name-not-in-source']],
  ]);
  assert.deepEqual(r.breaches.map((b) => b.rule), ['max_flagged_answers', 'min_correct']);
});

test('the slow run is correct on every answer and breaks five limits: latency, average, length, one question cost, total cost', () => {
  const r = report('slow');
  assert.equal(r.correct, 12);
  assert.deepEqual(r.breaches.map((b) => [b.rule, b.ids]), [
    ['max_latency_ms', ['q03', 'q08']],
    ['max_average_latency_ms', []],
    ['max_tokens_out', ['q07']],
    ['max_question_cost_microdollars', ['q07']],
    ['max_total_cost_microdollars', []],
  ]);
  assert.equal(r.budget_passed, false);
});

test('the three recorded runs are exactly what the stub writes now, so they cannot drift', () => {
  for (const p of ['steady', 'inventive', 'slow'] as const) assert.deepEqual(stubRun(questions, SOURCE, p), run(p));
});

test('the stub gives the same answers every time', () => {
  assert.deepEqual(stubRun(questions, SOURCE, 'slow'), stubRun(questions, SOURCE, 'slow'));
  assert.notDeepEqual(stubRun(questions, SOURCE, 'slow'), stubRun(questions, SOURCE, 'steady'));
});

test('the stub finds the source sentence, and says it is not there when too few words match', () => {
  assert.equal(bestSentence('How many times can a reminder be snoozed?', SOURCE), 'A reminder can be snoozed up to 3 times.');
  assert.equal(bestSentence('Can I pay with a card?', SOURCE), null);
  assert.equal(answerFor({ id: 'qx', question: 'Can I pay with a card?', unanswerable: true }, SOURCE, 'steady', 0).answer, 'That is not in the source.');
  assert.equal(tokensOf('one two three four five six seven eight nine ten'), 13);
});

test('latency and tokens in the report are the run file numbers, and the cost follows the pricing', () => {
  const r = report('steady');
  const a = run('steady').answers[0];
  assert.equal(r.lines[0]!.latency_ms, a.latency_ms);
  assert.equal(r.lines[0]!.cost_microdollars, Math.round((a.tokens_in * 3000 + a.tokens_out * 15000) / 1000));
  assert.equal(r.total_cost_microdollars, r.lines.reduce((s, l) => s + l.cost_microdollars, 0));
  assert.equal(r.max_latency_ms, Math.max(...r.lines.map((l) => l.latency_ms)));
});

test('without pricing the cost is 0, so a cost limit without pricing is refused instead of silently passing', () => {
  const r = buildReport(parseRun(run('slow'), questions), questions, SOURCE, {});
  assert.equal(r.total_cost_microdollars, 0);
  assert.throws(() => parseBudget({ max_total_cost_microdollars: 1 }), /needs a pricing setting/);
  assert.throws(() => parseBudget({ max_question_cost_microdollars: 1 }), InputError);
  assert.deepEqual(parseBudget({ max_total_cost_microdollars: 1, pricing: { input_per_1k: 1, output_per_1k: 1 } }).max_total_cost_microdollars, 1);
});

test('dollars shows four decimals', () => {
  assert.equal(dollars(3987), '$0.0040');
  assert.equal(dollars(0), '$0.0000');
  assert.equal(dollars(1_000_000), '$1.0000');
});

test('a run that does not match the questions is refused', () => {
  const good = run('steady');
  const without = { ...good, answers: good.answers.slice(1) };
  const extra = { ...good, answers: [...good.answers, { ...good.answers[0], id: 'q99' }] };
  const twice = { ...good, answers: [...good.answers, good.answers[0]] };
  const badNumber = { ...good, answers: [{ ...good.answers[0], latency_ms: -5 }, ...good.answers.slice(1)] };
  const fractional = { ...good, answers: [{ ...good.answers[0], tokens_out: 1.5 }, ...good.answers.slice(1)] };
  for (const bad of [without, extra, twice, badNumber, fractional, {}, { model: 'x' }, null, { model: 'x', answers: [{ id: 'q01' }] }]) {
    assert.throws(() => parseRun(bad, questions), InputError, JSON.stringify(bad)?.slice(0, 60));
  }
});

test('a question set is read strictly', () => {
  const ok = { id: 'a', question: 'Q?', expect: ['x'] };
  assert.equal(parseQuestions({ questions: [ok] }).length, 1);
  const strange = { id: 'a', question: 'Q?', expect: ['x'], unanswerable: 'false' };
  for (const bad of [{ questions: [strange] }, {}, { questions: [] }, { questions: [{ id: 'a' }] }, { questions: [ok, ok] }, { questions: [{ id: 'a', question: 'Q?' }] }, { questions: [{ id: 'a', question: 'Q?', expect: [] }] }, { questions: [{ id: 'a', question: 'Q?', expect: [''] }] }]) {
    assert.throws(() => parseQuestions(bad), InputError, JSON.stringify(bad));
  }
});

test('the CSV has one line per question, quotes commas, and defuses a spreadsheet formula', () => {
  const r = report('steady');
  const lines = toCsv(r).trimEnd().split('\n');
  assert.equal(lines.length, 13);
  assert.match(lines[0]!, /^id,question,verdict,latency_ms/);
  const hostile = buildReport({ model: 'm', answers: [{ id: 'a', answer: '=HYPERLINK("http://x"),b', latency_ms: 1, tokens_in: 1, tokens_out: 1 }] }, [{ id: 'a', question: 'Q, with comma?', expect: ['b'] }], 'b.', {});
  const csv = toCsv(hostile);
  assert.ok(csv.includes('"\'=HYPERLINK(""http://x""),b"'), csv);
  assert.ok(csv.includes('"Q, with comma?"'));
  const bare = buildReport({ model: 'm', answers: [{ id: 'a', answer: 'a\rb', latency_ms: 1, tokens_in: 1, tokens_out: 1 }] }, [{ id: 'a', question: 'Q?', expect: ['b'] }], 'b.', {});
  assert.ok(toCsv(bare).includes('"a\rb"'));
});

test('the HTML is one page, says the verdict in words as well as colour, and escapes the answer text', () => {
  const r = report('slow');
  const html = toHtml(r);
  assert.match(html, /<title>LLM run report: stub-slow<\/title>/);
  assert.match(html, /role="status"/);
  assert.match(html, /Over budget: 5 limits/);
  assert.match(html, /&#10003; correct/);
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /src=|href=/); // nothing is fetched from anywhere
  const evil = buildReport({ model: '<b>m</b>', answers: [{ id: 'a', answer: '<script>alert(1)</script> & "x"', latency_ms: 1, tokens_in: 1, tokens_out: 1 }] }, [{ id: 'a', question: '<img src=x>?', expect: ['z'] }], 'z.', {});
  const page = toHtml(evil);
  assert.doesNotMatch(page, /<script>alert/);
  assert.doesNotMatch(page, /<img src=x>/);
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;x&quot;/);
  assert.match(page, /&lt;b&gt;m&lt;\/b&gt;/);
});

test('the within-budget page says so', () => {
  assert.match(toHtml(report('steady')), /&#10003; Within budget/);
});

test('the report holds the cost per correct answer, and the wrong run costs more per right answer', () => {
  const qs = parseQuestions(QUESTIONS);
  const make = (n: string) => buildReport(parseRun(run(n), qs), qs, SOURCE, parseBudget(BUDGET));
  const steady = make('steady');
  const inventive = make('inventive');
  assert.equal(steady.cost_per_correct_microdollars, Math.round(steady.total_cost_microdollars / steady.correct));
  assert.equal(inventive.cost_per_correct_microdollars, Math.round(inventive.total_cost_microdollars / 8));
  assert.ok(inventive.cost_per_correct_microdollars! > steady.cost_per_correct_microdollars!);
  assert.ok(inventive.total_cost_microdollars - steady.total_cost_microdollars < 400);
});
test('the report page shows the cost per correct answer, and none correct says so', () => {
  const qs = parseQuestions(QUESTIONS);
  const r = buildReport(parseRun(run('steady'), qs), qs, SOURCE, parseBudget(BUDGET));
  assert.match(toHtml(r), /<b>\$0\.000\d{3}<\/b>per correct answer/);
  assert.match(toHtml({ ...r, cost_per_correct_microdollars: null }), /none correct<\/b>per correct answer/);
});
