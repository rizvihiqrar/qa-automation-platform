import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// Prints the sync check on a saved copy of the cluster that matches Git, then on one after five hand changes.
export async function demoText(): Promise<string> {
  const out: string[] = [];
  const cut = (s: string): string => s.trimEnd().split('\n').map((l) => (l.length > 118 ? `${l.slice(0, 117)}…` : l)).join('\n');
  for (const f of ['live-synced', 'live-drifted']) {
    out.push(`$ gitops-sync --live fixtures/${f}.json`, cut((await run(['--live', `fixtures/${f}.json`], PKG)).out), '');
  }
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(await demoText());
