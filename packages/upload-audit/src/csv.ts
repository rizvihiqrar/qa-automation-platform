// CSV out (RFC 4180 style, one file per query) and back in (the dashboard reads what the runner wrote).
export type Cell = string | number | bigint | null | Uint8Array;

/** A text cell that starts like a spreadsheet formula gets a leading apostrophe, so opening the file never runs it. */
export function guardFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) && !/^-\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
}

/** The reverse of guardFormula, for reading a CSV back: removes the apostrophe only where guardFormula would have added it. */
export function unguardFormula(text: string): string {
  if (!text.startsWith("'")) return text;
  const rest = text.slice(1);
  return guardFormula(rest) === text ? rest : text;
}

export function cellText(value: Cell): string {
  if (value === null) return '';
  if (value instanceof Uint8Array) return Buffer.from(value).toString('hex');
  if (typeof value === 'string') return guardFormula(value);
  return String(value);
}

export function escapeCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(columns: readonly string[], rows: ReadonlyArray<Record<string, Cell>>): string {
  const lines = [columns.map(escapeCell).join(',')];
  for (const row of rows) lines.push(columns.map((c) => escapeCell(cellText(row[c] ?? null))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

export class CsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvError';
  }
}

/** Reads CSV text into a header and rows of text. Handles quotes, doubled quotes and line breaks inside quotes. */
export function parseCsv(text: string): { columns: string[]; rows: string[][] } {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let quoted = false;
  let i = 0;
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  while (i < body.length) {
    const c = body[i] as string;
    if (quoted) {
      if (c === '"') {
        if (body[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { record.push(field); field = ''; }
    else if (c === '\r' || c === '\n') {
      if (c === '\r' && body[i + 1] === '\n') i += 1;
      record.push(field);
      records.push(record);
      field = '';
      record = [];
    } else field += c;
    i += 1;
  }
  if (quoted) throw new CsvError('a quoted value is never closed');
  if (field !== '' || record.length > 0) { record.push(field); records.push(record); }
  const header = records.shift();
  if (!header || (header.length === 1 && header[0] === '')) throw new CsvError('the file has no header row');
  for (const [n, r] of records.entries()) if (r.length !== header.length) throw new CsvError(`row ${n + 2} has ${r.length} values, the header has ${header.length}`);
  return { columns: header, rows: records };
}
