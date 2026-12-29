// The approvals gateway: the only way a status change is signed in this pack. It sits between the person and the practice API and
//   1. checks the signer's own password by signing in to the API as them (a signature is not a shared key),
//   2. needs a stated meaning and a reason,
//   3. makes the change with the signer's own token, so the API's own rules still apply,
//   4. writes one audit line for it, whether it was done or refused, with a hash chained to the line before.
// `defect` switches on one seeded fault, so the qualification scripts can be shown to catch it. Everything here is invented.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { appendEntry, GENESIS, headOf, parseTrail, toLines } from './audit.ts';
import type { Entry, Fields } from './audit.ts';
import { call } from './api.ts';

const MAX_BODY = 16 * 1024; // a signature request is small; anything bigger is refused
const MAX_TEXT = 500; // stored free text is cut here
export const MEANINGS = ['reviewed', 'approved', 'released'] as const;
export const DEFECTS = ['skip-audit-on-cancel', 'weak-signature', 'no-reason', 'weak-chain'] as const;
export type Defect = (typeof DEFECTS)[number];

export type GatewayOptions = { apiUrl: string; trailFile: string; now: () => string; defect?: Defect; weakToken?: string };
export type Gateway = { url: string; stop: () => Promise<void>; trail: () => Entry[]; head: () => string };

export async function startGateway(opts: GatewayOptions): Promise<Gateway> {
  fs.writeFileSync(opts.trailFile, '');
  const trail = (): Entry[] => parseTrail(fs.readFileSync(opts.trailFile, 'utf8'));
  // Serialised, so two approvals at once cannot take the same line number.
  let chain: Promise<unknown> = Promise.resolve();
  const record = (fields: Fields): Promise<Entry> => {
    const job = chain.then(() => {
      const t = trail();
      const e = appendEntry(t, fields, opts.now());
      const stored = opts.defect === 'weak-chain' ? { ...e, prev: GENESIS } : e; // the seeded fault: the chain is not kept
      fs.appendFileSync(opts.trailFile, toLines([stored]));
      return stored;
    });
    chain = job.catch(() => undefined);
    return job;
  };

  // One order change at a time: read, change and audit line are one section, so two approvals cannot log the same old status.
  let lock: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => { const run = lock.then(fn); lock = run.catch(() => undefined); return run; };

  const send = (res: http.ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const readBody = (req: http.IncomingMessage) => new Promise<any>((resolve) => {
    let raw = ''; let tooBig = false;
    req.on('data', (c) => { raw += c; if (raw.length > MAX_BODY && !tooBig) { tooBig = true; raw = ''; resolve(null); req.resume(); } });
    req.on('end', () => { if (tooBig) return; try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve(null); } });
  });

  async function approve(body: any, res: http.ServerResponse) {
    const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');
    const email = str(body?.email); const orderId = str(body?.order_id); const to = str(body?.status);
    const reason = str(body?.reason); const meaning = str(body?.meaning);
    const base: Fields = { user: email || 'unknown', action: 'status-change', record: orderId, from: '', to, reason, meaning, outcome: 'refused', detail: '' };
    const refuse = async (status: number, detail: string, message: string) => {
      await record({ ...base, detail });
      send(res, status, { error: message, code: detail });
    };
    if (!email || !str(body?.password) || !orderId || !to) return refuse(400, 'missing-field', 'email, password, order_id and status are required');
    if (opts.defect !== 'weak-signature' && !(MEANINGS as readonly string[]).includes(meaning)) return refuse(400, 'missing-meaning', `meaning must be one of: ${MEANINGS.join(', ')}`);
    if (opts.defect !== 'no-reason' && !reason) return refuse(400, 'missing-reason', 'a reason is required');

    // The signer proves who they are with their own password. The seeded fault skips this and uses a token held by the gateway.
    let token: string; let name: string; let role: string;
    if (opts.defect === 'weak-signature' && opts.weakToken) {
      token = opts.weakToken; name = email; role = 'admin';
    } else {
      const login = await call(opts.apiUrl, 'POST', '/auth/login', { email, password: body.password });
      if (login.status !== 200) return refuse(401, 'bad-credentials', 'the email or password is not right');
      token = login.body.token; name = login.body.user.name; role = login.body.user.role;
    }
    if (role !== 'admin') return refuse(403, 'not-staff', 'only shop staff can sign an approval');

    return exclusive(async () => {
      const before = await call(opts.apiUrl, 'GET', `/orders/${encodeURIComponent(orderId)}`, undefined, token);
      if (before.status !== 200) return refuse(before.status === 404 ? 404 : 502, `api-${before.status}`, 'the order could not be read');
      base.from = before.body.status;
      const change = await call(opts.apiUrl, 'PATCH', `/orders/${encodeURIComponent(orderId)}/status`, { status: to }, token);
      if (change.status !== 200) return refuse(change.status, `api-${change.status}`, change.body?.error ?? 'the change was refused');

      // The seeded fault: a cancellation leaves no line in the trail.
      let entry: Entry | null = null;
      try {
        entry = opts.defect === 'skip-audit-on-cancel' && to === 'cancelled' ? null : await record({ ...base, outcome: 'done', detail: '', reason });
      } catch (e) {
        // Fail closed: the change is made but there is no line for it. Say so, so nobody assumes it was recorded.
        return send(res, 500, { error: 'the order was changed but the audit line could not be written', code: 'change-not-recorded', detail: (e as Error).message });
      }
      const signedAt = entry ? entry.at : opts.now(); // the time on the signature is the time on its audit line
      send(res, 200, { order: change.body, signature: { printed_name: name, signed_at: signedAt, meaning }, entry: entry && { seq: entry.seq, at: entry.at, hash: entry.hash } });
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/audit') return send(res, 200, { entries: trail(), head: headOf(trail()) });
      if (req.method === 'GET' && req.url === '/health') return send(res, 200, { status: 'ok', gateway: '1.0.0' });
      if (req.method === 'POST' && req.url === '/approvals') {
        const body = await readBody(req);
        if (body === null) return send(res, 400, { error: 'the body is not valid JSON' });
        return await approve(body, res);
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      send(res, 500, { error: 'gateway failed', detail: (e as Error).message });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, stop: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }), trail, head: () => headOf(trail()) };
}
