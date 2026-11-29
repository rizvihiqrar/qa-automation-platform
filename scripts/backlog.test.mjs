// Keeps the qa-practice-api backlog true: every cited test exists, every quoted
// gap is still open, and the pages match backlog.json. The second half puts each
// kind of mistake into a copy of the data and checks that it is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks, testProblem } from './doc-blocks.mjs';
import { load, problems, pages, priority, score } from './backlog.mjs';

test('the backlog agrees with the repo', () => {
  assert.deepEqual(problems(), []);
});

test('the two pages match the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/backlog.mjs --write`);
  }
});

test('open stories are ordered by score, then id', () => {
  const ordered = priority(load());
  assert.equal(ordered[0].id, 'PA-06');
  assert.equal(score({ value: 3, risk: 2, effort: 2 }), 2.5);
  for (let i = 1; i < ordered.length; i++) {
    const [a, b] = [ordered[i - 1], ordered[i]];
    assert.ok(score(a) > score(b) || (score(a) === score(b) && a.id < b.id), `${a.id} before ${b.id}`);
  }
});

// A copy of the data with one thing wrong.
const broken = (change) => {
  const data = load();
  change(data, (id) => data.stories.find((s) => s.id === id));
  return problems(data).join('\n');
};

const CASES = [
  ['a test that does not exist', (d, s) => { s('PA-01').criteria[0].test.title = 'UP-99 nothing'; }, /PA-01: no test titled "UP-99 nothing"/],
  ['a test file that does not exist', (d, s) => { s('PA-01').criteria[0].test.file = 'packages/nowhere.spec.ts'; }, /does not exist/],
  ['a done story with an untested criterion', (d, s) => { delete s('PA-03').criteria[0].test; }, /PA-03: done, so every criterion needs a passing test/],
  ['a done story missing from the sprint', (d, s) => { s('PA-03').pr = 1; }, /PA-03: done, but #1 is not in/],
  ['a gap that has been closed', (d, s) => { s('PA-08').source.quote = 'This sentence was removed.'; }, /PA-08: "This sentence was removed\." is no longer in/],
  ['an open story citing a passing test', (d, s) => { s('PA-07').criteria[0].test = structuredClone(s('PA-01').criteria[0].test); }, /PA-07: not done, yet a criterion cites a passing test/],
  ['a score out of range', (d, s) => { s('PA-07').value = 5; }, /PA-07: value must be 1, 2 or 3/],
  ['criteria on a blocked story', (d, s) => { s('PA-12').criteria = [{ text: 'Guessed.' }]; }, /PA-12: blocked/],
  ['a repeated id', (d, s) => { s('PA-02').id = 'PA-01'; }, /PA-01: id used twice/],
  ['a story that names no person', (d, s) => { s('PA-02').story = 'Support photos.'; }, /PA-02: story is not written as/],
  ['a story with no benefit', (d, s) => { s('PA-13').story = 'As an account holder, I want privacy.'; }, /PA-13: story is not written as/],
  ['a rewrite without its reason', (d, s) => { delete s('PA-01').rewrite.reason; }, /PA-01: a rewrite needs/],
  ['a pull request outside the window', (d) => { d.review.merged[0].date = '2026-10-01'; }, /#148 is dated outside/],
  ['a carried item that shipped first', (d) => { d.review.carried[0].shipped_in = 148; }, /shipped no later than/],
  ['a lesson whose source changed', (d) => { d.review.learned[0].source.quote = 'Not there.'; }, /review: "Not there\." is no longer in/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(change), expected);
  });
}

test('a test title in a comment, skipped or newly passing is not accepted', () => {
  const file = (text) => () => text;
  const ref = { file: 'x.spec.ts', title: 'OW-1 refuses' };
  assert.match(testProblem(ref, file("// test('OW-1 refuses', ...)\n")), /no test titled/);
  assert.match(testProblem(ref, file("test.skip('OW-1 refuses', async () => {});\n")), /is skipped/);
  const failing = "  test('OW-1 refuses', async () => {\n    test.fail(true, 'gap');\n  });\n";
  assert.match(testProblem(ref, file(failing)), /expected to fail, so it proves a gap/);
  assert.equal(testProblem({ ...ref, expected_to_fail: true }, file(failing)), null);
  const passing = "test('OW-1 refuses', async () => {\n});\ntest('next', async () => {\n  test.fail();\n});\n";
  assert.equal(testProblem(ref, file(passing)), null, 'the next test being marked does not mark this one');
  assert.match(testProblem({ ...ref, expected_to_fail: true }, file(passing)), /no longer expected to fail/);
});

test('a mark anywhere in the body, or on a describe around the test, is seen', () => {
  const ref = { file: 'x.spec.ts', title: 'OW-1 refuses' };
  const check = (lines) => testProblem(ref, () => `${lines.join('\n')}\n`);
  const around = (opening) => [opening, "  test('OW-1 refuses', async () => {", '  });', '});'];
  assert.match(check(around("test.describe.skip('group', () => {")), /is skipped/);
  assert.match(check(around("test.describe.serial.fixme('group', () => {")), /is skipped/);
  assert.equal(check(around("test.describe('group', () => {")), null);
  // A skipped describe that closed before the test says nothing about it.
  assert.equal(check(["test.describe.skip('old', () => {", '});', "test.describe('group', () => {", "  test('OW-1 refuses', async () => {", '  });', '});']), null);
  const body = (line) => ["test('OW-1 refuses', async () => {", '  const a = 1;', '  const b = 2;', '  const c = 3;', line, '});'];
  assert.match(check(body("  test.skip(true, 'later');")), /is skipped/);
  assert.match(check(body('  test.fixme();')), /is skipped/);
  assert.equal(check(body("  test.skip(!process.env.DATABASE_URL, 'needs Postgres');")), null);
  assert.match(check(body("  test.fail(true, 'gap');")), /expected to fail, so it proves a gap/);
  assert.match(check(["test.describe('OW-1 refuses', () => {", '});']), /no test titled/);
});
