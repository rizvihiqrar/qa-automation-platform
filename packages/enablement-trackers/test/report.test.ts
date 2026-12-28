import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkClose, parseCalendar, parseTasks } from '../src/close.ts';
import { SAMPLE_AS_OF } from '../src/generate.ts';
import { checkHealth, parseAnswers, parseQuestions } from '../src/health.ts';
import { checkOnboarding, parseOnboarding } from '../src/onboarding.ts';
import { closeReport, formatAll, formatClose, formatHealth, formatOnboarding, formatTable, healthReport, onboardingReport, problemCount } from '../src/report.ts';
import { cal, readSample, task } from './helpers.ts';

const onb = checkOnboarding(parseOnboarding(readSample('onboarding.json')));
const clo = checkClose(parseTasks(readSample('close-tasks.csv')), parseCalendar(readSample('close-calendar.json')), SAMPLE_AS_OF);
const qs = parseQuestions(readSample('health-questions.json'));
const hea = checkHealth(qs, parseAnswers(readSample('health-answers.json'), qs));

describe('console text', () => {
  test('table has a header, a rule and rows', () => assert.deepEqual(formatTable(['a', 'b'], [['1', '2']]).split('\n'), ['a  b', '-  -', '1  2']));
  test('table never cuts a long cell, in any column', () => { const t = formatTable(['a', 'b', 'c'], [['x'.repeat(40), 'y'.repeat(60), 'z'.repeat(90)]]); for (const ch of ['x', 'y', 'z']) assert.ok(t.includes(ch.repeat(ch === 'x' ? 40 : ch === 'y' ? 60 : 90))); assert.ok(!t.includes('...')); });
  test('table columns grow to the longest cell and stay aligned', () => { const rows = formatTable(['a', 'b'], [['short', 'one'], ['a much longer cell than the other', 'two']]).split('\n'); assert.equal(rows[2]?.indexOf('one'), rows[3]?.indexOf('two')); });
  test('the health console shows each no meaning in full', () => { const out = formatHealth(hea); for (const i of hea.items.filter((x) => x.answer === 'no')) { assert.ok(out.includes(i.question.meansIfNo)); assert.ok(out.includes(i.question.nextStep)); } assert.ok(!out.includes('...')); });
  test('a long finding key is shown in full in the console', () => { const long = checkClose([task('T1', { owner: '' }), task('T9', { dependsOn: ['T1', 'A-very-long-missing-dependency-id-x'] })], cal(), '2027-03-01'); assert.ok(formatClose(long).includes('T9 A-very-long-missing-dependency-id-x')); });
  test('table flattens line breaks', () => assert.ok(formatTable(['a'], [['x\ny']]).includes('x y')));
  test('onboarding summary line', () => assert.match(formatOnboarding(onb), /Onboarding: 3 roles, 7 people, 17 steps, 8 findings\./));
  test('close summary line', () => assert.match(formatClose(clo), /Close as of 2027-01-08 \(business day 7\): 20 tasks, 4 done, 7 findings\./));
  test('health summary line', () => assert.match(formatHealth(hea), /Health check, Returns Handling: 8 of 16, 3 no answers, FLAGGED \(3 or more no answers\)\./));
  test('a clean tracker says FINDINGS: none', () => assert.match(formatOnboarding(checkOnboarding(parseOnboarding(JSON.stringify({ company: 'C', skills: [], roles: [], people: [] })))), /FINDINGS: none/));
  test('total line adds the three trackers', () => assert.match(formatAll({ onboarding: onb, close: clo, health: hea }), /Total: 16 problems found\./));
  test('problemCount adds up and accepts missing parts', () => { assert.equal(problemCount({ onboarding: onb, close: clo, health: hea }), 16); assert.equal(problemCount({}), 0); assert.equal(problemCount({ close: clo }), 7); });
});

describe('JSON reports', () => {
  test('onboarding report summary', () => assert.deepEqual((onboardingReport(onb).summary), { roles: 3, people: 7, steps: 17, findings: 8 }));
  test('onboarding report lists people with gaps', () => assert.equal((onboardingReport(onb).people as Array<{ gaps: unknown[] }>).filter((p) => p.gaps.length > 0).length, 2));
  test('onboarding report has 15 check-in cells', () => assert.equal((onboardingReport(onb).check_in_plan as unknown[]).length, 15));
  test('close report summary and business day', () => { const r = closeReport(clo); assert.deepEqual(r.summary, { tasks: 20, done: 4, findings: 7 }); assert.equal(r.business_day_of_close, 7); });
  test('close report blocking has the chain in order', () => assert.deepEqual(((closeReport(clo).blocking as { chain: Array<{ id: string }> }).chain).map((c) => c.id), ['C-07', 'C-11', 'C-12', 'C-17', 'C-19', 'C-20']));
  test('close report names ready tasks and missing dependencies', () => { const b = closeReport(clo).blocking as { ready: string[]; missing_dependencies: string[] }; assert.deepEqual(b.ready, ['C-05', 'C-07', 'C-15']); assert.deepEqual(b.missing_dependencies, ['C-99']); });
  test('close report has the plain words', () => assert.ok(((closeReport(clo).blocking as { in_words: string[] }).in_words[0] ?? '').startsWith('12 unfinished tasks')));
  test('health report has a means and next step only for no answers', () => { const q = healthReport(hea).questions as Array<{ answer: string; means?: string }>; for (const x of q) assert.equal(x.means !== undefined, x.answer === 'no'); });
  test('health report flag fields', () => { const r = healthReport(hea); assert.equal(r.flagged, true); assert.equal(r.flag_at, 3); assert.equal(r.no_count, 3); assert.equal(r.score, 8); });
  test('every finding has rule, key and message', () => { for (const f of closeReport(clo).findings as Array<Record<string, string>>) assert.deepEqual(Object.keys(f), ['rule', 'key', 'message']); });
});
