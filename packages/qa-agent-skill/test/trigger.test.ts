import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSkill } from '../src/skill.ts';
import { evalTrigger, fires, lexicon, score, type TriggerCase } from '../src/trigger.ts';

const skill = parseSkill(readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8'));
const cases = JSON.parse(readFileSync(new URL('../evals/trigger.json', import.meta.url), 'utf8')) as TriggerCase[];

test('the eval set has 12 prompts that should fire and 12 that should not', () => {
  assert.equal(cases.filter((c) => c.should).length, 12);
  assert.equal(cases.filter((c) => !c.should).length, 12);
});
test('words after Not for count against a prompt', () => assert.ok(score('Write a new test for login', skill) < 0));
test('a failing-test question fires', () => assert.ok(fires('Why did this test fail in CI?', skill)));
test('a code review request does not fire', () => assert.equal(fires('Review this pull request for code style', skill), false));
test('a word on both sides of the description is neutral', () => assert.equal(lexicon(skill.description).against.has('test'), false));
test('the lexicon reads the description only', () => assert.ok(lexicon('Use when a build breaks. Not for docs.').for.has('buil')));
test('the result is 22 of 24, with one miss and one false alarm kept in the set', () => {
  const r = evalTrigger(cases, skill);
  assert.equal(r.correct, 22);
  assert.equal(r.falseNegative, 1);
  assert.equal(r.falsePositive, 1);
  assert.equal(r.wrong.length, 2);
});
test('a stronger description changes the result', () => {
  const worse = { ...skill, description: 'Use when something. Not for writing tests.' };
  assert.ok(evalTrigger(cases, worse).correct < 22);
});
