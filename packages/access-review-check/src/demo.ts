import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// Prints the checker on the real file and on a built-in file that breaks all eight rules.
export function demoText(): string {
  const out: string[] = [];
  const good = run([], PKG);
  out.push('$ access-check', good.out.trimEnd(), '');
  const bad = run(['--file', 'examples/role-assignments.flawed.json'], PKG);
  out.push('$ access-check --file examples/role-assignments.flawed.json', bad.out.trimEnd());
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(demoText());
