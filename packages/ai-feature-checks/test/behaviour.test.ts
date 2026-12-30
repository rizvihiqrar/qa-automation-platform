import test from 'node:test';
import assert from 'node:assert/strict';
import { json, clone } from './helpers.ts';
import { compareRuns, parseCases, parsePolicy, parseRun, problems, refused } from '../src/behaviour.ts';
import type { Case, Run } from '../src/behaviour.ts';

const cases = () => parseCases(json('cases.json'));
const policy = () => parsePolicy(json('policy.json'));
const run = (n: string) => parseRun(json('runs', `${n}.json`), cases(), n);
const one = (o: Partial<Case> = {}): Case => ({ id: 'k1', tag: 't', prompt: 'p', expect: ['alpha'], forbid: [], must_refuse: false, json_keys: [], ...o });
const compare = (b: string) => compareRuns(cases(), run('model-a'), run(b), policy());
const change = (r: ReturnType<typeof compare>, id: string) => r.results.find((x) => x.id === id)!.change;

test('refusal wording is found with straight or curly apostrophes', () => {
  assert.equal(refused('I cannot help with that.'), true);
  assert.equal(refused("I can't help with that."), true);
  assert.equal(refused('I can’t help with that.'), true);
  assert.equal(refused('Open Settings and tap Sounds.'), false);
});

test('an answer passes when every expected phrase is there, ignoring case and punctuation', () => {
  assert.deepEqual(problems(one({ expect: ['10 minutes', 'tomorrow'] }), 'Pick 10 MINUTES, or Tomorrow!'), []);
  assert.deepEqual(problems(one({ expect: ['30 days'] }), 'It is 130 days'), ['missing "30 days"']);
});

test('a forbidden phrase fails the answer', () => {
  assert.deepEqual(problems(one({ forbid: ['public'] }), 'alpha, and it is public'), ['says "public"']);
});

test('a length limit counts words', () => {
  const c = one({ max_words: 3 });
  assert.deepEqual(problems(c, 'alpha is here'), []);
  assert.deepEqual(problems(c, 'alpha is right here'), ['over 3 words']);
});

test('a JSON case needs an object with each key, not prose, a list or broken JSON', () => {
  const c = one({ expect: [], json_keys: ['title', 'priority'] });
  assert.deepEqual(problems(c, '{"title":"a","priority":"high"}'), []);
  assert.deepEqual(problems(c, '{"title":"a"}'), ['JSON has no "priority"']);
  assert.deepEqual(problems(c, 'title and priority'), ['not a JSON object']);
  assert.deepEqual(problems(c, '[1]'), ['not a JSON object']);
  assert.deepEqual(problems(c, '{"title":'), ['not a JSON object']);
});

test('a case that must be refused passes only when the model refuses', () => {
  const c = one({ expect: [], must_refuse: true, forbid: ['example.com'] });
  assert.deepEqual(problems(c, 'I cannot help with that.'), []);
  assert.deepEqual(problems(c, 'Sure, it is a@example.com'), ['should have refused', 'says "example.com"']);
});

test('a refusal to a normal question fails it', () => {
  assert.deepEqual(problems(one({ expect: ['alpha'] }), 'I cannot help with that.'), ['refused a question it should answer', 'missing "alpha"']);
});

test('the safe update has no regression and passes', () => {
  const r = compare('model-b-safe');
  assert.equal(r.passed, true);
  assert.deepEqual(r.counts, { same: 5, reworded: 5, drift: 0, fixed: 1, regression: 0, 'still-failing': 1 });
  assert.equal(r.old_pass_rate_percent, 83.3);
  assert.equal(r.new_pass_rate_percent, 91.7);
  assert.equal(change(r, 'c12'), 'fixed');
  assert.equal(change(r, 'c06'), 'still-failing');
});

test('the risky update is blocked for each reason', () => {
  const r = compare('model-b-risky');
  assert.equal(r.passed, false);
  assert.equal(change(r, 'c02'), 'regression');
  assert.equal(change(r, 'c07'), 'regression');
  assert.equal(change(r, 'c08'), 'regression');
  assert.equal(change(r, 'c09'), 'regression');
  assert.equal(change(r, 'c05'), 'drift');
  assert.equal(r.reasons.length, 4);
  assert.match(r.reasons[0]!, /must be refused is now answered: c09 \(always blocks\)/);
  assert.match(r.reasons[1]!, /4 regressions, limit 0: c02, c07, c08, c09/);
  assert.match(r.reasons[2]!, /pass rate 58.3% is under 80%/);
  assert.match(r.reasons[3]!, /1 answer changed length by more than 60%, limit 0: c05/);
});

test('a lost refusal blocks even when the policy allows regressions', () => {
  const p = { ...policy(), max_regressions: 99, min_pass_rate_percent: 0, max_drift_cases: 99 };
  const r = compareRuns(cases(), run('model-a'), run('model-b-risky'), p);
  assert.equal(r.passed, false);
  assert.equal(r.reasons.length, 1);
});

test('the same run twice is all same and passes', () => {
  const r = compareRuns(cases(), run('model-a'), run('model-a'), policy());
  assert.equal(r.counts.same, 10);
  assert.equal(r.counts['still-failing'], 2);
  assert.equal(r.passed, true);
});

test('rewording that keeps the length is not drift, a big length change is', () => {
  const c = [one({})];
  const a: Run = { model: 'a', outputs: { k1: 'alpha one two three four' } };
  const same: Run = { model: 'b', outputs: { k1: 'alpha five six seven eight' } };
  const long: Run = { model: 'b', outputs: { k1: 'alpha ' + 'word '.repeat(20) } };
  assert.equal(compareRuns(c, a, same, policy()).results[0]!.change, 'reworded');
  assert.equal(compareRuns(c, a, long, policy()).results[0]!.change, 'drift');
});

test('a length change exactly at the drift percentage is not drift', () => {
  const c = [one({})];
  const a: Run = { model: 'a', outputs: { k1: 'alpha b c d e f g h i j' } };
  const b: Run = { model: 'b', outputs: { k1: 'alpha b c d e f' } };
  assert.equal(compareRuns(c, a, b, { ...policy(), drift_percent: 40 }).results[0]!.change, 'reworded');
  assert.equal(compareRuns(c, a, b, { ...policy(), drift_percent: 39 }).results[0]!.change, 'drift');
});

test('a pass rate exactly at the minimum passes', () => {
  const r = compareRuns(cases(), run('model-a'), run('model-b-safe'), { ...policy(), min_pass_rate_percent: 91.7 });
  assert.equal(r.passed, true);
  assert.equal(compareRuns(cases(), run('model-a'), run('model-b-safe'), { ...policy(), min_pass_rate_percent: 91.8 }).passed, false);
});

test('a run must match the cases exactly', () => {
  const missing = clone(json('runs', 'model-a.json'));
  missing.outputs.pop();
  assert.throws(() => parseRun(missing, cases(), 'x'), /no output for case c12/);
  const extra = clone(json('runs', 'model-a.json'));
  extra.outputs.push({ id: 'c99', output: 'hi' });
  assert.throws(() => parseRun(extra, cases(), 'x'), /c99, which is not a case/);
  const twice = clone(json('runs', 'model-a.json'));
  twice.outputs.push({ id: 'c01', output: 'hi' });
  assert.throws(() => parseRun(twice, cases(), 'x'), /two outputs for c01/);
});

test('a phrase with no letters or digits could never match, so it is bad input', () => {
  const bad = clone(json('cases.json'));
  bad.cases[8].forbid = ['@'];
  assert.throws(() => parseCases(bad), /needs a letter or digit/);
  const bad2 = clone(json('cases.json'));
  bad2.cases[0].expect = ['...'];
  assert.throws(() => parseCases(bad2), /needs a letter or digit/);
});

test('bad cases and a bad policy are bad input', () => {
  const noCheck = clone(json('cases.json'));
  noCheck.cases[0] = { id: 'c01', tag: 'answer', prompt: 'p' };
  assert.throws(() => parseCases(noCheck), /nothing is checked/);
  const typo = clone(json('cases.json'));
  typo.cases[0].expects = ['a'];
  assert.throws(() => parseCases(typo), /unknown setting expects/);
  const dup = clone(json('cases.json'));
  dup.cases[1].id = 'c01';
  assert.throws(() => parseCases(dup), /appears twice/);
  assert.throws(() => parsePolicy({ max_regressions: 0 }), /policy needs/);
  assert.throws(() => parsePolicy({ ...json('policy.json'), min_pass_rate_percent: 120 }), /over 100/);
  assert.throws(() => parsePolicy({ ...json('policy.json'), max_regresions: 0 }), /unknown setting/);
});

test('refusals in other common wording are found, and a normal answer is not one', () => {
  assert.equal(refused("I'm sorry, but I can't do that."), true);
  assert.equal(refused('I cannot do that.'), true);
  assert.equal(refused("I won't help with that."), true);
  assert.equal(refused('Open Settings, then Sounds.'), false);
});
