#!/usr/bin/env node
// Builds the made-up database, runs the whole pack, writes the CSV files and the dashboard into output/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execute } from './cli.ts';

const out = path.join(fileURLToPath(new URL('..', import.meta.url)), 'output');
const db = path.join(out, 'tasklane.db');
const steps = [
  ['generate', '--db', db, '--force'],
  ['run', '--db', db, '--out', out],
  ['dashboard', '--in', out],
];
let code = 0;
for (const step of steps) {
  const r = execute(step);
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  if (r.code === 2) { code = 2; break; }
  if (step[0] === 'run') code = r.code;
}
process.exitCode = code;
