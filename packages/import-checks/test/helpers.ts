import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateSpec, type Spec } from '../src/spec.ts';
import { validateText, type Lookups, type Result } from '../src/validate.ts';

export const PKG = fileURLToPath(new URL('..', import.meta.url));
export const CLI = path.join(PKG, 'src', 'cli.ts');
export const DOCS_CLI = path.join(PKG, 'src', 'docs-cli.ts');
export const EXAMPLES = path.join(PKG, 'examples');

/** One column as the raw object a spec file would hold. */
export type RawColumn = Record<string, unknown> & { name: string };

export const specOf = (...columns: RawColumn[]): Spec => validateSpec({ name: 'Test Spec', columns });

/** Checks one column against a list of values (one row each, header added, | between columns). */
export function checkValues(column: RawColumn, values: string[], lookups: Lookups = new Map()): Result {
  // A filler column keeps an empty value from making a blank line, which the reader skips.
  const spec = specOf(column, { name: 'filler' });
  return validateText([`${column.name}|filler`, ...values.map((v) => `${v}|z`)].join('\n'), spec, '|', lookups);
}

/** The rules that fired, as "row:rule". */
export const fired = (r: Result): string[] => r.errors.map((e) => `${e.row}:${e.rule}`);

export function tempDir(prefix = 'import-checks-'): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

export function runNode(script: string, args: string[], cwd: string = PKG): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

export const runCli = (...args: string[]) => runNode(CLI, args);
export const runDocs = (...args: string[]) => runNode(DOCS_CLI, args);

/** Every file under a folder with its size and modified time, to prove nothing was written. */
export function snapshot(dir: string): string[] {
  return fs.readdirSync(dir, { recursive: true }).map(String).sort().map((f) => {
    const s = fs.statSync(path.join(dir, f));
    return `${f}|${s.isDirectory() ? 'dir' : s.size}|${s.mtimeMs}`;
  });
}
