#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkConfig, ConfigError, format, loadModel, runbookChecker } from './alerts.ts';

// alert-check [--dir DIR]
// Default folder: data. The folder holds resources.json, alert-rules.json, action-groups.json, budgets.json and a runbooks folder.
// Exit 0: every rule passed. 1: a rule failed. 2: a file could not be read, or the options are wrong.
export function run(argv: string[], cwd: string): { code: number; out: string } {
  let dir = 'data';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--dir') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { code: 2, out: '--dir needs a value\n' };
      dir = value;
      i += 1;
    } else return { code: 2, out: `unknown option ${arg}\nusage: alert-check [--dir DIR]\n` };
  }
  const full = path.resolve(cwd, dir);
  try {
    const findings = checkConfig(loadModel(full), runbookChecker(full));
    return { code: findings.every((f) => f.pass) ? 0 : 1, out: format(findings) + '\n' };
  } catch (e) {
    if (e instanceof ConfigError) return { code: 2, out: `${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = run(process.argv.slice(2), process.cwd());
  process.stdout.write(result.out);
  process.exitCode = result.code;
}
