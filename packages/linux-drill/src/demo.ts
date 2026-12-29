import path from 'node:path';
import { PKG, runDrill } from './drill.ts';

// Prints the drill for the healthy practice VM and for the seeded one.
export function demoText(): string {
  const out: string[] = [];
  for (const name of ['healthy', 'seeded']) {
    const d = runDrill(path.join('snapshots', name));
    out.push(`$ sh bin/drill.sh snapshots/${name}`, d.stdout.trimEnd(), `exit code ${d.exitCode}`, '');
  }
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(PKG, 'src', 'demo.ts')) process.stdout.write(demoText());
