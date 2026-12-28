// Both checks together: an invoice line for a held vendor is a payment that should not go out.
import type { Config } from './config.ts';
import type { InvoiceLine, PoLine, Receipt, VendorRecord } from './inputs.ts';
import { matchKey, threeWayMatch, type MatchResult, type MatchRow } from './match.ts';
import { checkVendors, type VendorResult } from './vendors.ts';

export interface HeldPayment {
  vendor: string;
  name: string;
  invoice: string;
  po: string;
  line: string;
  matchStatus: string;
  amountCents: number;
  reasons: string[];
}

export interface CheckResult {
  match: MatchResult;
  vendors: VendorResult;
  heldPayments: HeldPayment[];
}

export const heldPaymentKey = (h: Pick<HeldPayment, 'invoice' | 'po' | 'line'>): string => matchKey(h);

/** Every invoice line (matched, partial or exception) whose vendor is held, or is not on the vendor list at all. */
export function heldPayments(rows: readonly MatchRow[], vendors: VendorResult, listed: readonly VendorRecord[]): HeldPayment[] {
  const held = new Map(vendors.held.map((v) => [v.vendor, v]));
  const known = new Set(listed.map((v) => v.id));
  const out: HeldPayment[] = [];
  for (const r of rows) {
    if (r.invoice === '' || r.invoiceAmountCents === null) continue;
    const h = held.get(r.vendor);
    if (h) {
      out.push({ vendor: r.vendor, name: h.name, invoice: r.invoice, po: r.po, line: r.line, matchStatus: r.status, amountCents: r.invoiceAmountCents, reasons: [`pay would go to a held vendor: ${h.reasons.join('; ')}`] });
    } else if (!known.has(r.vendor)) {
      out.push({ vendor: r.vendor, name: '', invoice: r.invoice, po: r.po, line: r.line, matchStatus: r.status, amountCents: r.invoiceAmountCents, reasons: ['pay would go to a vendor that is not on the vendor list'] });
    }
  }
  return out;
}

export function runCheck(
  files: { pos: readonly PoLine[]; receipts: readonly Receipt[]; invoices: readonly InvoiceLine[]; vendors: readonly VendorRecord[] },
  asOf: string,
  cfg: Config,
): CheckResult {
  const match = threeWayMatch(files.pos, files.receipts, files.invoices, cfg);
  const vendors = checkVendors(files.vendors, asOf, cfg.expiryWarningDays);
  return { match, vendors, heldPayments: heldPayments([...match.matched, ...match.partial, ...match.exceptions], vendors, files.vendors) };
}
