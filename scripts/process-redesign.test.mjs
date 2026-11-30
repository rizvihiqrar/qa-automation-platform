// Keeps the process redesign page true: each cause's share of the hours gives the
// verdict on the page, the model removes only the waits its changes remove, and the
// page matches the data. The second half puts each kind of mistake into a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, shares, redesigned, medianHours, median, hours, FIELDS } from './process-redesign.mjs';

test('the verdicts agree with the tickets', () => {
  assert.deepEqual(problems(), []);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/process-redesign.mjs --write`);
  }
});

test('the four shares add to all the hours, three confirmed and the agent time rejected', () => {
  const data = load();
  const found = shares(data);
  const total = data.tickets.reduce((sum, t) => sum + hours(t), 0);
  assert.ok(Math.abs(found.reduce((sum, s) => sum + s.hours, 0) - total) < 1e-9);
  assert.deepEqual(found.map((s) => s.verdict), ['confirmed', 'confirmed', 'confirmed', 'rejected']);
  assert.equal(found[0].touched, 8);
  assert.equal(found[0].hours, 352);
  assert.equal(found[2].hours, 1920);
});

test('a share exactly at the limit confirms, and a little under rejects', () => {
  const data = load();
  data.tickets = [{ id: 'T', amount: 1, wait_details: 10, agent: 9, wait_approval: 71, wait_payment: 10 }];
  assert.deepEqual(shares(data).map((s) => s.verdict), ['confirmed', 'confirmed', 'confirmed', 'rejected']);
});

test('only a refund under the limit skips the supervisor', () => {
  const data = load();
  const ticket = (amount) => ({ id: 'T', amount, wait_details: 5, agent: 1, wait_approval: 10, wait_payment: 100 });
  assert.equal(redesigned(data, ticket(99), ['N2']).wait_approval, 0);
  assert.equal(redesigned(data, ticket(100), ['N2']).wait_approval, 10);
  assert.deepEqual(redesigned(data, ticket(500)), { ...ticket(500), wait_details: 0, wait_payment: 24 });
});

test('a daily payment run never makes a short wait longer', () => {
  const data = load();
  assert.equal(redesigned(data, { amount: 1, wait_details: 0, agent: 0, wait_approval: 0, wait_payment: 3 }, ['N3']).wait_payment, 3);
});

test('no change leaves the tickets alone; each change alone is no better than all of them', () => {
  const data = load();
  assert.equal(medianHours(data, []), median(data.tickets.map(hours)));
  const all = medianHours(data);
  for (const c of data.changes) {
    assert.ok(medianHours(data, [c.id]) >= all, c.id);
    assert.ok(medianHours(data, [c.id]) <= medianHours(data, []), c.id);
  }
});

test('the sentences about the guess and the result agree with the numbers', () => {
  const data = load();
  assert.ok(shares(data).find((s) => s.id === 'C4').percent < 2, 'the page calls the work a very small part');
  assert.match(Object.values(pages(data))[0].result, /is met in the model/);
  data.outcome.target_hours = 1;
  assert.match(Object.values(pages(data))[0].result, /is not met in the model/);
});

test('every change in the data is one the model knows', () => {
  const data = load();
  for (const c of data.changes) {
    assert.ok(data.tickets.some((t) => FIELDS.some((f) => redesigned(data, t, [c.id])[f] !== t[f])), `${c.id} changes nothing`);
  }
});

const broken = (change) => {
  const data = load();
  change(data);
  return problems(data).join('\n');
};

const CASES = [
  ['no tickets', (d) => { d.tickets = []; }, /no tickets/],
  ['a repeated ticket', (d) => { d.tickets[1].id = 'RF-01'; }, /RF-01: used twice/],
  ['a negative wait', (d) => { d.tickets[0].wait_payment = -1; }, /RF-01: wait_payment must be/],
  ['a wait left out', (d) => { delete d.tickets[0].agent; }, /RF-01: agent must be/],
  ['no cause limit', (d) => { delete d.confirm_at_percent; }, /confirm_at_percent: must be a number/],
  ['no small refund limit', (d) => { delete d.small_refund_below; }, /small_refund_below: must be a number/],
  ['a payment wait that is not a number', (d) => { d.daily_payment_wait_hours = null; }, /daily_payment_wait_hours: must be a number/],
  ['a verdict that no longer holds', (d) => { d.confirm_at_percent = 40; }, /C1: the tickets say rejected/],
  ['a confirmed cause with no change', (d) => { d.changes.shift(); }, /C1: confirmed, so it needs a change/],
  ['a change built on a rejected cause', (d) => { d.changes[0].cause = 'C4'; }, /C4: rejected, so no change/],
  ['a change with no owner', (d) => { d.changes[0].owner = ''; }, /N1: needs an owner/],
  ['a change with nothing to watch', (d) => { delete d.changes[1].watch; }, /N2: needs an owner and something to watch/],
  ['a change for an unknown cause', (d) => { d.changes[0].cause = 'C9'; }, /N1: unknown cause C9/],
  ['a cause counted on an unknown field', (d) => { d.causes[3].field = 'mood'; }, /C4: unknown field mood/],
  ['an outcome with no owner', (d) => { d.outcome.owner = ''; }, /outcome: needs an owner/],
  ['a review date already past', (d) => { d.outcome.review = '2026-11-30'; }, /review date must be after/],
  ['no rule for retiring', (d) => { d.retire = []; }, /retire: say when/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(change), expected);
  });
}
