import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, type Config } from '../src/config.ts';
import type { InvoiceLine, PoLine, Receipt, VendorRecord } from '../src/inputs.ts';
import { threeWayMatch, type MatchRow } from '../src/match.ts';

export const PKG = fileURLToPath(new URL('..', import.meta.url));
export const CLI = path.join(PKG, 'src', 'cli.ts');
export const EXAMPLES = path.join(PKG, 'examples');
export const SAMPLE = path.join(EXAMPLES, 'sample');

export function tempDir(prefix = 'ap-controls-'): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

export const cfg = (over: Partial<Config> = {}): Config => ({ ...DEFAULT_CONFIG, ...over });

export const po = (over: Partial<PoLine> = {}): PoLine => ({ po: 'PO-1', line: '1', vendor: 'V1', part: 'P-1', unit: 'EA', qtyOrdered: 10, priceCents: 1000, closed: false, ...over });
export const rc = (over: Partial<Receipt> = {}): Receipt => ({ id: 'R-1', po: 'PO-1', line: '1', qty: 10, ...over });
export const iv = (over: Partial<InvoiceLine> = {}): InvoiceLine => ({ invoice: 'I-1', vendor: 'V1', po: 'PO-1', line: '1', qty: 10, unit: 'EA', priceCents: 1000, ...over });
export const vd = (over: Partial<VendorRecord> = {}): VendorRecord => ({ id: 'V1', name: 'Test Vendor', insuranceExpiry: '2027-01-01', waiver: 'none', onHold: false, ...over });

/** Runs a match on one PO line with the given receipts and invoices; returns every row, exceptions first. */
export function matchOne(opts: { po?: Partial<PoLine>; receipts?: number[]; invoices?: Array<Partial<InvoiceLine>>; cfg?: Partial<Config> }): MatchRow[] {
  const r = threeWayMatch([po(opts.po)], (opts.receipts ?? [10]).map((qty, i) => rc({ id: `R-${i}`, qty })), (opts.invoices ?? [{}]).map((o, i) => iv({ invoice: `I-${i + 1}`, ...o })), cfg(opts.cfg));
  return [...r.exceptions, ...r.partial, ...r.matched];
}

export const PO_HEADER = 'po_number,line,vendor_id,part_code,unit,qty_ordered,unit_price,status';
export const RC_HEADER = 'receipt_id,po_number,line,qty_received';
export const IV_HEADER = 'invoice_number,vendor_id,po_number,line,qty_invoiced,unit,unit_price';
export const VD_HEADER = 'vendor_id,name,insurance_expiry,waiver_status,on_hold';

/** One invoice against a PO line that has nothing received, to test a rule in isolation. */
export function invoiceOnly(over: Partial<InvoiceLine>): MatchRow[] {
  const r = threeWayMatch([po()], [], [iv(over)], cfg());
  return [...r.exceptions, ...r.partial, ...r.matched];
}
