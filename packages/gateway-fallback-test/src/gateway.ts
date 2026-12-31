// A small gateway with one rule: ask the primary upstream first, and when it cannot answer, ask the fallback.
// "Cannot answer" means the connection fails or resets, no answer within the time limit, or a 5xx reply.
// A 4xx reply is the caller's mistake, so it goes back as it is and the fallback is not asked.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface GatewayConfig {
  primary: string;
  fallback: string;
  timeoutMs: number;
}

export class GatewayConfigError extends Error {}

export const DEFAULT_TIMEOUT_MS = 800;
export const MAX_TIMEOUT_MS = 10000;
export const SERVED_BY = 'x-served-by';
export const FALLBACK_REASON = 'x-fallback-reason';

export function parseConfig(input: { primary?: string; fallback?: string; timeoutMs?: number }): GatewayConfig {
  const url = (name: string, v: string | undefined): string => {
    if (v === undefined || v === '') throw new GatewayConfigError(`${name} upstream is missing`);
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      throw new GatewayConfigError(`${name} upstream "${v}" is not a URL`);
    }
    if (u.protocol !== 'http:') throw new GatewayConfigError(`${name} upstream "${v}" must start with http://`);
    return u.origin;
  };
  const primary = url('primary', input.primary);
  const fallback = url('fallback', input.fallback);
  if (primary === fallback) throw new GatewayConfigError('the fallback is the same as the primary, so it could never help');
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > MAX_TIMEOUT_MS) throw new GatewayConfigError(`timeoutMs must be a whole number from 50 to ${MAX_TIMEOUT_MS}`);
  return { primary, fallback, timeoutMs };
}

interface Reply {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

// One request to one upstream. Rejects on a connection error, a reset, or no complete answer within timeoutMs.
function ask(origin: string, method: string, pathAndQuery: string, headers: Record<string, string>, body: Buffer, timeoutMs: number): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const u = new URL(origin);
    let done = false;
    const finish = (fn: () => void): void => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        fn();
      }
    };
    const req = http.request({ host: u.hostname, port: u.port, method, path: pathAndQuery, headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => finish(() => resolve({ status: res.statusCode ?? 502, headers: flat(res.headers), body: Buffer.concat(chunks) })));
      res.on('error', (e) => finish(() => reject(e)));
      res.on('aborted', () => finish(() => reject(new Error('the upstream closed the connection part way'))));
    });
    const timer = setTimeout(() => {
      finish(() => reject(new Error(`no complete answer in ${timeoutMs} ms`)));
      req.destroy();
    }, timeoutMs);
    req.on('error', (e) => finish(() => reject(e)));
    req.end(body);
  });
}

function flat(h: http.IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) if (v !== undefined) out[k] = Array.isArray(v) ? v.join(', ') : v;
  return out;
}

const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'host']);

export interface Stats {
  requests: number;
  primary: number;
  fallback: number;
  passedThrough4xx: number;
  bothDown: number;
}

export interface Gateway {
  url: string;
  stats: () => Stats;
  close: () => Promise<void>;
}

export async function startGateway(config: GatewayConfig, port = 0): Promise<Gateway> {
  const stats: Stats = { requests: 0, primary: 0, fallback: 0, passedThrough4xx: 0, bothDown: 0 };
  const server = http.createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = Buffer.concat(chunks);
      const url = req.url ?? '/';
      if (url === '/gateway/health') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'ok' }));
        return;
      }
      if (url === '/gateway/stats') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(stats));
        return;
      }
      stats.requests += 1;
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(flat(req.headers))) if (!HOP.has(k)) headers[k] = v;
      const send = (r: Reply, servedBy: string, reason?: string): void => {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(r.headers)) if (!HOP.has(k)) out[k] = v;
        out[SERVED_BY] = servedBy;
        if (reason !== undefined) out[FALLBACK_REASON] = reason;
        res.writeHead(r.status, out).end(r.body);
      };
      let reason: string;
      try {
        const first = await ask(config.primary, req.method ?? 'GET', url, headers, body, config.timeoutMs);
        if (first.status < 500) {
          if (first.status >= 400) stats.passedThrough4xx += 1;
          stats.primary += 1;
          send(first, 'primary');
          return;
        }
        reason = `primary answered ${first.status}`;
      } catch (e) {
        reason = `primary failed: ${(e as Error).message}`;
      }
      try {
        const second = await ask(config.fallback, req.method ?? 'GET', url, headers, body, config.timeoutMs);
        stats.fallback += 1;
        send(second, 'fallback', reason);
      } catch (e) {
        stats.bothDown += 1;
        res.writeHead(503, { 'content-type': 'application/json', [SERVED_BY]: 'none', [FALLBACK_REASON]: reason }).end(JSON.stringify({ error: 'no upstream could answer', primary: reason, fallback: (e as Error).message }));
      }
    })();
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const actual = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${actual}`,
    stats: () => ({ ...stats }),
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
