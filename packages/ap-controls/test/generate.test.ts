import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { heldPaymentKey, runCheck } from '../src/check.ts';
import { parseConfig } from '../src/config.ts';
import { generateSample, problemCount, SAMPLE_AS_OF, type Sample, type Seeded } from '../src/generate.ts';
import { loadInvoices, loadPoLines, loadReceipts, loadVendors } from '../src/inputs.ts';
import { matchKey } from '../src/match.ts';
import { EXAMPLES, SAMPLE } from './helpers.ts';

function find(sample: Sample) {
  const f = sample.files;
  const c = runCheck({ pos: loadPoLines(f['purchase-orders.csv']), receipts: loadReceipts(f['receipts.csv']), invoices: loadInvoices(f['invoices.csv']), vendors: loadVendors(f['vendors.csv']) }, SAMPLE_AS_OF, parseConfig(f['ap-config.json']));
  const found = new Map<string, string>();
  for (const r of c.match.exceptions) found.set(`match|${matchKey(r)}`, 'EXCEPTION');
  for (const r of c.match.partial) found.set(`match|${matchKey(r)}`, 'PARTIAL');
  for (const v of c.vendors.held) found.set(`vendors|${v.vendor}`, 'HELD');
  for (const h of c.heldPayments) found.set(`held-payment|${heldPaymentKey(h)}`, 'HELD-PAYMENT');
  return { c, found };
}
const listed = (s: Seeded[]): Map<string, string> => new Map(s.filter((x) => x.kind === 'problem').map((x) => [`${x.check}|${x.key}`, x.expect]));

describe('the seeded sample files', () => {
  test('there are 16 seeded problems and 4 boundary cases', () => { const s = generateSample().seeded; assert.equal(problemCount(s), 16); assert.equal(s.length - problemCount(s), 4); });
  test('the problems cover both checks and the combination', () => {
    const s = generateSample().seeded.filter((x) => x.kind === 'problem');
    assert.deepEqual([s.filter((x) => x.check === 'match').length, s.filter((x) => x.check === 'vendors').length, s.filter((x) => x.check === 'held-payment').length], [9, 6, 1]);
  });
  test('the check finds exactly the seeded problems and nothing else', () => assert.deepEqual([...find(generateSample()).found].sort(), [...listed(generateSample().seeded)].sort()));
  test('every seeded key is unique', () => { const keys = generateSample().seeded.map((s) => `${s.check}|${s.key}`); assert.equal(new Set(keys).size, keys.length); });
  for (const b of generateSample().seeded.filter((s) => s.kind === 'boundary')) {
    test(`boundary ${b.check} ${b.key} (${b.what}) is not reported`, () => assert.equal(find(generateSample()).found.has(`${b.check}|${b.key}`), false));
  }
  test('the boundary price case is really in the invoices, matched', () => { const { c } = find(generateSample()); assert.ok(c.match.matched.some((r) => r.notes.some((n) => /inside the tolerance/.test(n)))); });
  test('the boundary quantity case is really in the matched lines', () => { const { c } = find(generateSample()); assert.ok(c.match.matched.some((r) => (r.qtyInvoiced ?? 0) > (r.qtyOrdered ?? 0))); });
  test('the boundary vendors are in the clear list, one with an approved-waiver note', () => { const { c } = find(generateSample()); assert.deepEqual(c.vendors.clear.filter((v) => ['V104', 'V105'].includes(v.vendor)).length, 2); assert.ok(c.vendors.clear.find((v) => v.vendor === 'V105')?.notes.length); });
  for (const seed of [1, 7, 99, 2026, 123456]) {
    test(`seed ${seed} finds the same seeded problems`, () => assert.deepEqual([...find(generateSample(seed)).found].sort(), [...listed(generateSample(seed).seeded)].sort()));
  }
  test('the same seed gives the same files', () => assert.deepEqual(generateSample(5), generateSample(5)));
  test('a different seed gives different amounts', () => assert.notEqual(generateSample(5).files['purchase-orders.csv'], generateSample(6).files['purchase-orders.csv']));
  test('seeded problems are the same list for every seed', () => assert.deepEqual(generateSample(5).seeded, generateSample(6).seeded));
  test('there are 12 vendors, as in the made-up company', () => assert.equal(loadVendors(generateSample().files['vendors.csv']).length, 12));
  test('the sample config is 1 unit and 2 cents with a 30 day window', () => assert.deepEqual(parseConfig(generateSample().files['ap-config.json']), { quantityTolerance: 1, priceToleranceCents: 2, expiryWarningDays: 30 }));
  test('no invoice amount in the sample has a float tail', () => { for (const line of generateSample().files['invoices.csv'].split('\r\n').slice(1)) if (line) assert.match(line, /,\d+\.\d{2}$/); });
});

describe('the checked-in examples', () => {
  test('examples/seeded-problems.json is what the generator makes', () => assert.equal(fs.readFileSync(path.join(EXAMPLES, 'seeded-problems.json'), 'utf8'), `${JSON.stringify(generateSample().seeded, null, 2)}\n`));
  for (const [name, text] of Object.entries(generateSample().files)) test(`examples/sample/${name} is what the generator makes`, () => assert.equal(fs.readFileSync(path.join(SAMPLE, name), 'utf8'), text));
  test('the checked-in files hold only the invented company', () => {
    for (const name of fs.readdirSync(SAMPLE)) assert.doesNotMatch(fs.readFileSync(path.join(SAMPLE, name), 'utf8'), /planted/i);
  });
});
