import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export type Line = { status: 'PASS' | 'FAIL'; id: string; text: string };
export type Drill = { lines: Line[]; summary: string; exitCode: number; stdout: string; stderr: string };

export function parseLine(raw: string): Line | undefined {
  const m = /^(PASS|FAIL) (\S+) {2}(.*)$/.exec(raw);
  return m ? { status: m[1] as 'PASS' | 'FAIL', id: m[2] as string, text: m[3] as string } : undefined;
}

// Runs the shell pack on one snapshot folder, the same way a person would: sh bin/drill.sh <folder>.
export function runDrill(snapshot: string, env: Record<string, string> = {}): Drill {
  const r = spawnSync('sh', ['bin/drill.sh', snapshot], { cwd: PKG, encoding: 'utf8', env: { ...process.env, ...env } });
  const out = (r.stdout ?? '').replace(/\r\n/g, '\n');
  const rows = out.split('\n').filter((l) => l !== '');
  const lines = rows.map(parseLine).filter((l): l is Line => l !== undefined);
  return { lines, summary: rows.filter((l) => /^\d+ checks:/.test(l)).join(''), exitCode: r.status ?? -1, stdout: out, stderr: r.stderr ?? '' };
}

// Runs one check script on its own.
export function runCheck(check: string, snapshot: string, env: Record<string, string> = {}): Line[] {
  const r = spawnSync('sh', [`checks/${check}.sh`, snapshot], { cwd: PKG, encoding: 'utf8', env: { ...process.env, ...env } });
  return (r.stdout ?? '').split('\n').map((l) => l.replace(/\r$/, '')).map(parseLine).filter((l): l is Line => l !== undefined);
}

export const failing = (d: Drill): string[] => d.lines.filter((l) => l.status === 'FAIL').map((l) => l.id);
