// Keeps the change readiness page true: scores worked from the answers, no figure
// for a small team, a plan that fits the lowest team, and sentences that agree with
// the numbers. The second half puts each kind of mistake into a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, scores, lowest, adoption } from './change-readiness.mjs';

const PAGE = 'docs/program-management/change-readiness/README.md';

test('the rollout data is consistent', () => {
  assert.deepEqual(problems(), []);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/change-readiness.mjs --write`);
  }
});

test('an area score is the mean of its two questions over every answer', () => {
  const data = load();
  data.teams = [{ id: 't', name: 'T', responses: [[1, 2, 3, 3, 4, 4, 5, 5], [3, 4, 5, 5, 2, 2, 1, 1], [2, 3, 4, 4, 3, 3, 3, 3], [2, 3, 4, 4, 3, 3, 3, 3], [2, 3, 4, 4, 3, 3, 3, 3]] }];
  const [t] = scores(data);
  assert.deepEqual(t.areas.map((a) => a.score), [2.5, 4, 3, 3]);
  assert.equal(t.overall, 3.125);
});

test('a team of 4 has no scores anywhere on the page, and a team of 5 does', () => {
  const data = load();
  const small = data.teams.find((t) => t.id === 'escalations');
  assert.equal(small.responses.length, data.smallest_group - 1);
  assert.equal(scores(data).find((t) => t.id === 'escalations').areas, null);
  const row = () => Object.values(pages(data))[0].readiness.split('\n').find((l) => l.startsWith('| Escalations |'));
  assert.equal(row(), '| Escalations | 4 | Not shown | Not shown | Not shown | Not shown | Not shown |');
  small.responses.push(small.responses[0]);
  assert.doesNotMatch(row(), /Not shown/);
});

test('changing a hidden team’s answers changes nothing on the page', () => {
  const data = load();
  const before = pages(data);
  data.teams.at(-1).responses = data.teams.at(-1).responses.map(() => [5, 5, 5, 5, 5, 5, 5, 5]);
  assert.deepEqual(pages(data), before);
});

test('Onboarding is lowest, in know-how and time, and the sentences about the check hold', () => {
  const data = load();
  const low = lowest(data);
  assert.equal(low.team.id, 'onboarding');
  assert.deepEqual([...low.areas].sort(), ['how', 'time']);
  const shown = scores(data).filter((t) => t.areas).sort((a, b) => b.overall - a.overall);
  const used = adoption(data);
  const get = (id) => used.find((t) => t.id === id);
  const page = read(PAGE);
  assert.ok(page.includes('Billing scored highest of the teams shown and adopted least'));
  assert.equal(shown[0].id, 'billing');
  assert.equal([...used].sort((a, b) => a.rates.at(-1) - b.rates.at(-1))[0].id, 'billing');
  assert.ok(data.concerns.some((c) => !c.closed && c.owner === 'Billing lead' && /clicks/.test(c.concern)));
  assert.ok(page.includes('Onboarding scored lowest of the teams shown and passed the line'));
  assert.equal(get('onboarding').flagged, false);
  assert.ok(page.includes('Reopened tickets rose in Onboarding'));
  assert.ok(get('onboarding').reopened.after > get('onboarding').reopened.before);
  assert.ok(get('onboarding').change > 0);
});

test('adoption below the line is flagged and exactly on it is not', () => {
  const data = load();
  const flag = (done) => {
    data.teams[0].weeks[3] = [done, 100];
    return adoption(data)[0].flagged;
  };
  assert.deepEqual([flag(69), flag(70), flag(71)], [true, false, false]);
});

test('a tie is reported and not settled by order', () => {
  const data = load();
  const onboarding = data.teams.find((t) => t.id === 'onboarding');
  data.teams.find((t) => t.id === 'technical').responses = onboarding.responses;
  assert.match(problems(data).join('\n'), /tie for lowest/);
  const level = load();
  level.teams.find((t) => t.id === 'onboarding').responses = Array.from({ length: 5 }, () => [4, 4, 1, 1, 2, 2, 2, 2]);
  assert.match(problems(level).join('\n'), /second and third lowest areas tie/);
  assert.ok(pages(level));
});

test('with every team too small, that is said and nothing crashes', () => {
  const data = load();
  data.smallest_group = 100;
  assert.match(problems(data).join('\n'), /no team has enough answers/);
  assert.ok(pages(data));
});

const broken = (change) => {
  const data = load();
  change(data);
  return problems(data).join('\n');
};

const CASES = [
  ['an answer out of range', (d) => { d.teams[0].responses[0][0] = 6; }, /billing: each response needs/],
  ['an answer left out', (d) => { d.teams[0].responses[0].pop(); }, /billing: each response needs/],
  ['more tickets used than there were', (d) => { d.teams[0].weeks[0] = [81, 80]; }, /billing: four weeks/],
  ['a week with no tickets', (d) => { d.teams[0].weeks[0] = [0, 0]; }, /billing: four weeks/],
  ['a missing week', (d) => { d.teams[0].weeks.pop(); }, /billing: four weeks/],
  ['a survey after go-live', (d) => { d.survey_date = '2026-09-08'; }, /the survey comes before go-live/],
  ['a plan for the wrong area', (d) => { d.plan[0].area = 'why'; }, /plan: Onboarding is lowest in how, time/],
  ['an action with no owner', (d) => { d.plan[0].owner = ''; }, /plan time: needs an owner/],
  ['an action due after go-live', (d) => { d.plan[0].by = '2026-09-07'; }, /plan time: due between/],
  ['a stakeholder told only afterwards', (d) => { d.messages[2].date = '2026-09-08'; }, /account: hears nothing before go-live/],
  ['a message to nobody known', (d) => { d.messages[0].to.push('board'); }, /unknown stakeholder board/],
  ['a message with no sender', (d) => { d.messages[0].owner = ''; }, /message 2026-08-18: needs an owner/],
  ['a team trained too late', (d) => { d.training[3].date = '2026-09-07'; }, /escalations: no training/],
  ['a risk with no action', (d) => { d.risks[0].action = ''; }, /needs an owner and an action/],
  ['a check before go-live', (d) => { d.monitor[0].when = '2026-09-01'; }, /needs an owner and a date after go-live/],
  ['a concern from nobody known', (d) => { d.concerns[0].from = 'board'; }, /CN-1: unknown stakeholder/],
  ['a concern with no owner', (d) => { d.concerns[0].owner = ''; }, /CN-1: needs an owner/],
  ['a concern closed with no answer', (d) => { delete d.concerns[0].answer; }, /CN-1: closed, so/],
  ['a concern closed before it was raised', (d) => { d.concerns[0].closed = '2026-08-01'; }, /CN-1: closed, so/],
  ['a concern closed after the check', (d) => { d.concerns[0].closed = '2026-10-06'; }, /CN-1: closed, so/],
  ['an open concern with no next date', (d) => { delete d.concerns[3].next; }, /CN-4: open, so/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(change), expected);
  });
}

test('each adoption row adds up, and a team just under the line never reads as on it', () => {
  const data = load();
  for (const t of adoption(data)) assert.equal(t.change, t.shown.at(-1) - t.shown[0], t.id);
  assert.deepEqual([adoption(data)[0].shown, adoption(data)[0].change], [[12, 25, 46, 58], 46]);
  data.teams[0].weeks[3] = [696, 1000];
  const row = Object.values(pages(data))[0].usage.split('\n').find((l) => l.startsWith('| Billing |'));
  assert.match(row, /\| 69% \|.*Not adopting/);
});

test('the page says the raw answers are public only because they are invented', () => {
  assert.match(read(PAGE), /only because they are invented/);
});
