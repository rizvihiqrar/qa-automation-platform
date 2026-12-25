// The Workbench Release Gate app (iqrar-rizvi/workbench) promises the same rules as this package.
// This runs the shared cases (test/contract/gate-cases.json) through the real adapters and decide().
// The app runs the same file in its own tests, and its CI compares its copy with this one, so a rule changed on
// one side fails on the other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fromPlaywright, fromK6, fromCheck } from '../src/adapters.js';
import { decide } from '../src/gate.js';

const shared = JSON.parse(fs.readFileSync(new URL('./contract/gate-cases.json', import.meta.url), 'utf8'));
const policyFile = JSON.parse(fs.readFileSync(new URL('../gate.policy.json', import.meta.url), 'utf8'));

// How each reason reads in this package's own words.
const REASON = { failed: /failed test\(s\), limit/, flaky: /flaky test\(s\), limit/, zero: /no tests ran/, missing: /has no result/ };

// One case becomes the tool outputs this package reads. A check that "did not run" simply has no result.
function resultsFor(c) {
  const results = [];
  if (c.smoke) {
    const { ran, failed, flaky } = c.smoke;
    results.push(fromPlaywright('smoke', { stats: { expected: ran - failed - flaky, unexpected: failed, flaky, skipped: 0 }, errors: [] }));
  }
  if (c.contract !== 'none') results.push(fromCheck('contract', { passed: c.contract === 'pass', summary: c.contract }));
  if (c.perf !== 'none') results.push(fromK6('perf', { metrics: { http_req_duration: { thresholds: { 'p(95)<500': { ok: c.perf === 'pass' } } } } }));
  return results;
}

for (const c of shared.cases) {
  test(`shared case: ${c.name}`, () => {
    const policy = { requiredChecks: shared.checks, maxFailedTests: c.limits.failed, maxFlakyTests: c.limits.flaky };
    const out = decide(policy, resultsFor(c));
    assert.equal(out.decision === 'go', c.go, `decision: ${out.reasons.join(' | ')}`);
    assert.deepEqual(out.checks.filter((x) => x.status !== 'pass').map((x) => x.name).sort(), c.blocks);
    // Not only that smoke blocks, but why: the rule that fires must be the one the case names.
    const why = out.reasons.filter((r) => r.startsWith('smoke') || r.includes('"smoke"')).join(' | ');
    const seen = Object.entries(REASON).filter(([, re]) => re.test(why)).map(([k]) => k).sort();
    assert.deepEqual(seen, [...c.smokeBecause].sort(), why);
  });
}

test('the shared cases cover each way a check can block, and both sides of each limit', () => {
  const has = (f) => shared.cases.some(f);
  assert.ok(has((c) => c.smoke && c.smoke.failed === c.limits.failed && c.go), 'failed equal to the limit');
  assert.ok(has((c) => c.smoke && c.smoke.failed === c.limits.failed + 1 && !c.go), 'failed one over the limit');
  assert.ok(has((c) => c.smoke && c.smoke.flaky === c.limits.flaky && c.smoke.flaky > 0 && c.go), 'flaky equal to the limit');
  assert.ok(has((c) => c.smoke && c.smoke.flaky === c.limits.flaky + 1 && !c.go), 'flaky one over the limit');
  for (const why of ['failed', 'flaky', 'zero', 'missing']) assert.ok(has((c) => c.smokeBecause.includes(why)), `a case blocks smoke because of ${why}`);
  const names = shared.cases.map((c) => c.name);
  assert.equal(new Set(names).size, names.length, 'case names are unique');
  assert.ok(shared.cases.some((c) => c.go) && shared.cases.some((c) => !c.go));
  for (const check of shared.checks) assert.ok(shared.cases.some((c) => c.blocks.includes(check)), `a case blocks on ${check}`);
});

test('the usual policy in the shared file is the one this package ships', () => {
  assert.deepEqual({ failed: policyFile.maxFailedTests, flaky: policyFile.maxFlakyTests }, shared.usualPolicy);
});
