// Keeps the sprint metrics page true: the two sprints' numbers are the ones worked
// by hand below, and the page matches the data. The second half puts each kind of
// mistake into a copy and checks it is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, metrics, median, forecast, outlook } from './scrum-metrics.mjs';

test('the sprint data is consistent', () => {
  assert.deepEqual(problems(), []);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/scrum-metrics.mjs --write`);
  }
});

test('Sprint 1, by hand: 13 of 21 planned, 1 added, velocity 14, 62%, median 2 days', () => {
  const data = load();
  // Done: SM-01 3, SM-02 5, SM-03 2, SM-05 3 = 13 planned; SM-06 1 added. Days: 2, 6, 1, 3, 1.
  assert.deepEqual(metrics(data, data.sprints[0]), { planned: 21, plannedDone: 13, addedDone: 1, velocity: 14, predictability: 62, cycle: 2, carried: ['SM-04'] });
});

test('Sprint 2, by hand: 18 of 18 planned, velocity 18, 100%, median 5 days', () => {
  const data = load();
  // Done: SM-04 8, SM-07 3, SM-08 5, SM-09 2 = 18. Days: 10, 2, 8, 2.
  assert.deepEqual(metrics(data, data.sprints[1]), { planned: 18, plannedDone: 18, addedDone: 0, velocity: 18, predictability: 100, cycle: 5, carried: ['SM-10'] });
});

test('the forecast rounds up at both velocities', () => {
  assert.deepEqual(forecast(load()), [3, 4]);
  assert.deepEqual(forecast({ ...load(), remaining_points: 54 }), [3, 4]);
  assert.deepEqual(forecast({ ...load(), remaining_points: 55 }), [4, 4]);
});

test('median of an odd list, an even list and none', () => {
  assert.deepEqual([median([6, 1, 2]), median([10, 2, 8, 2]), median([])], [2, 5, null]);
});

test('work finished on the first or last day of a sprint counts in it, a day later does not', () => {
  const data = load();
  const [first] = data.sprints;
  const velocity = (done) => {
    data.items[0].started = '2026-10-05';
    data.items[0].done = done;
    return metrics(data, first).velocity;
  };
  assert.deepEqual(['2026-10-05', '2026-10-16', '2026-10-17'].map(velocity), [14, 14, 11]);
});

const broken = (change) => {
  const data = load();
  change(data);
  return problems(data).join('\n');
};

const CASES = [
  ['a repeated ID', (d) => { d.items[1].id = 'SM-01'; }, /SM-01: used twice/],
  ['an item with no points', (d) => { d.items[0].points = 0; }, /SM-01: points must be/],
  ['work done before it started', (d) => { d.items[0].started = '2026-10-08'; }, /SM-01: done, so it needs a start/],
  ['work done with no start', (d) => { d.items[0].started = null; }, /SM-01: done, so it needs a start/],
  ['an unknown item', (d) => { d.sprints[0].added.push('SM-99'); }, /Sprint 1: no item SM-99/],
  ['an item listed twice', (d) => { d.sprints[0].added.push('SM-01'); }, /Sprint 1: an item is listed twice/],
  ['an empty plan', (d) => { d.sprints[0].planned = []; }, /Sprint 1: nothing planned/],
  ['a sprint that ends before it starts', (d) => { d.sprints[0].end = '2026-10-01'; }, /Sprint 1: must end after/],
  ['overlapping sprints', (d) => { d.sprints[1].start = '2026-10-16'; }, /Sprint 2: starts before/],
  ['unfinished work dropped without a word', (d) => { d.sprints[1].planned.shift(); }, /SM-04: not finished in Sprint 1 and not planned/],
  ['finished work listed in a later sprint', (d) => { d.sprints[1].planned.push('SM-01'); }, /SM-01: listed in Sprint 2, which starts after/],
  ['an item in no sprint', (d) => { d.sprints[1].added = []; }, /SM-10: in no sprint/],
  ['work finished between sprints', (d) => { d.items[0].done = '2026-10-18'; }, /SM-01: finished outside/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(change), expected);
  });
}

// Sprint 2 with nothing finished, then neither sprint.
function unfinished(...sprints) {
  const data = load();
  for (const n of sprints) {
    for (const i of data.items.filter((x) => x.done >= data.sprints[n].start && x.done <= data.sprints[n].end)) i.done = null;
  }
  return data;
}

test('a sprint that finished nothing gives no upper figure and prints no Infinity or null', () => {
  const data = unfinished(1);
  assert.deepEqual(forecast(data), [4, null]);
  assert.match(outlook(data), /At best that is 4 more sprints; a sprint finished nothing/);
  data.items.at(-1).started = null;
  const text = Object.values(Object.values(pages(data))[0]).join('\n');
  assert.doesNotMatch(text, /Infinity|null|undefined|NaN/);
});

test('with nothing finished at all, no forecast is made', () => {
  assert.match(outlook(unfinished(0, 1)), /no forecast can be made/);
});

test('one figure is given when both velocities need the same number of sprints', () => {
  assert.match(outlook({ ...load(), remaining_points: 55 }), /that is 4 more sprints/);
});
