// No package README repeats a heading under the same parent, and every jump link inside one points at a heading that exists.
// A repeated section reads as a copy-paste slip, and a renamed heading silently breaks the links to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const readmes = fs.readdirSync(path.join(root, 'packages'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, 'packages', d.name, 'README.md')))
  .map((d) => path.join('packages', d.name, 'README.md'));

// [level, text] for each heading outside a code block.
export const headings = (text) => {
  const out = [];
  let fence = null; // the marker that opened the code block, so only the same kind of line closes it
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    if (f && !fence) fence = f[1];
    else if (f && fence && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
    else if (!fence) { const m = line.match(/^(#{1,6}) +(.+?) *#*$/); if (m) out.push([m[1].length, m[2]]); }
  }
  return out;
};
// Two H3s with one name under different H2s are fine; two under the same H2 are a repeat.
export const repeats = (text) => {
  const seen = new Map(), path = [];
  const dupes = [];
  for (const [level, h] of headings(text)) {
    path.length = level - 1; path[level - 1] = h;
    const key = path.join(' > ');
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (seen.get(key) === 2) dupes.push(key);
  }
  return dupes;
};
export const slug = (h) => h.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');

test('the heading helper skips code and finds repeats', () => {
  assert.deepEqual(headings('# A\n```\n# not one\n```\n## B\n## B\n').map((h) => h[1]), ['A', 'B', 'B']);
  assert.deepEqual(repeats('# A\n## B\n## B\n'), ['A > B']);
  assert.deepEqual(repeats('# A\n## B\n### C\n## D\n### C\n'), [], 'the same name under two parents');
  assert.equal(slug('The Go / No-Go Memo'), 'the-go--no-go-memo');
});

for (const file of readmes) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  test(`${file} repeats no heading under the same parent`, () => {
    assert.deepEqual(repeats(text), []);
  });
  test(`${file}: every #link inside it points at a heading`, () => {
    // GitHub numbers a repeated slug: the second one is slug-1, the third slug-2.
    const have = new Set(), count = {};
    for (const [, h] of headings(text)) { const s = slug(h); have.add(count[s] ? `${s}-${count[s]}` : s); count[s] = (count[s] ?? 0) + 1; }
    const body = text.replace(/```[\s\S]*?```/g, '');
    const missing = [...body.matchAll(/\]\(#([^)\s]+)\)/g)].map((m) => m[1]).filter((a) => !have.has(a));
    assert.deepEqual(missing, []);
  });
}

test('the release-gate proof strip at the top says the same test count as the Tests section', () => {
  const text = fs.readFileSync(path.join(root, 'packages/release-gate/README.md'), 'utf8');
  const strip = text.match(/\*\*(\d+) tests ·/);
  const section = text.match(/npm test\s+# (\d+) tests/);
  assert.ok(strip && section, 'both counts are there');
  assert.equal(strip[1], section[1]);
});
