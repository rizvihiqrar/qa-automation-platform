import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// Prints the checker on the real files, then on a seeded set of files written in a hurry.
export async function demoText(): Promise<string> {
  const out: string[] = [];
  const cut = (s: string): string => s.trimEnd().split('\n').map((l) => (l.length > 118 ? `${l.slice(0, 117)}…` : l)).join('\n');
  out.push('$ monitor-check', cut((await run([], PKG)).out), '');
  const seeded = '$ monitor-check --alerts examples/alerts.seeded.yml --prometheus examples/prometheus.seeded.yml --dashboard examples/dashboard.seeded.json';
  out.push(seeded, cut((await run(['--alerts', 'examples/alerts.seeded.yml', '--prometheus', 'examples/prometheus.seeded.yml', '--dashboard', 'examples/dashboard.seeded.json'], PKG)).out));
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(await demoText());
