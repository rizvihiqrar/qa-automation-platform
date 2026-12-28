// The three-way match: purchase order line, receipts and invoice line, matched on PO number and line.
import type { Config } from './config.ts';
import type { InvoiceLine, PoLine, Receipt } from './inputs.ts';
import { formatCents } from './money.ts';

export type MatchStatus = 'MATCHED' | 'PARTIAL' | 'EXCEPTION';

export interface MatchRow {
  status: MatchStatus;
  /** Blank for a PO line that was received but never invoiced, and for a receipt with no PO line. */
  invoice: string;
  vendor: string;
  po: string;
  line: string;
  qtyOrdered: number | null;
  qtyReceived: number | null;
  /** The quantity on this invoice line. */
  qtyInvoiced: number | null;
  /** Total invoiced for this PO line so far, this line included (duplicates are not counted). */
  invoicedSoFar: number | null;
  poPriceCents: number | null;
  invoicePriceCents: number | null;
  /** Quantity invoiced times the invoice price. */
  invoiceAmountCents: number | null;
  /** Quantity invoiced times the PO price. */
  expectedAmountCents: number | null;
  differenceCents: number | null;
  reasons: string[];
  notes: string[];
}

export interface MatchResult {
  matched: MatchRow[];
  partial: MatchRow[];
  exceptions: MatchRow[];
}

/** The key tests and the seeded list use: the invoice number and the PO line, or the PO line alone when nothing was invoiced. */
export const matchKey = (r: Pick<MatchRow, 'invoice' | 'po' | 'line'>): string => (r.invoice === '' ? `${r.po}-${r.line}` : `${r.invoice} ${r.po}-${r.line}`);

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function threeWayMatch(pos: readonly PoLine[], receipts: readonly Receipt[], invoices: readonly InvoiceLine[], cfg: Config): MatchResult {
  const q = cfg.quantityTolerance;
  const poIndex = new Map<string, PoLine>();
  for (const p of pos) poIndex.set(`${p.po}|${p.line}`, p);
  const received = new Map<string, number>();
  const orphanReceipts: Receipt[] = [];
  for (const r of receipts) {
    const k = `${r.po}|${r.line}`;
    if (poIndex.has(k)) received.set(k, (received.get(k) ?? 0) + r.qty);
    else orphanReceipts.push(r);
  }
  const invoicedSoFar = new Map<string, number>();
  const seenInvoice = new Set<string>();
  const rows: MatchRow[] = [];

  for (const inv of invoices) {
    const key = `${inv.po}|${inv.line}`;
    const po = poIndex.get(key);
    const reasons: string[] = [];
    const partials: string[] = [];
    const notes: string[] = [];
    const base: MatchRow = {
      status: 'MATCHED', invoice: inv.invoice, vendor: inv.vendor, po: inv.po, line: inv.line,
      qtyOrdered: po?.qtyOrdered ?? null, qtyReceived: po ? (received.get(key) ?? 0) : null, qtyInvoiced: inv.qty,
      invoicedSoFar: null, poPriceCents: po?.priceCents ?? null, invoicePriceCents: inv.priceCents,
      invoiceAmountCents: inv.qty * inv.priceCents, expectedAmountCents: po ? inv.qty * po.priceCents : null,
      differenceCents: po ? inv.qty * (inv.priceCents - po.priceCents) : null, reasons, notes,
    };
    const finish = (): void => {
      base.status = reasons.length > 0 ? 'EXCEPTION' : partials.length > 0 ? 'PARTIAL' : 'MATCHED';
      if (base.status === 'PARTIAL') reasons.push(...partials);
      rows.push(base);
    };

    const dupKey = `${inv.vendor}|${inv.invoice.toUpperCase()}|${inv.po}|${inv.line}`;
    if (seenInvoice.has(dupKey)) {
      reasons.push(`duplicate invoice: ${inv.invoice} for PO ${inv.po} line ${inv.line} from vendor ${inv.vendor} was already listed, paying it again would pay twice`);
      finish();
      continue;
    }
    seenInvoice.add(dupKey);

    if (!po) {
      reasons.push(inv.po === '' || inv.line === '' ? 'invoice names no PO line, so there is nothing to match it to' : `invoice has no PO line: PO ${inv.po} line ${inv.line} is not in the purchase orders`);
      finish();
      continue;
    }
    if (po.closed) reasons.push(`PO ${po.po} line ${po.line} is closed, nothing more should be invoiced against it`);
    if (inv.vendor !== po.vendor) reasons.push(`invoice vendor ${inv.vendor} is not the PO vendor ${po.vendor}`);
    if (inv.unit !== po.unit) reasons.push(`unit mismatch: invoiced in ${inv.unit === '' ? '(blank)' : inv.unit}, ordered in ${po.unit}`);
    const priceDiff = inv.priceCents - po.priceCents;
    if (Math.abs(priceDiff) > cfg.priceToleranceCents) {
      reasons.push(`price ${formatCents(inv.priceCents)} is ${formatCents(Math.abs(priceDiff))} ${priceDiff > 0 ? 'over' : 'under'} the PO price ${formatCents(po.priceCents)} per unit (tolerance ${formatCents(cfg.priceToleranceCents)})`);
    } else if (priceDiff !== 0) notes.push(`price is ${formatCents(Math.abs(priceDiff))} ${priceDiff > 0 ? 'over' : 'under'} the PO price, inside the tolerance of ${formatCents(cfg.priceToleranceCents)}`);

    const total = (invoicedSoFar.get(key) ?? 0) + inv.qty;
    invoicedSoFar.set(key, total);
    base.invoicedSoFar = total;
    const got = received.get(key) ?? 0;
    if (total > po.qtyOrdered + q) reasons.push(`quantity over ordered: ${total} invoiced in total, ${po.qtyOrdered} ordered (tolerance ${q})`);
    if (got > po.qtyOrdered + q) reasons.push(`received more than ordered: ${got} received, ${po.qtyOrdered} ordered (tolerance ${q})`);
    if (total > got + q) {
      reasons.push(got === 0 ? `invoiced but not received: ${plural(total, 'unit')} invoiced and nothing received` : `invoiced more than received: ${total} invoiced in total, ${got} received (tolerance ${q})`);
    }
    if (reasons.length === 0) {
      if (got + q < po.qtyOrdered || total + q < po.qtyOrdered || total + q < got) {
        partials.push(`partial: ${got} of ${po.qtyOrdered} ordered received, ${total} invoiced so far`);
      }
    }
    finish();
  }

  const invoicedKeys = new Set([...invoicedSoFar.keys()]);
  for (const po of pos) {
    const key = `${po.po}|${po.line}`;
    const got = received.get(key) ?? 0;
    if (got === 0 || invoicedKeys.has(key) || po.closed) continue;
    const reasons: string[] = [];
    let status: MatchStatus = 'PARTIAL';
    if (got > po.qtyOrdered + q) {
      status = 'EXCEPTION';
      reasons.push(`received more than ordered: ${got} received, ${po.qtyOrdered} ordered (tolerance ${q})`);
    } else reasons.push(`received but not invoiced yet: ${got} of ${po.qtyOrdered} ordered received, nothing invoiced`);
    rows.push({
      status, invoice: '', vendor: po.vendor, po: po.po, line: po.line, qtyOrdered: po.qtyOrdered, qtyReceived: got, qtyInvoiced: null,
      invoicedSoFar: 0, poPriceCents: po.priceCents, invoicePriceCents: null, invoiceAmountCents: null, expectedAmountCents: got * po.priceCents,
      differenceCents: null, reasons, notes: [],
    });
  }
  for (const r of orphanReceipts) {
    rows.push({
      status: 'EXCEPTION', invoice: '', vendor: '', po: r.po, line: r.line, qtyOrdered: null, qtyReceived: r.qty, qtyInvoiced: null,
      invoicedSoFar: null, poPriceCents: null, invoicePriceCents: null, invoiceAmountCents: null, expectedAmountCents: null, differenceCents: null,
      reasons: [`receipt ${r.id} has no PO line: PO ${r.po} line ${r.line} is not in the purchase orders`], notes: [],
    });
  }
  return {
    matched: rows.filter((r) => r.status === 'MATCHED'),
    partial: rows.filter((r) => r.status === 'PARTIAL'),
    exceptions: rows.filter((r) => r.status === 'EXCEPTION'),
  };
}
