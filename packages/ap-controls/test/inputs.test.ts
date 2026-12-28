import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loadInvoices, loadPoLines, loadReceipts, loadVendors, readTable } from '../src/inputs.ts';
import { InputError } from '../src/money.ts';
import { IV_HEADER, PO_HEADER, RC_HEADER, VD_HEADER } from './helpers.ts';

const PO_ROW = 'PO-1,1,v1,P-1,ea,10,12.50,open';
const throwsInput = (fn: () => unknown, re: RegExp): void => assert.throws(fn, (e: unknown) => e instanceof InputError && re.test(e.message), String(re));

describe('purchase order file', () => {
  test('reads a row, upper-casing codes and turning the price into cents', () => {
    assert.deepEqual(loadPoLines(`${PO_HEADER}\n${PO_ROW}\n`), [{ po: 'PO-1', line: '1', vendor: 'V1', part: 'P-1', unit: 'EA', qtyOrdered: 10, priceCents: 1250, closed: false }]);
  });
  test('a closed status is read', () => assert.equal(loadPoLines(`${PO_HEADER}\nPO-1,1,V1,P,EA,1,1,CLOSED\n`)[0]?.closed, true));
  test('a header with no rows is an empty list', () => assert.deepEqual(loadPoLines(`${PO_HEADER}\n`), []));
  test('line 01 and line 1 are the same line', () => assert.equal(loadPoLines(`${PO_HEADER}\nPO-1,01,V1,P,EA,1,1,open\n`)[0]?.line, '1'));
  test('column names may be in any order, in any case, with spaces', () => {
    const rows = loadPoLines('Status , UNIT_PRICE,qty_ordered,unit,part_code,vendor_id,line,PO_Number\nopen,2.00,3,EA,P,V1,1,PO-9\n');
    assert.equal(rows[0]?.po, 'PO-9');
    assert.equal(rows[0]?.priceCents, 200);
  });
  test('extra columns are ignored', () => assert.equal(loadPoLines(`${PO_HEADER},notes\n${PO_ROW},hello\n`).length, 1));
  test('a byte order mark in front of the header is fine', () => assert.equal(loadPoLines(`\ufeff${PO_HEADER}\r\n${PO_ROW}\r\n`).length, 1));
  test('CRLF line ends are fine', () => assert.equal(loadPoLines(`${PO_HEADER}\r\n${PO_ROW}\r\n${PO_ROW.replace('PO-1,1', 'PO-1,2')}\r\n`).length, 2));
  test('a quoted comma in the part code is kept', () => assert.equal(loadPoLines(`${PO_HEADER}\nPO-1,1,V1,"Bolt, 8mm",EA,1,1,open\n`)[0]?.part, 'Bolt, 8mm'));
  test('an empty file is refused', () => throwsInput(() => loadPoLines(''), /purchase orders: the file has no header row/));
  test('a missing column is named', () => throwsInput(() => loadPoLines('po_number,line\nPO-1,1\n'), /missing columns "vendor_id", "part_code"/));
  test('one missing column is named in the singular', () => throwsInput(() => loadPoLines(PO_HEADER.replace(',status', '') + '\n'), /missing column "status"/));
  test('a repeated column is refused', () => throwsInput(() => loadPoLines(`${PO_HEADER},line\n`), /"line" appears twice/));
  test('the same PO line twice is refused', () => throwsInput(() => loadPoLines(`${PO_HEADER}\n${PO_ROW}\n${PO_ROW}\n`), /PO PO-1 line 1 is listed twice/));
  test('the same PO number on different lines is fine', () => assert.equal(loadPoLines(`${PO_HEADER}\n${PO_ROW}\n${PO_ROW.replace('PO-1,1', 'PO-1,2')}\n`).length, 2));
  const badRows: Array<[string, string, RegExp]> = [
    ['a blank PO number', ',1,V1,P,EA,10,1,open', /row 2, column po_number: it is blank/],
    ['a blank vendor', 'PO-1,1,,P,EA,10,1,open', /column vendor_id: it is blank/],
    ['a blank unit', 'PO-1,1,V1,P,,10,1,open', /column unit: it is blank/],
    ['a text line number', 'PO-1,A,V1,P,EA,10,1,open', /column line: "A" is not a whole number/],
    ['a blank line number', 'PO-1,,V1,P,EA,10,1,open', /column line/],
    ['a negative quantity', 'PO-1,1,V1,P,EA,-5,1,open', /column qty_ordered: "-5"/],
    ['a decimal quantity', 'PO-1,1,V1,P,EA,2.5,1,open', /column qty_ordered: "2.5"/],
    ['NaN as a quantity', 'PO-1,1,V1,P,EA,NaN,1,open', /column qty_ordered/],
    ['NaN as a price', 'PO-1,1,V1,P,EA,10,NaN,open', /column unit_price/],
    ['a price with three decimals', 'PO-1,1,V1,P,EA,10,1.005,open', /column unit_price/],
    ['a price with a currency sign', 'PO-1,1,V1,P,EA,10,$5,open', /column unit_price/],
    ['an unknown status', 'PO-1,1,V1,P,EA,10,1,pending', /column status: "pending" is not open or closed/],
    ['a blank status', 'PO-1,1,V1,P,EA,10,1,', /column status/],
  ];
  for (const [name, row, re] of badRows) test(`${name} is refused with the row and column`, () => throwsInput(() => loadPoLines(`${PO_HEADER}\n${row}\n`), re));
  test('the row number counts the header as row 1', () => throwsInput(() => loadPoLines(`${PO_HEADER}\n${PO_ROW}\nPO-2,1,V1,P,EA,x,1,open\n`), /row 3/));
  test('a short row is refused', () => throwsInput(() => loadPoLines(`${PO_HEADER}\nPO-1,1\n`), /has 2 values, the header has 8/));
});

describe('receipts file', () => {
  test('reads a row', () => assert.deepEqual(loadReceipts(`${RC_HEADER}\nR-1,po-1,1,7\n`), [{ id: 'R-1', po: 'PO-1', line: '1', qty: 7 }]));
  test('a quantity of 0 is allowed', () => assert.equal(loadReceipts(`${RC_HEADER}\nR-1,PO-1,1,0\n`)[0]?.qty, 0));
  test('an empty body is an empty list', () => assert.deepEqual(loadReceipts(`${RC_HEADER}\r\n`), []));
  test('an empty file is refused', () => throwsInput(() => loadReceipts(''), /receipts: the file has no header row/));
  test('a missing column is refused', () => throwsInput(() => loadReceipts('receipt_id,po_number,line\n'), /missing column "qty_received"/));
  test('a repeated receipt id is refused because it would count twice', () => throwsInput(() => loadReceipts(`${RC_HEADER}\nR-1,PO-1,1,1\nR-1,PO-1,1,1\n`), /receipt R-1 is listed twice/));
  test('a blank receipt id is refused', () => throwsInput(() => loadReceipts(`${RC_HEADER}\n,PO-1,1,1\n`), /column receipt_id: it is blank/));
  test('a blank PO number is refused', () => throwsInput(() => loadReceipts(`${RC_HEADER}\nR-1,,1,1\n`), /column po_number/));
  test('a text quantity is refused', () => throwsInput(() => loadReceipts(`${RC_HEADER}\nR-1,PO-1,1,many\n`), /column qty_received/));
  test('a negative quantity is refused', () => throwsInput(() => loadReceipts(`${RC_HEADER}\nR-1,PO-1,1,-1\n`), /column qty_received/));
  test('a blank line number is refused', () => throwsInput(() => loadReceipts(`${RC_HEADER}\nR-1,PO-1,,1\n`), /column line/));
});

describe('invoices file', () => {
  const row = 'I-1,v1,po-1,1,10,ea,12.50';
  test('reads a row', () => assert.deepEqual(loadInvoices(`${IV_HEADER}\n${row}\n`), [{ invoice: 'I-1', vendor: 'V1', po: 'PO-1', line: '1', qty: 10, unit: 'EA', priceCents: 1250 }]));
  test('a blank PO number and line are allowed (reported later as an invoice with no PO line)', () => {
    const r = loadInvoices(`${IV_HEADER}\nI-1,V1,,,10,EA,1.00\n`)[0];
    assert.equal(r?.po, '');
    assert.equal(r?.line, '');
  });
  test('a blank unit is allowed (reported later as a unit mismatch)', () => assert.equal(loadInvoices(`${IV_HEADER}\nI-1,V1,PO-1,1,10,,1.00\n`)[0]?.unit, ''));
  test('an invoice number is kept as typed', () => assert.equal(loadInvoices(`${IV_HEADER}\ninv-9,V1,PO-1,1,1,EA,1\n`)[0]?.invoice, 'inv-9'));
  test('an empty file is refused', () => throwsInput(() => loadInvoices(''), /invoices: the file has no header row/));
  test('a missing column is refused', () => throwsInput(() => loadInvoices('invoice_number,vendor_id\n'), /missing columns/));
  test('a blank invoice number is refused', () => throwsInput(() => loadInvoices(`${IV_HEADER}\n,V1,PO-1,1,1,EA,1\n`), /column invoice_number: it is blank/));
  test('a blank vendor is refused', () => throwsInput(() => loadInvoices(`${IV_HEADER}\nI-1,,PO-1,1,1,EA,1\n`), /column vendor_id/));
  test('a text line number is refused', () => throwsInput(() => loadInvoices(`${IV_HEADER}\nI-1,V1,PO-1,x,1,EA,1\n`), /column line/));
  test('NaN as a price is refused', () => throwsInput(() => loadInvoices(`${IV_HEADER}\nI-1,V1,PO-1,1,1,EA,NaN\n`), /column unit_price/));
  test('a negative price (a credit) is refused', () => throwsInput(() => loadInvoices(`${IV_HEADER}\nI-1,V1,PO-1,1,1,EA,-4.00\n`), /column unit_price/));
  test('a comma inside quotes does not shift the columns', () => assert.equal(loadInvoices(`${IV_HEADER}\n"I-1, copy",V1,PO-1,1,1,EA,1\n`)[0]?.invoice, 'I-1, copy'));
  test('two lines of one invoice are both read', () => assert.equal(loadInvoices(`${IV_HEADER}\nI-1,V1,PO-1,1,1,EA,1\nI-1,V1,PO-1,2,1,EA,1\n`).length, 2));
});

describe('vendors file', () => {
  const row = 'v1,Acme Test,2026-12-31,Approved,No';
  test('reads a row', () => assert.deepEqual(loadVendors(`${VD_HEADER}\n${row}\n`), [{ id: 'V1', name: 'Acme Test', insuranceExpiry: '2026-12-31', waiver: 'approved', onHold: false }]));
  for (const yes of ['yes', 'YES', 'Y', 'true', 'TRUE', '1']) test(`on_hold ${yes} is true`, () => assert.equal(loadVendors(`${VD_HEADER}\nV1,A,2026-01-01,none,${yes}\n`)[0]?.onHold, true));
  for (const no of ['no', 'NO', 'n', 'false', '0']) test(`on_hold ${no} is false`, () => assert.equal(loadVendors(`${VD_HEADER}\nV1,A,2026-01-01,none,${no}\n`)[0]?.onHold, false));
  for (const odd of ['', 'maybe', 'hold', '2']) test(`on_hold ${JSON.stringify(odd)} is refused`, () => throwsInput(() => loadVendors(`${VD_HEADER}\nV1,A,2026-01-01,none,${odd}\n`), /column on_hold/));
  test('a blank date is kept, not refused (the gate reports it)', () => assert.equal(loadVendors(`${VD_HEADER}\nV1,A,,none,no\n`)[0]?.insuranceExpiry, ''));
  test('an impossible date is kept, not refused', () => assert.equal(loadVendors(`${VD_HEADER}\nV1,A,2026-02-30,none,no\n`)[0]?.insuranceExpiry, '2026-02-30'));
  test('a blank waiver status is kept as blank', () => assert.equal(loadVendors(`${VD_HEADER}\nV1,A,2026-01-01,,no\n`)[0]?.waiver, ''));
  test('a quoted name with a comma is kept', () => assert.equal(loadVendors(`${VD_HEADER}\nV1,"Smith, Jones and Co.",2026-01-01,none,no\n`)[0]?.name, 'Smith, Jones and Co.'));
  test('a repeated vendor id is refused', () => throwsInput(() => loadVendors(`${VD_HEADER}\nV1,A,2026-01-01,none,no\nv1,B,2026-01-01,none,no\n`), /vendor V1 is listed twice/));
  test('an empty file is refused', () => throwsInput(() => loadVendors(''), /vendors: the file has no header row/));
  test('a header only is an empty list', () => assert.deepEqual(loadVendors(`${VD_HEADER}\n`), []));
  test('a missing column is refused', () => throwsInput(() => loadVendors('vendor_id,name\n'), /missing columns "insurance_expiry", "waiver_status", "on_hold"/));
  test('a blank name is refused', () => throwsInput(() => loadVendors(`${VD_HEADER}\nV1,,2026-01-01,none,no\n`), /column name: it is blank/));
});

describe('readTable', () => {
  test('keeps the label in every error', () => throwsInput(() => readTable('', 'my file', []), /^my file: /));
  test('an unclosed quote is reported as an input error with the label', () => throwsInput(() => readTable('a\n"x\n', 'my file', ['a']), /my file: a quoted value is never closed/));
  test('get returns trimmed text', () => assert.equal(readTable('a\n  hi  \n', 'f', ['a']).rows[0]?.get('a'), 'hi'));
});
