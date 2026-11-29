// Keeps the AI-use examples true: the saved answers are the ones reviewed, every
// quoted error is really in them, and the script scores still come out the same.
// The second half puts each kind of mistake into a copy and checks it is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, scoreFeedback, hash } from './ai-use.mjs';
import { driveFlow, logicSource, SCENARIOS } from './ai-use-flow.mjs';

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

const broken = (name, change) => {
  const examples = load();
  const example = examples.find((e) => e.name === name);
  change(example, (id) => example.review.findings.find((f) => f.id === id));
  return problems(examples).join('\n');
};

const CASES = [
  ['an edited answer', '01-draft-spec', (e) => { e.output += 'tidied up'; }, /hash differs/],
  ['a quote that is not in the answer', '01-draft-spec', (e, f) => { f('SF-04').quote = 'never written'; }, /SF-04: the quote is not in the answer/],
  ['something called missing that is there', '01-draft-spec', (e, f) => { f('SF-01').absent = 'concurrent'; }, /SF-01: says something is missing/],
  ['a code line that has changed', '01-draft-spec', (e, f) => { f('SF-10').code.quote = 'return reply(422)'; }, /SF-10: "return reply\(422\)" is no longer in/],
  ['a missed decision with no finding', '01-draft-spec', (e) => { e.review.checklist['SP-01'] = 'missed'; }, /SP-01 is missed with no finding/],
  ['a covered decision with a finding', '01-draft-spec', (e) => { e.review.checklist['SP-10'] = 'covered'; }, /SP-10 is marked covered but has a finding/],
  ['a decision with no result', '01-draft-spec', (e) => { delete e.review.checklist['SP-15']; }, /SP-15 has no result/],
  ['an unknown kind', '01-draft-spec', (e, f) => { f('SF-04').kind = 'bad'; }, /unknown kind bad/],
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

// A small correct flow, so the scenarios are shown to pass on code that meets
// the criteria and to fail when one rule is taken out.
const CORRECT = `
  const REASONS = ['damaged', 'wrong_item', 'not_needed', 'other'];
  const refund = (s) => s.order.items.reduce((c, i) => c + Math.round(i.price * 100) * (s.quantities[i.product_id] ?? 0), 0);
  const noItems = (s) => Object.values(s.quantities).every((q) => q === 0);
  const noReason = (s) => !REASONS.includes(s.reason) || (s.reason === 'other' && s.note.trim().length < 10);
  globalThis.flow = {
    init: (order) => ({ step: order.status === 'delivered' ? 'select' : 'blocked', order, quantities: {}, reason: '', note: '', errors: [], refundCents: 0, submissions: 0 }),
    apply: (state, a) => {
      const s = { ...state, quantities: { ...state.quantities }, errors: [] };
      const fail = (message) => ({ ...state, errors: [message] });
      if (s.step === 'blocked' || s.step === 'done') return fail('closed');
      if (a.type === 'setQuantity') {
        const item = s.order.items.find((i) => i.product_id === a.product_id);
        if (!item || !Number.isInteger(a.quantity) || a.quantity < 0 || a.quantity > item.quantity) return fail('quantity');
        s.quantities[a.product_id] = a.quantity;
      } else if (a.type === 'setReason') {
        if (!REASONS.includes(a.reason)) return fail('reason');
        s.reason = a.reason;
      } else if (a.type === 'setNote') s.note = a.note;
      else if (a.type === 'next') {
        if (s.step === 'select' && noItems(s)) return fail('choose');
        if (s.step === 'reason' && noReason(s)) return fail('say why');
        s.step = s.step === 'select' ? 'reason' : 'review';
      } else if (a.type === 'back') s.step = s.step === 'review' ? 'reason' : 'select';
      else if (a.type === 'submit') {
        if (s.step !== 'review' || noItems(s) || noReason(s)) return fail('not ready');
        s.step = 'done';
        s.submissions += 1;
      }
      s.refundCents = refund(s);
      return s;
    },
  };`;
const page = (js) => `<html><script id="flow-logic">${js}</script></html>`;
const failed = (html) => Object.entries(driveFlow(html)).filter(([, ok]) => !ok).map(([id]) => id);

test('every scenario passes on a flow that meets the criteria', () => {
  assert.deepEqual(failed(page(CORRECT)), []);
});

// [rule removed, text to replace, replacement, the scenario that must notice]
const BREAKS = [
  ['delivered only', "order.status === 'delivered' ? 'select' : 'blocked'", "'select'", 'FL-02'],
  ['something chosen', "if (s.step === 'select' && noItems(s)) return fail('choose');", '', 'FL-03'],
  ['quantity limit', '|| a.quantity > item.quantity', '', 'FL-04'],
  ['known product', '!item || ', '', 'FL-05'],
  ['trimmed note', 's.note.trim().length', 's.note.length', 'FL-07'],
  ['whole cents', 'Math.round(i.price * 100)', 'Math.floor(i.price * 100)', 'FL-08'],
  ['one submission', "if (s.step === 'blocked' || s.step === 'done') return fail('closed');", "if (s.step === 'blocked') return fail('closed');", 'FL-11'],
  ['review before submit', "s.step !== 'review' || ", '', 'FL-12'],
  ['check again at submit', ' || noItems(s) || noReason(s)', '', 'FL-14'],
  ['note kept on back', "else if (a.type === 'back') s.step", "else if (a.type === 'back') s.note = '', s.step", 'FL-13'],
  ['state not changed', 'quantities: { ...state.quantities }', 'quantities: state.quantities', 'FL-16'],
  ['errors cleared', 'quantities: { ...state.quantities }, errors: [] }', 'quantities: { ...state.quantities } }', 'FL-17'],
];

for (const [rule, from, to, id] of BREAKS) {
  test(`taking out "${rule}" fails ${id}`, () => {
    assert.ok(CORRECT.includes(from), 'the text to break is in the flow');
    assert.ok(failed(page(CORRECT.replace(from, to))).includes(id));
  });
}

test('a page with no logic script fails every scenario', () => {
  assert.equal(logicSource('<html></html>'), null);
  assert.equal(failed('<html></html>').length, SCENARIOS.length);
});

test('the logic cannot reach the page or this process', () => {
  const peek = `globalThis.flow = { init: () => ({ step: typeof process === 'undefined' && typeof document === 'undefined' && typeof require === 'undefined' ? 'select' : 'leaked' }), apply: (s) => s };`;
  assert.equal(driveFlow(page(peek))['FL-01'], true);
});
