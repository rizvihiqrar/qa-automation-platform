// A thin client for Toxiproxy, run in Docker. Toxiproxy sits between the gateway and the primary upstream
// and can cut, slow or reset the connection on request, so the faults are real network faults, not mocks.
import { docker, sleep } from './docker.ts';

// The tag is the same one the other packages use, and CI pulls it once for them.
export const TOXIPROXY_IMAGE = 'ghcr.io/shopify/toxiproxy:2.12.0';
const PROXY_PORT = 8666;

export interface Toxic {
  type: 'latency' | 'timeout' | 'reset_peer' | 'limit_data';
  attributes: Record<string, number>;
  stream?: 'upstream' | 'downstream';
}

export interface Proxy {
  container: string;
  /** Where the gateway should send its "primary" requests. */
  proxyUrl: string;
  cut: () => Promise<void>;
  restore: () => Promise<void>;
  addToxic: (name: string, toxic: Toxic) => Promise<void>;
  removeToxic: (name: string) => Promise<void>;
  stop: () => void;
}

export function imagePresent(): boolean {
  if (docker(['image', 'inspect', TOXIPROXY_IMAGE]).code === 0) return true;
  for (let i = 0; i < 3; i += 1) if (docker(['pull', '--quiet', TOXIPROXY_IMAGE], 240000).code === 0) return true;
  return false;
}

function hostPort(container: string, port: number): string {
  const mapped = docker(['port', container, `${port}/tcp`]).out.split('\n')[0] ?? '';
  const p = mapped.slice(mapped.lastIndexOf(':') + 1);
  if (!/^[0-9]+$/.test(p)) throw new Error(`no host port for ${port}: ${mapped}`);
  return p;
}

async function api(base: string, method: string, route: string, body?: unknown): Promise<{ status: number; text: string }> {
  const r = await fetch(`${base}${route}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  return { status: r.status, text: await r.text() };
}

// Starts Toxiproxy, and one proxy named "primary" that forwards to the upstream port on this computer.
export async function startProxy(name: string, upstreamPort: number): Promise<Proxy> {
  const container = `gw-toxi-${process.pid}-${name}`;
  const run = docker(['run', '-d', '--name', container, '--add-host=host.docker.internal:host-gateway', '-p', '127.0.0.1::8474', '-p', `127.0.0.1::${PROXY_PORT}`, TOXIPROXY_IMAGE]);
  if (run.code !== 0) throw new Error(`could not start Toxiproxy: ${run.err}`);
  const base = `http://127.0.0.1:${hostPort(container, 8474)}`;
  let up = false;
  for (let i = 0; i < 60 && !up; i += 1) {
    up = await fetch(`${base}/version`).then((r) => r.ok).catch(() => false);
    if (!up) await sleep(250);
  }
  if (!up) throw new Error('Toxiproxy did not answer on its control port');
  const made = await api(base, 'POST', '/proxies', { name: 'primary', listen: `0.0.0.0:${PROXY_PORT}`, upstream: `host.docker.internal:${upstreamPort}`, enabled: true });
  if (made.status !== 201) throw new Error(`could not create the proxy: ${made.status} ${made.text}`);
  const must = async (r: Promise<{ status: number; text: string }>): Promise<void> => {
    const x = await r;
    if (x.status >= 300) throw new Error(`Toxiproxy said ${x.status}: ${x.text}`);
  };
  return {
    container,
    proxyUrl: `http://127.0.0.1:${hostPort(container, PROXY_PORT)}`,
    cut: () => must(api(base, 'POST', '/proxies/primary', { enabled: false })),
    restore: () => must(api(base, 'POST', '/proxies/primary', { enabled: true })),
    addToxic: (toxicName, toxic) => must(api(base, 'POST', '/proxies/primary/toxics', { name: toxicName, type: toxic.type, stream: toxic.stream ?? 'downstream', toxicity: 1, attributes: toxic.attributes })),
    removeToxic: (toxicName) => must(api(base, 'DELETE', `/proxies/primary/toxics/${toxicName}`)),
    stop: () => void docker(['rm', '-f', container]),
  };
}
