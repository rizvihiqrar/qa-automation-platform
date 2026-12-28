#!/usr/bin/env node
// npm run demo: starts the two example services, replays examples/requests.json with examples/rules.json and prints the table.
// It exits 1 on purpose, because the example candidate has 8 seeded differences.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startService } from '../examples/services.ts';
import { formatTable } from './report.ts';
import { replay, type Result } from './replay.ts';
import { loadRequests } from './requests.ts';
import { loadRules } from './rules.ts';

const EXAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');

export async function runDemo(): Promise<Result> {
  const [v1, v2] = await Promise.all([startService(1), startService(2)]);
  try {
    return await replay(loadRequests(path.join(EXAMPLES, 'requests.json')), { oldBase: v1.url, newBase: v2.url, rules: loadRules(path.join(EXAMPLES, 'rules.json')) });
  } finally {
    await Promise.all([v1.close(), v2.close()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runDemo();
  console.log(formatTable(result));
  process.exitCode = result.differences.length > 0 ? 1 : 0;
}
