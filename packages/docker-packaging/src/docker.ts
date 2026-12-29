import { spawnSync } from 'node:child_process';

// The largest the built image may be, in megabytes. Shared by the image test and the docs test.
export const IMAGE_MAX_MB = 250;

export interface Result {
  code: number;
  out: string;
  err: string;
}

export function docker(args: string[], timeoutMs = 240000): Result {
  const r = spawnSync('docker', args, { encoding: 'utf8', timeout: timeoutMs });
  return { code: r.status ?? 1, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}

// True when a Docker engine answers. The image tests are skipped (and say so) when it does not.
export function dockerAvailable(): boolean {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 20000 });
  return r.status === 0 && (r.stdout ?? '').trim() !== '';
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Polls "docker inspect" until the container's health status is the wanted one.
export async function waitForHealth(container: string, wanted: string, seconds: number): Promise<string> {
  let last = '';
  for (let i = 0; i < seconds * 2; i += 1) {
    last = docker(['inspect', '-f', '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}', container]).out;
    if (last === wanted) return last;
    await sleep(500);
  }
  return last;
}
