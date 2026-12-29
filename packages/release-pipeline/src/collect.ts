// Runs test files with the node:test runner and prints one JSON report on stdout. It runs as its own process because
// node:test refuses to start a second run inside a process that is already a test (which is where the pipeline's own tests run it).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from 'node:test';

export interface TestReport {
  stats: { expected: number; unexpected: number; flaky: number; skipped: number };
  errors: Array<{ message: string }>;
}

export async function collect(files: string[]): Promise<TestReport> {
  const report: TestReport = { stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 0 }, errors: [] };
  const stream = run({ files, concurrency: false });
  for await (const event of stream) {
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const data = event.data as { name: string; nesting: number; skip?: unknown; todo?: unknown; details: { type?: string; error?: { message?: string } } };
    if (data.details.type === 'suite') continue;
    const isFile = data.nesting === 0 && /\.test\.mjs$/.test(data.name);
    if (event.type === 'test:fail') {
      // A file that cannot even load is a load error, not one failed test.
      if (isFile) report.errors.push({ message: `${path.basename(data.name)}: ${String(data.details.error?.message ?? 'failed to load').split('\n')[0]}` });
      else report.stats.unexpected += 1;
    } else if (isFile) continue;
    else if (data.skip !== undefined || data.todo !== undefined) report.stats.skipped += 1;
    else report.stats.expected += 1;
  }
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(await collect(process.argv.slice(2))));
}
