// Keeps the feedback synthesis page true: each theme is checked against the items the draft
// put in it, a quote must be in the text it cites, the share right is worked from the
// draft's own items, and the planted errors are all found and nothing else. The second half
// puts each kind of mistake into a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, stats, quoteChecks, wrongThemes, misgrouped } from './feedback-synthesis.mjs';

const PAGE = 'docs/program-management/feedback-synthesis/README.md';
const reasons = (data) => wrongThemes(data).flatMap((w) => w.reasons.map((r) => `${w.theme}:${r.reason}`)).sort();
const theme = (d, id) => d.themes.find((t) => t.id === id);
const item = (d, id) => d.items.find((i) => i.id === id);

test('the feedback data is consistent, and the check finds exactly the planted errors', () => {
  assert.deepEqual(problems(), []);
  const data = load();
  assert.deepEqual(reasons(data), data.seeded.wrong_themes.map((w) => `${w.theme}:${w.reason}`).sort());
  assert.deepEqual(misgrouped(data).map((i) => i.id), data.seeded.misgrouped);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/feedback-synthesis.mjs --write`);
  }
});

test('forty items, five themes, eight items truly in each', () => {
  const data = load();
  assert.equal(data.items.length, 40);
  assert.equal(data.themes.length, 5);
  for (const s of stats(data)) assert.equal(s.belongs, 8, s.id);
});

test('36 of 40 items are in the right theme, and the page says so', () => {
  const data = load();
  assert.equal(data.items.length - misgrouped(data).length, 36);
  const page = read(PAGE);
  assert.ok(page.includes('| Items the draft put in the right theme | 36 of 40 (90%) |'));
  assert.ok(page.includes('| Themes the check found wrong | 3 of 5 |'));
  assert.ok(page.includes('| Raised that were not planted | 0 |'));
});

test('the share right is of the items the draft put in a theme, not of the items that belong to it', () => {
  const s = Object.fromEntries(stats(load()).map((x) => [x.id, x]));
  // Billing took three sign-in items: 8 of 11 are right, though all 8 that belong to it are there.
  assert.deepEqual([s.billing.assigned, s.billing.correct, s.billing.belongs], [11, 8, 8]);
  // Sign-in lost three: every item in it is right, though 3 that belong to it are elsewhere.
  assert.deepEqual([s.signin.assigned, s.signin.correct, s.signin.belongs], [5, 5, 8]);
  assert.deepEqual(s.signin.missed, ['F05', 'F06', 'F07']);
});

test('exactly three in four right passes, and one fewer fails', () => {
  const data = load();
  const billing = theme(data, 'billing');
  // Shrink billing to 8 items in the draft, 6 of them right: 75%.
  data.items.filter((i) => i.ai === 'billing' && i.checked !== 'billing').forEach((i) => { i.ai = i.checked; });
  for (const id of ['F21', 'F22']) item(data, id).ai = 'speed';
  billing.claimed_count = 6;
  billing.quotes = [{ item: 'F17', quote: 'Charged twice' }];
  assert.equal(stats(data).find((x) => x.id === 'billing').assigned, 6);
  item(data, 'F05').ai = 'billing';
  item(data, 'F06').ai = 'billing';
  billing.claimed_count = 8;
  assert.ok(!reasons(data).includes('billing:precision'), '6 of 8 is exactly 75%');
  item(data, 'F07').ai = 'billing';
  billing.claimed_count = 9;
  assert.ok(reasons(data).includes('billing:precision'), '6 of 9 is under 75%');
});

test('a quote taken from an item that belongs to another theme is its own finding', () => {
  const data = load();
  theme(data, 'speed').quotes[0] = { item: 'F14', quote: 'times out after a minute' };
  assert.ok(reasons(data).includes('speed:quote-source'));
  assert.ok(!reasons(data).includes('speed:quote'));
});

test('a quote that is a paraphrase is caught, and a quote with different capitals is too', () => {
  const data = load();
  const q = quoteChecks(data).find((x) => x.item === 'F36');
  assert.equal(q.found, false);
  assert.equal(q.home, true);
  theme(data, 'speed').quotes[0] = { item: 'F09', quote: 'About 20 seconds' };
  assert.ok(reasons(data).includes('speed:quote'));
});

test('a theme can fail for more than one reason', () => {
  const data = load();
  theme(data, 'billing').claimed_count = 9;
  const found = wrongThemes(data).find((w) => w.theme === 'billing').reasons.map((r) => r.reason).sort();
  assert.deepEqual(found, ['count', 'precision']);
});

test('the sentences about the counts are true of the data', () => {
  const page = read(PAGE);
  const data = load();
  assert.ok(page.includes('claims 12 items but the draft put 9 in it'));
  assert.equal(theme(data, 'export').claimed_count, 12);
  assert.equal(data.items.filter((i) => i.ai === 'export').length, 9);
  assert.ok(page.includes('only 8 of the 11 items in it belong to it (73%, under the 75% line)'));
  assert.ok(page.includes('the quote cited from F36 is not in its text'));
});

const broken = (change) => {
  const data = load();
  change(data);
  return problems(data).join('\n');
};

const CASES = [
  ['the billing theme put right', (d) => { for (const id of ['F05', 'F06', 'F07']) item(d, id).ai = 'signin'; theme(d, 'billing').claimed_count = 8; theme(d, 'signin').claimed_count = 8; }, /the check missed billing:precision/],
  ['the count claim put right', (d) => { theme(d, 'export').claimed_count = 9; }, /the check missed export:count/],
  ['the quote put right', (d) => { theme(d, 'notifications').quotes[1].quote = 'Switched off every alert'; }, /the check missed notifications:quote/],
  ['a new stretched count', (d) => { theme(d, 'speed').claimed_count = 9; }, /the check raised speed:count, which was not planted/],
  ['a new loose quote', (d) => { theme(d, 'speed').quotes[0].quote = 'around half a minute'; }, /the check raised speed:quote, which was not planted/],
  ['a new item in the wrong theme', (d) => { item(d, 'F20').ai = 'speed'; }, /the check raised/],
  ['an item moved by the check only', (d) => { item(d, 'F01').checked = 'speed'; }, /the check raised|items put in the wrong theme/],
  ['a misplaced item put right', (d) => { item(d, 'F14').ai = 'speed'; theme(d, 'export').claimed_count = 11; theme(d, 'speed').claimed_count = 8; }, /items put in the wrong theme are F05, F06, F07, planted F05, F06, F07, F14/],
  ['an item in an unknown theme', (d) => { item(d, 'F01').ai = 'privacy'; }, /F01: the draft put it in unknown theme privacy/],
  ['an item the check puts in an unknown theme', (d) => { item(d, 'F01').checked = 'privacy'; }, /F01: the check put it in unknown theme privacy/],
  ['an item with no text', (d) => { item(d, 'F02').text = '  '; }, /F02: no text/],
  ['two items with one id', (d) => { item(d, 'F03').id = 'F01'; }, /items: two share an id/],
  ['two themes with one id', (d) => { theme(d, 'speed').id = 'signin'; }, /themes: two share an id/],
  ['a theme with no quote', (d) => { theme(d, 'speed').quotes = []; }, /speed: a theme needs at least one quote/],
  ['a quote citing an item that is not there', (d) => { theme(d, 'speed').quotes[0].item = 'F99'; }, /speed: the quote cites unknown item F99/],
];

for (const [name, change, expected] of CASES) {
  test(`a deliberate break: ${name}`, () => {
    assert.match(broken(change), expected);
  });
}
