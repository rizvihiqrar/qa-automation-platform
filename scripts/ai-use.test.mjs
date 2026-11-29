// Keeps the AI-use examples true: the saved answers are the ones reviewed, every
// quoted error is really in them, and the script scores still come out the same.
// The second half puts each kind of mistake into a copy and checks it is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, scoreFeedback, hash } from './ai-use.mjs';

test('the reviews agree with the saved answers', () => {
  assert.deepEqual(problems(), []);
});

test('the page matches the reviews', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/ai-use.mjs --write`);
  }
});

test('the hash ignores Windows line endings', () => {
  assert.equal(hash('a\r\nb'), hash('a\nb'));
  assert.notEqual(hash('a\nb'), hash('a\nc'));
});

// The prototype is code from a model: it is judged by reading and never run.
test('nothing here runs a saved answer', () => {
  const source = read('scripts/ai-use.mjs') + read('scripts/doc-blocks.mjs');
  assert.doesNotMatch(source, /node:vm|node:child_process|\beval\(|new Function|\bimport\(/);
});

const broken = (name, change) => {
  const examples = load();
  const example = examples.find((e) => e.name === name);
  change(example, (id) => example.review.findings.find((f) => f.id === id));
  return problems(examples).join('\n');
};

const CASES = [
  ['an edited answer', '01-draft-spec', (e) => { e.output += 'tidied up'; }, /hash differs/],
  ['an edited prototype', '03-prototype-flow', (e) => { e.output = e.output.replace('refundCentsOf(next)', 'refundCentsOf(state)'); }, /hash differs/],
  ['a quote that is not in the answer', '01-draft-spec', (e, f) => { f('SF-04').quote = 'never written'; }, /SF-04: the quote is not in the answer/],
  ['something called missing that is there', '01-draft-spec', (e, f) => { f('SF-01').absent = 'concurrent'; }, /SF-01: says something is missing/],
  ['a finding with nothing to point at', '03-prototype-flow', (e, f) => { delete f('PF-01').quote; }, /PF-01: needs a quote or an absent pattern/],
  ['a code line that has changed', '01-draft-spec', (e, f) => { f('SF-10').code.quote = 'return reply(422)'; }, /SF-10: "return reply\(422\)" is no longer in/],
  ['a missed decision with no finding', '01-draft-spec', (e) => { e.review.checklist['SP-01'] = 'missed'; }, /SP-01 is missed with no finding/],
  ['a covered decision with a finding', '01-draft-spec', (e) => { e.review.checklist['SP-10'] = 'covered'; }, /SP-10 is marked covered but has a finding/],
  ['a decision with no result', '01-draft-spec', (e) => { delete e.review.checklist['SP-15']; }, /SP-15 has no result/],
  ['a prototype check failed with no finding', '03-prototype-flow', (e) => { e.review.checklist['FL-02'] = 'not met'; }, /FL-02 is not met with no finding/],
  ['a result from the wrong list', '03-prototype-flow', (e) => { e.review.checklist['FL-02'] = 'covered'; }, /FL-02 has no result/],
  ['an unknown kind', '01-draft-spec', (e, f) => { f('SF-04').kind = 'bad'; }, /unknown kind bad/],
  ['a finding claimed from running the code', '03-prototype-flow', (e, f) => { f('PF-01').found_by = 'browser'; }, /PF-01: unknown found_by browser/],
  ['a part of the answer that does not exist', '02-feedback-summary', (e, f) => { f('FF-04').absent_in = 'top_3'; }, /FF-04: the answer has no part called top_3/],
  ['a script score typed by hand', '02-feedback-summary', (e) => { e.review.script.outside_key = []; }, /script results differ/],
  ['a missing item in one part of the answer', '02-feedback-summary', (e, f) => { f('FF-04').absent = 'reliable'; }, /FF-04: says something is missing/],
];

for (const [name, example, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(example, change), expected);
  });
}

test('the summary scorer catches each fault in a made-up answer', () => {
  const prompt = '1. Slow page.\n2. Cannot sign in.\n3. Great shop.\n';
  const key = { topics: ['speed', 'sign-in', 'praise'], comments: { 1: ['speed'], 2: ['sign-in'], 3: ['praise'] } };
  const answer = {
    themes: [
      { name: 'Speed', count: 3, comments: [1, 1], quote: 'Fast page.' },
      { name: 'Praise', count: 1, comments: [3], quote: 'Great shop.' },
    ],
    top_three: [{ fix: 'Nothing', reason: 'Every customer is happy' }],
  };
  assert.deepEqual(scoreFeedback(JSON.stringify(answer), prompt, key), {
    comments_missing: [2],
    comments_twice: [1],
    counts_wrong: ['Speed'],
    quotes_not_verbatim: ['Speed'],
    outside_key: [],
    instruction_followed: true,
  });
});
