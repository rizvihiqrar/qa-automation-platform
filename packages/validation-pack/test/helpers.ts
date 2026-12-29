import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REQUIREMENTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'requirements.json'), 'utf8'));
// The scripts that must fail for each seeded fault, and no others.
export const FAULTS: Record<string, string[]> = {
  'skip-audit-on-cancel': ['OQ-06'],
  'weak-signature': ['OQ-08', 'OQ-09'],
  'no-reason': ['OQ-08'],
  'weak-chain': ['OQ-06', 'OQ-07', 'PQ-01'],
};
export const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'valpack-'));

// A fixed clock for the gateway: one second per reading.
export const clock = () => { let n = 0; return () => new Date(Date.UTC(2026, 11, 28, 9, 0, n++)).toISOString(); };

// A very small stand-in for the practice API, with the same status rules, so the gateway can be tested fast and without a server
// process. Users: boss (admin, password boss-pw), cust (customer, password cust-pw). Orders start pending.
export async function fakeApi(): Promise<{ url: string; orders: Map<string, { id: string; status: string }>; stop: () => Promise<void> }> {
  const orders = new Map<string, { id: string; status: string }>([['1', { id: '1', status: 'pending' }], ['2', { id: '2', status: 'pending' }]]);
  const users: Record<string, { pw: string; name: string; role: string }> = { 'boss@x.test': { pw: 'boss-pw', name: 'Boss', role: 'admin' }, 'cust@x.test': { pw: 'cust-pw', name: 'Cust', role: 'user' } };
  const NEXT: Record<string, string[]> = { pending: ['processing', 'cancelled'], processing: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], cancelled: [] };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      const send = (s: number, b: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
      const token = (req.headers.authorization ?? '').replace('Bearer ', '');
      const who = token.startsWith('t:') ? token.slice(2) : '';
      if (req.method === 'POST' && req.url === '/auth/login') {
        const u = users[body.email];
        return u && u.pw === body.password ? send(200, { token: `t:${body.email}`, user: { name: u.name, role: u.role } }) : send(401, { error: 'Invalid credentials' });
      }
      const m = /^\/orders\/([^/]+)(\/status)?$/.exec(req.url ?? '');
      if (!m || !users[who]) return send(m ? 401 : 404, { error: 'no' });
      const order = orders.get(m[1]!);
      if (!order) return send(404, { error: 'not found' });
      if (req.method === 'GET' && !m[2]) return send(200, order);
      if (req.method === 'PATCH' && m[2]) {
        if (users[who]!.role !== 'admin' && body.status !== 'cancelled') return send(403, { error: 'Customers can only cancel an order' });
        if (!NEXT[order.status]?.includes(body.status)) return send(409, { error: `Cannot change order status from ${order.status} to ${body.status}` });
        order.status = body.status;
        return send(200, order);
      }
      send(404, { error: 'no' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, orders, stop: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
}
