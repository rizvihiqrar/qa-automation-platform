import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestReport } from './collect.ts';
import { type Context, listFiles, resultsDir, StageError, writeJson } from './util.ts';

export type { TestReport } from './collect.ts';

const COLLECT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'collect.ts');

// Runs the service's own tests in a child process and writes results/tests.json in the shape the Release Gate reads.
export async function runTests(ctx: Context): Promise<TestReport> {
  fs.rmSync(path.join(resultsDir(ctx), 'tests.json'), { force: true });
  const dir = path.join(ctx.serviceDir, 'test');
  const files = listFiles(dir).filter((f) => /\.test\.mjs$/.test(f)).map((f) => path.join(dir, f));
  if (files.length === 0) throw new StageError('test: the service has no test files (test/*.test.mjs)');
  // The child must not think it is a test of ours, or node:test would refuse to run.
  const env = { ...process.env };
  delete env['NODE_TEST_CONTEXT'];
  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [COLLECT, ...files], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', (d: Buffer) => (text += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(text) : reject(new StageError(`test: the test runner stopped with exit code ${code}`))));
  });
  let report: TestReport;
  try {
    report = JSON.parse(out) as TestReport;
  } catch {
    throw new StageError('test: the test runner printed no report');
  }
  writeJson(path.join(resultsDir(ctx), 'tests.json'), report);
  return report;
}

export const testSummary = (r: TestReport): string => `${r.stats.expected} passed, ${r.stats.unexpected} failed, ${r.stats.skipped} skipped${r.errors.length ? `, ${r.errors.length} file(s) did not load` : ''}`;
