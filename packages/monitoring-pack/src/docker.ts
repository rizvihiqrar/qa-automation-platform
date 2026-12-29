import { spawnSync } from 'node:child_process';

export interface Result {
  code: number;
  out: string;
  err: string;
}

export function docker(args: string[], timeoutMs = 240000, env: Record<string, string> = {}): Result {
  const r = spawnSync('docker', args, { encoding: 'utf8', timeout: timeoutMs, env: { ...process.env, ...env } });
  return { code: r.status ?? 1, out: (r.stdout ?? '').trim(), err: ((r.stderr ?? '') + (r.error ? String(r.error) : '')).trim() };
}

export function dockerAvailable(): boolean {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 60000 });
  return r.status === 0 && (r.stdout ?? '').trim() !== '';
}

export const PROMETHEUS_IMAGE = 'prom/prometheus:v3.5.0';

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitFor(what: string, fn: () => boolean | Promise<boolean>, seconds: number): Promise<void> {
  let last: unknown;
  for (let i = 0; i < seconds; i += 1) {
    try {
      if (await fn()) return;
    } catch (e) {
      last = e;
    }
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${what}${last ? `: ${String(last)}` : ''}`);
}
