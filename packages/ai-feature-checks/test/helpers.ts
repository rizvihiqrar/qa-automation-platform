import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EX = path.join(ROOT, 'examples');
export const json = (...p: string[]) => JSON.parse(fs.readFileSync(path.join(EX, ...p), 'utf8'));
export const clone = <T>(v: T): T => structuredClone(v);
export function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'afc-'));
}
export function put(dir: string, name: string, value: unknown): string {
  const f = path.join(dir, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof value === 'string' ? value : JSON.stringify(value));
  return f;
}
// Runs the command line in this process and returns its exit code and what it printed.
export async function cli(args: string[]): Promise<{ code: number; out: string; err: string }> {
  const { main } = await import('../src/cli.ts');
  const out: string[] = [], err: string[] = [];
  const log = console.log, error = console.error;
  console.log = (...a: unknown[]) => { out.push(a.join(' ')); };
  console.error = (...a: unknown[]) => { err.push(a.join(' ')); };
  try {
    return { code: main(args), out: out.join('\n'), err: err.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}
