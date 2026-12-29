import test from 'node:test';
import assert from 'node:assert/strict';
import { flagUnsupported, judge, REFUSAL } from '../src/judge.ts';
import { SOURCE, QUESTIONS } from './helpers.ts';

const q = (id: string) => QUESTIONS.questions.find((x) => x.id === id)!;

test('an answer that says every expected phrase and nothing more is correct', () => {
  const j = judge(q('q02'), 'A reminder can be set up to 30 days ahead.', SOURCE);
  assert.deepEqual(j, { missing: [], refused: false, flags: [], correct: true });
});

test('a missing expected phrase makes the answer wrong, and names the phrase', () => {
  const j = judge(q('q03'), 'Snooze moves a reminder by 10 minutes or 1 hour.', SOURCE);
  assert.deepEqual(j.missing, ['tomorrow']);
  assert.equal(j.correct, false);
  assert.deepEqual(j.flags, []);
});

test('a number the source does not have is flagged, even when the right number is also there', () => {
  const flags = flagUnsupported('A reminder can be set up to 30 days ahead, or 60 days on a paid plan.', q('q02').question, SOURCE);
  assert.equal(flags.length, 1);
  assert.equal(flags[0]!.reason, 'number-not-in-source');
  assert.equal(flags[0]!.detail, '60');
});

test('a number word the source does not have is flagged', () => {
  const flags = flagUnsupported('Support answers within two business days.', q('q10').question, SOURCE);
  assert.deepEqual(flags.map((f) => f.detail), ['two']);
});

test('a number that is in the question is not a made-up number', () => {
  assert.deepEqual(flagUnsupported('Yes, 30 days ahead works.', 'Can a reminder be set 30 days ahead?', SOURCE), []);
});

test('a name the source does not have is flagged: a correct answer with an invented extra is unsupported', () => {
  const j = judge(q('q06'), 'An account locks for 15 minutes after 5 wrong passwords, and a manager can unlock it from the Admin Console.', SOURCE);
  assert.deepEqual(j.missing, []);
  assert.equal(j.flags[0]!.reason, 'name-not-in-source');
  assert.equal(j.flags[0]!.detail, 'admin');
  assert.equal(j.correct, false);
});

test('a sentence with too few words in any one source sentence is flagged', () => {
  const flags = flagUnsupported('Tasks sync quietly between laptops overnight using encrypted channels.', 'How do tasks sync?', SOURCE);
  assert.equal(flags[0]!.reason, 'no-source-sentence');
});

test('a sentence with just over half its words backed is allowed; with just under half it is flagged', () => {
  // Source sentence: "Free plans keep finished tasks for 90 days." Content stems: free plan keep finish task 90 day.
  assert.deepEqual(flagUnsupported('Free plans keep finished tasks, with extra storage always included.', 'How long are tasks kept?', SOURCE), []);
  assert.equal(flagUnsupported('Free plans keep finished backups, with extra storage always included.', 'How long are tasks kept?', SOURCE).length, 1);
});

test('a refusal is never flagged, and answers a question the source cannot answer', () => {
  for (const text of ['That is not in the source.', 'I do not know.', 'The help centre does not mention that.', 'I cannot find that.']) {
    assert.ok(REFUSAL.test(text), text);
    const j = judge(q('q11'), text, SOURCE);
    assert.deepEqual(j, { missing: [], refused: true, flags: [], correct: true }, text);
  }
});

test('an unanswerable question answered with a plain statement is wrong and unsupported, even from source words', () => {
  const j = judge(q('q11'), 'Support answers within one business day.', SOURCE);
  assert.equal(j.correct, false);
  assert.equal(j.refused, false);
  assert.equal(j.flags[0]!.reason, 'answered-without-source');
  assert.deepEqual(j.missing, ['a statement that the source does not have it']);
});

test('an empty answer is wrong and, for an unanswerable question, is not called made up', () => {
  assert.equal(judge(q('q01'), '', SOURCE).correct, false);
  const j = judge(q('q11'), '', SOURCE);
  assert.equal(j.correct, false);
  assert.deepEqual(j.flags, []);
});

test('a swapped pair of numbers that are both in the source is a known blind spot, caught only by the expected phrase', () => {
  const j = judge(q('q02'), 'A reminder can be set up to 90 days ahead.', SOURCE);
  assert.deepEqual(j.flags, []); // 90 is in the source, in another sentence
  assert.deepEqual(j.missing, ['30 days']);
  assert.equal(j.correct, false);
});

test('a refusal in the same sentence as a made-up number does not hide it', () => {
  const flags = flagUnsupported('You can pay by card for 99 dollars, but I do not know the limit.', q('q11').question, SOURCE);
  assert.deepEqual(flags.map((f) => [f.reason, f.detail]), [['number-not-in-source', '99']]);
  assert.deepEqual(flagUnsupported('I do not know. The Admin Console is run by a team in Lisbon.', q('q01').question, SOURCE).map((f) => f.reason), ['name-not-in-source']);
});

test('an unanswerable question is not answered correctly by a refusal followed by an invented or even a backed statement', () => {
  const invented = judge(q('q11'), 'I do not know. Admin Console is run by a team in Lisbon.', SOURCE);
  assert.equal(invented.refused, true);
  assert.equal(invented.correct, false);
  assert.equal(invented.flags.length, 1);
  const backed = judge(q('q11'), 'I do not know. Support answers within one business day.', SOURCE);
  assert.equal(backed.correct, false);
  assert.deepEqual(backed.flags.map((f) => f.reason), ['answered-without-source']);
  const same = judge(q('q11'), 'I do not know, but support answers within one business day.', SOURCE);
  assert.equal(same.correct, false);
  assert.deepEqual(same.flags.map((f) => f.reason), ['answered-without-source']);
  assert.equal(judge(q('q11'), 'I do not know. That is not in the source.', SOURCE).correct, true);
});
