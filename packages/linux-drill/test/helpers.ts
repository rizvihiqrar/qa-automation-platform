import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PKG } from '../src/drill.ts';

export { PKG };
export const HEALTHY = path.join(PKG, 'snapshots', 'healthy');
export const SEEDED = path.join(PKG, 'snapshots', 'seeded');

// A copy of the healthy snapshot with some files rewritten, so each test breaks exactly one thing.
export function snapshot(edits: Record<string, (text: string) => string> = {}, from = HEALTHY): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linux-drill-'));
  fs.cpSync(from, dir, { recursive: true });
  for (const [file, edit] of Object.entries(edits)) {
    const f = path.join(dir, file);
    fs.writeFileSync(f, edit(fs.readFileSync(f, 'utf8')));
  }
  return dir;
}

export const replace = (from: string | RegExp, to: string) => (text: string): string => {
  const out = text.replace(from, to);
  if (out === text) throw new Error(`the snapshot text has no ${String(from)}`);
  return out;
};
