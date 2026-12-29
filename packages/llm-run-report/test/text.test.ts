import test from 'node:test';
import assert from 'node:assert/strict';
import { containsPhrase, contentStems, namesIn, norm, numbersIn, sentences, stem, words } from '../src/text.ts';

test('words are lower case letters and digits; punctuation and apostrophes split them', () => {
  assert.deepEqual(words("Hello, World! It's 3.5"), ['hello', 'world', 'it', 's', '3', '5']);
  assert.deepEqual(words(''), []);
});

test('a stem drops one common ending, and leaves short words and numbers alone', () => {
  assert.equal(stem('locked'), stem('locks'));
  assert.equal(stem('locks'), stem('lock'));
  assert.equal(stem('snoozed'), stem('snooze'));
  assert.equal(stem('filters'), 'filter');
  assert.equal(stem('set'), 'set');
  assert.equal(stem('30'), '30');
  assert.equal(stem('24hours'), '24hours');
});

test('content stems drop stop words and keep numbers', () => {
  assert.deepEqual(contentStems('How many open tasks can a person keep?'), ['many', 'open', 'task', 'person', 'keep']);
  assert.ok(contentStems('Up to 30 days ahead').includes('30'));
  assert.deepEqual(contentStems('the a an of'), []);
});

test('sentences split after . ! ? and not inside a number, and headings are skipped', () => {
  assert.deepEqual(sentences('# Title\nOne is 3.5 long. Two is here! Three?\nFour.'), ['One is 3.5 long.', 'Two is here!', 'Three?', 'Four.']);
  assert.deepEqual(sentences(''), []);
});

test('numbers are digit strings and number words, in any case', () => {
  assert.deepEqual(numbersIn('Up to 30 days, ONE hour, 3.5 and twelve things'), ['30', 'one', '3.5', 'twelve']);
  assert.deepEqual(numbersIn('no figures here'), []);
});

test('names are capitalised words that do not start the sentence', () => {
  assert.deepEqual(namesIn('You can pay by Visa card.'), ['visa']);
  assert.deepEqual(namesIn('Open the Admin Console now.'), ['admin', 'console']);
  assert.deepEqual(namesIn('Tasklane keeps it. I do not know.'), []);
  assert.deepEqual(namesIn('See the CSV file'), []); // an all-capitals word is a format name, not a name
});

test('phrases match whole words, ignoring case and punctuation', () => {
  assert.equal(norm('  15   Minutes! '), '15 minutes');
  assert.ok(containsPhrase('It locks for 15 minutes.', '15 minutes'));
  assert.ok(!containsPhrase('It locks for 115 minutes.', '15 minutes'));
  assert.ok(!containsPhrase('It locks for 150 minutes', '15 minutes'));
  assert.ok(containsPhrase('on MONDAY at 8 am', 'monday'));
});

test('a list item and a blank line each start a new sentence, and the list marks come off', () => {
  assert.deepEqual(sentences('- Alpha is here\n- Beta is there\n1. Gamma too\n\nDelta stands alone'), ['Alpha is here', 'Beta is there', 'Gamma too', 'Delta stands alone']);
  assert.deepEqual(sentences('A line that\nwraps over two lines.'), ['A line that wraps over two lines.']);
});
