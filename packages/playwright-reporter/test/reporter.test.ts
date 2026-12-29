import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Analysis } from '../src/analyze.ts';
import { readHistory } from '../src/reporter.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(dirname(createRequire(import.meta.url).resolve('@playwright/test/package.json')), 'cli.js');

// Runs the fixture suite for real with the reporter and returns what it wrote.
function run(dir: string, env: Record<string, string> = {}): Analysis {
  const r = spawnSync(process.execPath, [cli, 'test', '-c', 'run.config.ts'], { cwd: join(root, 'fixtures'), encoding: 'utf8', env: { ...process.env, REPORT_DIR: dir, ...env } });
  assert.notEqual(r.status, null, r.stderr);
  return JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
}

test('a real Playwright run is read correctly: counts, flaky, grouped failures, slow tests', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pwr-'));
  const a = run(dir);
  assert.deepEqual([a.totals.total, a.totals.passed, a.totals.failed, a.totals.flaky, a.totals.skipped], [8, 3, 3, 1, 1]);
  assert.equal(a.verdict, 'fail');
  assert.deepEqual(a.failures.map((g) => g.count), [2, 1]); // two matching assertions, one timeout
  assert.match(a.failures[0]!.tests.join(), /shipping matches the basket/);
  assert.deepEqual(a.flaky.map((f) => f.id), ['checkout.fixture.ts › applies a discount code']);
  assert.equal(a.slowest[0]!.id, 'checkout.fixture.ts › payment page opens');
  assert.ok(a.slowest.some((s) => s.slow));
  assert.equal(a.trend, null);
  const html = readFileSync(join(dir, 'report.html'), 'utf8');
  assert.match(html, /Verdict: Fail/);
  assert.match(html, /2 tests with this cause/);
});

test('a second run in the same folder is compared with the first, and the history grows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pwr-'));
  run(dir, { REPORT_NOW: '2026-01-01T00:00:00.000Z' });
  const b = run(dir, { RETRIES: '0', REPORT_NOW: '2026-01-02T00:00:00.000Z' }); // no retries: the flaky test now fails
  assert.equal(b.totals.failed, 4);
  assert.equal(b.trend!.failedDelta, 1);
  assert.deepEqual(b.trend!.newlyFailing, ['checkout.fixture.ts › applies a discount code']);
  assert.equal(b.trend!.previousAt, '2026-01-01T00:00:00.000Z');
  const history = readHistory(join(dir, 'history.json'));
  assert.deepEqual(history.map((h) => h.at), ['2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z']);
});

test('a history file that is not valid is replaced, not trusted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pwr-'));
  writeFileSync(join(dir, 'history.json'), '{ not json');
  assert.equal(readHistory(join(dir, 'history.json')).length, 0);
  const a = run(dir);
  assert.equal(a.trend, null);
  assert.equal(readHistory(join(dir, 'history.json')).length, 1);
});

test('a folder with no history file has an empty history', () => {
  assert.deepEqual(readHistory(join(tmpdir(), 'pwr-does-not-exist', 'history.json')), []);
});
