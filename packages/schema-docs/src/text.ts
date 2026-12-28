// Small text helpers: every value that comes from a database goes through one of these before it reaches Markdown, HTML or the console.

/** Control characters, including the line separators that would break a table row. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** Shows a control character as a visible escape such as \n instead of the character itself. */
function controlEscape(ch: string): string {
  if (ch === '\n') return '\\n';
  if (ch === '\r') return '\\r';
  if (ch === '\t') return '\\t';
  const code = ch.codePointAt(0) as number;
  return code <= 0xff ? `\\x${code.toString(16).padStart(2, '0')}` : `\\u${code.toString(16).padStart(4, '0')}`;
}

/** Replaces control characters with visible escapes. Used for plain text such as the console. */
export function visible(text: string): string {
  let out = '';
  for (const ch of text) out += CONTROL.test(ch) ? controlEscape(ch) : ch;
  return out;
}

const MD_SPECIAL = new Set(['\\', '|', '`', '*', '<', '[', ']', '&', '~']);
const WORD = /^[\p{L}\p{N}]$/u;

/** Makes text safe inside one Markdown table cell or heading: no raw pipe, newline, tag or emphasis marker survives. */
export function mdCell(text: string): string {
  let out = '';
  const chars = Array.from(text);
  chars.forEach((ch, i) => {
    if (CONTROL.test(ch)) out += `\\${controlEscape(ch)}`;
    else if (MD_SPECIAL.has(ch) || (ch === '>' && i === 0)) out += `\\${ch}`;
    else if (ch === '_' && !(WORD.test(chars[i - 1] ?? '') && WORD.test(chars[i + 1] ?? ''))) out += '\\_';
    else out += ch;
  });
  return out;
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapes text for HTML content and attribute values; control characters become visible escapes. */
export function htmlEscape(text: string): string {
  let out = '';
  for (const ch of text) {
    if (Object.hasOwn(HTML_ESCAPES, ch)) out += HTML_ESCAPES[ch];
    else if (CONTROL.test(ch)) out += controlEscape(ch).replace('\\', '&#92;');
    else out += ch;
  }
  return out;
}

/** Cuts text to at most `limit` characters (counted as whole characters, never half of an emoji) and adds an ellipsis when it cut. Reads only as far as it needs, so a huge value costs little. */
export function truncate(text: string, limit: number): { text: string; cut: boolean } {
  let count = 0;
  let end = 0;
  for (const ch of text) {
    if (count === limit) return { text: `${text.slice(0, end)}\u2026`, cut: true };
    count += 1;
    end += ch.length;
  }
  return { text, cut: false };
}

/** A backtick fence one longer than any run of backticks in the text, so the text cannot close it early. */
export function fence(text: string): string {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) if (run.length > longest) longest = run.length;
  return '`'.repeat(Math.max(3, longest + 1));
}

/** Double-quotes an identifier for SQL (a name from the catalogue, never user input). */
export function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** Binary order, so the same names sort the same on every machine. */
export const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** SQLite treats table and column names as the same when they differ only in the case of the letters A to Z. */
export const foldName = (name: string): string => name.replace(/[A-Z]/g, (c) => c.toLowerCase());
