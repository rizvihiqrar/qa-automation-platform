#!/usr/bin/env node
// rollout-gate --config <file> --observations <file.json|file.csv> [--json]
// rollout-gate --scenarios <file> --scenario <name> [--json]
// Exit codes: 0 the rollout completed, 1 it was rolled back or is on hold, 2 bad input.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig } from './config.ts';
import { runRollout } from './engine.ts';
import { loadObservations } from './observations.ts';
import { formatTable, toJson } from './report.ts';
import { loadScenarios } from './scenarios.ts';
import { InputError } from './types.ts';

export const DEFAULT_SCENARIOS = fileURLToPath(new URL('../examples/seeded-scenarios.json', import.meta.url));

export const USAGE = [
  'Usage:',
  '  rollout-gate --config <file> --observations <file.json|file.csv> [--json]',
  '  rollout-gate --scenario <name> [--scenarios <file>] [--json]',
].join('\n');

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export interface Parsed {
  values: Map<string, string>;
  plain: Set<string>;
}

export function parseFlags(argv: string[], valued: string[], plain: string[]): Parsed {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (valued.includes(a)) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value.`);
      if (values.has(a)) throw new UsageError(`${a} was given twice.`);
      values.set(a, v);
      i += 1;
    } else if (plain.includes(a)) flags.add(a);
    else throw new UsageError(a.startsWith('--') ? `Unknown option ${a}.` : `Unexpected argument "${a}".`);
  }
  return { values, plain: flags };
}

export interface Outcome {
  code: 0 | 1 | 2;
  stdout: string;
  stderr: string;
}

export function execute(argv: string[]): Outcome {
  try {
    const f = parseFlags(argv, ['--config', '--observations', '--scenarios', '--scenario'], ['--json']);
    const scenarioName = f.values.get('--scenario');
    const observationsFile = f.values.get('--observations');
    const configFile = f.values.get('--config');
    let result;
    if (scenarioName !== undefined) {
      if (observationsFile !== undefined || configFile !== undefined) throw new UsageError('--scenario brings its own config and numbers, so it cannot be used with --config or --observations.');
      const list = loadScenarios(f.values.get('--scenarios') ?? DEFAULT_SCENARIOS);
      const s = list.find((x) => x.name === scenarioName);
      if (!s) throw new UsageError(`No scenario called "${scenarioName}". Scenarios: ${list.map((x) => x.name).join(', ')}.`);
      result = runRollout(s.config, s.observations);
    } else {
      if (f.values.has('--scenarios')) throw new UsageError('--scenarios is used together with --scenario <name>.');
      if (configFile === undefined) throw new UsageError('Give the rollout config with --config <file>, or a scenario with --scenario <name>.');
      if (observationsFile === undefined) throw new UsageError('Give the numbers seen at each stage with --observations <file.json|file.csv>.');
      const config = loadConfig(configFile);
      result = runRollout(config, loadObservations(observationsFile));
    }
    const stdout = f.plain.has('--json') ? toJson(result) : `${formatTable(result)}\n`;
    return { code: result.exitCode, stdout, stderr: '' };
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, stdout: '', stderr: `${e.message}\n${USAGE}\n` };
    if (e instanceof InputError) return { code: 2, stdout: '', stderr: `${e.problems.map((p) => `- ${p}`).join('\n')}\n` };
    throw e;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = execute(process.argv.slice(2));
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  process.exitCode = r.code;
}
