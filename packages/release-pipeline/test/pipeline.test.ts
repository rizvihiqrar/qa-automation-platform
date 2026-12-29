import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { readCurrent } from '../src/deploy.ts';
import { makeFixture, type Fixture, type Variant } from '../src/fixture.ts';
import { formatPipeline, runPipeline, type PipelineResult } from '../src/pipeline.ts';
import { ctxOf } from './helpers.ts';

const open: Fixture[] = [];
async function go(variant: Variant): Promise<{ f: Fixture; r: PipelineResult }> {
  const f = makeFixture(variant);
  open.push(f);
  return { f, r: await runPipeline(ctxOf(f), f.target) };
}
afterEach(() => open.splice(0).forEach((f) => f.cleanup()));
const status = (r: PipelineResult): string => r.stages.map((s) => `${s.stage}:${s.status}`).join(' ');

describe('the pipeline', () => {
  test('releases a good service through all five stages in order', async () => {
    const { f, r } = await go('good');
    assert.equal(status(r), 'build:PASS test:PASS scan:PASS gate:PASS deploy:PASS');
    assert.equal(r.deployed?.version, '1.4.0');
    assert.equal(readCurrent(f.target)?.version, '1.4.0');
  });
  test('a failing test stops the release at the gate, and nothing is deployed', async () => {
    const { f, r } = await go('bug');
    assert.equal(status(r), 'build:PASS test:FAIL scan:PASS gate:FAIL deploy:SKIP');
    assert.equal(r.deployed, null);
    assert.ok(!fs.existsSync(f.target));
    assert.match(r.stages[3]!.detail, /NO-GO for 1\.4\.0: service-tests: 2 failed test\(s\), limit is 0/);
  });
  test('a leaked key stops the release at the gate', async () => {
    const { f, r } = await go('secret');
    assert.equal(status(r), 'build:PASS test:PASS scan:FAIL gate:FAIL deploy:SKIP');
    assert.ok(!fs.existsSync(f.target));
  });
  test('a library import stops the release at the gate (and the tests still pass until the library is needed)', async () => {
    const { r } = await go('import');
    assert.equal(r.stages.find((s) => s.stage === 'scan')?.status, 'FAIL');
    assert.equal(r.stages.find((s) => s.stage === 'deploy')?.status, 'SKIP');
  });
  test('a bad version stops at the build and skips everything after it', async () => {
    const { r } = await go('bad-version');
    assert.equal(status(r), 'build:FAIL test:SKIP scan:SKIP gate:SKIP deploy:SKIP');
    assert.match(r.stages[0]!.detail, /not a version like 1\.4\.0/);
  });
  test('a service with no tests is a failed test stage, and the gate has nothing to decide on', async () => {
    const { r } = await go('no-tests');
    assert.equal(status(r), 'build:PASS test:FAIL scan:PASS gate:FAIL deploy:SKIP');
  });
  test('a test file that does not load fails the test stage and the gate', async () => {
    const { r } = await go('broken-test-file');
    assert.equal(status(r), 'build:PASS test:FAIL scan:PASS gate:FAIL deploy:SKIP');
  });
  test('a failing test does not hide a failing scan: both are reported', async () => {
    const f = makeFixture('bug');
    open.push(f);
    fs.appendFileSync(path.join(f.service, 'app.mjs'), "\nconst deployKey = 'AKIAIOSFODNN7EXAMPLE';\n");
    const r = await runPipeline(ctxOf(f), f.target);
    assert.equal(status(r), 'build:PASS test:FAIL scan:FAIL gate:FAIL deploy:SKIP');
    assert.equal(r.verdict?.reasons.length, 2);
  });
  test('the same version again builds and passes the gate but the deploy is refused, and the live release is untouched', async () => {
    const { f } = await go('good');
    const again = await runPipeline(ctxOf(f), f.target);
    assert.equal(status(again), 'build:PASS test:PASS scan:PASS gate:PASS deploy:FAIL');
    assert.match(again.stages[4]!.detail, /already deployed/);
    assert.equal(readCurrent(f.target)?.version, '1.4.0');
  });
  test('a second version goes live and remembers the first', async () => {
    const { f } = await go('good');
    fs.writeFileSync(path.join(f.service, 'VERSION'), '1.4.1\n');
    const r = await runPipeline(ctxOf(f), f.target);
    assert.match(r.stages[4]!.detail, /1\.4\.1 is live \(was 1\.4\.0\)/);
  });
  test('a smoke test that fails fails the deploy stage and rolls back', async () => {
    const f = makeFixture('good');
    open.push(f);
    const r = await runPipeline(ctxOf(f), f.target, async () => {
      throw new Error('boom');
    });
    assert.equal(r.stages[4]?.status, 'FAIL');
    assert.match(r.stages[4]!.detail, /smoke test failed \(boom\)/);
    assert.equal(readCurrent(f.target), null);
  });
});

describe('results from an earlier run', () => {
  test('never count: a service whose tests were removed fails, even after a passing run in the same work folder', async () => {
    const { f } = await go('good');
    fs.rmSync(path.join(f.service, 'test'), { recursive: true });
    fs.writeFileSync(path.join(f.service, 'VERSION'), '1.4.1\n');
    const r = await runPipeline(ctxOf(f), f.target);
    assert.equal(status(r), 'build:PASS test:FAIL scan:PASS gate:FAIL deploy:SKIP');
    assert.equal(readCurrent(f.target)?.version, '1.4.0');
  });
  test('each stage removes its own old result before it runs', async () => {
    const f = makeFixture('good');
    open.push(f);
    await runPipeline(ctxOf(f), f.target);
    const results = path.join(f.work, 'results');
    assert.deepEqual(fs.readdirSync(results).sort(), ['gate.json', 'gate.md', 'scan.json', 'tests.json']);
    const { build } = await import('../src/build.ts');
    build(ctxOf(f));
    assert.ok(!fs.existsSync(results), 'a new build clears every old result');
  });
});

describe('formatPipeline', () => {
  test('prints one line per stage and a closing line with the count', async () => {
    const { r } = await go('good');
    const lines = formatPipeline(r).split('\n');
    assert.equal(lines.length, 6);
    assert.equal(lines.at(-1), 'Released 1.4.0: 5 of 5 stages passed');
    assert.match(lines[0]!, /^PASS build /);
  });
  test('says Not released when it did not deploy', async () => {
    const { r } = await go('bug');
    assert.equal(formatPipeline(r).split('\n').at(-1), 'Not released: 2 of 5 stages passed');
  });
});
