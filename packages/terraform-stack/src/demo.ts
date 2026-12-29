import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// Prints the checker on the plan for the real stack, on the plan for destroying it, and on the plan for a seeded stack.
export function demoText(): string {
  const out: string[] = [];
  for (const name of ['clean', 'destroy', 'seeded']) {
    const cmd = `tf-check --plan fixtures/plan-${name}.json`;
    const shown = run(['--plan', `fixtures/plan-${name}.json`], PKG).out.trimEnd().split('\n').map((l) => (l.length > 118 ? `${l.slice(0, 117)}…` : l)).join('\n');
    out.push(`$ ${cmd}`, shown, '');
  }
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(demoText());
