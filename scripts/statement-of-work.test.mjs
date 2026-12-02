// Keeps the statement of work page true: the scope-change test finds every planted mistake
// and nothing else, the limits are inclusive, and the contract total leaves out any change
// request with a finding. The second half puts each kind of mistake into a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, review, revised, addWorkdays, changeProblem } from './statement-of-work.mjs';

const PAGE = 'docs/program-management/statement-of-work/README.md';

test('the change log is consistent, and the test finds exactly the planted mistakes', () => {
  assert.deepEqual(problems(), []);
  assert.deepEqual(review(load()).map((f) => `${f.kind} ${f.ref}`).sort(), load().seeded.map((s) => `${s.kind} ${s.ref}`).sort());
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/statement-of-work.mjs --write`);
  }
});

test('working days skip the weekend', () => {
  assert.equal(addWorkdays('2026-10-09', 1), '2026-10-12');
  assert.equal(addWorkdays('2026-10-09', 5), '2026-10-16');
  assert.equal(addWorkdays('2026-10-09', 10), '2026-10-23');
  assert.equal(addWorkdays('2026-10-09', 0), '2026-10-09');
  assert.equal(addWorkdays('2026-10-10', 1), '2026-10-12');
});

test('an approver may approve exactly their limit and not a unit more', () => {
  const data = load();
  const cr = (cost, days) => ({ id: 'CR-X', cost, days, status: 'approved', approved_by: 'Project manager', approved_on: '2026-09-11' });
  assert.equal(changeProblem(data, cr(1600, 2)), null);
  assert.equal(changeProblem(data, cr(1601, 2)).kind, 'above-authority');
  assert.equal(changeProblem(data, cr(1600, 3)).kind, 'above-authority');
  assert.equal(changeProblem(data, { ...cr(8000, 10), approved_by: 'Program sponsor' }), null);
  assert.equal(changeProblem(data, { ...cr(8000, 11), approved_by: 'Program sponsor' }).kind, 'above-authority');
});

test('work on the day of approval is fine and work the day before is not', () => {
  const data = load();
  const w = data.work.find((x) => x.id === 'W-03');
  assert.equal(w.date, data.change_requests.find((c) => c.id === 'CR-1').approved_on);
  assert.ok(!review(data).some((f) => f.ref === 'W-03'));
  w.date = '2026-09-10';
  assert.match(review(data).map((f) => f.text).join('\n'), /W-03 \(2026-09-10\).*1 day before CR-1/);
});

test('a pending change request with a cost and a schedule impact is not incomplete, and covers no work', () => {
  const data = load();
  assert.equal(changeProblem(data, data.change_requests.find((c) => c.id === 'CR-3')), null);
  assert.ok(review(data).some((f) => f.kind === 'not-approved' && f.ref === 'W-06'));
});

test('the contract total counts only change requests that are approved, complete and within authority', () => {
  const data = load();
  const total = revised(data);
  assert.deepEqual(total.standing, ['CR-1', 'CR-2', 'CR-4']);
  assert.equal(total.base_cost, 19200);
  assert.equal(total.cost, 19200 + 800 + 4800 + 2400);
  assert.equal(total.days, 24 + 1 + 6 + 3);
  assert.equal(total.end, '2026-10-23');
  // Pending, over-limit and incomplete requests add nothing: CAD 1,600 + 6,400 + 3,200 stay out.
  const page = Object.values(pages(data))[0].revised;
  assert.ok(page.includes('CAD 27,200 and 34 days, ending 2026-10-23'));
  // Putting CR-6 right (a schedule impact of 4 days) lets it count.
  data.change_requests.find((c) => c.id === 'CR-6').days = 4;
  assert.deepEqual(revised(data).standing, ['CR-1', 'CR-2', 'CR-4', 'CR-6']);
  assert.equal(revised(data).cost, 27200 + 3200);
});

test('the page says 5 of 5 caught and no false alarms', () => {
  const page = read(PAGE);
  assert.ok(page.includes('| Caught by the scope-change test | 5 of 5 |'));
  assert.ok(page.includes('| Raised that were not planted | 0 |'));
});

const broken = (change) => {
  const data = load();
  change(data);
  return problems(data).join('\n');
};
const work = (d, id) => d.work.find((w) => w.id === id);
const cr = (d, id) => d.change_requests.find((c) => c.id === id);

const CASES = [
  ['work given a deliverable so it is no longer out of scope', (d) => { work(d, 'W-08').deliverable = 'D1'; }, /the test missed out-of-scope W-08/],
  ['the pending request approved, so its work is no longer flagged', (d) => { Object.assign(cr(d, 'CR-3'), { status: 'approved', approved_by: 'Project manager', approved_on: '2026-09-17' }); }, /the test missed not-approved W-06/],
  ['work moved after the approval', (d) => { work(d, 'W-07').date = '2026-09-28'; }, /the test missed before-approval W-07/],
  ['the approval given by the sponsor', (d) => { cr(d, 'CR-5').approved_by = 'Program sponsor'; }, /the test missed above-authority CR-5/],
  ['the missing schedule impact filled in', (d) => { cr(d, 'CR-6').days = 3; }, /the test missed incomplete CR-6/],
  ['a new unapproved piece of work', (d) => { d.work.push({ id: 'W-15', date: '2026-10-02', what: 'Add a help page', deliverable: null, cr: null }); }, /the test raised out-of-scope W-15, which was not planted/],
  ['a cost removed from an approved request', (d) => { cr(d, 'CR-2').cost = null; }, /the test raised incomplete CR-2/],
  ['an approval date removed', (d) => { cr(d, 'CR-1').approved_on = null; }, /the test raised incomplete CR-1/],
  ['an approver who is not on the list', (d) => { cr(d, 'CR-1').approved_by = 'Intern'; }, /the test raised above-authority CR-1/],
  ['work in a deliverable and under a request', (d) => { work(d, 'W-03').deliverable = 'D1'; }, /W-03: in a deliverable and under a change request/],
  ['an unknown deliverable', (d) => { work(d, 'W-01').deliverable = 'D9'; }, /W-01: unknown deliverable D9/],
  ['an unknown change request', (d) => { work(d, 'W-03').cr = 'CR-9'; }, /W-03: unknown change request CR-9/],
  ['work dated after the contract ends', (d) => { work(d, 'W-14').date = '2026-10-12'; }, /W-14: dated outside the contract period/],
  ['an approval before the request was raised', (d) => { cr(d, 'CR-1').approved_on = '2026-09-01'; }, /CR-1: approved before it was raised/],
  ['a pending request with an approver', (d) => { cr(d, 'CR-3').approved_by = 'Project manager'; }, /CR-3: pending, so it has no approval yet/],
  ['two entries with one id', (d) => { work(d, 'W-02').id = 'W-01'; }, /two entries share an id/],
  ['an end date before the start', (d) => { d.end = '2026-09-01'; }, /the work starts before it ends/],
];

for (const [name, change, expected] of CASES) {
  test(`a deliberate break: ${name}`, () => {
    assert.match(broken(change), expected);
  });
}
