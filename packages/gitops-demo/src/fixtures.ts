import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { readLive } from './cluster.ts';
import { readGit } from './sync.ts';
import { makeDrift, NS, REPO_DIR, startLab, waitForCopies } from './lab.ts';
import { PKG } from './paths.ts';

// Rewrites fixtures/ from a real cluster: one copy that matches Git and one after the five kinds of drift.
// Needs Docker, kind and kubectl. The files hold only what the comparison reads.
export async function writeFixtures(): Promise<void> {
  const lab = startLab('gd-fixtures');
  try {
    const sync = await run(['--kubeconfig', lab.kubeconfig, '--heal', '--dir', REPO_DIR], PKG);
    if (sync.code !== 0) throw new Error(`first sync failed:\n${sync.out}`);
    await waitForCopies(lab, 2);
    const desired = readGit(REPO_DIR);
    const save = (file: string): void => {
      const items = readLive({ kubeconfig: lab.kubeconfig }, desired);
      fs.writeFileSync(path.join(PKG, 'fixtures', file), `${JSON.stringify({ kind: 'List', items }, null, 2)}\n`);
    };
    save('live-synced.json');
    makeDrift(lab);
    save('live-drifted.json');
    console.log(`wrote fixtures from namespace ${NS}`);
  } finally {
    lab.stop();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await writeFixtures();
