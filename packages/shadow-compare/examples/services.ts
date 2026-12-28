// Two tiny made-up services for the demo and the tests: the Tasklane quote service, v1 (live) and v2 (candidate).
// v2 differs from v1 in 8 seeded ways (see seeded-differences.json) and in harmless noise the rules file ignores.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Running {
  url: string;
  close: () => Promise<void>;
  /** Every request the service received, as "METHOD /path". */
  seen: string[];
}

const customers: Record<string, { id: string; name: string; tier: string; phone: string; tags: string[] }> = {
  'c-17': { id: 'c-17', name: 'Harbourline Dental', tier: 'gold', phone: '555-0117', tags: ['net-30', 'tax-exempt', 'priority'] },
  'c-18': { id: 'c-18', name: 'Maple Row Bakery', tier: 'standard', phone: '555-0118', tags: ['net-15'] },
};

// Prices are in dollars. W-300 is 10.0 in v1 and 10.0004 in v2: float noise, within the demo tolerance.
const prices: Record<string, number> = { 'W-100': 19.99, 'G-200': 12.5, 'W-300': 10, 'W-400': 7.25 };

interface Quote { id: string; customer: string; lines: Array<{ sku: string; qty: number }>; subtotalCents: number }
const quotes: Quote[] = [
  { id: 'q-1001', customer: 'c-17', lines: [{ sku: 'W-100', qty: 3 }], subtotalCents: 5997 },
  { id: 'q-1002', customer: 'c-17', lines: [{ sku: 'G-200', qty: 8 }], subtotalCents: 10000 },
  { id: 'q-1003', customer: 'c-18', lines: [{ sku: 'W-300', qty: 5 }], subtotalCents: 5000 },
];

const SLOW_MS = 400;

export function startService(version: 1 | 2): Promise<Running> {
  const v2 = version === 2;
  let counter = 0;
  const seen: string[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      counter += 1;
      const url = new URL(req.url ?? '/', 'http://localhost');
      seen.push(`${req.method} ${url.pathname}${url.search}`);
      // Noise: ids and times that differ on every call and mean nothing.
      const noise = { requestId: `${v2 ? 'rq' : 'req'}-${counter}`, generatedAt: new Date(Date.now() + (v2 ? 1000 : 0)).toISOString() };
      const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'x-request-id': noise.requestId, 'cache-control': 'max-age=60' };
      if (v2) headers['x-trace-id'] = `trace-${counter}`;
      const send = (status: number, body: unknown, delayMs = 0): void => {
        setTimeout(() => {
          res.writeHead(status, headers);
          res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
        }, delayMs);
      };
      const parts = url.pathname.split('/').filter(Boolean);
      const get = req.method === 'GET' || req.method === 'HEAD';

      if (get && url.pathname === '/health') return send(200, { status: 'ok', ...noise });

      if (get && parts[0] === 'quotes' && parts.length === 2) {
        const q = quotes.find((x) => x.id === parts[1]);
        if (!q) return send(v2 ? 410 : 404, { error: 'quote not found', ...noise });
        // Seeded: v2 rounds the total down where v1 rounds to the nearest cent.
        const exact = (q.subtotalCents * 113) / 100;
        const totalCents = v2 ? Math.floor(exact) : Math.round(exact);
        // Seeded: v2 changes the caching header on q-1003.
        if (v2 && q.id === 'q-1003') headers['cache-control'] = 'no-store';
        return send(200, { id: q.id, customer: q.customer, lines: q.lines, subtotal: q.subtotalCents / 100, total: totalCents / 100, status: 'open', ...noise });
      }

      if (get && url.pathname === '/quotes') {
        const customer = url.searchParams.get('customer');
        const list = quotes.filter((x) => customer === null || x.customer === customer);
        // Seeded: v2 lists newest first, v1 oldest first.
        const ordered = v2 ? [...list].reverse() : list;
        return send(200, { count: list.length, items: ordered.map((x) => ({ id: x.id, customer: x.customer, subtotal: x.subtotalCents / 100, fetchedAt: noise.generatedAt })), requestId: noise.requestId });
      }

      if (req.method === 'POST' && url.pathname === '/quotes') {
        return send(201, { id: 'q-2001', status: 'open', ...noise });
      }

      if (get && parts[0] === 'prices' && parts.length === 2) {
        const sku = parts[1] as string;
        if (!Object.hasOwn(prices, sku)) return send(404, { error: 'unknown sku', ...noise });
        const price = prices[sku] as number;
        // Seeded: v2 adds a field (W-100), sends the price as text (G-200) and answers slowly (W-400).
        if (v2 && sku === 'W-100') return send(200, { sku, price, currency: 'CAD', ...noise });
        if (v2 && sku === 'G-200') return send(200, { sku, price: price.toFixed(2), ...noise });
        if (v2 && sku === 'W-300') return send(200, { sku, price: price + 0.0004, ...noise });
        if (v2 && sku === 'W-400') return send(200, { sku, price, ...noise }, SLOW_MS);
        return send(200, { sku, price, ...noise });
      }

      if (get && parts[0] === 'customers' && parts.length === 2) {
        const c = customers[parts[1] as string];
        if (!c) return send(404, { error: 'unknown customer', ...noise });
        // Seeded: v2 drops phone for c-17. Harmless: v2 lists the tags in another order.
        if (v2 && c.id === 'c-17') {
          const { phone: _phone, ...rest } = c;
          return send(200, { ...rest, tags: [...c.tags].reverse(), ...noise });
        }
        return send(200, { ...c, ...noise });
      }

      return send(404, { error: 'no such route', ...noise });
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        seen,
        close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
      });
    });
  });
}
