import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { makeFixture, type Fixture } from '../src/fixture.ts';
import { runTests, testSummary } from '../src/runTests.ts';
import { StageError } from '../src/util.ts';
import { ctxOf } from './helpers.ts';

const open: Fixture[] = [];
const fx = (v: Parameters<typeof makeFixture>[0] = 'good'): Fixture => {
  const f = makeFixture(v);
  open.push(f);
  return f;
};
afterEach(() => open.splice(0).forEach((f) => f.cleanup()));

describe('the test stage', () => {
  test('counts the service tests and finds none failing', async () => {
    const f = fx();
    const r = await runTests(ctxOf(f));
    assert.deepEqual(r.stats, { expected: 11, unexpected: 0, flaky: 0, skipped: 0 });
    assert.deepEqual(r.errors, []);
  });
  test('writes results/tests.json in the shape the Release Gate reads', async () => {
    const f = fx();
    const r = await runTests(ctxOf(f));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.work, 'results', 'tests.json'), 'utf8')), r);
  });
  test('a bug in the service shows as failed tests', async () => {
    const f = fx('bug');
    const r = await runTests(ctxOf(f));
    assert.equal(r.stats.unexpected, 2);
    assert.equal(r.stats.expected, 9);
  });
  test('skipped and todo tests are counted as skipped, not as passed', async () => {
    const f = fx();
    fs.rmSync(path.join(f.service, 'test', 'app.test.mjs'));
    fs.writeFileSync(path.join(f.service, 'test', 'x.test.mjs'), "import { test } from 'node:test';\ntest('a', { skip: true }, () => {});\ntest('b', { todo: true }, () => {});\ntest('c', () => {});\n");
    const r = await runTests(ctxOf(f));
    assert.deepEqual(r.stats, { expected: 1, unexpected: 0, flaky: 0, skipped: 2 });
  });
  test('a test file that cannot load is one load error, not a pass', async () => {
    const f = fx('broken-test-file');
    const r = await runTests(ctxOf(f));
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0]!.message, /^broken\.test\.mjs/);
    assert.equal(r.stats.expected, 11);
  });
  test('a service with no test files stops the stage', async () => {
    const f = fx('no-tests');
    await assert.rejects(runTests(ctxOf(f)), StageError);
  });
  test('only files ending .test.mjs are run', async () => {
    const f = fx();
    fs.writeFileSync(path.join(f.service, 'test', 'notes.mjs'), 'throw new Error("not a test");\n');
    assert.equal((await runTests(ctxOf(f))).stats.expected, 11);
  });
  test('the summary line names every count', () => {
    assert.equal(testSummary({ stats: { expected: 3, unexpected: 1, flaky: 0, skipped: 2 }, errors: [] }), '3 passed, 1 failed, 2 skipped');
    assert.match(testSummary({ stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 0 }, errors: [{ message: 'x' }] }), /1 file\(s\) did not load/);
  });
});
