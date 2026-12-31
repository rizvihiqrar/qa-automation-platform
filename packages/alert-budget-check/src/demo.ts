import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// Prints the checker on the real files and on a built-in set that breaks all seven rules.
export function demoText(): string {
  const out: string[] = [];
  out.push('$ alert-check', run([], PKG).out.trimEnd(), '');
  out.push('$ alert-check --dir examples/flawed', run(['--dir', 'examples/flawed'], PKG).out.trimEnd());
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(demoText());
