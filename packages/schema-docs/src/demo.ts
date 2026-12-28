#!/usr/bin/env node
// Builds the made-up shop database into output/sample, writes its dictionary, lints it, then checks the stale dictionary. Exits 1 on purpose: it finds the seeded problems.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execute } from './cli.ts';

const out = path.join(fileURLToPath(new URL('..', import.meta.url)), 'output');
const sample = path.join(out, 'sample');
let worst = 0;
const run = (label: string, args: string[]): void => {
  process.stdout.write(`\n$ schema-docs ${label}\n`);
  const r = execute(args);
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  worst = Math.max(worst, r.code);
  if (r.code === 2) process.exit(2);
};
const db = path.join(sample, 'spokeline.db');
const common = ['--db', db, '--config', path.join(sample, 'schema-docs.json'), '--descriptions', path.join(sample, 'descriptions.json')];
run('sample', ['sample', '--out', sample, '--force']);
run('generate', ['generate', ...common, '--title', 'Spokeline Cycle Works', '--out', path.join(out, 'docs')]);
run('check (the dictionary just written)', ['check', ...common, '--title', 'Spokeline Cycle Works', '--out', path.join(out, 'docs')]);
run('lint', ['lint', ...common]);
run('check (the stale dictionary)', ['check', ...common, '--title', 'Spokeline Cycle Works', '--out', path.join(sample, 'stale'), '--no-html']);
process.exitCode = worst;
