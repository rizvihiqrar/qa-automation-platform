import { spawnSync } from 'node:child_process';

export interface Result {
  code: number;
  out: string;
  err: string;
}

export function run(cmd: string, args: string[], timeoutMs = 240000, input?: string): Result {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: timeoutMs, input });
  return { code: r.status ?? 1, out: (r.stdout ?? '').trim(), err: ((r.stderr ?? '') + (r.error ? String(r.error) : '')).trim() };
}

function works(cmd: string, args: string[]): boolean {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 60000 });
  return r.status === 0;
}

export const kubectlAvailable = (): boolean => works('kubectl', ['version', '--client']);
export const dockerAvailable = (): boolean => works('docker', ['info', '--format', '{{.ServerVersion}}']);
export const kindAvailable = (): boolean => works('kind', ['version']);

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Waits until fn is true, or says what it was waiting for.
export async function waitUntil(what: string, fn: () => boolean, seconds: number): Promise<void> {
  for (let i = 0; i < seconds; i += 1) {
    if (fn()) return;
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${what}`);
}
