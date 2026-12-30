import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// Prints the checker on the real manifests and on a seeded file that breaks eleven of the twelve rules.
export function demoText(): string {
  const out: string[] = [];
  const real = run([], PKG);
  out.push('$ k8s-check', real.out.trimEnd(), '');
  const seeded = run(['--file', 'examples/deployment.seeded.yaml'], PKG);
  out.push('$ k8s-check --file examples/deployment.seeded.yaml', seeded.out.trimEnd());
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(demoText());
