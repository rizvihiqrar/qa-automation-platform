#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AccessFileError, checkAccess, format, parseAccessFile } from './access.ts';

// The day on this computer's clock (not UTC), so a late-evening run does not look a day ahead.
const localDay = (): string => new Date().toLocaleDateString('en-CA');

// access-check [--file FILE] [--today YYYY-MM-DD | now]
// Default file: data/role-assignments.json. Default day: the file's own snapshotDate, so the demo gives the same answer every day;
// pass --today now (or a date) to measure the review age against a real day.
// Exit 0: every rule passed. 1: a rule failed. 2: the file could not be read, or the options are wrong.
export function run(argv: string[], cwd: string): { code: number; out: string } {
  let file = 'data/role-assignments.json';
  let today: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--file' || arg === '--today') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { code: 2, out: `${arg} needs a value\n` };
      if (arg === '--file') file = value;
      else today = value;
      i += 1;
    } else return { code: 2, out: `unknown option ${arg}\nusage: access-check [--file FILE] [--today YYYY-MM-DD | now]\n` };
  }
  let text: string;
  try {
    text = fs.readFileSync(path.resolve(cwd, file), 'utf8');
  } catch {
    return { code: 2, out: `cannot read ${file}\n` };
  }
  try {
    const model = parseAccessFile(text, path.basename(file));
    const day = today === 'now' ? localDay() : (today ?? model.snapshotDate);
    if (day === null) return { code: 2, out: 'the file has no snapshotDate; pass --today YYYY-MM-DD\n' };
    const findings = checkAccess(model, day);
    return { code: findings.every((f) => f.pass) ? 0 : 1, out: `as of ${day}\n` + format(findings) + '\n' };
  } catch (e) {
    if (e instanceof AccessFileError) return { code: 2, out: `${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = run(process.argv.slice(2), process.cwd());
  process.stdout.write(result.out);
  process.exitCode = result.code;
}
