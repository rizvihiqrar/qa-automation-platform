// The 2-second scan rule for the root README (given 2026-12-21), checked instead of remembered.
//
// Each package row has one short sentence of "what it does" (about 20 words: what it tests plus the
// best proof number); the detail lives in the package README. The rule also says one total per Checks
// cell, which scripts/readme-totals.test.mjs already checks ("every Checks cell is one plain number").
// The proof number is checked too, as of 2026-12-24: 26 of the 39 cells had none (some said "five of six"
// in words) and were rewritten, so a number in digits is now required in every cell.
// What this file adds: the length, shape and number of the "what it does" cell, and the "as of" date of the
// CI figures. The date is only checked for form (a real date, not in the future): the figures come
// from the live dashboard, and a test that needed the network, or went red on the calendar alone,
// would be worse than the drift it catches.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').replace(/\r\n/g, '\n');

// "About 20 words": the longest cell was 19 when this was written, so 20 is a real limit, not slack.
const MAX_WORDS = 20;

// Words as a reader counts them: a link counts as its text, not its address.
// (A link address may hold one pair of brackets, as in docs/foo_(bar).md.)
const wordCount = (cell) => cell.replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1').trim().split(/\s+/).filter(Boolean).length;

// One sentence: no full stop, question mark or exclamation mark followed by a capital letter that
// starts another sentence. A semicolon is fine (the existing cells use one to join two halves of a
// sentence). A number such as 89.2%, a name such as k6.io, "e.g. discounts" and anything inside
// backticks do not end a sentence.
const isOneSentence = (cell) => !/[.!?]\s+[A-Z]/.test(cell.replace(/`[^`]*`/g, ''));

// A number as a reader sees one: digits that are not part of a word (k6 and ES6 do not count), in the text
// of the cell, not in a link address.
// This asks for a number, not for the best one: a version (Node 24) or a test count passes, and review decides
// whether the number is a real proof. Where a package has no better result than its test count, the cell says that.
const hasProofNumber = (cell) => /(^|[^A-Za-z0-9])\d/.test(cell.replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1'));

function problemsWithCell(cell) {
  const problems = [];
  if (!hasProofNumber(cell)) problems.push('no proof number (write it in digits: a count of tests, cases, planted bugs or runs)');
  const words = wordCount(cell);
  if (words > MAX_WORDS) problems.push(`${words} words, over the limit of ${MAX_WORDS}`);
  if (!isOneSentence(cell)) problems.push('more than one sentence (a full stop or ? inside the cell)');
  return problems;
}

function checkAsOf(text, today = new Date()) {
  const match = text.match(/CI figures are as of (\d{4})-(\d{2})-(\d{2})\b/);
  if (!match) return 'the sentence "The CI figures are as of YYYY-MM-DD" is missing from the Results section';
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return `${y}-${m}-${d} is not a real date`;
  // A day of slack: a README stamped with a local date can be a day ahead of the UTC date on the runner.
  if (date.getTime() > today.getTime() + 24 * 60 * 60 * 1000) return `${y}-${m}-${d} is in the future`;
  return null;
}

// "| [name](packages/name) | what it does | checks |": the second cell of each package row.
const rows = readme.split('\n').filter((line) => /^\| \[[^\]]+\]\(packages\//.test(line)).map((line) => {
  const cells = line.split(/\s\|\s/);
  return { name: line.match(/\(packages\/([^)]+)\)/)[1], what: cells[1].trim() };
});

test('there is a "what it does" cell for every package row, and no row is skipped by the parser', () => {
  const folders = fs.readdirSync(path.join(ROOT, 'packages')).filter((d) => fs.statSync(path.join(ROOT, 'packages', d)).isDirectory());
  assert.equal(rows.length, folders.length, `${rows.length} rows parsed for ${folders.length} package folders; a row with a different link form or a stray pipe is being skipped`);
  for (const { name, what } of rows) assert.ok(what.length > 0, `${name}: the "what it does" cell is empty`);
});

test('every "what it does" cell is one short sentence with a proof number', () => {
  for (const { name, what } of rows) {
    const problems = problemsWithCell(what);
    assert.deepEqual(problems, [], `${name}: "${what}" breaks the 2-second scan rule: ${problems.join('; ')}. Keep the detail in the package README.`);
  }
});

test('the rule catches what it is meant to: a long cell and two sentences, and lets a normal cell through', () => {
  assert.deepEqual(problemsWithCell('Tests the money rules with 197 planted bugs caught of 197.'), []);
  assert.match(problemsWithCell('Tests the money rules with every planted bug caught.').join(), /no proof number/);
  assert.match(problemsWithCell('Replays logs; five of six cases reproduce.').join(), /no proof number/, 'a number in words is not a proof number');
  assert.match(problemsWithCell('Finds flaky tests in k6 and ES6 style suites.').join(), /no proof number/, 'digits inside a word are not a number');
  assert.deepEqual(problemsWithCell('Catches 100% of 12 planted bugs'), []);
  assert.deepEqual(problemsWithCell('Found 2 bugs on the first run.'), [], 'a digit at the start or after a space counts');
  assert.match(problemsWithCell('See [the plan](docs/plan-2026.md) for details.').join(), /no proof number/, 'a digit in a link address does not count');
  assert.deepEqual(problemsWithCell('Mutation testing: 89.2% of changes caught (k6.io style)'), [], 'a decimal or a dot inside a name is not a sentence end');
  const long = Array.from({ length: MAX_WORDS + 1 }, (_, i) => `word${i}`).join(' ') + ' 5';
  assert.match(problemsWithCell(long).join(), /words, over the limit/);
  assert.equal(problemsWithCell(Array.from({ length: MAX_WORDS - 1 }, () => 'word').join(' ') + ' 5').length, 0, 'exactly at the limit still passes');
  assert.match(problemsWithCell('Tests the API. Also checks the UI with 12 cases').join(), /more than one sentence/);
  assert.deepEqual(problemsWithCell('Tests the API; also the UI, 12 cases in all'), [], 'a semicolon inside one sentence is the house style');
  assert.match(problemsWithCell('Is it tested? Yes, with 12 cases').join(), /more than one sentence/);
  assert.deepEqual(problemsWithCell('Tests the cart, e.g. discounts, with 89.2% of changes caught'), [], 'an abbreviation is not a sentence end');
  assert.deepEqual(problemsWithCell('Runs `npm test. Then` checks 5 things'), [], 'code in backticks is not read as prose');
  assert.equal(wordCount('See [the plan](docs/some/long/path.md) for 3 cases'), 6, 'a link counts as its words, not its address');
  assert.equal(wordCount('See [the plan](docs/foo_(bar).md) for 3 cases'), 6, 'a bracket inside the address does not leak words');
});

test('the CI figures carry an "as of" date that is a real date, and not in the future', () => {
  assert.equal(checkAsOf(readme), null, String(checkAsOf(readme)));
});

test('the "as of" check catches a missing sentence, an impossible date and a future date', () => {
  const today = new Date(Date.UTC(2026, 11, 23));
  assert.equal(checkAsOf('The CI figures are as of 2026-12-23; the live dashboard always has today\'s.', today), null);
  assert.equal(checkAsOf('The CI figures are as of 2026-12-21;', today), null, 'an old date is allowed: only the form is checked');
  assert.match(checkAsOf('No date here.', today), /missing/);
  assert.match(checkAsOf('The CI figures are as of 2026-02-30;', today), /not a real date/);
  assert.match(checkAsOf('The CI figures are as of 2026-13-01;', today), /not a real date/);
  assert.equal(checkAsOf('The CI figures are as of 2026-12-24;', today), null, 'one day ahead is allowed (local date against UTC)');
  assert.match(checkAsOf('The CI figures are as of 2026-12-25;', today), /in the future/);
  assert.match(checkAsOf('The CI figures are as of 2027-01-02;', today), /in the future/);
});

// "94.7%: 18 of the 19 runs": the percentage must be that fraction, to one decimal place.
test('the green-run percentage in the Results table is the fraction beside it', () => {
  const match = readme.match(/\| (\d+(?:\.\d)?)%: (\d+) of the (\d+) runs/);
  assert.ok(match, 'the "CI runs fully green" row has the form "94.7%: 18 of the 19 runs"');
  const [, pct, green, all] = match;
  assert.equal(Number(pct), Math.round((Number(green) / Number(all)) * 1000) / 10, `${pct}% is not ${green} of ${all}`);
});
