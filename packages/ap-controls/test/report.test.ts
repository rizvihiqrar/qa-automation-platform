import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { runCheck } from '../src/check.ts';
import { formatCheck, formatMatch, formatTable, formatVendors, matchReport, problemCount, vendorReport, checkReport, writeOutputs } from '../src/report.ts';
import { cfg, iv, po, rc, tempDir, vd } from './helpers.ts';

const bad = () => runCheck({ pos: [po()], receipts: [rc({ qty: 4 })], invoices: [iv({ qty: 4 }), iv({ invoice: 'I-2', priceCents: 1500 })], vendors: [vd({ insuranceExpiry: '' })] }, '2026-03-31', cfg());
const clean = () => runCheck({ pos: [po()], receipts: [rc()], invoices: [iv()], vendors: [vd({ insuranceExpiry: '2030-01-01' })] }, '2026-03-31', cfg());

describe('tables', () => {
  test('a header, a rule and rows, columns padded to the widest cell', () => assert.equal(formatTable(['a', 'bb'], [['1', 'x'], ['22', 'y']]), 'a   bb\n--  --\n1   x\n22  y'));
  test('a long cell is clipped with three dots, except in the last column', () => {
    const t = formatTable(['a', 'b'], [['x'.repeat(40), 'y'.repeat(40)]]).split('\n')[2] as string;
    assert.equal(t, `${'x'.repeat(21)}...  ${'y'.repeat(40)}`);
  });
  test('line breaks inside a cell are flattened', () => assert.equal(formatTable(['a'], [['x\ny']]).split('\n')[2], 'x y'));
  test('trailing spaces are trimmed', () => assert.equal(formatTable(['a', 'b'], [['1', '']]).split('\n')[2], '1'));
});

describe('big tables', () => {
  test('200000 rows (400000 cells) do not overflow the stack (widths are computed with a loop)', () => {
    const rows = Array.from({ length: 200000 }, (_, i) => [`a${i}`, `last ${i}`]);
    const t = formatTable(['w', 'z'], rows);
    assert.equal(t.split('\n').length, 200002);
  });
  test('the widest cell in a very long column sets the width', () => {
    const rows = Array.from({ length: 200000 }, () => ['x', 'y']);
    rows[177777] = ['wide cell', 'y'];
    assert.equal(formatTable(['a', 'b'], rows).split('\n')[0], 'a          b');
  });
});

describe('console text', () => {
  test('a clean run says none and lists no table', () => assert.match(formatMatch(clean().match), /EXCEPTION: none\n\nPARTIAL: none\n\nMATCHED: 1/));
  test('the match summary counts', () => assert.match(formatMatch(bad().match), /Three-way match: 2 lines, 0 matched, 1 partial, 1 exception\./));
  test('an exception table has the reason', () => assert.match(formatMatch(bad().match), /price 15\.00 is 5\.00 over the PO price 10\.00/));
  test('the vendor summary says the as-of date and the window', () => assert.match(formatVendors(bad().vendors), /Vendor gate as of 2026-03-31 \(warning window 30 days\): 1 vendor, 1 held, 0 clear\./));
  test('a held vendor shows (blank) for a blank date', () => assert.match(formatVendors(bad().vendors), /\(blank\)/));
  test('the combined text has all three parts', () => { const t = formatCheck(bad()); assert.match(t, /Three-way match/); assert.match(t, /Vendor gate/); assert.match(t, /PAYMENTS TO HELD VENDORS: 2/); });
  test('the combined total is formatted in dollars and cents', () => assert.match(formatCheck(bad()), /2 invoice lines would pay a held vendor, 190\.00 in total\./));
  test('one held line says "line" not "lines"', () => assert.match(formatCheck(runCheck({ pos: [po()], receipts: [rc()], invoices: [iv()], vendors: [vd({ insuranceExpiry: '' })] }, '2026-03-31', cfg())), /1 invoice line would pay/));
  test('a clean combined run says none', () => assert.match(formatCheck(clean()), /PAYMENTS TO HELD VENDORS: none/));
  test('problemCount adds exceptions, holds and held payments but not partial lines', () => assert.equal(problemCount(bad()), 1 + 1 + 2));
  test('problemCount is 0 for a clean run', () => assert.equal(problemCount(clean()), 0));
  test('problemCount of a match with only partial lines is 0', () => assert.equal(problemCount({ match: runCheck({ pos: [po()], receipts: [rc({ qty: 4 })], invoices: [iv({ qty: 4 })], vendors: [] }, '2026-03-31', cfg()).match }), 0));
});

describe('JSON report', () => {
  test('match report has tolerances, summary and the three lists', () => { const r = matchReport(bad().match, cfg({ quantityTolerance: 1 })) as Record<string, any>; assert.deepEqual(r.tolerances, { quantity_tolerance: 1, price_tolerance_cents: 0 }); assert.deepEqual(r.summary, { matched: 0, partial: 1, exceptions: 1 }); });
  test('amounts are whole cents in JSON', () => { const r = matchReport(bad().match, cfg()) as Record<string, any>; assert.equal(r.exceptions[0].invoice_amount_cents, 10000 * 1.5); });
  test('vendor report has the as-of date, window and findings', () => { const r = vendorReport(bad().vendors) as Record<string, any>; assert.equal(r.as_of, '2026-03-31'); assert.equal(r.held[0].vendor, 'V1'); assert.ok(Array.isArray(r.held[0].reasons)); });
  test('check report has the held-payment total in cents', () => { const r = checkReport(bad(), cfg()) as Record<string, any>; assert.equal(r.held_payments.count, 2); assert.equal(r.held_payments.amount_cents, 19000); });
  test('the report survives JSON.stringify and parse unchanged', () => { const r = checkReport(bad(), cfg()); assert.deepEqual(JSON.parse(JSON.stringify(r)), r); });
  test('a missing PO line shows null, not 0, for the unknown quantities', () => { const c = runCheck({ pos: [], receipts: [], invoices: [iv()], vendors: [] }, '2026-03-31', cfg()); const r = matchReport(c.match, cfg()) as Record<string, any>; assert.equal(r.exceptions[0].qty_ordered, null); });
});

describe('writeOutputs', () => {
  test('writes the CSV files and report.json, and says which', () => {
    const dir = path.join(tempDir(), 'new', 'deeper');
    const c = bad();
    const files = writeOutputs(dir, { match: c.match, vendors: c.vendors, heldPayments: c.heldPayments, report: checkReport(c, cfg()) });
    assert.deepEqual(files, ['match-exceptions.csv', 'match-partial.csv', 'match-matched.csv', 'vendor-holds.csv', 'held-payments.csv', 'report.json']);
    assert.deepEqual(fs.readdirSync(dir).sort(), [...files].sort());
  });
  test('a match-only run writes no vendor files', () => { const dir = tempDir(); const files = writeOutputs(dir, { match: bad().match, report: {} }); assert.ok(!files.includes('vendor-holds.csv')); });
  test('a vendors-only run writes no match files', () => { const dir = tempDir(); assert.deepEqual(writeOutputs(dir, { vendors: bad().vendors, report: {} }), ['vendor-holds.csv', 'report.json']); });
  test('the exceptions CSV has a header, CRLF and the reason', () => {
    const dir = tempDir();
    writeOutputs(dir, { match: bad().match, report: {} });
    const text = fs.readFileSync(path.join(dir, 'match-exceptions.csv'), 'utf8');
    assert.match(text, /^status,invoice,vendor,po,line,qty_ordered,/);
    assert.match(text, /\r\n/);
    assert.match(text, /price 15\.00 is 5\.00 over/);
  });
  test('an empty list still has a header row', () => { const dir = tempDir(); writeOutputs(dir, { match: clean().match, report: {} }); assert.match(fs.readFileSync(path.join(dir, 'match-exceptions.csv'), 'utf8'), /^status,invoice,.*notes\r\n$/); });
  test('a vendor name that looks like a formula is defused in the CSV', () => {
    const dir = tempDir();
    const v = runCheck({ pos: [], receipts: [], invoices: [], vendors: [vd({ name: '=HYPERLINK("x")', insuranceExpiry: '' })] }, '2026-03-31', cfg());
    writeOutputs(dir, { vendors: v.vendors, report: {} });
    assert.match(fs.readFileSync(path.join(dir, 'vendor-holds.csv'), 'utf8'), /'=HYPERLINK/);
  });
  test('report.json is the report, with a final newline', () => { const dir = tempDir(); writeOutputs(dir, { report: { a: 1 } }); assert.equal(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'), '{\n  "a": 1\n}\n'); });
});
