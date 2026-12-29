// Runs the fixture suite (3 passing, 2 failing alike, 1 timeout, 1 flaky, 1 skipped) with the
// reporter and prints what it wrote. No browser is opened.
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Analysis } from './analyze.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(dirname(createRequire(import.meta.url).resolve('@playwright/test/package.json')), 'cli.js');
const out = join(root, 'output', 'demo');
rmSync(out, { recursive: true, force: true });
const r = spawnSync(process.execPath, [cli, 'test', '-c', 'run.config.ts'], { cwd: join(root, 'fixtures'), stdio: 'ignore', env: { ...process.env, REPORT_DIR: out } });
if (r.error || r.status === null) {
  console.error('Could not start Playwright. Run npm ci in this package first.');
  process.exit(2);
}
const a: Analysis = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));
console.log(`Verdict: ${a.verdict}. ${a.totals.total} tests: ${a.totals.passed} passed, ${a.totals.failed} failed, ${a.totals.flaky} flaky, ${a.totals.skipped} skipped.`);
for (const g of a.failures) console.log(`  ${g.count} x ${g.example}`);
for (const f of a.flaky) console.log(`  flaky: ${f.id}`);
console.log(`Report: ${join(out, 'report.html')}`);
