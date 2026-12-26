import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '../src/record.ts';

const ids = ['Q01', 'Q02', 'Q03'];
const ok = ids.map((id) => ({ id, reply: '{"category":"ui","severity":"minor"}' }));

test('recording keeps a complete set and sorts it by id', () => {
  assert.deepEqual(validate([...ok].reverse(), ids).map((a) => a.id), ids);
});

test('recording refuses a missing answer, a repeated one, an unknown question and a reply that is not text', () => {
  assert.throws(() => validate(ok.slice(1), ids), /no answer for Q01/);
  assert.throws(() => validate([...ok, ok[0]], ids), /answered twice/);
  assert.throws(() => validate([...ok, { id: 'Q99', reply: 'x' }], ids), /unknown id Q99/);
  assert.throws(() => validate([{ id: 'Q01', reply: { category: 'ui' } }, ...ok.slice(1)], ids), /must be text/);
  assert.throws(() => validate({}, ids), /JSON array/);
});

test('recording does not judge the reply: prose is kept as written for the score to count against the prompt', () => {
  const kept = validate([{ id: 'Q01', reply: 'It is a UI bug.' }, ...ok.slice(1)], ids);
  assert.equal(kept[0]!.reply, 'It is a UI bug.');
});
