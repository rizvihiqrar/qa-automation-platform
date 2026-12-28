// Turns CSV text into typed rows. Every problem with the file itself (a missing column, a bad number, an empty file) is an
// InputError that names the file, the row and the column, because a wrong file must stop the run and never look like a clean one.
import { CsvError, parseCsv } from './csv.ts';
import { parseCents, parseWhole, InputError } from './money.ts';

export interface PoLine {
  po: string;
  line: string;
  vendor: string;
  part: string;
  unit: string;
  qtyOrdered: number;
  priceCents: number;
  closed: boolean;
}
export interface Receipt {
  id: string;
  po: string;
  line: string;
  qty: number;
}
export interface InvoiceLine {
  invoice: string;
  vendor: string;
  po: string;
  line: string;
  qty: number;
  unit: string;
  priceCents: number;
}
export interface VendorRecord {
  id: string;
  name: string;
  insuranceExpiry: string;
  waiver: string;
  onHold: boolean;
}

interface Table {
  label: string;
  rows: Array<{ n: number; get: (column: string) => string }>;
}

/** Reads one CSV file's text. Column names are matched without regard to case or surrounding spaces; extra columns are ignored. */
export function readTable(text: string, label: string, required: readonly string[]): Table {
  let parsed;
  try {
    parsed = parseCsv(text);
  } catch (e) {
    if (e instanceof CsvError) throw new InputError(`${label}: ${e.message}.`);
    throw e;
  }
  const index = new Map<string, number>();
  for (const [i, raw] of parsed.columns.entries()) {
    const name = raw.trim().toLowerCase();
    if (index.has(name)) throw new InputError(`${label}: the column "${name}" appears twice in the header.`);
    index.set(name, i);
  }
  const missing = required.filter((c) => !index.has(c));
  if (missing.length > 0) throw new InputError(`${label}: missing ${missing.length === 1 ? 'column' : 'columns'} ${missing.map((m) => `"${m}"`).join(', ')}. The header has: ${parsed.columns.map((c) => c.trim()).join(', ')}.`);
  return {
    label,
    rows: parsed.rows.map((cells, i) => ({ n: i + 2, get: (column: string): string => (cells[index.get(column) as number] ?? '').trim() })),
  };
}

const where = (t: Table, n: number, column: string): string => `${t.label} row ${n}, column ${column}`;

function required(t: Table, row: Table['rows'][number], column: string): string {
  const v = row.get(column);
  if (v === '') throw new InputError(`${where(t, row.n, column)}: it is blank.`);
  return v;
}

/** A line number is a whole number; "01" and "1" are the same line. */
function lineNumber(t: Table, row: Table['rows'][number], column: string, allowBlank: boolean): string {
  const v = row.get(column);
  if (v === '' && allowBlank) return '';
  return String(parseWhole(v, where(t, row.n, column)));
}

const code = (s: string): string => s.toUpperCase();

export function loadPoLines(text: string, label = 'purchase orders'): PoLine[] {
  const t = readTable(text, label, ['po_number', 'line', 'vendor_id', 'part_code', 'unit', 'qty_ordered', 'unit_price', 'status']);
  const seen = new Set<string>();
  return t.rows.map((r) => {
    const po = code(required(t, r, 'po_number'));
    const line = lineNumber(t, r, 'line', false);
    const key = `${po}|${line}`;
    if (seen.has(key)) throw new InputError(`${where(t, r.n, 'po_number')}: PO ${po} line ${line} is listed twice.`);
    seen.add(key);
    const status = r.get('status').toLowerCase();
    if (status !== 'open' && status !== 'closed') throw new InputError(`${where(t, r.n, 'status')}: "${r.get('status')}" is not open or closed.`);
    return {
      po,
      line,
      vendor: code(required(t, r, 'vendor_id')),
      part: required(t, r, 'part_code'),
      unit: code(required(t, r, 'unit')),
      qtyOrdered: parseWhole(r.get('qty_ordered'), where(t, r.n, 'qty_ordered')),
      priceCents: parseCents(r.get('unit_price'), where(t, r.n, 'unit_price')),
      closed: status === 'closed',
    };
  });
}

export function loadReceipts(text: string, label = 'receipts'): Receipt[] {
  const t = readTable(text, label, ['receipt_id', 'po_number', 'line', 'qty_received']);
  const seen = new Set<string>();
  return t.rows.map((r) => {
    const id = required(t, r, 'receipt_id');
    if (seen.has(id)) throw new InputError(`${where(t, r.n, 'receipt_id')}: receipt ${id} is listed twice, which would count it twice.`);
    seen.add(id);
    return {
      id,
      po: code(required(t, r, 'po_number')),
      line: lineNumber(t, r, 'line', false),
      qty: parseWhole(r.get('qty_received'), where(t, r.n, 'qty_received')),
    };
  });
}

/** A blank PO number or line on an invoice is allowed: the checker reports it as an invoice with no PO line. */
export function loadInvoices(text: string, label = 'invoices'): InvoiceLine[] {
  const t = readTable(text, label, ['invoice_number', 'vendor_id', 'po_number', 'line', 'qty_invoiced', 'unit', 'unit_price']);
  return t.rows.map((r) => ({
    invoice: required(t, r, 'invoice_number'),
    vendor: code(required(t, r, 'vendor_id')),
    po: code(r.get('po_number')),
    line: lineNumber(t, r, 'line', true),
    qty: parseWhole(r.get('qty_invoiced'), where(t, r.n, 'qty_invoiced')),
    unit: code(r.get('unit')),
    priceCents: parseCents(r.get('unit_price'), where(t, r.n, 'unit_price')),
  }));
}

const YES = new Set(['yes', 'y', 'true', '1']);
const NO = new Set(['no', 'n', 'false', '0']);

/** A blank or odd date is kept as text on purpose: the gate reports it as a finding instead of refusing the file. */
export function loadVendors(text: string, label = 'vendors'): VendorRecord[] {
  const t = readTable(text, label, ['vendor_id', 'name', 'insurance_expiry', 'waiver_status', 'on_hold']);
  const seen = new Set<string>();
  return t.rows.map((r) => {
    const id = code(required(t, r, 'vendor_id'));
    if (seen.has(id)) throw new InputError(`${where(t, r.n, 'vendor_id')}: vendor ${id} is listed twice.`);
    seen.add(id);
    const hold = r.get('on_hold').toLowerCase();
    if (!YES.has(hold) && !NO.has(hold)) throw new InputError(`${where(t, r.n, 'on_hold')}: "${r.get('on_hold')}" is not yes or no.`);
    return { id, name: required(t, r, 'name'), insuranceExpiry: r.get('insurance_expiry'), waiver: r.get('waiver_status').toLowerCase(), onHold: YES.has(hold) };
  });
}
