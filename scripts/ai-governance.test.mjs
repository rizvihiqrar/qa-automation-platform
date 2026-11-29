// Keeps the AI tool assessment true: the first draft is still all there, every
// quoted line of the tool is unchanged, the policy claims no more than its risks
// allow and the page matches the data. The second half puts each kind of mistake
// into a copy and checks it is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, counts, ranked, rating } from './ai-governance.mjs';

test('the assessment agrees with the repo', () => {
  assert.deepEqual(problems(), []);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/ai-governance.mjs --write`);
  }
});

test('the measure: eight risks in the first draft, three found only in the code', () => {
  const c = counts(load());
  assert.deepEqual([c.first, c.missed, c.controlled + c.partly + c.open], [8, 3, 11]);
});

test('risks are ranked by rating, then id', () => {
  const list = ranked(load());
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    assert.ok(rating(a) > rating(b) || (rating(a) === rating(b) && a.id < b.id), `${a.id} before ${b.id}`);
  }
});

const broken = (change) => {
  const data = load();
  change(data, (id) => data.risks.find((r) => r.id === id), (id) => data.policy.find((p) => p.id === id));
  return problems(data).join('\n');
};

const CASES = [
  ['a first-draft risk dropped', (d) => { d.risks = d.risks.filter((r) => r.id !== 'AR-04'); }, /AR-04: in the first draft, missing/],
  ['a first-draft risk reworded', (d, r) => { r('AR-06').risk = 'Generated code leaks the key.'; }, /AR-06: reworded/],
  ['a missed risk passed off as drafted', (d, r) => { r('AR-09').found = 'first draft'; }, /AR-09: found is "first draft"/],
  ['a risk that has been fixed', (d, r) => { r('AR-11').evidence[0].quote = 'models[file] = result.model;'; }, /AR-11: "models\[file\] = result\.model;" is no longer in/],
  ['a control with no evidence', (d, r) => { r('AR-02').evidence = []; }, /AR-02: controlled, so it needs a control and evidence/],
  ['a controlled risk with an action', (d, r) => { r('AR-02').action = 'More.'; }, /AR-02: controlled, so it has no open action/],
  ['an open risk with no action', (d, r) => { delete r('AR-08').action; }, /AR-08: open, so it needs an action/],
  ['a code finding with no line', (d, r) => { r('AR-10').evidence = []; }, /AR-10: found in the code, so it needs the line/],
  ['a rating out of range', (d, r) => { r('AR-01').impact = 4; }, /AR-01: impact must be 1, 2 or 3/],
  ['a risk no rule covers', (d, r, p) => { p('AP-8').risks = ['AR-01']; }, /AR-08: no policy rule covers it/],
  ['a rule claiming to be met', (d, r, p) => { p('AP-4').met = 'yes'; }, /AP-4: marked "yes", but its risks make it "no"/],
  ['a rule with no risk called met', (d) => { d.policy.push({ id: 'AP-9', rule: 'Be careful.', risks: [], met: 'yes' }); }, /AP-9: names no risk/],
  ['a cited test that is gone', (d, r) => { r('AR-07').evidence[1].title = 'generateTests throws on silence'; }, /AR-07: no test titled/],
  ['a rule naming no such risk', (d, r, p) => { p('AP-1').risks.push('AR-99'); }, /AP-1: names a risk that does not exist/],
  ['a fact whose line has gone', (d) => { d.facts[0].source.quote = 'messages: []'; }, /fact "What is sent"/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(change), expected);
  });
}
