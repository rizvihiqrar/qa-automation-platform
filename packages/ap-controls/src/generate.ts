// Invented sample files for a made-up company, Harbourline Supply Co., with seeded problems and boundary cases.
// The base lines come from one seeded random stream and the seeded cases are fixed in shape, so every seed finds the same keys.
import { addDays } from './dates.ts';
import { toCsv } from './csv.ts';
import { makeRng } from './rng.ts';

export const SAMPLE_AS_OF = '2026-03-31';
export const SAMPLE_CONFIG = { quantity_tolerance: 1, price_tolerance_cents: 2, expiry_warning_days: 30 };
export const DEFAULT_SEED = 2026;

export interface Seeded {
  check: 'match' | 'vendors' | 'held-payment';
  /** problem: the check must report it. boundary: it sits right at a limit and the check must NOT report it. */
  kind: 'problem' | 'boundary';
  key: string;
  expect: 'EXCEPTION' | 'PARTIAL' | 'HELD' | 'HELD-PAYMENT' | 'MATCHED' | 'CLEAR';
  what: string;
}

export interface Sample {
  files: { 'purchase-orders.csv': string; 'receipts.csv': string; 'invoices.csv': string; 'vendors.csv': string; 'ap-config.json': string };
  seeded: Seeded[];
}

interface Po { po: string; line: number; vendor: string; part: string; unit: string; qty: number; cents: number; status: 'open' | 'closed' }
interface Rec { id: string; po: string; line: number; qty: number }
interface Inv { invoice: string; vendor: string; po: string; line: number | ''; qty: number; unit: string; cents: number }

const money = (c: number): string => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`;

const VENDOR_NAMES = [
  'Northfield Bearings Ltd', 'Maple Ridge Fasteners', 'Cedar Hollow Packaging', 'Tidewater Filters', 'Lakeshore Gaskets',
  'Pinecrest Cable Co.', 'Brightwater Tools', 'Foxglove Hose and Fitting', 'Granite Bay Lubricants', 'Willow Creek Seals',
  'Stonebridge Valves', 'Copperfield Hardware',
];
const PARTS = ['BRG-6204', 'FST-M8', 'PKG-BX20', 'FLT-OIL3', 'GSK-114', 'CBL-14G', 'TLS-WR12', 'HSE-38', 'LUB-5L', 'SEL-OR40'];
const UNITS = ['EA', 'BOX', 'KG'];

export function generateSample(seed = DEFAULT_SEED): Sample {
  const rng = makeRng(seed);
  const pos: Po[] = [];
  const recs: Rec[] = [];
  const invs: Inv[] = [];
  const seeded: Seeded[] = [];
  let invoiceNo = 20000;
  let receiptNo = 7000;
  const nextInvoice = (): string => `INV-${(invoiceNo += 1)}`;
  const nextReceipt = (): string => `RCT-${(receiptNo += 1)}`;
  const addPo = (po: string, vendor: string, status: 'open' | 'closed' = 'open', unit?: string): Po => {
    const p: Po = { po, line: 1, vendor, part: rng.pick(PARTS), unit: unit ?? rng.pick(UNITS), qty: rng.int(8, 60), cents: rng.int(150, 95000), status };
    pos.push(p);
    return p;
  };
  const receive = (p: Po, qty: number): void => { recs.push({ id: nextReceipt(), po: p.po, line: p.line, qty }); };
  const invoice = (p: Po, qty: number, overrides: Partial<Inv> = {}): Inv => {
    const i: Inv = { invoice: nextInvoice(), vendor: p.vendor, po: p.po, line: p.line, qty, unit: p.unit, cents: p.cents, ...overrides };
    invs.push(i);
    return i;
  };
  const keyOf = (i: Inv): string => `${i.invoice} ${i.po}-${i.line}`;

  // Clean base lines: ordered, received and invoiced in full, from vendors with good paperwork.
  const clean = ['V101', 'V102', 'V103', 'V104', 'V105', 'V112'];
  for (let n = 0; n < 16; n += 1) {
    const p = addPo(`PO-${5001 + Math.floor(n / 2)}`, rng.pick(clean));
    p.line = (n % 2) + 1;
    receive(p, p.qty);
    invoice(p, p.qty);
  }

  // Seeded match problems
  const s1 = addPo('PO-5101', 'V101');
  invoice(s1, s1.qty);
  seeded.push({ check: 'match', kind: 'problem', key: keyOf(invs[invs.length - 1] as Inv), expect: 'EXCEPTION', what: 'invoiced but nothing received' });

  const s2 = addPo('PO-5102', 'V102');
  receive(s2, s2.qty);
  seeded.push({ check: 'match', kind: 'problem', key: keyOf(invoice(s2, s2.qty, { cents: s2.cents + 3 })), expect: 'EXCEPTION', what: 'price one cent over the 2 cent tolerance' });

  const s3 = addPo('PO-5103', 'V103');
  receive(s3, s3.qty);
  seeded.push({ check: 'match', kind: 'problem', key: keyOf(invoice(s3, s3.qty + 2)), expect: 'EXCEPTION', what: 'invoiced 2 more than ordered, 1 over the tolerance' });

  const s4 = addPo('PO-5104', 'V104');
  receive(s4, s4.qty);
  const first = invoice(s4, s4.qty);
  invs.push({ ...first });
  seeded.push({ check: 'match', kind: 'problem', key: keyOf(first), expect: 'EXCEPTION', what: 'the same invoice number listed twice for the same PO line' });

  const s5: Inv = { invoice: nextInvoice(), vendor: 'V102', po: 'PO-9999', line: 1, qty: 5, unit: 'EA', cents: 4200 };
  invs.push(s5);
  seeded.push({ check: 'match', kind: 'problem', key: keyOf(s5), expect: 'EXCEPTION', what: 'invoice for a PO line that does not exist' });

  const s6 = addPo('PO-5106', 'V103', 'open', 'BOX');
  receive(s6, s6.qty);
  seeded.push({ check: 'match', kind: 'problem', key: keyOf(invoice(s6, s6.qty, { unit: 'EA' })), expect: 'EXCEPTION', what: 'invoiced in each, ordered in boxes' });

  const s7 = addPo('PO-5107', 'V105', 'closed');
  receive(s7, s7.qty);
  seeded.push({ check: 'match', kind: 'problem', key: keyOf(invoice(s7, s7.qty)), expect: 'EXCEPTION', what: 'invoice against a closed PO line' });

  const s8 = addPo('PO-5108', 'V112');
  s8.qty = 40;
  receive(s8, 25);
  seeded.push({ check: 'match', kind: 'problem', key: keyOf(invoice(s8, 25)), expect: 'PARTIAL', what: '25 of 40 received and the invoice covers only those 25' });

  const s9 = addPo('PO-5109', 'V101');
  receive(s9, s9.qty);
  seeded.push({ check: 'match', kind: 'problem', key: `${s9.po}-${s9.line}`, expect: 'PARTIAL', what: 'fully received and never invoiced' });

  // Boundary cases that must stay clean
  const b1 = addPo('PO-5111', 'V102');
  receive(b1, b1.qty);
  seeded.push({ check: 'match', kind: 'boundary', key: keyOf(invoice(b1, b1.qty, { cents: b1.cents + 2 })), expect: 'MATCHED', what: 'price exactly 2 cents over, which is the tolerance' });

  const b2 = addPo('PO-5112', 'V103');
  receive(b2, b2.qty);
  seeded.push({ check: 'match', kind: 'boundary', key: keyOf(invoice(b2, b2.qty + 1)), expect: 'MATCHED', what: 'invoiced 1 more than ordered, which is the tolerance' });

  // Vendors: 12, with the as-of date 2026-03-31 and a 30 day warning window
  const vendors = VENDOR_NAMES.map((name, i) => ({ id: `V${101 + i}`, name, expiry: addDays(SAMPLE_AS_OF, 120 + rng.int(0, 200)), waiver: 'none', hold: 'no' }));
  const setVendor = (id: string, patch: Partial<{ expiry: string; waiver: string; hold: string }>): void => {
    Object.assign(vendors.find((v) => v.id === id) as object, patch);
  };
  setVendor('V104', { expiry: addDays(SAMPLE_AS_OF, 31) });
  setVendor('V105', { expiry: addDays(SAMPLE_AS_OF, -40), waiver: 'approved' });
  setVendor('V106', { expiry: addDays(SAMPLE_AS_OF, -12) });
  setVendor('V107', { expiry: SAMPLE_AS_OF });
  setVendor('V108', { expiry: '' });
  setVendor('V109', { expiry: addDays(SAMPLE_AS_OF, -3), waiver: 'pending' });
  setVendor('V110', { hold: 'yes' });
  setVendor('V111', { expiry: addDays(SAMPLE_AS_OF, 30) });
  const vendorProblems: Array<[string, string]> = [
    ['V106', 'insurance expired 12 days ago and no waiver'], ['V107', 'insurance expires on the as-of date'], ['V108', 'insurance expiry date is blank'],
    ['V109', 'insurance expired and the waiver is only pending'], ['V110', 'already flagged on hold'], ['V111', 'insurance expires in exactly 30 days, the warning window'],
  ];
  for (const [key, what] of vendorProblems) seeded.push({ check: 'vendors', kind: 'problem', key, expect: 'HELD', what });
  seeded.push({ check: 'vendors', kind: 'boundary', key: 'V104', expect: 'CLEAR', what: 'insurance expires in 31 days, one day outside the warning window' });
  seeded.push({ check: 'vendors', kind: 'boundary', key: 'V105', expect: 'CLEAR', what: 'insurance expired but an approved waiver covers it' });

  // Combined: a perfectly matched invoice that would pay a held vendor
  const s10 = addPo('PO-5110', 'V106');
  receive(s10, s10.qty);
  const heldInvoice = invoice(s10, s10.qty);
  seeded.push({ check: 'held-payment', kind: 'problem', key: keyOf(heldInvoice), expect: 'HELD-PAYMENT', what: 'a clean three-way match whose vendor is held for expired insurance' });

  const poCsv = toCsv(['po_number', 'line', 'vendor_id', 'part_code', 'unit', 'qty_ordered', 'unit_price', 'status'], pos.map((p) => ({ po_number: p.po, line: p.line, vendor_id: p.vendor, part_code: p.part, unit: p.unit, qty_ordered: p.qty, unit_price: money(p.cents), status: p.status })));
  const recCsv = toCsv(['receipt_id', 'po_number', 'line', 'qty_received'], recs.map((r) => ({ receipt_id: r.id, po_number: r.po, line: r.line, qty_received: r.qty })));
  const invCsv = toCsv(['invoice_number', 'vendor_id', 'po_number', 'line', 'qty_invoiced', 'unit', 'unit_price'], invs.map((i) => ({ invoice_number: i.invoice, vendor_id: i.vendor, po_number: i.po, line: i.line, qty_invoiced: i.qty, unit: i.unit, unit_price: money(i.cents) })));
  const venCsv = toCsv(['vendor_id', 'name', 'insurance_expiry', 'waiver_status', 'on_hold'], vendors.map((v) => ({ vendor_id: v.id, name: v.name, insurance_expiry: v.expiry, waiver_status: v.waiver, on_hold: v.hold })));
  return {
    files: { 'purchase-orders.csv': poCsv, 'receipts.csv': recCsv, 'invoices.csv': invCsv, 'vendors.csv': venCsv, 'ap-config.json': `${JSON.stringify(SAMPLE_CONFIG, null, 2)}\n` },
    seeded,
  };
}

/** Number of seeded problems (boundary cases are not problems). */
export const problemCount = (s: readonly Seeded[]): number => s.filter((x) => x.kind === 'problem').length;
