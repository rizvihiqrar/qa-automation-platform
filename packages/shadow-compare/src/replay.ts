// Sends each request to both services and collects the differences. The only place that touches the network.
import { compare, KINDS, type Difference, type Kind, type Response } from './compare.ts';
import { InputError, METHODS, type RequestSpec } from './requests.ts';
import type { Rules } from './rules.ts';

export class UnreachableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnreachableError';
  }
}

export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body?: string; redirect: 'manual'; signal: AbortSignal }) => Promise<globalThis.Response>;

export interface ReplayOptions {
  oldBase: string;
  newBase: string;
  rules: Rules;
  allowWrites?: boolean;
  scanOnly?: boolean;
  timeoutMs?: number;
  fetcher?: Fetcher;
}

export interface Reported extends Difference {
  request: string;
  method: string;
  path: string;
}

export interface Skipped {
  request: string;
  reason: string;
}

export interface Result {
  total: number;
  compared: number;
  identical: number;
  different: number;
  sampledOut: number;
  skipped: Skipped[];
  noise: number;
  differences: Reported[];
  byKind: Record<string, number>;
}

export const label = (r: RequestSpec): string => r.name ?? `${r.method} ${r.path}`;

/** Which requests the sample rate keeps. Deterministic: the same index always gives the same answer. */
export const sampled = (index: number, rate: number): boolean => Math.ceil((index + 1) * rate - 1e-9) > Math.ceil(index * rate - 1e-9);

const READ_ONLY = ['GET', 'HEAD'];
const SAFE = ['GET', 'HEAD', 'OPTIONS'];

export const isLocalHost = (host: string): boolean => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

/** Checks a base URL. Returns the clean URL (no trailing slash) or throws. */
export function checkBase(raw: string, allowRemote: boolean, which: string): string {
  let u: URL;
  try { u = new URL(raw); } catch { throw new InputError([`The ${which} base URL "${raw}" is not a URL.`]); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new InputError([`The ${which} base URL must start with http:// or https://.`]);
  if (u.username || u.password) throw new InputError([`The ${which} base URL must not hold a user name or password.`]);
  if (!allowRemote && !isLocalHost(u.hostname)) {
    throw new InputError([`The ${which} base URL ${u.origin} is not on this computer. Nothing was sent. Use --allow-remote only if you mean to send requests there.`]);
  }
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

const toHeaders = (h: Headers): Record<string, string> => {
  const out: Record<string, string> = {};
  h.forEach((v, k) => { out[k.toLowerCase()] = v; });
  return out;
};

async function send(base: string, req: RequestSpec, opts: ReplayOptions, which: string): Promise<Response> {
  const url = `${base}${req.path}`;
  // The request goes only where the base URL says, whatever the path holds.
  let origin = '';
  try { origin = new URL(url).origin; } catch { /* reported below */ }
  if (origin !== new URL(base).origin) throw new InputError([`The path ${req.path} would leave ${base}.`]);
  const fetcher: Fetcher = opts.fetcher ?? ((u, init) => fetch(u, init));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 10000);
  const start = performance.now();
  try {
    const init: Parameters<Fetcher>[1] = { method: req.method, headers: req.headers, redirect: 'manual', signal: ctl.signal };
    if (req.body !== null && req.method !== 'GET' && req.method !== 'HEAD') init.body = req.body;
    const res = await fetcher(url, init);
    const body = await res.text();
    return { status: res.status, headers: toHeaders(res.headers), body, ms: performance.now() - start };
  } catch (err) {
    const why = err instanceof Error && err.name === 'AbortError' ? 'timed out' : (err instanceof Error && err.cause instanceof Error ? err.cause.message : err instanceof Error ? err.message : String(err));
    throw new UnreachableError(`Could not get an answer from the ${which} service at ${base} for ${label(req)}: ${why}.`);
  } finally {
    clearTimeout(timer);
  }
}

export async function replay(requests: RequestSpec[], opts: ReplayOptions): Promise<Result> {
  const result: Result = { total: requests.length, compared: 0, identical: 0, different: 0, sampledOut: 0, skipped: [], noise: 0, differences: [], byKind: {} };
  const counts = new Map<Kind, number>();
  for (const [i, req] of requests.entries()) {
    if (!sampled(i, opts.rules.sampleRate)) { result.sampledOut += 1; continue; }
    const allowed = opts.scanOnly ? READ_ONLY : opts.allowWrites ? METHODS : SAFE;
    if (!allowed.includes(req.method)) {
      const reason = opts.scanOnly ? '--scan-only sends only GET and HEAD' : 'it can change data; use --allow-writes to send it to both';
      result.skipped.push({ request: label(req), reason });
      continue;
    }
    // Same time, in order: both services get this request together, and the next one waits.
    const [a, b] = await Promise.all([send(opts.oldBase, req, opts, 'old'), send(opts.newBase, req, opts, 'new')]);
    const cmp = compare(a, b, opts.rules);
    result.compared += 1;
    result.noise += cmp.noise;
    if (cmp.differences.length === 0) result.identical += 1;
    else result.different += 1;
    for (const d of cmp.differences) {
      result.differences.push({ request: label(req), method: req.method, path: req.path, ...d });
      counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1);
    }
  }
  for (const k of KINDS) if (counts.has(k)) result.byKind[k] = counts.get(k) as number;
  return result;
}

