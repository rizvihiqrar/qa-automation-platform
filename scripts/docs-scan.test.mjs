// Every page under docs/ can be read at a glance: a link back and one summary line
// under the title, and no figure in that line that the page itself does not show.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Prompts and saved model answers are quotations; the template has no figures of its own.
const SKIP = /\/(output|prompt|TEMPLATE)\.md$/;
// The program management index is a table of pages, not a page with a finding.
const INDEX = 'docs/program-management/README.md';

const pages = readdirSync(join(ROOT, 'docs'), { recursive: true })
  .map((name) => `docs/${String(name).replaceAll('\\', '/')}`)
  .filter((path) => path.endsWith('.md') && !SKIP.test(path));

const top = (md) => md.split(/\r?\n/).slice(0, 6);
const NUMBER = /\d+(?:[.,]\d+)*/g;

export const unbacked = (md) => {
  const lines = md.split(/\r?\n/);
  const glance = lines.find((l) => l.startsWith('**At a glance:**')) ?? '';
  const shown = new Set(lines.filter((l) => l !== glance).join('\n').match(NUMBER));
  const rest = lines.filter((l) => l !== glance).join('\n');
  // "3 of 5" must be on the page in that form: 3 and 5 on their own are on almost any page.
  const pairs = (glance.match(/\d+ of \d+/g) ?? []).filter((pair) => !new RegExp(`(?<!\\d)${pair}(?!\\d)`).test(rest));
  return [...pairs, ...(glance.match(NUMBER) ?? []).filter((n) => !shown.has(n))];
};

test('every page under docs has a link back at the top', () => {
  assert.ok(pages.length >= 30, `only ${pages.length} pages were looked at`);
  assert.deepEqual(pages.filter((p) => !top(readFileSync(join(ROOT, p), 'utf8')).some((l) => l.startsWith('[← Back to '))), []);
});

test('every page under docs has an At a glance line at the top, backed by the page', () => {
  for (const path of pages.filter((p) => p !== INDEX)) {
    const md = readFileSync(join(ROOT, path), 'utf8');
    assert.ok(top(md).some((l) => l.startsWith('**At a glance:**')), `${path}: no At a glance line`);
    assert.deepEqual(unbacked(md), [], `${path}: figures in At a glance that the page does not show`);
  }
});

test('the figure check catches a summary that has drifted', () => {
  assert.deepEqual(unbacked('**At a glance:** 4 of 5 caught, 85.0%.\n\n| Caught | 3 of 5 | 85.0% |'), ['4 of 5', '4']);
  assert.deepEqual(unbacked('**At a glance:** 5 of 3 caught.\n\n3 of 5 caught'), ['5 of 3']);
});

test('a real summary with a stale result fails', () => {
  const md = readFileSync(join(ROOT, 'docs/program-management/account-review/README.md'), 'utf8');
  assert.deepEqual(unbacked(md.replace('**3 of 5 escalations', '**2 of 5 escalations')), ['2 of 5']);
});
