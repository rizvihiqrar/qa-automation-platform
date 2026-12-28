import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compare, type Response } from '../src/compare.ts';
import { defaultRules, type Rules } from '../src/rules.ts';

export const PKG = fileURLToPath(new URL('..', import.meta.url));
export const CLI = path.join(PKG, 'src', 'cli.ts');
export const EXAMPLES = path.join(PKG, 'examples');

export const res = (body: unknown, extra: Partial<Response> = {}): Response => ({
  status: 200,
  headers: {},
  body: typeof body === 'string' ? body : JSON.stringify(body),
  ms: 10,
  ...extra,
});

export const rulesOf = (partial: Partial<Rules> = {}): Rules => ({ ...defaultRules(), ...partial });

/** Compares two JSON bodies and returns "kind where" for each difference. */
export function diffs(a: unknown, b: unknown, rules: Partial<Rules> = {}): string[] {
  return compare(res(a), res(b), rulesOf(rules)).differences.map((d) => `${d.kind} ${d.where}`);
}

export const noiseOf = (a: unknown, b: unknown, rules: Partial<Rules> = {}): number => compare(res(a), res(b), rulesOf(rules)).noise;

export function tempDir(prefix = 'shadow-compare-'): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

/** Runs the CLI as a separate process, without blocking this one (the services run here). */
export function runCli(args: string[], cwd: string = PKG): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => { stdout += c.toString(); });
    child.stderr.on('data', (c: Buffer) => { stderr += c.toString(); });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}
