import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import type { Fixture } from '../src/fixture.ts';
import { decideRelease, POLICY_FILE } from '../src/gate.ts';
import { runTests } from '../src/runTests.ts';
import { scan } from '../src/scan.ts';
import { StageError } from '../src/util.ts';
import { built, ctxOf, gated, readText } from './helpers.ts';

const open: Fixture[] = [];
const keep = (f: Fixture): Fixture => {
  open.push(f);
  return f;
};
afterEach(() => open.splice(0).forEach((f) => f.cleanup()));

describe('the Release Gate step', () => {
  test('says go for a good build and records the build it is about', async () => {
    const f = keep(await gated());
    const v = JSON.parse(readText(path.join(f.work, 'results', 'gate.json'))) as { decision: string; version: string; checksum: string };
    const m = JSON.parse(readText(path.join(f.work, 'dist', 'manifest.json'))) as { checksum: string };
    assert.equal(v.decision, 'go');
    assert.equal(v.version, '1.4.0');
    assert.equal(v.checksum, m.checksum);
  });
  test('writes the markdown summary the workflow adds to the job page', async () => {
    const f = keep(await gated());
    assert.match(readText(path.join(f.work, 'results', 'gate.md')), /## Release gate for 1\.4\.0: ✅ GO/);
  });
  test('says no-go when a test fails, using the real gate limit', async () => {
    const f = keep(await gated('bug'));
    const v = JSON.parse(readText(path.join(f.work, 'results', 'gate.json'))) as { decision: string; reasons: string[] };
    assert.equal(v.decision, 'no-go');
    assert.deepEqual(v.reasons, ['service-tests: 2 failed test(s), limit is 0']);
  });
  test('says no-go when the scan fails, naming the rule', async () => {
    const f = keep(await gated('secret'));
    const v = JSON.parse(readText(path.join(f.work, 'results', 'gate.json'))) as { decision: string; reasons: string[] };
    assert.equal(v.decision, 'no-go');
    assert.match(v.reasons.join(' '), /scan: SC-1 app\.mjs: AWS access key id/);
  });
  test('says no-go when a test file did not load', async () => {
    const f = keep(await gated('broken-test-file'));
    const v = JSON.parse(readText(path.join(f.work, 'results', 'gate.json'))) as { decision: string; reasons: string[] };
    assert.equal(v.decision, 'no-go');
    assert.match(v.reasons.join(' '), /failed to load/);
  });
  test('fails both checks at once and lists both reasons', async () => {
    const f = keep(built('bug'));
    fs.appendFileSync(path.join(f.work, 'dist', 'app.mjs'), "\nconst k = 'AKIAIOSFODNN7EXAMPLE';\n");
    await runTests(ctxOf(f));
    scan(ctxOf(f));
    const v = await decideRelease(ctxOf(f));
    assert.equal(v.reasons.length, 2);
  });
  test('cannot decide without test and scan results, and says what to run first', async () => {
    const f = keep(built());
    await assert.rejects(decideRelease(ctxOf(f)), (e: unknown) => e instanceof StageError && /run the test and scan stages first/.test(e.message));
  });
  test('a policy that requires a check nobody ran is a no-go', async () => {
    const f = keep(await gated());
    const policy = path.join(f.root, 'policy.json');
    fs.writeFileSync(policy, JSON.stringify({ requiredChecks: ['service-tests', 'scan', 'performance'], maxFailedTests: 0, maxFlakyTests: 0 }));
    const v = await decideRelease(ctxOf(f), policy);
    assert.equal(v.decision, 'no-go');
    assert.match(v.reasons.join(' '), /Required check "performance" has no result/);
  });
  test('a looser policy can let a failing test through, so the limits really come from the policy file', async () => {
    const f = keep(await gated('bug'));
    const policy = path.join(f.root, 'policy.json');
    fs.writeFileSync(policy, JSON.stringify({ requiredChecks: ['service-tests', 'scan'], maxFailedTests: 5, maxFlakyTests: 0 }));
    assert.equal((await decideRelease(ctxOf(f), policy)).decision, 'go');
  });
  test('the shipped policy requires the two checks this pipeline produces and allows no failures', () => {
    const p = JSON.parse(readText(POLICY_FILE)) as { requiredChecks: string[]; maxFailedTests: number; maxFlakyTests: number };
    assert.deepEqual(p, { requiredChecks: ['service-tests', 'scan'], maxFailedTests: 0, maxFlakyTests: 0 });
  });
  test('a policy file that is missing is a stage error', async () => {
    const f = keep(await gated());
    await assert.rejects(decideRelease(ctxOf(f), path.join(os.tmpdir(), 'no-such-policy.json')), StageError);
  });
});
