import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// A stage that cannot go on (nothing to build, a refused deploy). Not a failed check: the gate decides those.
export class StageError extends Error {}

export function sha256(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

// Every file under a folder as sorted, forward-slash paths relative to it.
export function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(path.relative(root, full).split(path.sep).join('/'));
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out.sort();
}

export function readJson<T>(file: string): T {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new StageError(`cannot read ${file}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new StageError(`${file} is not valid JSON`);
  }
}

export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

export interface Context {
  /** The service source: app.mjs, VERSION and test/. */
  serviceDir: string;
  /** Where the pipeline writes dist/ and results/. */
  work: string;
}

export const distDir = (c: Context): string => path.join(c.work, 'dist');
export const resultsDir = (c: Context): string => path.join(c.work, 'results');
