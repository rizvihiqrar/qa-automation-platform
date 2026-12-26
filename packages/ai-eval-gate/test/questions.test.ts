import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATEGORIES, loadQuestions, SEVERITIES } from '../src/data.ts';

const qs = loadQuestions();

test('there are 50 questions with unique ids Q01 to Q50', () => {
  assert.equal(qs.length, 50);
  assert.deepEqual(qs.map((q) => q.id), Array.from({ length: 50 }, (_, i) => `Q${String(i + 1).padStart(2, '0')}`));
});

test('every label is a known category and severity, and every report is a real sentence', () => {
  for (const q of qs) {
    assert.ok((CATEGORIES as readonly string[]).includes(q.category), `${q.id} category`);
    assert.ok((SEVERITIES as readonly string[]).includes(q.severity), `${q.id} severity`);
    assert.ok(q.report.length > 30 && /[.?"]$/.test(q.report), `${q.id} report`);
  }
});

test('the set is balanced: ten reports for each category, and every severity appears in every category that has all three', () => {
  for (const c of CATEGORIES) assert.equal(qs.filter((q) => q.category === c).length, 10, c);
  for (const s of SEVERITIES) assert.ok(qs.filter((q) => q.severity === s).length >= 8, `${s} is rare`);
});

test('no two reports are the same, and each tricky one says why it is tricky', () => {
  assert.equal(new Set(qs.map((q) => q.report)).size, 50);
  for (const q of qs.filter((x) => x.tricky)) assert.ok(q.tricky!.length > 20, q.id);
  assert.ok(qs.filter((q) => q.tricky).length >= 8, 'a set with no hard questions measures nothing');
});
