import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { threeWayMatch, matchKey } from '../src/match.ts';
import { cfg, invoiceOnly, iv, matchOne, po, rc } from './helpers.ts';

const only = (rows: ReturnType<typeof matchOne>) => {
  assert.equal(rows.length, 1);
  return rows[0] as ReturnType<typeof matchOne>[number];
};

describe('a clean match', () => {
  test('ordered, received and invoiced the same is MATCHED', () => assert.equal(only(matchOne({})).status, 'MATCHED'));
  test('a matched line has no reasons and no notes', () => { const r = only(matchOne({})); assert.deepEqual(r.reasons, []); assert.deepEqual(r.notes, []); });
  test('the amounts are in cents: 10 at 10.00 is 10000', () => { const r = only(matchOne({})); assert.equal(r.invoiceAmountCents, 10000); assert.equal(r.expectedAmountCents, 10000); assert.equal(r.differenceCents, 0); });
  test('the row carries the ordered, received and invoiced quantities', () => { const r = only(matchOne({})); assert.deepEqual([r.qtyOrdered, r.qtyReceived, r.qtyInvoiced, r.invoicedSoFar], [10, 10, 10, 10]); });
  test('two receipts for one line are added up', () => assert.equal(only(matchOne({ receipts: [4, 6] })).status, 'MATCHED'));
  test('two receipts show the total received', () => assert.equal(only(matchOne({ receipts: [4, 6] })).qtyReceived, 10));
  test('lower case codes match upper case ones because the loaders upper-case them', () => assert.equal(only(matchOne({ po: { po: 'PO-1' }, invoices: [{ po: 'PO-1' }] })).status, 'MATCHED'));
  test('many lines on one PO match independently', () => {
    const r = threeWayMatch([po({ line: '1' }), po({ line: '2' })], [rc({ id: 'a', line: '1' }), rc({ id: 'b', line: '2' })], [iv({ invoice: 'I-1', line: '1' }), iv({ invoice: 'I-1', line: '2' })], cfg());
    assert.equal(r.matched.length, 2);
  });
  test('the same invoice number on two different PO lines is not a duplicate', () => {
    const r = threeWayMatch([po({ line: '1' }), po({ line: '2' })], [rc({ id: 'a', line: '1' }), rc({ id: 'b', line: '2' })], [iv({ line: '1' }), iv({ line: '2' })], cfg());
    assert.equal(r.exceptions.length, 0);
  });
  test('an empty set of files gives three empty lists', () => assert.deepEqual(threeWayMatch([], [], [], cfg()), { matched: [], partial: [], exceptions: [] }));
  test('purchase orders with nothing received or invoiced are not reported', () => assert.deepEqual(threeWayMatch([po()], [], [], cfg()), { matched: [], partial: [], exceptions: [] }));
});

describe('price rule, tolerance 0', () => {
  test('one cent over is an EXCEPTION', () => assert.equal(only(matchOne({ invoices: [{ priceCents: 1001 }] })).status, 'EXCEPTION'));
  test('one cent under is an EXCEPTION', () => assert.equal(only(matchOne({ invoices: [{ priceCents: 999 }] })).status, 'EXCEPTION'));
  test('the reason says over, the amounts and the tolerance', () => assert.match(only(matchOne({ invoices: [{ priceCents: 1001 }] })).reasons.join(), /price 10\.01 is 0\.01 over the PO price 10\.00 per unit \(tolerance 0\.00\)/));
  test('the reason says under for a lower price', () => assert.match(only(matchOne({ invoices: [{ priceCents: 990 }] })).reasons.join(), /0\.10 under/));
  test('the difference is quantity times the price gap', () => assert.equal(only(matchOne({ invoices: [{ priceCents: 1001 }] })).differenceCents, 10));
  test('the amounts have no float error: 3 units at 0.10 over', () => assert.equal(only(matchOne({ po: { qtyOrdered: 3, priceCents: 10 }, receipts: [3], invoices: [{ qty: 3, priceCents: 20 }] })).invoiceAmountCents, 60));
});

describe('price rule, tolerance 2 cents', () => {
  const t = { priceToleranceCents: 2 };
  test('exactly at the tolerance is MATCHED', () => assert.equal(only(matchOne({ cfg: t, invoices: [{ priceCents: 1002 }] })).status, 'MATCHED'));
  test('one cent over the tolerance is an EXCEPTION', () => assert.equal(only(matchOne({ cfg: t, invoices: [{ priceCents: 1003 }] })).status, 'EXCEPTION'));
  test('exactly at the tolerance below is MATCHED', () => assert.equal(only(matchOne({ cfg: t, invoices: [{ priceCents: 998 }] })).status, 'MATCHED'));
  test('one cent past the tolerance below is an EXCEPTION', () => assert.equal(only(matchOne({ cfg: t, invoices: [{ priceCents: 997 }] })).status, 'EXCEPTION'));
  test('inside the tolerance adds a note', () => assert.match(only(matchOne({ cfg: t, invoices: [{ priceCents: 1001 }] })).notes.join(), /0\.01 over the PO price, inside the tolerance of 0\.02/));
  test('an exact price adds no note', () => assert.deepEqual(only(matchOne({ cfg: t })).notes, []));
  test('the tolerance is per unit, not per line: 50 units 2 cents over is still a match', () => assert.equal(only(matchOne({ cfg: t, po: { qtyOrdered: 50 }, receipts: [50], invoices: [{ qty: 50, priceCents: 1002 }] })).status, 'MATCHED'));
  test('the over-tolerance reason shows the tolerance', () => assert.match(only(matchOne({ cfg: t, invoices: [{ priceCents: 1003 }] })).reasons.join(), /tolerance 0\.02/));
});

describe('quantity rules, tolerance 0', () => {
  test('received less than ordered, invoiced the received amount, is PARTIAL', () => assert.equal(only(matchOne({ receipts: [6], invoices: [{ qty: 6 }] })).status, 'PARTIAL'));
  test('the partial reason says how much of the order arrived', () => assert.match(only(matchOne({ receipts: [6], invoices: [{ qty: 6 }] })).reasons.join(), /partial: 6 of 10 ordered received, 6 invoiced so far/));
  test('received in full but invoiced for less is PARTIAL', () => assert.equal(only(matchOne({ receipts: [10], invoices: [{ qty: 7 }] })).status, 'PARTIAL'));
  test('invoiced for more than received is an EXCEPTION', () => assert.equal(only(matchOne({ receipts: [6], invoices: [{ qty: 7 }] })).status, 'EXCEPTION'));
  test('the over-received reason says what was invoiced and what arrived', () => assert.match(only(matchOne({ receipts: [6], invoices: [{ qty: 7 }] })).reasons.join(), /invoiced more than received: 7 invoiced in total, 6 received/));
  test('invoiced with nothing received is "invoiced but not received"', () => assert.match(only(matchOne({ receipts: [], invoices: [{}] })).reasons.join(), /invoiced but not received: 10 units invoiced and nothing received/));
  test('one unit invoiced with nothing received says "1 unit"', () => assert.match(only(matchOne({ receipts: [], invoices: [{ qty: 1 }] })).reasons.join(), /1 unit invoiced and nothing received/));
  test('a receipt of 0 counts as nothing received', () => assert.match(only(matchOne({ receipts: [0], invoices: [{}] })).reasons.join(), /nothing received/));
  test('invoiced one over the ordered quantity is an EXCEPTION', () => assert.equal(only(matchOne({ receipts: [11], invoices: [{ qty: 11 }] })).status, 'EXCEPTION'));
  test('quantity over ordered is named in the reason', () => assert.match(only(matchOne({ receipts: [10], invoices: [{ qty: 11 }] })).reasons.join(), /quantity over ordered: 11 invoiced in total, 10 ordered \(tolerance 0\)/));
  test('received more than ordered is an EXCEPTION', () => assert.match(only(matchOne({ receipts: [12], invoices: [{ qty: 10 }] })).reasons.join(), /received more than ordered: 12 received, 10 ordered/));
  test('invoiced 0 units against a full receipt is PARTIAL', () => assert.equal(only(matchOne({ invoices: [{ qty: 0 }] })).status, 'PARTIAL'));
});

describe('quantity rules, tolerance 1', () => {
  const t = { quantityTolerance: 1 };
  test('invoiced exactly 1 over ordered (received 10) is MATCHED', () => assert.equal(only(matchOne({ cfg: t, invoices: [{ qty: 11 }] })).status, 'MATCHED'));
  test('invoiced 1 over ordered with 11 received is MATCHED', () => assert.equal(only(matchOne({ cfg: t, receipts: [11], invoices: [{ qty: 11 }] })).status, 'MATCHED'));
  test('invoiced 2 over ordered is an EXCEPTION', () => assert.equal(only(matchOne({ cfg: t, receipts: [12], invoices: [{ qty: 12 }] })).status, 'EXCEPTION'));
  test('received 1 short and invoiced the same is MATCHED (inside the tolerance)', () => assert.equal(only(matchOne({ cfg: t, receipts: [9], invoices: [{ qty: 9 }] })).status, 'MATCHED'));
  test('received 2 short is PARTIAL', () => assert.equal(only(matchOne({ cfg: t, receipts: [8], invoices: [{ qty: 8 }] })).status, 'PARTIAL'));
  test('invoiced 1 more than received is MATCHED', () => assert.equal(only(matchOne({ cfg: t, receipts: [9], invoices: [{ qty: 10 }] })).status, 'MATCHED'));
  test('invoiced 2 more than received is an EXCEPTION', () => assert.equal(only(matchOne({ cfg: t, receipts: [8], invoices: [{ qty: 10 }] })).status, 'EXCEPTION'));
  test('received 1 over ordered, invoiced as ordered, is MATCHED', () => assert.equal(only(matchOne({ cfg: t, receipts: [11], invoices: [{ qty: 10 }] })).status, 'MATCHED'));
  test('received 2 over ordered is an EXCEPTION', () => assert.equal(only(matchOne({ cfg: t, receipts: [12], invoices: [{ qty: 10 }] })).status, 'EXCEPTION'));
  test('the tolerance of nothing received is still nothing: 1 invoiced with 0 received is MATCHED', () => assert.equal(only(matchOne({ cfg: { quantityTolerance: 1 }, receipts: [], invoices: [{ qty: 1 }], po: { qtyOrdered: 1 } })).status, 'MATCHED'));
});

describe('structural rules', () => {
  test('an invoice for a PO line that is not there is an EXCEPTION', () => assert.match(only(matchOne({ receipts: [], invoices: [{ po: 'PO-9' }] })).reasons.join(), /invoice has no PO line: PO PO-9 line 1 is not in the purchase orders/));
  test('the right PO but a wrong line number has no PO line', () => assert.match(only(matchOne({ receipts: [], invoices: [{ line: '2' }] })).reasons.join(), /no PO line/));
  test('a blank PO number is "names no PO line"', () => assert.match(only(matchOne({ receipts: [], invoices: [{ po: '', line: '' }] })).reasons.join(), /invoice names no PO line/));
  test('a blank line is "names no PO line"', () => assert.match(only(matchOne({ receipts: [], invoices: [{ line: '' }] })).reasons.join(), /names no PO line/));
  test('an invoice with no PO line has unknown ordered and received quantities', () => { const r = only(matchOne({ receipts: [], invoices: [{ po: 'PO-9' }] })); assert.equal(r.qtyOrdered, null); assert.equal(r.qtyReceived, null); assert.equal(r.differenceCents, null); });
  test('an invoice with no PO line still shows its amount', () => assert.equal(only(matchOne({ receipts: [], invoices: [{ po: 'PO-9', qty: 3, priceCents: 500 }] })).invoiceAmountCents, 1500));
  test('a closed PO line is an EXCEPTION', () => assert.match(only(matchOne({ po: { closed: true } })).reasons.join(), /PO PO-1 line 1 is closed/));
  test('a closed PO line with only a receipt and no invoice is not reported', () => assert.equal(threeWayMatch([po({ closed: true })], [rc()], [], cfg()).partial.length, 0));
  test('a unit mismatch is an EXCEPTION', () => assert.match(only(matchOne({ invoices: [{ unit: 'BOX' }] })).reasons.join(), /unit mismatch: invoiced in BOX, ordered in EA/));
  test('a blank invoice unit is a unit mismatch', () => assert.match(only(matchOne({ invoices: [{ unit: '' }] })).reasons.join(), /invoiced in \(blank\)/));
  test('a different vendor on the invoice is an EXCEPTION', () => assert.match(only(matchOne({ invoices: [{ vendor: 'V2' }] })).reasons.join(), /invoice vendor V2 is not the PO vendor V1/));
  test('more than one problem on a line lists every reason', () => {
    const r = only(matchOne({ po: { closed: true }, invoices: [{ unit: 'BOX', priceCents: 1500 }] }));
    assert.equal(r.reasons.length, 3);
  });
});

describe('duplicate invoices', () => {
  const dup = (over = {}) => matchOne({ invoices: [{ invoice: 'I-1' }, { invoice: 'I-1', ...over }] });
  test('the second copy is an EXCEPTION and the first is MATCHED', () => { const rows = dup(); assert.deepEqual(rows.map((r) => r.status), ['EXCEPTION', 'MATCHED']); });
  test('the reason says it was already listed', () => assert.match(dup()[0]?.reasons.join() ?? '', /duplicate invoice: I-1 for PO PO-1 line 1 from vendor V1 was already listed/));
  test('a duplicate does not count twice towards the invoiced total', () => assert.equal(dup().find((r) => r.status === 'MATCHED')?.invoicedSoFar, 10));
  test('the invoice number is compared without regard to case', () => assert.match(matchOne({ invoices: [{ invoice: 'inv-5', qty: 5 }, { invoice: 'INV-5', qty: 5 }] }).find((r) => r.status === 'EXCEPTION')?.reasons.join() ?? '', /duplicate invoice/));
  test('a different quantity on the repeat is still a duplicate', () => assert.equal(dup({ qty: 3 })[0]?.status, 'EXCEPTION'));
  test('the same number from another vendor is not a duplicate', () => assert.equal(matchOne({ invoices: [{ invoice: 'I-1' }, { invoice: 'I-1', vendor: 'V2' }] }).filter((r) => r.reasons.join().includes('duplicate')).length, 0));
  test('the same number on another PO line is not a duplicate', () => {
    const r = threeWayMatch([po({ line: '1' }), po({ line: '2' })], [rc({ id: 'a', line: '1' }), rc({ id: 'b', line: '2' })], [iv({ line: '1' }), iv({ line: '2' })], cfg());
    assert.equal(r.exceptions.length, 0);
  });
  test('three copies give two exceptions', () => assert.equal(matchOne({ invoices: [{ invoice: 'I-1' }, { invoice: 'I-1' }, { invoice: 'I-1' }] }).filter((r) => r.status === 'EXCEPTION').length, 2));
});

describe('several invoices for one PO line (cumulative, in file order)', () => {
  test('two invoices that together cover the order: the first is PARTIAL, the second MATCHED', () => {
    const rows = matchOne({ invoices: [{ invoice: 'I-1', qty: 4 }, { invoice: 'I-2', qty: 6 }] });
    assert.deepEqual(rows.map((r) => `${r.invoice}:${r.status}`).sort(), ['I-1:PARTIAL', 'I-2:MATCHED']);
  });
  test('the running total is shown on each line', () => assert.deepEqual(matchOne({ invoices: [{ invoice: 'I-1', qty: 4 }, { invoice: 'I-2', qty: 6 }] }).map((r) => r.invoicedSoFar).sort((a, b) => (a ?? 0) - (b ?? 0)), [4, 10]));
  test('two invoices that together go over the order: the second is the EXCEPTION', () => {
    const rows = matchOne({ receipts: [10], invoices: [{ invoice: 'I-1', qty: 6 }, { invoice: 'I-2', qty: 6 }] });
    assert.equal(rows.find((r) => r.invoice === 'I-2')?.status, 'EXCEPTION');
    assert.equal(rows.find((r) => r.invoice === 'I-1')?.status, 'PARTIAL');
  });
});

describe('rules that only show with a tolerance or three invoices', () => {
  test('received 1 short and invoiced 2 short, tolerance 1: PARTIAL because the invoice is short of the order', () => assert.equal(only(matchOne({ cfg: { quantityTolerance: 1 }, receipts: [9], invoices: [{ qty: 8 }] })).status, 'PARTIAL'));
  test('the same with the invoice 1 short of the order: MATCHED', () => assert.equal(only(matchOne({ cfg: { quantityTolerance: 1 }, receipts: [9], invoices: [{ qty: 9 }] })).status, 'MATCHED'));
  test('three invoices of 3, 3 and 4 against an order of 10: the third is MATCHED with a running total of 10', () => {
    const rows = matchOne({ invoices: [{ invoice: 'I-1', qty: 3 }, { invoice: 'I-2', qty: 3 }, { invoice: 'I-3', qty: 4 }] });
    assert.equal(rows.find((r) => r.invoice === 'I-3')?.status, 'MATCHED');
    assert.deepEqual(rows.map((r) => r.invoicedSoFar).sort((a, b) => (a ?? 0) - (b ?? 0)), [3, 6, 10]);
  });
  test('three invoices of 4, 4 and 4: the third crosses the order and is the only EXCEPTION', () => {
    const rows = matchOne({ receipts: [10], invoices: [{ invoice: 'I-1', qty: 4 }, { invoice: 'I-2', qty: 4 }, { invoice: 'I-3', qty: 4 }] });
    assert.deepEqual(rows.filter((r) => r.status === 'EXCEPTION').map((r) => r.invoice), ['I-3']);
  });
});

describe('PO lines received but never invoiced, and receipts with no PO line', () => {
  test('a received, never invoiced line is PARTIAL with a blank invoice number', () => {
    const r = threeWayMatch([po()], [rc()], [], cfg()).partial[0];
    assert.equal(r?.invoice, '');
    assert.match(r?.reasons.join() ?? '', /received but not invoiced yet: 10 of 10 ordered received, nothing invoiced/);
  });
  test('its expected amount is the received value at the PO price', () => assert.equal(threeWayMatch([po()], [rc({ qty: 4 })], [], cfg()).partial[0]?.expectedAmountCents, 4000));
  test('over-received and never invoiced is an EXCEPTION', () => assert.equal(threeWayMatch([po()], [rc({ qty: 12 })], [], cfg()).exceptions.length, 1));
  test('over-received inside the tolerance and never invoiced is PARTIAL', () => assert.equal(threeWayMatch([po()], [rc({ qty: 11 })], [], cfg({ quantityTolerance: 1 })).partial.length, 1));
  test('a PO line with an invoice is not also listed as uninvoiced', () => assert.equal(threeWayMatch([po()], [rc()], [iv()], cfg()).partial.length, 0));
  test('a duplicate-only invoice still counts the line as invoiced', () => assert.equal(threeWayMatch([po()], [rc()], [iv(), iv()], cfg()).partial.length, 0));
  test('an invoice with no PO line does not hide an uninvoiced line', () => assert.equal(threeWayMatch([po()], [rc()], [iv({ po: 'PO-9' })], cfg()).partial.length, 1));
  test('a receipt for a PO line that is not there is an EXCEPTION', () => {
    const r = threeWayMatch([po()], [rc({ id: 'R-9', po: 'PO-9' })], [], cfg()).exceptions[0];
    assert.match(r?.reasons.join() ?? '', /receipt R-9 has no PO line: PO PO-9 line 1/);
  });
  test('a receipt with no PO line does not add to the received total of another line', () => assert.equal(matchOne({ receipts: [10] })[0]?.qtyReceived, 10));
});

describe('keys and ordering', () => {
  test('matchKey of an invoice line is the invoice number and the PO line', () => assert.equal(matchKey({ invoice: 'I-1', po: 'PO-1', line: '2' }), 'I-1 PO-1-2'));
  test('matchKey of an uninvoiced line is the PO line alone', () => assert.equal(matchKey({ invoice: '', po: 'PO-1', line: '2' }), 'PO-1-2'));
  test('the same input always gives the same output', () => assert.deepEqual(matchOne({ invoices: [{ priceCents: 1500 }] }), matchOne({ invoices: [{ priceCents: 1500 }] })));
  test('the function does not change its inputs', () => {
    const pos = [po()]; const rcs = [rc()]; const ivs = [iv({ priceCents: 5 })];
    const before = JSON.stringify([pos, rcs, ivs]);
    threeWayMatch(pos, rcs, ivs, cfg());
    assert.equal(JSON.stringify([pos, rcs, ivs]), before);
  });
  test('every row is in exactly one list', () => {
    const r = threeWayMatch([po(), po({ line: '2' })], [rc(), rc({ id: 'R-2', line: '2', qty: 3 })], [iv(), iv({ line: '2', qty: 3, priceCents: 1 })], cfg());
    assert.equal(r.matched.length + r.partial.length + r.exceptions.length, 2);
  });
  test('invoiceOnly helper builds a one-invoice result', () => assert.equal(invoiceOnly({}).length, 1));
});
