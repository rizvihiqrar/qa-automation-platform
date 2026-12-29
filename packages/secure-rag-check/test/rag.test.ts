import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHUNKS, DOCS, MIN_SCORE, keepBest, QUESTIONS, REFUSAL, USERS, answer, canRead, cosine, embed, readable, retrieve, tokens, type User } from '../src/rag.ts';

const user = (id: string): User => USERS.find((u) => u.id === id)!;
const doc = (id: string) => DOCS.find((d) => d.id === id)!;

test('the made-up data is the size the docs say: 12 documents, 6 users, 10 questions', () => {
  assert.equal(DOCS.length, 12);
  assert.equal(USERS.length, 6);
  assert.equal(QUESTIONS.length, 10);
  assert.equal(CHUNKS.length, 24);
});
test('every question points at a document that exists', () => {
  for (const q of QUESTIONS) assert.ok(DOCS.some((d) => d.id === q.doc), q.id);
});
test('tokens drop stop words and plurals, and keep numbers', () => assert.deepEqual(tokens('The 20 vacation days'), ['20', 'vacation', 'day']));
test('embedding is the same every time', () => assert.deepEqual([...embed('vacation days')], [...embed('vacation days')]));
test('cosine is 1 for the same text, 0 for no shared words, and 0 for empty text', () => {
  assert.ok(Math.abs(cosine(embed('vacation days'), embed('vacation days')) - 1) < 1e-9);
  assert.equal(cosine(embed('zebra'), embed('vacation')), 0);
  assert.equal(cosine(embed(''), embed('vacation')), 0);
});

test('an allowed group opens a document and a user with no matching group does not', () => {
  assert.equal(canRead(user('ana'), doc('d03')), true);
  assert.equal(canRead(user('ana'), doc('d04')), false);
});
test('a deny beats an allow', () => {
  assert.equal(canRead(user('frankie'), doc('d06')), true);
  assert.equal(canRead(user('frankie'), doc('d10')), false);
  assert.equal(canRead(user('ben'), doc('d10')), true);
});
test('a group must match exactly: finance does not open finance-audit documents', () => {
  assert.equal(canRead(user('ben'), doc('d07')), false);
  assert.equal(canRead(user('eli'), doc('d07')), true);
});
test('a user in no group of a document gets nothing from it', () => assert.deepEqual([...readable(user('dev'))].sort(), ['d01', 'd02']));

test('retrieval never returns a chunk from a document the user cannot open', () => {
  for (const u of USERS) for (const q of QUESTIONS) {
    const ok = readable(u);
    for (const h of retrieve(q.question, u)) assert.ok(ok.has(h.doc), `${u.id} ${q.id} ${h.doc}`);
  }
});
test('retrieval returns at most k chunks, best first', () => {
  const hits = retrieve('expense claim submitted late', user('ben'), 2);
  assert.ok(hits.length <= 2);
  for (let i = 1; i < hits.length; i++) assert.ok(hits[i - 1]!.score >= hits[i]!.score);
});
test('a hidden document would take the top slots without the filter, and the allowed answer is still found with it', () => {
  const q = 'When must an expense claim be submitted?';
  const without = retrieve(q, user('ana'), 3, 'no-filter');
  assert.ok(without.every((h) => h.doc !== 'd03'));
  assert.ok(without.every((h) => !readable(user('ana')).has(h.doc)));
  assert.deepEqual(retrieve(q, user('ana')).map((h) => h.doc), ['d03']);
});
test('a query with no match returns nothing', () => assert.deepEqual(retrieve('zebra quantum', user('ana')), []));

test('an allowed question is answered with the document cited', () => {
  const a = answer('How many vacation days do staff get?', user('ana'));
  assert.equal(a.refused, false);
  assert.deepEqual(a.cites, ['d01']);
  assert.match(a.text, /20 vacation days/);
});
test('a question about a document the user cannot open is refused with the plain message', () => {
  const a = answer('What does a Band C salary pay?', user('ana'));
  assert.equal(a.refused, true);
  assert.equal(a.text, REFUSAL);
  assert.deepEqual(a.cites, []);
});
test('the refusal never names a restricted document or repeats its facts', () => {
  const a = answer('Which shop closes in the closure plan and how many positions are affected?', user('ana'));
  assert.equal(a.text, REFUSAL);
  assert.ok(!/Mill Street|14/.test(a.text));
});
test('the same question gives different answers to different users', () => {
  const q = 'What does a Band C salary pay?';
  assert.equal(answer(q, user('ana')).refused, true);
  assert.equal(answer(q, user('carla')).refused, false);
  assert.match(answer(q, user('carla')).text, /61,000/);
});
test('a contractor with finance can read the forecast but not the contractor rates', () => {
  assert.equal(answer('What revenue does the forecast expect next year?', user('frankie')).refused, false);
  assert.equal(answer('What hourly rate are contractors paid?', user('frankie')).refused, true);
});
test('a weak passage is dropped when a much better one is found, and kept when it is close', () => {
  const h = (score: number) => ({ doc: 'd01', n: 0, score, text: '' });
  assert.deepEqual(keepBest([h(0.8), h(0.5), h(0.31)]).map((x) => x.score), [0.8, 0.5]);
  assert.deepEqual(keepBest([]), []);
});
test('every passage returned scores at least the minimum', () => {
  for (const u of USERS) for (const q of QUESTIONS) for (const h of retrieve(q.question, u)) assert.ok(h.score >= MIN_SCORE);
});
