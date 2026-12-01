// The JMeter gate, on results files recorded from real runs (test/fixtures):
//   pass.jtl                  the correct API
//   last-unit-bug.jtl         SUPPLY_BUGS=last-unit: 20 buyers all won the last unit
//   partial-shipment-bug.jtl  SUPPLY_BUGS=partial-shipment: a part shipment closed the order
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gate, markdown, parseCsv, percentile, planLabels, readJtl, summarize } from '../src/jtl.js';

const fixture = (name) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const plan = fs.readFileSync(new URL('../jmeter/supply-chain.jmx', import.meta.url), 'utf8');
const limits = JSON.parse(fs.readFileSync(new URL('../jmeter/limits.json', import.meta.url), 'utf8'));

test('CSV: quoted fields keep their commas, doubled quotes and line breaks', () => {
  assert.deepEqual(parseCsv('a,b,c\r\n1,"x, y","say ""hi"""\n2,"two\nlines",\n'), [['a', 'b', 'c'], ['1', 'x, y', 'say "hi"'], ['2', 'two\nlines', '']]);
});

test('percentile is nearest-rank', () => {
  const values = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(values, 95), 95);
  assert.equal(percentile([7], 95), 7);
  assert.equal(percentile([], 95), 0);
  assert.equal(percentile([5, 1, 3], 50), 3);
});

test('a real passing run passes the limits', () => {
  const summary = summarize(readJtl(fixture('pass.jtl')));
  assert.equal(summary.total, 162);
  assert.equal(summary.errors, 0);
  assert.deepEqual(gate(summary, limits, planLabels(plan)), []);
});

test('the last-unit bug fails the gate on the stock check after the rush', () => {
  const summary = summarize(readJtl(fixture('last-unit-bug.jtl')));
  const problems = gate(summary, limits, planLabels(plan));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^1 of 162 samples failed/);
  assert.match(summary.failures[0], /9 Read the last unit's stock: 200 Value in json path '\$\.reserved' expected to be '1', but found '20'/);
});

test('the partial-shipment bug fails the gate and names the request', () => {
  const summary = summarize(readJtl(fixture('partial-shipment-bug.jtl')));
  const problems = gate(summary, limits, planLabels(plan));
  assert.match(problems.join('\n'), /20 of 142 samples failed/);
  assert.match(problems.join('\n'), /no results for "7 Ship the rest"/, 'the loop moves on after a failure, so the last step never runs');
  assert.ok(summary.byLabel.find((l) => l.label === '6 Ship part of the order').errors === 20);
});

// Every planted bug turns the JMeter run red on its own request (the README's results table).
/** @type {[string, string, RegExp][]} */
const BUG_RUNS = [
  ['over-receipt-bug.jtl', '4 Over-receipt is refused', /^20 of 102 samples failed/m],
  ['duplicate-notice-bug.jtl', '3 Same notice again (duplicate)', /^20 of 82 samples failed/m],
  ['last-unit-bug.jtl', "9 Read the last unit's stock", /^1 of 162 samples failed/m],
  ['partial-shipment-bug.jtl', '6 Ship part of the order', /^20 of 142 samples failed/m],
];
for (const [file, request, failed] of BUG_RUNS) {
  test(`${file}: the gate fails, on "${request}"`, () => {
    const summary = summarize(readJtl(fixture(file)));
    const problems = gate(summary, limits, planLabels(plan));
    assert.match(problems.join('\n'), failed);
    assert.ok(summary.byLabel.find((l) => l.label === request).errors > 0, request);
    assert.ok(summary.failures.every((f) => f.startsWith(`${request}:`)), summary.failures.join('\n'));
  });
}

test('each limit can fail on its own', () => {
  const ok = { total: 200, errors: 0, errorPct: 0, p95: 10, byLabel: [{ label: 'A', count: 200, errors: 0, p95: 10 }], failures: [] };
  assert.deepEqual(gate(ok, limits, ['A']), []);
  assert.match(gate({ ...ok, p95: 1001 }, limits, ['A'])[0], /p95 1001 ms, limit 1000 ms/);
  assert.match(gate({ ...ok, errors: 1, errorPct: 0.5 }, limits, ['A'])[0], /1 of 200 samples failed/);
  assert.match(gate({ ...ok, total: 99 }, limits, ['A'])[0], /only 99 samples/);
  assert.match(gate(ok, limits, ['A', 'B'])[0], /no results for "B"/);
});

test('the summary table lists each request', () => {
  const summary = summarize(readJtl(fixture('pass.jtl')));
  const text = markdown(summary, []);
  assert.match(text, /^### JMeter: pass/);
  assert.match(text, /\| 8 Order the last unit \| 20 \| 0 \| \d+ \|/);
});

test('a results file without a header row is refused, not read as zero failures', () => {
  assert.throws(() => readJtl('1,2,3\n'), /no label column/);
});
