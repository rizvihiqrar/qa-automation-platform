import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addDays } from '../src/dates.ts';
import { checkVendors } from '../src/vendors.ts';
import { vd } from './helpers.ts';

const AS_OF = '2026-03-31';
const gate = (over: Parameters<typeof vd>[0], warn = 30) => {
  const r = checkVendors([vd(over)], AS_OF, warn);
  return { held: r.held.length === 1, reasons: (r.held[0] ?? r.clear[0])?.reasons ?? [], notes: (r.held[0] ?? r.clear[0])?.notes ?? [] };
};

describe('insurance dates, warning window 30 days', () => {
  const cases: Array<[string, number | null, boolean]> = [
    ['a long way off', 365, false], ['31 days away is one day outside the window', 31, false], ['exactly 30 days away is inside the window', 30, true],
    ['29 days away', 29, true], ['1 day away', 1, true], ['expires exactly on the as-of date', 0, true], ['expired yesterday', -1, true], ['expired a year ago', -365, true],
  ];
  for (const [name, offset, held] of cases) test(`${name}: ${held ? 'HELD' : 'clear'}`, () => assert.equal(gate({ insuranceExpiry: addDays(AS_OF, offset as number) }).held, held));
  test('expiring today says "today"', () => assert.match(gate({ insuranceExpiry: AS_OF }).reasons[0] ?? '', /expires on 2026-03-31, today/));
  test('expiring tomorrow says "in 1 day"', () => assert.match(gate({ insuranceExpiry: addDays(AS_OF, 1) }).reasons[0] ?? '', /in 1 day /));
  test('expiring in 30 days says so and names the window', () => assert.match(gate({ insuranceExpiry: addDays(AS_OF, 30) }).reasons[0] ?? '', /in 30 days \(the warning window is 30 days\)/));
  test('expired yesterday says "1 day before"', () => assert.match(gate({ insuranceExpiry: addDays(AS_OF, -1) }).reasons[0] ?? '', /expired on 2026-03-30, 1 day before 2026-03-31/));
  test('expired 12 days ago says so', () => assert.match(gate({ insuranceExpiry: addDays(AS_OF, -12) }).reasons[0] ?? '', /12 days before/));
  test('a good date gives no reasons and no notes', () => { const g = gate({ insuranceExpiry: addDays(AS_OF, 200) }); assert.deepEqual([g.reasons, g.notes], [[], []]); });
  test('a different as-of date moves the answer', () => assert.equal(checkVendors([vd({ insuranceExpiry: '2026-05-01' })], '2026-05-02', 30).held.length, 1));
  test('across a leap day, 2028-02-29 to 2028-03-30 is 30 days', () => assert.equal(checkVendors([vd({ insuranceExpiry: '2028-03-30' })], '2028-02-29', 30).held.length, 1));
  test('across a leap day, 2028-03-31 is 31 days away', () => assert.equal(checkVendors([vd({ insuranceExpiry: '2028-03-31' })], '2028-02-29', 30).held.length, 0));
});

describe('warning window setting', () => {
  test('a window of 0 holds only on or before the as-of date', () => {
    assert.equal(checkVendors([vd({ insuranceExpiry: AS_OF })], AS_OF, 0).held.length, 1);
    assert.equal(checkVendors([vd({ insuranceExpiry: addDays(AS_OF, 1) })], AS_OF, 0).held.length, 0);
  });
  test('a window of 90 holds a vendor 90 days out and not 91', () => {
    assert.equal(checkVendors([vd({ insuranceExpiry: addDays(AS_OF, 90) })], AS_OF, 90).held.length, 1);
    assert.equal(checkVendors([vd({ insuranceExpiry: addDays(AS_OF, 91) })], AS_OF, 90).held.length, 0);
  });
});

describe('blank and invalid dates', () => {
  for (const [name, value, re] of [['blank', '', /expiry date is blank/], ['impossible day', '2026-02-30', /"2026-02-30" is not a real/], ['wrong order', '31/03/2027', /not a real/], ['text', 'soon', /"soon" is not a real/], ['no zero padding', '2027-3-1', /not a real/], ['a time on it', '2027-03-01T00:00:00Z', /not a real/], ['month 13', '2027-13-01', /not a real/]] as const) {
    test(`${name} is HELD`, () => { const g = gate({ insuranceExpiry: value }); assert.equal(g.held, true); assert.match(g.reasons[0] ?? '', re); });
  }
  test('a blank date with an approved waiver is still HELD: missing data cannot be waived', () => { const g = gate({ insuranceExpiry: '', waiver: 'approved' }); assert.equal(g.held, true); assert.ok(g.reasons.includes('an approved waiver cannot cover missing or unreadable insurance data')); assert.deepEqual(g.notes, []); });
  test('an impossible date with an approved waiver is still HELD', () => { const g = gate({ insuranceExpiry: '2026-02-30', waiver: 'approved' }); assert.equal(g.held, true); assert.match(g.reasons.join(), /not a real/); });
  test('a text date with an approved waiver is still HELD', () => assert.equal(gate({ insuranceExpiry: 'n/a', waiver: 'approved' }).held, true));
  test('a blank date with a pending waiver says the waiver is pending, not that an approved one cannot cover it', () => assert.deepEqual(gate({ insuranceExpiry: '', waiver: 'pending' }).reasons, ['insurance expiry date is blank', 'the waiver is still pending']));
  test('an expired real date with an approved waiver is still clear (only data problems cannot be waived)', () => assert.equal(gate({ insuranceExpiry: '2025-01-01', waiver: 'approved' }).held, false));
  test('an invalid as-of date is refused', () => assert.throws(() => checkVendors([vd()], '2026-02-30', 30), /real/));
});

describe('waiver status', () => {
  const expired = addDays(AS_OF, -5);
  test('no waiver and expired insurance: HELD with "no waiver"', () => assert.ok(gate({ insuranceExpiry: expired, waiver: 'none' }).reasons.includes('there is no waiver')));
  test('a blank waiver counts as none', () => assert.ok(gate({ insuranceExpiry: expired, waiver: '' }).reasons.includes('there is no waiver')));
  test('a pending waiver does not excuse expired insurance', () => { const g = gate({ insuranceExpiry: expired, waiver: 'pending' }); assert.equal(g.held, true); assert.ok(g.reasons.includes('the waiver is still pending')); });
  test('an expired waiver does not excuse expired insurance', () => { const g = gate({ insuranceExpiry: expired, waiver: 'expired' }); assert.equal(g.held, true); assert.ok(g.reasons.includes('the waiver has expired')); });
  test('an approved waiver excuses expired insurance', () => assert.equal(gate({ insuranceExpiry: expired, waiver: 'approved' }).held, false));
  test('an approved waiver leaves a note saying why the vendor is clear', () => assert.match(gate({ insuranceExpiry: expired, waiver: 'approved' }).notes[0] ?? '', /covered by an approved waiver/));
  test('an approved waiver also excuses an expiring date', () => assert.equal(gate({ insuranceExpiry: addDays(AS_OF, 10), waiver: 'approved' }).held, false));
  test('a waiver does not matter when the insurance is good', () => assert.equal(gate({ insuranceExpiry: addDays(AS_OF, 100), waiver: 'expired' }).held, false));
  test('an unknown waiver status is HELD even with good insurance', () => { const g = gate({ insuranceExpiry: addDays(AS_OF, 100), waiver: 'maybe' }); assert.equal(g.held, true); assert.match(g.reasons[0] ?? '', /waiver status "maybe" is not one of none, pending, approved, expired/); });
  test('an unknown waiver status does not excuse expired insurance', () => assert.equal(gate({ insuranceExpiry: expired, waiver: 'yes' }).reasons.length, 3));
  test('expired insurance with no waiver gives two reasons', () => assert.equal(gate({ insuranceExpiry: expired, waiver: 'none' }).reasons.length, 2));
});

describe('the on-hold flag', () => {
  test('a vendor already on hold is HELD', () => assert.deepEqual(gate({ onHold: true, insuranceExpiry: addDays(AS_OF, 100) }).reasons, ['already flagged on hold in the vendor list']));
  test('on hold and expired insurance gives all the reasons', () => assert.equal(gate({ onHold: true, insuranceExpiry: addDays(AS_OF, -5) }).reasons.length, 3));
  test('on hold overrides an approved waiver', () => assert.equal(gate({ onHold: true, insuranceExpiry: addDays(AS_OF, -5), waiver: 'approved' }).held, true));
});

describe('the result', () => {
  const vendors = [vd({ id: 'V1' }), vd({ id: 'V2', insuranceExpiry: '' }), vd({ id: 'V3' })];
  test('held and clear lists keep file order', () => { const r = checkVendors(vendors, AS_OF, 30); assert.deepEqual([r.held.map((v) => v.vendor), r.clear.map((v) => v.vendor)], [['V2'], ['V1', 'V3']]); });
  test('it carries the as-of date and the window', () => { const r = checkVendors(vendors, AS_OF, 14); assert.deepEqual([r.asOf, r.warnDays], [AS_OF, 14]); });
  test('no vendors gives empty lists', () => assert.deepEqual(checkVendors([], AS_OF, 30).held, []));
  test('every vendor is in exactly one list', () => { const r = checkVendors(vendors, AS_OF, 30); assert.equal(r.held.length + r.clear.length, vendors.length); });
  test('a finding keeps the raw date and the name', () => { const f = checkVendors([vd({ name: 'Zed Ltd', insuranceExpiry: '2026-03-30' })], AS_OF, 30).held[0]; assert.deepEqual([f?.name, f?.insuranceExpiry], ['Zed Ltd', '2026-03-30']); });
});
