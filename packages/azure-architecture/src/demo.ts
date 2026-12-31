import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// The checker on the real six drawings, then on a built-in folder of two projects that break every rule.
export function demoText(): string {
  const out: string[] = [];
  out.push('$ arch-check', run([], PKG).out.trimEnd(), '');
  const broken = run(['--dir', 'examples/broken'], PKG).out.split('\n').map((l) => (l.length > 150 ? `${l.slice(0, 147)}...` : l));
  out.push('$ arch-check --dir examples/broken', broken.join('\n').trimEnd());
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(demoText());
