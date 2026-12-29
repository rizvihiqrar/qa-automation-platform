#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlan, format, parsePlan, PlanError } from './plan.ts';

// tf-check --plan PLAN.json     (the output of: terraform show -json PLANFILE)
// Exit 0: every rule passed. 1: a rule failed. 2: the file could not be read or is not a plan, or the options are wrong.
export function run(argv: string[], cwd: string): { code: number; out: string } {
  let file: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--plan') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { code: 2, out: '--plan needs a file name\n' };
      file = path.resolve(cwd, value);
      i += 1;
    } else return { code: 2, out: `unknown option ${arg}\nusage: tf-check --plan PLAN.json\n` };
  }
  if (file === null) return { code: 2, out: 'usage: tf-check --plan PLAN.json\n' };
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { code: 2, out: `cannot read ${file}\n` };
  }
  try {
    const findings = checkPlan(parsePlan(text));
    return { code: findings.every((f) => f.pass) ? 0 : 1, out: format(findings) + '\n' };
  } catch (e) {
    if (e instanceof PlanError) return { code: 2, out: `${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = run(process.argv.slice(2), process.cwd());
  process.stdout.write(result.out);
  process.exitCode = result.code;
}
