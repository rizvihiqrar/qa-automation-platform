#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, format, InputError, type Options } from './audit.ts';
import { GitError, NotARepoError } from './repo.ts';

export function parseArgs(argv: string[]): Options & { json: boolean } {
  const out: Options & { json: boolean } = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--repo' || a === '--protection') {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new InputError(`${a} needs a value`);
      out[a === '--repo' ? 'repo' : 'protection'] = v;
    } else throw new InputError(`unknown option ${a}`);
  }
  return out;
}

export function run(argv: string[]): { code: number; out: string; err: string } {
  try {
    const opts = parseArgs(argv);
    const results = audit(opts);
    const code = results.some((r) => r.status === 'FAIL') ? 1 : 0;
    return { code, out: opts.json ? JSON.stringify({ results, failed: results.filter((r) => r.status === 'FAIL').length }, null, 2) + '\n' : format(results), err: '' };
  } catch (e) {
    if (e instanceof InputError || e instanceof NotARepoError || e instanceof GitError) return { code: 2, out: '', err: `git-habits: ${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run(process.argv.slice(2));
  process.stdout.write(r.out);
  process.stderr.write(r.err);
  process.exitCode = r.code;
}
