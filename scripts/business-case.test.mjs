// Keeps the business case page true: the base figures are the ones worked by hand
// below, only the expected assumptions change the decision, the turning points are
// real and the sentences written by hand hold. Then each mistake, in a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, base, value, best, sensitivity, turningPoint, atTheStart, money } from './business-case.mjs';

test('the case agrees with its expected decision changes', () => {
  assert.deepEqual(problems(), []);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/business-case.mjs --write`);
  }
});

test('base figures, by hand', () => {
  const data = load();
  // 120 resets x 12 minutes x 40 an hour = 960 a month of agent time.
  // B: 960 x 0.25 - 10 = 230; 230 x 36 - 600 = 7,680; 600 / 230 = 2.6 months.
  // C: 960 x 0.80 - 50 = 718; 718 x 36 - 6000 = 19,848; 6000 / 718 = 8.4 months.
  const [a, b, c] = data.options.map((o) => value(o, base(data)));
  assert.deepEqual(a, { build: 0, monthly: 0, net: 0, payback: null });
  assert.deepEqual([b.monthly, b.net, b.payback], [230, 7680, 3]);
  assert.deepEqual([c.monthly, c.net, c.payback], [718, 19848, 9]);
  assert.equal(best(data, base(data)).id, 'C');
});

test('payback: an exact number of months is not rounded up, and a loss never pays back', () => {
  const data = load();
  const c = data.options[2];
  assert.equal(value(c, { ...base(data), reset_build: 7180 }).payback, 10);
  assert.equal(value(c, { ...base(data), reset_running: 768 }).payback, null);
  assert.equal(value(c, { ...base(data), reset_running: 900 }).payback, null);
});

test('the cheaper option wins a tie, and nothing is chosen over a loss', () => {
  const data = load();
  assert.equal(best(data, { ...base(data), resets: 0, article_running: 0, article_build: 0, reset_running: 0, reset_build: 0 }).id, 'A');
  assert.equal(best(data, { ...base(data), resets: 0 }).id, 'A');
});

test('two assumptions change the decision, both to the help article', () => {
  const flips = sensitivity(load()).filter((s) => s.flips);
  assert.deepEqual(flips.map((s) => [s.id, s.end, s.choice.id]), [['months', 'low', 'B'], ['reset_share', 'low', 'B']]);
});

test('at each turning point the choice differs from one side to the other', () => {
  const data = load();
  // By hand: 488 x months = 5400 gives 11.07; 34,560 x share - 7800 = 7680 gives 0.448.
  assert.ok(Math.abs(turningPoint(data, 'months', 9) - 5400 / 488) < 1e-6);
  assert.ok(Math.abs(turningPoint(data, 'reset_share', 0.4) - 15480 / 34560) < 1e-6);
  for (const s of sensitivity(data).filter((x) => x.flips)) {
    const at = turningPoint(data, s.id, s.to);
    const side = (x) => best(data, { ...base(data), [s.id]: x }).id;
    const step = (s.to - base(data)[s.id]) * 0.001;
    assert.equal(side(at - step), 'C', s.id);
    assert.equal(side(at + step), 'B', s.id);
  }
});

test('the sentence about two wrong guesses together is true', () => {
  const data = load();
  const low = (id) => data.assumptions.find((a) => a.id === id).low;
  assert.ok(read('docs/program-management/business-case/README.md').includes('few resets and a low share together would make option C lose money'));
  assert.ok(value(data.options[2], { ...base(data), resets: low('resets'), reset_share: low('reset_share') }).net < 0);
});

test('money is written with its currency and sign', () => {
  assert.deepEqual([money('CAD', 19848.4), money('CAD', -888), money('CAD', -0.2)], ['CAD 19,848', '-CAD 888', 'CAD 0']);
});

test('with no assumption changing the decision, the page says so', () => {
  const data = load();
  for (const a of data.assumptions) Object.assign(a, { low: a.base, high: a.base });
  assert.match(Object.values(pages(data))[0].turning, /No single assumption changes/);
});

const broken = (change) => {
  const data = load();
  change(data, (id) => data.assumptions.find((a) => a.id === id));
  return problems(data).join('\n');
};

const CASES = [
  ['a repeated assumption', (d) => { d.assumptions.push(structuredClone(d.assumptions[0])); }, /resets: used twice/],
  ['a low above the base', (d, a) => { a('rate').low = 41; }, /rate: needs low, base and high/],
  ['a high under the base', (d, a) => { a('rate').high = 39; }, /rate: needs low, base and high/],
  ['a figure below 0', (d, a) => { a('article_running').low = -1; }, /article_running: needs low/],
  ['a share above 1', (d, a) => { a('reset_share').high = 1.2; }, /reset_share: a share cannot pass 1/],
  ['an option with no risk', (d) => { d.options[2].risk = ''; }, /C: needs its risk/],
  ['an option naming nothing', (d) => { d.options[1].build = 'article_price'; }, /B: build names no assumption \(article_price\)/],
  ['a missing running cost', (d) => { delete d.options[1].running; }, /B: running names no assumption/],
  ['a missing build cost', (d) => { delete d.options[2].build; }, /C: build names no assumption/],
  ['a missing share', (d) => { delete d.options[1].share; }, /B: share names no assumption/],
  ['an empty low', (d, a) => { a('article_running').low = null; }, /article_running: needs low/],
  ['an empty high', (d, a) => { a('rate').high = null; }, /rate: needs low/],
  ['a core assumption removed', (d) => { d.assumptions = d.assumptions.filter((a) => a.id !== 'months'); }, /months: missing/],
  ['no "leave it" option', (d) => { d.options.shift(); }, /the first, and only that one/],
  ['a seeded change that no longer flips', (d, a) => { a('reset_share').low = 0.7; }, /decision changes on "months low"/],
  ['a new flip nobody expected', (d, a) => { a('reset_build').high = 20000; }, /reset_build high/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(change), expected);
  });
}

test('the table names the choice just past the turning point, not the one at the far end', () => {
  const data = load();
  data.assumptions.find((a) => a.id === 'months').low = 2;
  assert.equal(sensitivity(data).find((s) => s.id === 'months' && s.end === 'low').choice.id, 'A');
  const row = Object.values(pages(data))[0].turning.split('\n').find((l) => l.startsWith('| Months'));
  assert.match(row, /\| 11\.1 \| B A better help article \|$/);
});

test('the start cost is said as more, less or the same', () => {
  const cash = (n) => `CAD ${n}`;
  assert.deepEqual([atTheStart(cash, 5400), atTheStart(cash, -5400), atTheStart(cash, 0)], ['for CAD 5400 more at the start', 'for CAD 5400 less at the start', 'for the same cost at the start']);
  const data = load();
  Object.assign(data.assumptions.find((a) => a.id === 'reset_build'), { base: 12000, high: 12000 });
  data.assumptions.find((a) => a.id === 'reset_share').base = 0.4;
  assert.match(Object.values(pages(data))[0].recommendation, /for CAD 11,400 less at the start/);
});
