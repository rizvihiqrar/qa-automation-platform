#!/usr/bin/env node
/**
 * Eval: how good are the generated tests?
 *
 *   node src/eval.ts --generate [--label 2026-10-17] [--inputs examples/input]
 *       Calls the Claude API once per feature file (costs money) and saves the raw
 *       specs to eval/runs/<label>/. It runs none of them.
 *
 *   node src/eval.ts --score eval/runs/<label> [--label <label>]
 *       Runs and scores saved specs. No API calls, and it refuses to start while an
 *       API key is set: the specs were written by a model, and a test can read the
 *       environment of the process that started it.
 *
 * Scoring = the review rules + one Playwright run with no retries. Results go to
 * results.json and REPORT.md, plus FIXES.md for a person to fill in.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { generateTests, type MessagesClient } from './generator.ts';
import { sdkClient } from './sdkClient.ts';
import { reviewSpec } from './review.ts';
import { collectRunResults, summarize, toMarkdown, fixesTemplate, stripLocalPaths, type PlaywrightReport, type Summary } from './evalReport.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// What the test run may see. The specs it runs were written by a model, so they get
// the variables Node and Playwright need and nothing else: a list of what is allowed,
// because a list of secrets to remove misses the next one. SAUCEDEMO_PASSWORD is
// there because the generated tests are told to read it.
const TEST_RUN_VARIABLES = new Set([
  'PATH', 'PATHEXT', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMDATA',
  'OS', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL',
  'XDG_CACHE_HOME', 'DISPLAY', 'CI', 'PLAYWRIGHT_BROWSERS_PATH', 'SAUCEDEMO_PASSWORD',
  'NODE_EXTRA_CA_CERTS', 'LD_LIBRARY_PATH',
]);

export function testRunEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  // Upper-cased: Windows spells PATH as Path.
  return Object.fromEntries(Object.entries(source).filter(([name]) => TEST_RUN_VARIABLES.has(name.toUpperCase())));
}

// Filtering the child is not enough on its own: on Linux it can read its parent's
// environment, so scoring may not start in a process that holds a credential.
export function credentialsHeld(source: NodeJS.ProcessEnv): string[] {
  return ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'].filter((name) => source[name]);
}

export interface EvalArgs {
  generate: boolean;
  label: string;
  inputs: string;
  runDir: string;
}

export function parseEvalArgs(argv: string[], today = new Date().toISOString().slice(0, 10)): EvalArgs {
  const get = (flag: string): string | null => { const i = argv.indexOf(flag); return i !== -1 ? argv[i + 1] ?? null : null; };
  const generate = argv.includes('--generate');
  const score = get('--score');
  if (generate === Boolean(score)) throw new Error('Use exactly one of --generate or --score <run-dir>');
  // Scoring takes the run folder's name, so a report is not titled with the day it was re-scored.
  const label = get('--label') ?? (score ? path.basename(score) : today);
  return {
    generate,
    label,
    inputs: get('--inputs') ?? 'examples/input',
    runDir: score ?? path.join('eval', 'runs', label),
  };
}

// Every model that answered, once each. A fallback may answer any one file.
export function modelsSummary(models: Record<string, string>): string {
  return [...new Set(Object.values(models))].sort().join(', ') || 'none';
}

async function apiClient(): Promise<MessagesClient> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  return sdkClient(new Anthropic());
}

// The client is a parameter so a test can answer in place of the API.
export async function generateAll(inputs: string, runDir: string, client?: MessagesClient): Promise<void> {
  // An old run's specs or record left beside new ones would name the wrong model.
  if (fs.existsSync(runDir) && fs.readdirSync(runDir).some((f) => f.endsWith('.spec.js') || f === 'meta.json')) {
    throw new Error(`${runDir} already holds a run: choose another --label`);
  }
  const api = client ?? (await apiClient());
  fs.mkdirSync(runDir, { recursive: true });
  const files = fs.readdirSync(inputs).filter((f) => f.endsWith('.txt')).sort();
  const models: Record<string, string> = {};
  // Written after every saved spec, so a run that fails partway still says who answered.
  const record = (): void => {
    fs.writeFileSync(path.join(runDir, 'meta.json'), JSON.stringify({ model: modelsSummary(models), models, generatedAt: new Date().toISOString() }, null, 2));
  };
  for (const file of files) {
    const name = path.basename(file, '.txt');
    process.stdout.write(`Generating ${name} ... `);
    const result = await generateTests(api, fs.readFileSync(path.join(inputs, file), 'utf8').trim());
    models[name] = result.model;
    fs.writeFileSync(path.join(runDir, `${name}.spec.js`), result.code, 'utf8');
    record();
    console.log(`done (${result.usage.output_tokens} output tokens)`);
  }
  record();
}

function runPlaywright(runDir: string): PlaywrightReport {
  const reportFile = path.join(runDir, 'playwright-results.json');
  // One command string: npx needs a shell on Windows, and Node warns when args are passed with shell: true.
  const res = spawnSync('npx playwright test --config eval/playwright.eval.config.js', {
    cwd: PACKAGE_DIR,
    shell: true,
    encoding: 'utf8',
    // Never process.env as it is: it can hold the API key (test/evalEnv.test.ts).
    env: { ...testRunEnv(process.env), EVAL_RUN_DIR: path.resolve(runDir), PLAYWRIGHT_JSON_OUTPUT_NAME: path.resolve(reportFile) },
  });
  if (!fs.existsSync(reportFile)) throw new Error(`Playwright produced no report:\n${res.stderr || res.stdout}`);
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8')) as PlaywrightReport;
  fs.writeFileSync(reportFile, JSON.stringify(stripLocalPaths(report), null, 2));
  return report;
}

export function scoreRun(runDir: string, label: string): Summary {
  const specs = fs.readdirSync(runDir).filter((f) => f.endsWith('.spec.js')).sort();
  if (specs.length === 0) throw new Error(`No .spec.js files in ${runDir}`);

  const results = collectRunResults(runPlaywright(runDir));
  const features = specs.map((file) => ({
    feature: path.basename(file, '.spec.js'),
    review: reviewSpec(fs.readFileSync(path.join(runDir, file), 'utf8')),
    run: results.get(file) ?? null,
  }));

  const summary = summarize(features);
  const metaFile = path.join(runDir, 'meta.json');
  const model: string = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')).model : 'unknown';

  fs.writeFileSync(path.join(runDir, 'results.json'), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(runDir, 'REPORT.md'), toMarkdown(summary, { label, model }));
  const fixes = path.join(runDir, 'FIXES.md');
  if (!fs.existsSync(fixes)) fs.writeFileSync(fixes, fixesTemplate(summary, { label }));
  return summary;
}

async function main(): Promise<void> {
  const args = parseEvalArgs(process.argv.slice(2));
  if (args.generate) {
    await generateAll(args.inputs, args.runDir);
    console.log(`Specs saved. Unset the API key, then score them: npm run eval -- --score ${args.runDir} --label ${args.label}`);
    return;
  }
  const held = credentialsHeld(process.env);
  if (held.length) throw new Error(`Unset ${held.join(' and ')} before scoring: the tests being run were written by a model.`);
  const { totals } = scoreRun(args.runDir, args.label);
  console.log(`\nReview passed: ${totals.reviewPassed}/${totals.features}. ` +
    `Tests passed: ${totals.testsPassed}/${totals.testsRun}. Usable as-is: ${totals.clean}/${totals.features}.`);
  console.log(`Report: ${path.join(args.runDir, 'REPORT.md')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
}
