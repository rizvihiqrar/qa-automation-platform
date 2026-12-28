// CSV in (RFC 4180 style, with the mess real exports have) and CSV out (spreadsheet formulas defused).
export class CsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvError';
  }
}

export type Cell = string | number | null;

/** A text cell that starts like a spreadsheet formula gets a leading apostrophe, so opening the file never runs it. */
export function guardFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) && !/^-\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
}

export function escapeCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(columns: readonly string[], rows: ReadonlyArray<Record<string, Cell>>): string {
  const cell = (v: Cell | undefined): string => (v === null || v === undefined ? '' : typeof v === 'string' ? guardFormula(v) : String(v));
  const lines = [columns.map(escapeCell).join(',')];
  for (const row of rows) lines.push(columns.map((c) => escapeCell(cell(row[c]))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Reads CSV text into a header and rows of text. Handles a byte order mark, CRLF or LF, quotes, doubled quotes
 * and line breaks inside quotes. A blank line is skipped. A row with the wrong number of values is an error.
 */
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
        const after = body[i + 1];
        if (after !== undefined && after !== ',' && after !== '\r' && after !== '\n') throw new CsvError(`a closing quote is followed by "${after}" instead of a comma or the end of the line`);
      } else field += c;
    } else if (c === '"') {
      if (field !== '') throw new CsvError('a quote appears in the middle of an unquoted value');
      quoted = true;
    }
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
  const isBlank = (r: string[]): boolean => r.length === 1 && (r[0] as string).trim() === '';
  const kept = records.filter((r) => !isBlank(r));
  const header = kept.shift();
  if (!header) throw new CsvError('the file has no header row');
  for (const r of kept) if (r.length !== header.length) throw new CsvError(`a row has ${r.length} values, the header has ${header.length} (row starts with "${r[0] ?? ''}")`);
  return { columns: header, rows: kept };
}
