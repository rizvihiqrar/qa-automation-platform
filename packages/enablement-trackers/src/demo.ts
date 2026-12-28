#!/usr/bin/env node
// Builds the made-up sample files into output/sample and runs all three trackers on them, writing the pages to output/report.
// Exits 1 on purpose: it finds the seeded problems.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execute } from './cli.ts';
import { SAMPLE_AS_OF } from './generate.ts';

const out = path.join(fileURLToPath(new URL('..', import.meta.url)), 'output');
const sample = path.join(out, 'sample');
const g = execute(['generate', '--out', sample, '--force']);
process.stdout.write(g.stdout);
process.stderr.write(g.stderr);
if (g.code !== 0) process.exit(g.code);
const r = execute([
  'all', '--onboarding', path.join(sample, 'onboarding.json'), '--tasks', path.join(sample, 'close-tasks.csv'), '--calendar', path.join(sample, 'close-calendar.json'),
  '--questions', path.join(sample, 'health-questions.json'), '--answers', path.join(sample, 'health-answers.json'), '--as-of', SAMPLE_AS_OF, '--out', path.join(out, 'report'),
]);
process.stdout.write(r.stdout);
process.stderr.write(r.stderr);
process.exitCode = r.code;
