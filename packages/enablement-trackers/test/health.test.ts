import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkHealth, FLAG_AT, MAX_SCORE, parseAnswers, parseQuestions, POINTS, QUESTION_COUNT } from '../src/health.ts';
import { InputError } from '../src/validate.ts';
import { aJson, j, qJson, questions } from './helpers.ts';

const qs = questions();
const run = (vals: string[]) => checkHealth(qs, parseAnswers(aJson(vals), qs));
const withNo = (n: number): string[] => Array.from({ length: 8 }, (_, i) => (i < n ? 'no' : 'yes'));

describe('scoring and the flag', () => {
  test('eight questions and a flag at three', () => { assert.equal(QUESTION_COUNT, 8); assert.equal(FLAG_AT, 3); assert.equal(MAX_SCORE, 16); });
  test('points: yes 2, sometimes 1, no 0', () => assert.deepEqual(POINTS, { yes: 2, sometimes: 1, no: 0 }));
  for (const n of [0, 1, 2]) test(`${n} no answers is not flagged`, () => { const r = run(withNo(n)); assert.equal(r.flagged, false); assert.deepEqual(r.findings, []); });
  test('exactly 3 no answers is flagged (boundary)', () => { const r = run(withNo(3)); assert.equal(r.flagged, true); assert.equal(r.findings.length, 1); });
  for (const n of [4, 5, 6, 7, 8]) test(`${n} no answers is flagged`, () => assert.equal(run(withNo(n)).flagged, true));
  test('2 no and 6 sometimes is not flagged', () => assert.equal(run(['no', 'no', ...Array(6).fill('sometimes')]).flagged, false));
  test('sometimes never counts toward the flag', () => assert.equal(run(Array(8).fill('sometimes')).noCount, 0));
  test('all yes scores 16', () => assert.equal(run(Array(8).fill('yes')).score, 16));
  test('all no scores 0', () => assert.equal(run(Array(8).fill('no')).score, 0));
  test('all sometimes scores 8', () => assert.equal(run(Array(8).fill('sometimes')).score, 8));
  test('a mix adds up', () => assert.equal(run(['yes', 'no', 'sometimes', 'yes', 'no', 'sometimes', 'yes', 'no']).score, 8));
  test('the finding names the process and the count', () => { const f = run(withNo(4)).findings[0]; assert.equal(f?.rule, 'too-many-no'); assert.equal(f?.key, 'Proc'); assert.match(f?.message ?? '', /4 no answers/); });
  test('counts sometimes answers', () => assert.equal(run(['sometimes', 'sometimes', ...Array(6).fill('yes')]).sometimesCount, 2));
  test('items keep the question order', () => assert.deepEqual(run(withNo(1)).items.map((i) => i.question.id), qs.map((q) => q.id)));
  test('a flagged score can still be high: 3 no and 5 yes is 10', () => assert.equal(run(withNo(3)).score, 10));
});

describe('the questions file', () => {
  test('reads eight questions', () => assert.equal(parseQuestions(qJson()).length, 8));
  test('keeps the next step and meaning', () => { const q = parseQuestions(qJson())[0]; assert.equal(q?.meansIfNo, 'Means 1'); assert.equal(q?.nextStep, 'Step 1'); });
  for (const n of [0, 1, 7, 9, 10]) test(`${n} questions is bad input`, () => assert.throws(() => parseQuestions(qJson(n)), /exactly 8/));
  test('a duplicate question id is bad input', () => assert.throws(() => parseQuestions(qJson().replace('"Q2"', '"Q1"')), /appears twice/));
  for (const f of ['text', 'means_if_no', 'next_step', 'id']) test(`a missing ${f} is bad input`, () => assert.throws(() => parseQuestions(qJson().replace(`"${f}"`, '"zzz"')), InputError));
  test('an unknown field is bad input', () => assert.throws(() => parseQuestions(qJson().replace('"title"', '"heading"')), /unknown field/));
  test('not JSON is bad input', () => assert.throws(() => parseQuestions('['), /not valid JSON/));
  test('a blank next step is bad input', () => assert.throws(() => parseQuestions(qJson().replace('Step 3', '  ')), /blank/));
  test('a question that is not an object is bad input', () => assert.throws(() => parseQuestions(j({ questions: Array(8).fill('x') })), /must be an object/));
});

describe('the answers file', () => {
  const ok = Array(8).fill('yes');
  test('reads the process and who answered', () => { const a = parseAnswers(aJson(ok), qs); assert.equal(a.process, 'Proc'); assert.equal(a.answeredBy, 'Sam'); });
  test('answered_by is optional', () => assert.equal(parseAnswers(aJson(ok, { answered_by: undefined }), qs).answeredBy, ''));
  test('a missing answer is bad input and names the question', () => assert.throws(() => parseAnswers(aJson(ok.slice(0, 7)), qs), /no answer for Q8/));
  test('an answer to an unknown question is bad input', () => assert.throws(() => parseAnswers(aJson([...ok, 'yes']), qs), /question "Q9"/));
  for (const bad of ['maybe', 'Yes', 'NO', '', 'y', 'true']) test(`the answer "${bad}" is bad input`, () => assert.throws(() => parseAnswers(aJson([bad, ...ok.slice(1)]), qs), /yes, no or sometimes/));
  test('a number answer is bad input', () => assert.throws(() => parseAnswers(j({ process: 'P', answers: Object.fromEntries(qs.map((q) => [q.id, 1])) }), qs), InputError));
  test('a missing process is bad input', () => assert.throws(() => parseAnswers(aJson(ok, { process: undefined }), qs), /process is missing/));
  test('a list of answers instead of an object is bad input', () => assert.throws(() => parseAnswers(aJson(ok, { answers: ['yes'] }), qs), /must be an object/));
  test('an inherited name is not an answer: a question called constructor stays unanswered', () => {
    const odd = [{ ...qs[0]!, id: 'constructor' }, ...qs.slice(1)];
    assert.throws(() => parseAnswers(aJson(ok).replace('"Q1"', '"Q1x"'), odd), /not in the questions file|no answer for constructor/);
    assert.throws(() => parseAnswers(j({ process: 'P', answers: Object.fromEntries(qs.slice(1).map((q) => [q.id, 'yes'])) }), odd), /no answer for constructor/);
  });
  test('a __proto__ answer key is refused', () => assert.throws(() => parseAnswers(`{"process":"P","answers":{"__proto__":"yes"}}`, qs), /not in the questions file/));
  test('an unknown top-level field is bad input', () => assert.throws(() => parseAnswers(aJson(ok, { score: 16 }), qs), /unknown field/));
});
