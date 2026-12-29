import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// Prints the checker on the real Dockerfile and on a seeded one that breaks eight of the nine rules.
export function demoText(): string {
  const out: string[] = [];
  const real = run([], PKG);
  out.push('$ dockerfile-check', real.out.trimEnd(), '');
  const seeded = run(['--dockerfile', 'examples/Dockerfile.seeded', '--ignore', 'examples/dockerignore.seeded'], PKG);
  out.push('$ dockerfile-check --dockerfile examples/Dockerfile.seeded --ignore examples/dockerignore.seeded', seeded.out.trimEnd());
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(demoText());
