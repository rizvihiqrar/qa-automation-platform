// The console tables, the JSON report and the CSV files.
import fs from 'node:fs';
import path from 'node:path';
import type { CheckResult, HeldPayment } from './check.ts';
import type { Config } from './config.ts';
import { toCsv, type Cell } from './csv.ts';
import type { MatchResult, MatchRow } from './match.ts';
import { formatCents } from './money.ts';
import type { VendorFinding, VendorResult } from './vendors.ts';

const MAX_CELL = 24;
const flat = (s: string): string => s.replace(/\s+/g, ' ');
const clip = (s: string): string => (flat(s).length > MAX_CELL ? `${flat(s).slice(0, MAX_CELL - 3)}...` : flat(s));

/** A table with a header and a rule. Cells are clipped to 24 characters except the last column, which holds the reason in full. */
export function formatTable(columns: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const last = columns.length - 1;
  const cells = rows.map((r) => r.map((c, i) => (i === last ? flat(c) : clip(c))));
  const widths = columns.map((c) => c.length);
  for (const r of cells) for (const [i, cell] of r.entries()) if (cell.length > (widths[i] as number)) widths[i] = cell.length;
  const line = (parts: readonly string[]): string => parts.map((p, i) => p.padEnd(widths[i] as number)).join('  ').trimEnd();
  return [line(columns), line(widths.map((w) => '-'.repeat(w))), ...cells.map(line)].join('\n');
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const money = (c: number | null): string => (c === null ? '' : formatCents(c));
const num = (n: number | null): string => (n === null ? '' : String(n));

const matchTable = (rows: readonly MatchRow[]): string =>
  formatTable(
    ['invoice', 'vendor', 'po-line', 'ordered', 'received', 'invoiced', 'amount', 'diff', 'why'],
    rows.map((r) => [r.invoice, r.vendor, `${r.po}-${r.line}`, num(r.qtyOrdered), num(r.qtyReceived), num(r.qtyInvoiced), money(r.invoiceAmountCents), money(r.differenceCents), r.reasons.join('; ')]),
  );

const vendorTable = (rows: readonly VendorFinding[]): string =>
  formatTable(['vendor', 'name', 'insurance', 'waiver', 'why'], rows.map((r) => [r.vendor, r.name, r.insuranceExpiry === '' ? '(blank)' : r.insuranceExpiry, r.waiver === '' ? '(blank)' : r.waiver, r.reasons.join('; ')]));

const heldTable = (rows: readonly HeldPayment[]): string =>
  formatTable(['vendor', 'invoice', 'po-line', 'match', 'amount', 'why'], rows.map((r) => [r.vendor, r.invoice, `${r.po}-${r.line}`, r.matchStatus, formatCents(r.amountCents), r.reasons.join('; ')]));

const section = (title: string, count: number, table: string): string[] => (count === 0 ? [`${title}: none`, ''] : [`${title}: ${count}`, table, '']);

export function formatMatch(m: MatchResult): string {
  const total = m.matched.length + m.partial.length + m.exceptions.length;
  return [
    ...section('EXCEPTION', m.exceptions.length, matchTable(m.exceptions)),
    ...section('PARTIAL', m.partial.length, matchTable(m.partial)),
    `MATCHED: ${m.matched.length}`,
    '',
    `Three-way match: ${count(total, 'line')}, ${m.matched.length} matched, ${m.partial.length} partial, ${count(m.exceptions.length, 'exception')}.`,
  ].join('\n');
}

export function formatVendors(v: VendorResult): string {
  const total = v.held.length + v.clear.length;
  return [
    ...section('HELD', v.held.length, vendorTable(v.held)),
    `Vendor gate as of ${v.asOf} (warning window ${v.warnDays} days): ${count(total, 'vendor')}, ${v.held.length} held, ${v.clear.length} clear.`,
  ].join('\n');
}

export function formatCheck(c: CheckResult): string {
  const amount = c.heldPayments.reduce((n, h) => n + h.amountCents, 0);
  return [
    formatMatch(c.match),
    '',
    formatVendors(c.vendors),
    '',
    ...section('PAYMENTS TO HELD VENDORS', c.heldPayments.length, heldTable(c.heldPayments)),
    `Combined: ${c.heldPayments.length} invoice ${c.heldPayments.length === 1 ? 'line' : 'lines'} would pay a held vendor, ${formatCents(amount)} in total.`,
  ].join('\n');
}

export function problemCount(c: { match?: MatchResult; vendors?: VendorResult; heldPayments?: HeldPayment[] }): number {
  return (c.match?.exceptions.length ?? 0) + (c.vendors?.held.length ?? 0) + (c.heldPayments?.length ?? 0);
}

const matchJson = (r: MatchRow): Record<string, unknown> => ({
  status: r.status, invoice: r.invoice, vendor: r.vendor, po: r.po, line: r.line, qty_ordered: r.qtyOrdered, qty_received: r.qtyReceived,
  qty_invoiced: r.qtyInvoiced, invoiced_so_far: r.invoicedSoFar, po_price_cents: r.poPriceCents, invoice_price_cents: r.invoicePriceCents,
  invoice_amount_cents: r.invoiceAmountCents, expected_amount_cents: r.expectedAmountCents, difference_cents: r.differenceCents, reasons: r.reasons, notes: r.notes,
});
const vendorJson = (v: VendorFinding): Record<string, unknown> => ({ vendor: v.vendor, name: v.name, insurance_expiry: v.insuranceExpiry, waiver_status: v.waiver, reasons: v.reasons, notes: v.notes });
const heldJson = (h: HeldPayment): Record<string, unknown> => ({ vendor: h.vendor, name: h.name, invoice: h.invoice, po: h.po, line: h.line, match_status: h.matchStatus, amount_cents: h.amountCents, reasons: h.reasons });

export function matchReport(m: MatchResult, cfg: Config): Record<string, unknown> {
  return {
    tolerances: { quantity_tolerance: cfg.quantityTolerance, price_tolerance_cents: cfg.priceToleranceCents },
    summary: { matched: m.matched.length, partial: m.partial.length, exceptions: m.exceptions.length },
    matched: m.matched.map(matchJson), partial: m.partial.map(matchJson), exceptions: m.exceptions.map(matchJson),
  };
}
export function vendorReport(v: VendorResult): Record<string, unknown> {
  return { as_of: v.asOf, expiry_warning_days: v.warnDays, summary: { held: v.held.length, clear: v.clear.length }, held: v.held.map(vendorJson), clear: v.clear.map(vendorJson) };
}
export function checkReport(c: CheckResult, cfg: Config): Record<string, unknown> {
  return {
    match: matchReport(c.match, cfg), vendors: vendorReport(c.vendors),
    held_payments: { count: c.heldPayments.length, amount_cents: c.heldPayments.reduce((n, h) => n + h.amountCents, 0), items: c.heldPayments.map(heldJson) },
  };
}

const MATCH_COLUMNS = ['status', 'invoice', 'vendor', 'po', 'line', 'qty_ordered', 'qty_received', 'qty_invoiced', 'invoiced_so_far', 'po_price_cents', 'invoice_price_cents', 'invoice_amount_cents', 'expected_amount_cents', 'difference_cents', 'reason', 'notes'] as const;
const matchCsv = (rows: readonly MatchRow[]): string =>
  toCsv(MATCH_COLUMNS, rows.map((r): Record<string, Cell> => {
    const j = matchJson(r);
    return { ...(j as Record<string, Cell>), reason: r.reasons.join('; '), notes: r.notes.join('; ') };
  }));
const vendorCsv = (rows: readonly VendorFinding[]): string =>
  toCsv(['vendor', 'name', 'insurance_expiry', 'waiver_status', 'reason', 'notes'], rows.map((v) => ({ vendor: v.vendor, name: v.name, insurance_expiry: v.insuranceExpiry, waiver_status: v.waiver, reason: v.reasons.join('; '), notes: v.notes.join('; ') })));
const heldCsv = (rows: readonly HeldPayment[]): string =>
  toCsv(['vendor', 'name', 'invoice', 'po', 'line', 'match_status', 'amount_cents', 'reason'], rows.map((h) => ({ vendor: h.vendor, name: h.name, invoice: h.invoice, po: h.po, line: h.line, match_status: h.matchStatus, amount_cents: h.amountCents, reason: h.reasons.join('; ') })));

/** The only place this package writes. Returns the names of the files written. */
export function writeOutputs(folder: string, parts: { match?: MatchResult; vendors?: VendorResult; heldPayments?: HeldPayment[]; report: Record<string, unknown> }): string[] {
  fs.mkdirSync(folder, { recursive: true });
  const files: Array<[string, string]> = [];
  if (parts.match) files.push(['match-exceptions.csv', matchCsv(parts.match.exceptions)], ['match-partial.csv', matchCsv(parts.match.partial)], ['match-matched.csv', matchCsv(parts.match.matched)]);
  if (parts.vendors) files.push(['vendor-holds.csv', vendorCsv(parts.vendors.held)]);
  if (parts.heldPayments) files.push(['held-payments.csv', heldCsv(parts.heldPayments)]);
  files.push(['report.json', `${JSON.stringify(parts.report, null, 2)}\n`]);
  for (const [name, text] of files) fs.writeFileSync(path.join(folder, name), text);
  return files.map(([n]) => n);
}
