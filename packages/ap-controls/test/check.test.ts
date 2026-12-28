import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { heldPaymentKey, heldPayments, runCheck } from '../src/check.ts';
import { threeWayMatch } from '../src/match.ts';
import { checkVendors } from '../src/vendors.ts';
import { cfg, iv, po, rc, vd } from './helpers.ts';

const AS_OF = '2026-03-31';
const good = '2027-12-31';
const files = (vendor = vd({ insuranceExpiry: good }), invoice = iv()) => ({ pos: [po()], receipts: [rc()], invoices: [invoice], vendors: [vendor] });

describe('combined check', () => {
  test('a clean match to a clear vendor gives nothing to report', () => { const c = runCheck(files(), AS_OF, cfg()); assert.deepEqual([c.match.exceptions.length, c.vendors.held.length, c.heldPayments.length], [0, 0, 0]); });
  test('a clean match to a held vendor is a payment to a held vendor', () => { const c = runCheck(files(vd({ insuranceExpiry: '2026-01-01' })), AS_OF, cfg()); assert.equal(c.heldPayments.length, 1); assert.equal(c.heldPayments[0]?.matchStatus, 'MATCHED'); });
  test('the reason starts with "pay would go to a held vendor" and gives the hold reasons', () => assert.match(runCheck(files(vd({ insuranceExpiry: '2026-01-01' })), AS_OF, cfg()).heldPayments[0]?.reasons[0] ?? '', /^pay would go to a held vendor: insurance expired on 2026-01-01/));
  test('an exception to a held vendor is flagged too', () => { const c = runCheck(files(vd({ insuranceExpiry: '' }), iv({ priceCents: 9999 })), AS_OF, cfg()); assert.equal(c.heldPayments[0]?.matchStatus, 'EXCEPTION'); });
  test('the amount is the invoice amount in cents', () => assert.equal(runCheck(files(vd({ insuranceExpiry: '' })), AS_OF, cfg()).heldPayments[0]?.amountCents, 10000));
  test('a held vendor with no invoices adds nothing to the payments list', () => { const c = runCheck({ ...files(vd({ id: 'V9', insuranceExpiry: '' })), invoices: [], receipts: [] }, AS_OF, cfg()); assert.equal(c.heldPayments.length, 0); assert.equal(c.vendors.held.length, 1); });
  test('an invoice whose vendor is not on the vendor list is flagged', () => { const c = runCheck(files(vd({ id: 'V7', insuranceExpiry: good })), AS_OF, cfg()); assert.equal(c.heldPayments.length, 1); assert.match(c.heldPayments[0]?.reasons[0] ?? '', /not on the vendor list/); });
  test('a PO line received but not invoiced is not a payment', () => { const c = runCheck({ ...files(vd({ insuranceExpiry: '' })), invoices: [] }, AS_OF, cfg()); assert.equal(c.heldPayments.length, 0); });
  test('a vendor held only because of the on-hold flag is caught', () => assert.equal(runCheck(files(vd({ insuranceExpiry: good, onHold: true })), AS_OF, cfg()).heldPayments.length, 1));
  test('an approved waiver clears the vendor and so the payment', () => assert.equal(runCheck(files(vd({ insuranceExpiry: '2026-01-01', waiver: 'approved' })), AS_OF, cfg()).heldPayments.length, 0));
  test('the warning window setting reaches the vendor gate', () => assert.equal(runCheck(files(vd({ insuranceExpiry: '2026-04-30' })), AS_OF, cfg({ expiryWarningDays: 29 })).vendors.held.length, 0));
  test('the tolerance settings reach the match', () => assert.equal(runCheck(files(vd({ insuranceExpiry: good }), iv({ priceCents: 1002 })), AS_OF, cfg({ priceToleranceCents: 2 })).match.exceptions.length, 0));
  test('the key of a held payment is the invoice and PO line', () => assert.equal(heldPaymentKey({ invoice: 'I-1', po: 'PO-1', line: '1' }), 'I-1 PO-1-1'));
  test('partial lines for a held vendor are flagged too', () => {
    const c = runCheck({ pos: [po()], receipts: [rc({ qty: 4 })], invoices: [iv({ qty: 4 })], vendors: [vd({ insuranceExpiry: '' })] }, AS_OF, cfg());
    assert.equal(c.heldPayments[0]?.matchStatus, 'PARTIAL');
  });
  test('two invoice lines for one held vendor give two entries', () => {
    const m = threeWayMatch([po(), po({ line: '2' })], [rc(), rc({ id: 'R-2', line: '2' })], [iv(), iv({ invoice: 'I-2', line: '2' })], cfg());
    const v = checkVendors([vd({ insuranceExpiry: '' })], AS_OF, 30);
    assert.equal(heldPayments([...m.matched], v, [vd()]).length, 2);
  });
});
