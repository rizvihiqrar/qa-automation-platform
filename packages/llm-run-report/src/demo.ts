// Runs the three stub profiles through the same questions and budget, writes output/<profile>/ for each, and prints the three
// summaries. The steady run must pass and the other two must fail, so the demo exits 1 if that is not what happened.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBudget } from './budget.ts';
import { writePack, summary } from './cli.ts';
import { buildReport, parseQuestions } from './report.ts';
import { PROFILES, stubRun } from './stub.ts';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string) => fs.readFileSync(path.join(here, 'examples', f), 'utf8');
const questions = parseQuestions(JSON.parse(read('questions.json')));
const source = read('source.md');
const budget = parseBudget(JSON.parse(read('budget.json')));

let surprises = 0;
for (const profile of PROFILES) {
  const report = buildReport(stubRun(questions, source, profile), questions, source, budget);
  writePack(report, path.join(here, 'output', profile));
  console.log(`${summary(report)}\n`);
  if (report.budget_passed !== (profile === 'steady')) surprises += 1;
}
console.log(`Reports are in ${path.join('output', '<profile>', 'report.html')}`);
process.exitCode = surprises ? 1 : 0;
