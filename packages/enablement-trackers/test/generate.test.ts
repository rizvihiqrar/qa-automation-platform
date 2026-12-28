import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { checkClose, parseCalendar, parseTasks } from '../src/close.ts';
import { generateSample, problemCount, SAMPLE_AS_OF } from '../src/generate.ts';
import { checkHealth, parseAnswers, parseQuestions } from '../src/health.ts';
import { checkOnboarding, parseOnboarding } from '../src/onboarding.ts';
import { PKG, readSample, s } from './helpers.ts';

function findingsFor(files: Record<string, string>): Array<{ tracker: string; rule: string; key: string }> {
  const out: Array<{ tracker: string; rule: string; key: string }> = [];
  for (const f of checkOnboarding(parseOnboarding(files['onboarding.json'] as string)).findings) out.push({ tracker: 'onboarding', rule: f.rule, key: f.key });
  const close = checkClose(parseTasks(files['close-tasks.csv'] as string), parseCalendar(files['close-calendar.json'] as string), SAMPLE_AS_OF);
  for (const f of close.findings) out.push({ tracker: 'close', rule: f.rule, key: f.key });
  const questions = parseQuestions(files['health-questions.json'] as string);
  for (const name of ['health-answers.json', 'health-answers-boundary.json']) for (const f of checkHealth(questions, parseAnswers(files[name] as string, questions)).findings) out.push({ tracker: 'health', rule: f.rule, key: f.key });
  return out;
}
const id = (x: { tracker: string; rule?: string; expect?: string; key: string }): string => `${x.tracker}|${x.rule ?? x.expect}|${x.key}`;

describe('the seeded problems', () => {
  for (const seed of [7, 1, 2, 99, 123456]) {
    test(`seed ${seed}: the checks find exactly the seeded problems and nothing else`, () => {
      const { files, seeded } = generateSample(seed);
      const found = findingsFor(files).map(id).sort();
      const expected = seeded.filter((x) => x.kind === 'problem').map(id).sort();
      assert.deepEqual(found, expected);
    });
    test(`seed ${seed}: no boundary case is flagged`, () => {
      const { files, seeded } = generateSample(seed);
      const found = new Set(findingsFor(files).map(id));
      for (const b of seeded.filter((x) => x.kind === 'boundary')) assert.ok(!found.has(id(b)), `${b.key} was flagged`);
    });
  }
  test('16 problems and 4 boundary cases', () => { const { seeded } = generateSample(); assert.equal(problemCount(seeded), 16); assert.equal(seeded.length - problemCount(seeded), 4); });
  test('between 15 and 20 problems across the three trackers', () => { const n = problemCount(generateSample().seeded); assert.ok(n >= 15 && n <= 20); });
  test('every tracker has a problem and a boundary case', () => { const { seeded } = generateSample(); for (const t of ['onboarding', 'close', 'health']) for (const k of ['problem', 'boundary']) assert.ok(seeded.some((x) => x.tracker === t && x.kind === k), `${t} ${k}`); });
  test('seeded keys are unique', () => { const keys = generateSample().seeded.map(id); assert.equal(new Set(keys).size, keys.length); });
  test('every seeded problem has a reason in words', () => { for (const x of generateSample().seeded) assert.ok(x.what.length > 10); });
  test('the checked-in seeded list is what the generator makes', () => assert.deepEqual(JSON.parse(fs.readFileSync(path.join(PKG, 'examples', 'seeded-problems.json'), 'utf8')), generateSample().seeded));
});

describe('the generator', () => {
  test('the same seed gives the same bytes', () => assert.deepEqual(generateSample(5), generateSample(5)));
  test('different seeds change the names', () => assert.notEqual(generateSample(1).files['onboarding.json'], generateSample(2).files['onboarding.json']));
  test('different seeds change the row order of the tasks', () => assert.notEqual(generateSample(1).files['close-tasks.csv'], generateSample(2).files['close-tasks.csv']));
  test('the seed never changes the seeded problems', () => assert.deepEqual(generateSample(1).seeded, generateSample(2).seeded));
  for (const name of ['onboarding.json', 'close-tasks.csv', 'close-calendar.json', 'health-questions.json', 'health-answers.json', 'health-answers-boundary.json']) {
    test(`the checked-in ${name} is what the generator makes, byte for byte`, () => assert.ok(Buffer.from(readSample(name)).equals(Buffer.from(generateSample().files[name] as string))));
    test(`${name} uses LF line endings only and ends with a newline`, () => { const t = generateSample().files[name] as string; assert.ok(!t.includes('\r')); assert.ok(t.endsWith('\n')); });
  }
  test('the checked-in sample files have no CR bytes on disk', () => { for (const f of fs.readdirSync(s(''))) assert.ok(!fs.readFileSync(s(f)).includes(13), f); });
  test('the sample company and names are invented: no real company or product', () => { const all = Object.values(generateSample().files).join('\n'); assert.doesNotMatch(all, /planted|SAP|Oracle|NetSuite|QuickBooks|Workday|Google|Microsoft|Amazon/); });
  test('the sample close has a weekend and two holidays in it', () => { const cal = parseCalendar(generateSample().files['close-calendar.json'] as string); assert.equal(cal.holidays.length, 2); assert.equal(cal.closeStart, '2026-12-29'); });
  test('the sample has 20 tasks, 3 roles, 7 people and 8 questions', () => {
    const f = generateSample().files;
    assert.equal(parseTasks(f['close-tasks.csv'] as string).length, 20);
    const o = parseOnboarding(f['onboarding.json'] as string);
    assert.equal(o.roles.length, 3); assert.equal(o.people.length, 7);
    assert.equal(parseQuestions(f['health-questions.json'] as string).length, 8);
  });
});
