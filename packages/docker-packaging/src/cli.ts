#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { checkDockerfile, format } from './lint.ts';
import { fileURLToPath } from 'node:url';

// dockerfile-check [--dockerfile FILE] [--ignore FILE]
// Exit 0: every rule passed. 1: a rule failed. 2: a file could not be read or the options are wrong.
export function run(argv: string[], cwd: string): { code: number; out: string } {
  let dockerfile = path.resolve(cwd, 'Dockerfile');
  let ignore: string | null = null;
  let ignoreGiven = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--dockerfile' || arg === '--ignore') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { code: 2, out: `${arg} needs a file name\n` };
      if (arg === '--dockerfile') dockerfile = path.resolve(cwd, value);
      else {
        ignore = path.resolve(cwd, value);
        ignoreGiven = true;
      }
      i += 1;
    } else return { code: 2, out: `unknown option ${arg}\nusage: dockerfile-check [--dockerfile FILE] [--ignore FILE]\n` };
  }
  if (!ignoreGiven) ignore = path.join(path.dirname(dockerfile), '.dockerignore');
  let text: string;
  try {
    text = fs.readFileSync(dockerfile, 'utf8');
  } catch {
    return { code: 2, out: `cannot read ${dockerfile}\n` };
  }
  let ignoreText: string | null = null;
  if (ignore !== null) {
    try {
      ignoreText = fs.readFileSync(ignore, 'utf8');
    } catch {
      if (ignoreGiven) return { code: 2, out: `cannot read ${ignore}\n` };
    }
  }
  const findings = checkDockerfile(text, ignoreText);
  return { code: findings.every((f) => f.pass) ? 0 : 1, out: format(findings) + '\n' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = run(process.argv.slice(2), process.cwd());
  process.stdout.write(result.out);
  process.exitCode = result.code;
}
