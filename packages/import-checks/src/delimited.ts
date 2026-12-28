// Reads tab-delimited and comma-delimited text. It copes with a byte order mark, CRLF or LF
// line ends, quoted fields (a quote opens a field only at its start; "" inside quotes is one
// quote; a quoted field may hold the delimiter or a line break) and blank lines, and it never
// throws: a quote that is never closed is reported on the record instead.
export interface RawRecord {
  /** Line number in the file where the record starts; the header line is 1. */
  line: number;
  fields: string[];
  unclosedQuote: boolean;
}

export function delimiterFor(file: string, override?: string, fallback?: 'tab' | 'comma'): string {
  if (override !== undefined) {
    if (override === 'tab' || override === '\\t') return '\t';
    if (override === 'comma') return ',';
    if (override.length === 1) return override;
    throw new Error(`The delimiter "${override}" is not one character. Use tab, comma or a single character.`);
  }
  const ext = file.slice(file.lastIndexOf('.')).toLowerCase();
  if (ext === '.csv') return ',';
  if (ext === '.tsv' || ext === '.txt') return '\t';
  if (fallback) return fallback === 'comma' ? ',' : '\t';
  throw new Error(`Cannot tell the delimiter from the file name "${file}". Use .tsv, .txt or .csv, or pass --delimiter.`);
}

export function parseDelimited(input: string, delimiter: string): RawRecord[] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: RawRecord[] = [];
  let fields: string[] = [];
  let field = '';
  let line = 1;
  let startLine = 1;
  let inQuotes = false;
  let atFieldStart = true;
  let sawAny = false; // anything other than a bare line end on this record

  const endRecord = (unclosed: boolean): void => {
    fields.push(field);
    // A line with no characters, or only spaces, is a blank line: skipped, but still counted.
    const blank = fields.length === 1 && (fields[0] ?? '').trim() === '' && !sawAny;
    if (!blank) records.push({ line: startLine, fields, unclosedQuote: unclosed });
    fields = [];
    field = '';
    atFieldStart = true;
    sawAny = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else inQuotes = false;
      } else {
        if (ch === '\n') line += 1;
        field += ch;
      }
      continue;
    }
    if (ch === '\r' && text[i + 1] === '\n') continue; // the \n ends the line
    if (ch === '\n' || ch === '\r') {
      endRecord(false);
      line += 1;
      startLine = line;
      continue;
    }
    if (ch === delimiter) {
      fields.push(field);
      field = '';
      atFieldStart = true;
      sawAny = true;
      continue;
    }
    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
      sawAny = true;
      continue;
    }
    if (ch !== ' ' && ch !== '\t') sawAny = true;
    field += ch;
    atFieldStart = false;
  }
  if (inQuotes) endRecord(true);
  else if (field !== '' || fields.length > 0 || sawAny) endRecord(false);
  return records;
}
