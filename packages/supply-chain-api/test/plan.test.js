// Guards on the JMeter plan itself, so a hand edit or a save from the GUI cannot quietly
// weaken it. JMeter is not needed for these; CI also runs the plan for real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planLabels, parseCsv } from '../src/jtl.js';
import { SEED_ITEMS } from '../src/seed.js';

const plan = fs.readFileSync(new URL('../jmeter/supply-chain.jmx', import.meta.url), 'utf8');
const [header, ...rows] = parseCsv(fs.readFileSync(new URL('../jmeter/orders.csv', import.meta.url), 'utf8'));

test('the plan has its nine requests, in order', () => {
  assert.deepEqual(planLabels(plan), [
    'Reset to seed data',
    '1 Create purchase order', '2 Receive against the shipping notice', '3 Same notice again (duplicate)',
    '4 Over-receipt is refused', '5 Place sales order', '6 Ship part of the order', '7 Ship the rest',
    '8 Order the last unit', "9 Read the last unit's stock",
  ]);
});

test('nothing in the plan is switched off', () => {
  assert.doesNotMatch(plan, /enabled="false"/);
});

test('every request has an assertion', () => {
  // Each sampler's children sit in the <hashTree> right after it.
  const samplers = [...plan.matchAll(/<\/HTTPSamplerProxy>\s*<hashTree>([\s\S]*?)<\/hashTree>\s*(?=<HTTPSamplerProxy|<\/hashTree>)/g)];
  assert.equal(samplers.length, planLabels(plan).length);
  for (const [, children] of samplers) assert.match(children, /<(ResponseAssertion|JSONPathAssertion)\b/);
});

test('every ${variable} the plan uses is defined: a setting, a CSV column, the counter or an extractor', () => {
  const defined = new Set([
    ...[...plan.matchAll(/<stringProp name="Argument\.name">([^<]+)</g)].map((m) => m[1]),
    ...header,
    ...[...plan.matchAll(/<stringProp name="CounterConfig\.name">([^<]+)</g)].map((m) => m[1]),
    ...[...plan.matchAll(/<stringProp name="JSONPostProcessor\.referenceNames">([^<]+)</g)].map((m) => m[1]),
  ]);
  const used = new Set([...plan.matchAll(/\$\{([A-Za-z_][\w]*)\}/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((v) => !defined.has(v)), []);
});

test('orders.csv: known items, and less shipped first than ordered (so "ship the rest" is never 0)', () => {
  assert.deepEqual(header, ['sku', 'orderQty', 'shipQty']);
  const skus = new Set(SEED_ITEMS.map((i) => i.sku));
  assert.ok(rows.length >= 3);
  for (const [sku, orderQty, shipQty] of rows) {
    assert.ok(skus.has(sku), sku);
    assert.ok(Number(shipQty) > 0 && Number(shipQty) < Number(orderQty), `${sku}: ship ${shipQty} of ${orderQty}`);
  }
});

test('the plan reads orders.csv next to it and releases the buyers together', () => {
  assert.match(plan, /<stringProp name="filename">orders\.csv<\/stringProp>/);
  assert.match(plan, /<SyncTimer\b[\s\S]*?<intProp name="groupSize">0<\/intProp>/, 'group size 0 means all threads of the group');
});
