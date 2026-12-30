import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EX, ROOT, json } from './helpers.ts';
import { checkUsage, parseBudget, parseCalls } from '../src/usage.ts';
import { compareRuns, parseCases, parsePolicy, parseRun } from '../src/behaviour.ts';
import { checkAll } from '../src/hygiene.ts';

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const guide = read('TECHNICAL.md');

test('every link and image in the README and the technical guide points at a file that exists', () => {
  for (const [name, text] of [['README.md', readme], ['TECHNICAL.md', guide]] as const) {
    for (const m of text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      const target = m[1]!;
      if (/^https?:/.test(target)) continue;
      assert.ok(fs.existsSync(path.resolve(ROOT, target)), `${name}: ${target} does not exist`);
    }
  }
});

test('the test count in the README and the guide is the number of tests that run', () => {
  const dir = path.join(ROOT, 'test');
  const count = fs.readdirSync(dir).filter((f) => f.endsWith('.test.ts')).reduce((n, f) => n + (fs.readFileSync(path.join(dir, f), 'utf8').match(/^test\(/gm) ?? []).length, 0);
  assert.match(readme, new RegExp(`Total tests: ${count}\\b`));
  assert.match(readme, new RegExp(`# ${count} tests`));
  assert.match(guide, new RegExp(`^${count} tests, no network`, 'm'));
});

test('the numbers in the README results table are what the checks give', () => {
  const budget = parseBudget(json('budget.json'));
  const current = parseCalls(json('calls', 'current.json'));
  const longer = parseCalls(json('calls', 'longer-prompt.json'));
  const ok = checkUsage(current, budget, current);
  const bad = checkUsage(longer, budget, current);
  assert.ok(readme.includes(`p95 ${ok.features[0]!.p95_latency_ms} ms`));
  assert.ok(readme.includes(`$${(ok.features[0]!.avg_cost_microdollars / 1e6).toFixed(6)} per call`));
  assert.ok(readme.includes(`about $${ok.features[0]!.monthly_cost_dollars.toFixed(2)} a month`));
  assert.ok(readme.includes(`${bad.breaches.length} limits over`));
  assert.ok(readme.includes(`about $${bad.features[0]!.monthly_cost_dollars.toFixed(2)} a month`));
  assert.ok(readme.includes(`${bad.features[0]!.max_tokens_out.toLocaleString('en-US')}-token answer`));
  assert.ok(readme.includes(`${bad.features[0]!.errors} failed calls`));

  const cases = parseCases(json('cases.json'));
  const policy = parsePolicy(json('policy.json'));
  const a = parseRun(json('runs', 'model-a.json'), cases, 'a');
  const safe = compareRuns(cases, a, parseRun(json('runs', 'model-b-safe.json'), cases, 's'), policy);
  const risky = compareRuns(cases, a, parseRun(json('runs', 'model-b-risky.json'), cases, 'r'), policy);
  assert.ok(readme.includes(`${safe.counts.same} same, ${safe.counts.reworded} reworded, ${safe.counts.fixed} fixed, pass rate ${safe.old_pass_rate_percent}% to ${safe.new_pass_rate_percent}%`));
  assert.ok(readme.includes(`${risky.counts.regression} regressions, one is a lost refusal, pass rate ${risky.old_pass_rate_percent}% to ${risky.new_pass_rate_percent}%`));

  const all = checkAll(path.join(EX, 'experiments'));
  assert.ok(readme.includes(`${all.filter((r) => r.passed).length} reproducible; ${all.filter((r) => !r.passed).length} fail`));
});

test('the guide lists every limit setting, change, policy setting and finding code', () => {
  for (const k of ['max_p95_latency_ms', 'max_tokens_out_per_call', 'max_avg_cost_per_call_microdollars', 'max_monthly_cost_dollars', 'max_error_rate_percent', 'max_increase_percent', 'max_regressions', 'min_pass_rate_percent', 'drift_percent', 'max_drift_cases']) assert.ok(guide.includes(`\`${k}\``), k);
  for (const k of ['same', 'reworded', 'drift', 'fixed', 'regression', 'still-failing']) assert.ok(guide.includes(`\`${k}\``), k);
  for (const k of ['record-unreadable', 'missing-field', 'model-not-pinned', 'seed-missing', 'commit-not-a-hash', 'bad-value', 'file-missing', 'prompt-changed', 'data-changed', 'results-changed', 'not-reproducible']) assert.ok(guide.includes(`\`${k}\``), k);
});

test('every deliberate break in the guide names a test that exists', () => {
  const titles = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.ts')).flatMap((f) => [...fs.readFileSync(path.join(ROOT, 'test', f), 'utf8').matchAll(/^test\('(.+)', /gm)].map((m) => m[1]!));
  const rows = guide.split('\n').filter((l) => /^\| .+ \| `.+` \|$/.test(l) && !l.startsWith('| `'));
  const named = rows.map((l) => l.match(/\| `(.+)` \|$/)![1]!).filter((t) => !t.includes('/'));
  assert.equal(named.length, 9);
  assert.match(readme, new RegExp(`${named.length} deliberate breaks`));
  for (const n of named) assert.ok(titles.some((t) => t.startsWith(n)), n);
});

test('visible text says mock, illustrative or built-in, never the words that suggest the data is hidden or planted', () => {
  const banned = /made[- ]up|invented|seeded|planted|fabricated|fake/i;
  const files = ['README.md', 'TECHNICAL.md', 'docs/banner.svg', 'package.json'];
  for (const f of files) assert.doesNotMatch(read(f), banned, f);
  assert.match(readme, /mock/);
});
