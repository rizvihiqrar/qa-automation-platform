// A failure signature: the error message with the parts that change from run to run
// (numbers, quoted values, ids, paths) replaced, so two failures with one cause match.

const ANSI = /\u001b\[[0-9;]*m/g;

export function firstLine(message: string): string {
  const clean = message.replace(ANSI, '');
  for (const line of clean.split('\n')) {
    const t = line.trim();
    if (t !== '') return t;
  }
  return '';
}

// Playwright puts the details of a failed assertion on later lines. The first Received line (or
// the first Expected line when there is none) tells "hidden" from "element not found".
function detailLine(message: string): string {
  const lines = message.replace(ANSI, '').split('\n').map((l) => l.trim());
  return lines.find((l) => /^Received\b/.test(l)) ?? lines.find((l) => /^Expected\b/.test(l)) ?? '';
}

export function signatureOf(message: string): string {
  const first = firstLine(message);
  const detail = detailLine(message);
  return normalize(detail && detail !== first ? `${first} | ${detail}` : first).slice(0, 160);
}

function normalize(text: string): string {
  return text
    .replace(/^Error:\s*/, '')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/(?:[A-Za-z]:)?[^\s:'"()]*[\\/][^\s:'"()]*\.(?:ts|js|mjs|tsx):\d+(?::\d+)?/g, '<path>')
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '<value>')
    .replace(/\b\d+(?:\.\d+)?/g, '<n>')
    .replace(/\s+/g, ' ');
}

const HINTS: Array<[RegExp, string]> = [
  [/strict mode violation/i, 'The locator matches more than one element. Make it more specific, for example by role and name.'],
  [/timeout.*exceeded|timeout of/i, 'A wait ran out. Check the element is really on the page at that moment, and whether the page is slower than the limit.'],
  [/not found|resolved to 0|no element/i, 'The element is not on the page. Check the selector and that the page reached the right state first.'],
  [/net::ERR|ECONNREFUSED|ENOTFOUND|fetch failed|socket hang up/i, 'The page or server could not be reached. Check that it is running and the address is right.'],
  [/expect\(|toBe|toEqual|toHave|toContain|toMatch/i, 'A value is not what the test expected. Compare the Expected and Received lines in the full error.'],
];

export function hintFor(message: string): string {
  const text = firstLine(message);
  for (const [re, hint] of HINTS) if (re.test(text)) return hint;
  return 'No hint for this kind of failure. Read the full error and the trace.';
}
