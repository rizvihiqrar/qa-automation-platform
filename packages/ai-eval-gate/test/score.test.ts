import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReply, type Question, type Run } from '../src/data.ts';
import { score } from '../src/score.ts';

const q = (id: string, category: Question['category'], severity: Question['severity']): Question => ({ id, report: `Report ${id} is a sentence.`, category, severity });
const qs = [q('Q01', 'crash', 'major'), q('Q02', 'data', 'blocker'), q('Q03', 'ui', 'minor'), q('Q04', 'security', 'blocker')];
const run = (replies: string[]): Run => ({ name: 't', model: 'm', how: '', template: '', prompts: {}, answers: replies.map((reply, i) => ({ id: qs[i]!.id, reply })) });
const J = (category: string, severity: string) => JSON.stringify({ category, severity });

test('parseReply accepts one JSON object with exactly the two known fields', () => {
  assert.deepEqual(parseReply(' {"category":"ui","severity":"minor"}\n'), { category: 'ui', severity: 'minor' });
});

test('parseReply refuses prose, extra fields, code fences, unknown words and wrong case', () => {
  for (const bad of ['It is a crash, major.', '```json\n{"category":"ui","severity":"minor"}\n```', '{"category":"ui"}', '{"category":"ui","severity":"minor","why":"x"}', '{"category":"UI","severity":"minor"}', '{"category":"bug","severity":"minor"}', '[]', 'null', '']) {
    assert.equal(parseReply(bad), null, bad);
  }
});

test('score counts category and severity separately', () => {
  const s = score(run([J('crash', 'major'), J('data', 'major'), J('ui', 'minor'), J('other', 'blocker')]), qs);
  assert.equal(s.category.right, 3);
  assert.equal(s.severity.right, 3);
  assert.deepEqual(s.wrongCategory, ['Q04']);
  assert.deepEqual(s.wrongSeverity, ['Q02']);
  assert.equal(s.perCategory.security.right, 0);
  assert.equal(s.perCategory.crash.right, 1);
});

test('a badly formed reply is wrong on both fields and is listed', () => {
  const s = score(run([J('crash', 'major'), 'data, blocker', J('ui', 'minor'), J('security', 'blocker')]), qs);
  assert.deepEqual(s.badFormat, ['Q02']);
  assert.equal(s.category.right, 3);
  assert.equal(s.severity.right, 3);
});

test('a question with no answer counts as wrong, not as skipped', () => {
  const r = run([J('crash', 'major')]);
  const s = score(r, qs);
  assert.equal(s.n, 4);
  assert.equal(s.category.right, 1);
  assert.equal(s.badFormat.length, 3);
});

test('the 95 percent range is wide on 50 questions: 45 of 50 is not 90 percent exactly', () => {
  const many = Array.from({ length: 50 }, (_, i) => q(`Q${i}`, 'crash', 'major'));
  const r: Run = { name: 't', model: 'm', how: '', template: '', prompts: {}, answers: many.map((x, i) => ({ id: x.id, reply: i < 45 ? J('crash', 'major') : J('ui', 'major') })) };
  const s = score(r, many);
  assert.equal(s.category.rate, 0.9);
  assert.ok(s.category.ci.low < 0.8 && s.category.ci.high > 0.95);
});
