// Keeps the account review page true: the warning rules give the answer key's
// caught, missed and false alarm lists, and the page matches the data. The limits
// are then tried on both sides of each boundary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, signals, results, openAt, summary, days } from './account-review.mjs';

test('the histories agree with the answer key', () => {
  assert.deepEqual(problems(), []);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/account-review.mjs --write`);
  }
});

test('3 of 5 escalations are seen coming, 1 warning is false and 2 are too recent', () => {
  const got = results(load());
  assert.deepEqual([got.caught.length, got.missed.length, got.followed.length, got.false_alarms.length, got.too_early.length], [3, 2, 3, 1, 2]);
});

test('the account that declines slowly never raises a warning (the gap the page names)', () => {
  const data = load();
  const f = data.accounts.find((a) => a.id === 'ACC-F');
  assert.ok(f.users.at(-1) < f.users[0] * 0.65, 'it lost more than a third of its users');
  assert.deepEqual(data.reviews.flatMap((_, i) => signals(f, i, data.limits)), []);
});

const limits = load().limits;
const two = (users, tickets, high = [0, 0]) => signals({ users, tickets, high_days: high }, 1, limits);

test('usage: down exactly 20% warns, a little less does not, and a rise never does', () => {
  assert.deepEqual(two([100, 80], [0, 0]), ['usage fell']);
  assert.deepEqual(two([85, 68], [0, 0]), ['usage fell']);
  assert.deepEqual(two([100, 81], [0, 0]), []);
  assert.deepEqual(two([80, 100], [0, 0]), []);
  assert.deepEqual(two([0, 0], [0, 0]), [], 'nobody before and nobody now is not a fall');
});

test('tickets: 6 and double warns; 5 does not, and neither does less than double', () => {
  assert.deepEqual(two([1, 1], [3, 6]), ['tickets jumped']);
  assert.deepEqual(two([1, 1], [2, 5]), []);
  assert.deepEqual(two([1, 1], [4, 7]), []);
});

test('age: 15 days warns and 14 does not, even at the first review', () => {
  assert.deepEqual(two([1, 1], [0, 0], [0, 15]), ['old high-priority ticket']);
  assert.deepEqual(two([1, 1], [0, 0], [0, 14]), []);
  assert.deepEqual(signals({ users: [1], tickets: [9], high_days: [15] }, 0, limits), ['old high-priority ticket']);
});

// One account, one old-ticket warning on 2026-07-01, one escalation on the date given.
function single(date, ends = '2026-11-30') {
  const data = load();
  data.history_ends = ends;
  data.accounts = [{ id: 'X', users: [9, 9, 9, 9, 9, 9], tickets: [0, 0, 0, 0, 0, 0], high_days: [0, 30, 0, 0, 0, 0], escalations: date ? [{ date, closed: null }] : [] }];
  return results(data);
}

test('a warning counts from the day after it to 60 days after it', () => {
  assert.equal(single('2026-07-01').caught.length, 0, 'the same day is not early');
  assert.equal(single('2026-07-02').caught.length, 1);
  assert.equal(single('2026-08-30').caught.length, 1, '60 days');
  assert.equal(single('2026-08-31').caught.length, 0, '61 days');
  assert.deepEqual(single('2026-08-31').false_alarms, ['X 2026-07-01']);
});

test('a warning with no escalation is too early to judge until its 60 days have passed', () => {
  assert.deepEqual(single(null, '2026-08-29').too_early, ['X 2026-07-01']);
  assert.deepEqual(single(null, '2026-08-30').false_alarms, ['X 2026-07-01']);
});

test('an escalation is open on the day it is raised and not on the day it closes', () => {
  const account = { escalations: [{ date: '2026-07-01', closed: '2026-07-09' }] };
  assert.deepEqual(['2026-06-30', '2026-07-01', '2026-07-08', '2026-07-09'].map((d) => openAt(account, d).length), [0, 1, 1, 0]);
});

test('the sentence in the worked review matches its numbers', () => {
  const { worked, accounts, reviews } = load();
  const a = accounts.find((x) => x.id === worked.account);
  const i = reviews.indexOf(worked.review);
  const [e] = openAt(a, worked.review);
  assert.ok(worked.changed.includes(`${days(e.date, worked.review)} days`));
  assert.ok(worked.changed.includes(`from ${a.users[i - 1]} to ${a.users[i]}`));
});

const broken = (change) => {
  const data = load();
  change(data);
  return problems(data).join('\n');
};

const CASES = [
  ['a history with a month missing', (d) => { d.accounts[0].users.pop(); }, /ACC-A: users needs one whole number/],
  ['a count that is not a whole number', (d) => { d.accounts[0].tickets[0] = -1; }, /ACC-A: tickets needs one whole number/],
  ['reviews out of order', (d) => { d.reviews.reverse(); }, /out of order/],
  ['an escalation after the history ends', (d) => { d.accounts[0].escalations[0].date = '2026-12-02'; }, /outside the history/],
  ['an escalation closed before it opened', (d) => { d.accounts[0].escalations[0].closed = '2026-08-01'; }, /closed before it opened/],
  ['a looser usage limit', (d) => { d.limits.usage_drop_percent = 9; }, /missed: the rules give/],
  ['a stricter age limit', (d) => { d.limits.high_open_days = 30; }, /caught: the rules give/],
  ['a worked review of nobody', (d) => { d.worked.account = 'ACC-Z'; }, /unknown account/],
  ['a risk with no owner', (d) => { d.worked.risks[0].owner = ''; }, /needs an owner and an action/],
  ['a risk due before the review', (d) => { d.worked.risks[0].due = '2026-11-01'; }, /due date must be after the review/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(change), expected);
  });
}

test('the result sentence agrees with its counts', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => String(i));
  const text = (a, b, c) => summary({ caught: [], missed: [], followed: list(a), false_alarms: list(b), too_early: list(c) });
  assert.match(text(1, 2, 1), /Of 4 reviews with a warning, 1 was followed by an escalation, 2 were not, and 1 is too recent/);
  assert.match(text(0, 1, 0), /Of 1 review with a warning, 0 were followed by an escalation, 1 was not, and 0 are too recent/);
});

test('the page states the window the script uses', () => {
  const data = load();
  data.window_days = 30;
  assert.match(Object.values(pages(data))[0].window, /by 30 days at most/);
});
