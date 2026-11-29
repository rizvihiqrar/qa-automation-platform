// Who is speaking on the process document pages. An AI assistant drafted them and
// chose their ratings, so no page may claim that work in the first person (singular
// or plural), and every page except the two folder indexes must say who wrote it.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FOLDERS = ['docs/product-and-support', 'docs/program-management'];
// Saved model answers and the prompts sent to them are quotations, not the page speaking.
const QUOTED = /\/(output|prompt)\.md$/;
// An index only lists the other pages.
const INDEXES = FOLDERS.map((folder) => `${folder}/README.md`);

// A user story speaks as its user: "As a shopper, I want ..., so that I ...".
// Only that sentence is left out: anything after it on the line is still checked.
const STORY = /^As (a|an|the) .+?, I want .+?, so that .+?\.(?=\s|$)/;
// "US" in capitals is the country, so only "us" and "Us" count.
const FIRST_PERSON = /(?<![\w/.-])(I|[Mm]y|[Mm]yself|[Mm]e|[Mm]ine|[Ww]e|[Oo]ur|[Oo]urs|[Oo]urselves|[Uu]s)(?![\w/-])/;

const firstPerson = (text) => text.split(/\r?\n/).filter((line) => FIRST_PERSON.test(line.replace(STORY, '')));

function pages(folder) {
  return readdirSync(join(ROOT, folder), { recursive: true })
    .map((name) => `${folder}/${String(name).replaceAll('\\', '/')}`)
    .filter((path) => path.endsWith('.md') && !QUOTED.test(path));
}

const read = (path) => readFileSync(join(ROOT, path), 'utf8');

test('no process document page speaks in the first person', () => {
  const found = FOLDERS.flatMap(pages);
  assert.ok(found.length >= 8, `only ${found.length} pages were looked at`);
  assert.deepEqual(found.flatMap((path) => firstPerson(read(path)).map((line) => `${path}: ${line.trim()}`)), []);
});

test('every page except an index says an AI assistant wrote it', () => {
  const written = FOLDERS.flatMap(pages).filter((path) => !INDEXES.includes(path));
  assert.ok(written.length >= 6, `only ${written.length} pages were looked at`);
  assert.deepEqual(written.filter((path) => !read(path).includes('Claude, an AI assistant')), []);
});

test('the first-person check catches the sentences it was written for', () => {
  for (const line of [
    'There was no product owner or team: I wrote the stories, reviewed them and set the scores.',
    'The ratings are my judgement; the arithmetic and the order are checked.',
    "the 0 to 3 scale is my own (not the framework's Tiers)",
    '| Claude, an AI assistant, working with me |',
    'We chose the scores.',
    'Our judgement.',
    'Reviewed by myself.',
    'Nobody asked us.',
    'As the maintainer, I want fair scores, so that they can be trusted. I chose these ratings.',
  ]) {
    assert.equal(firstPerson(line).length, 1, line);
  }
  assert.deepEqual(firstPerson('As a shopper, I want each count to match, so that I do not hunt for products.'), []);
  assert.deepEqual(firstPerson('As a customer, signed in, I want a cart, so that I can pay.'), []);
  assert.deepEqual(firstPerson('Disk I/O is not measured here, and no US rule applies.'), []);
});
