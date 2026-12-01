// A small JSON API over the warehouse rules in stock.js, with Node's own http module.
//
//   GET  /health
//   POST /reset                             back to the seed data (tests and the JMeter plan start here)
//   GET  /items            GET /items/:sku  on hand, reserved, available
//   POST /purchase-orders                   { supplier, lines: [{ sku, qty }] }
//   GET  /purchase-orders/:id
//   POST /purchase-orders/:id/receipts      { notice, lines: [{ sku, qty }] }   201, or 200 for a repeated notice
//   POST /sales-orders                      { sku, qty }
//   GET  /sales-orders/:id
//   POST /sales-orders/:id/shipments        { qty }
//
// Errors are { error: code, message, ...details } with 400, 404, 409 or 422.

import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createStore, SupplyError } from './stock.js';

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

export const MAX_BODY_BYTES = 100 * 1024;

// The body must be a JSON object (null or a list is a 400, not a crash further on), and at most
// 100 kb: the API shares its process with the JMeter run, so one huge body must not stall it.
const readJson = (req) => new Promise((resolve, reject) => {
  let data = '';
  let bytes = 0;
  req.setEncoding('utf8');
  req.on('data', (chunk) => {
    bytes += Buffer.byteLength(chunk);
    if (bytes > MAX_BODY_BYTES) {
      req.removeAllListeners('data');
      req.resume();
      return reject(new SupplyError(413, 'too_large', `the body is over ${MAX_BODY_BYTES} bytes`));
    }
    data += chunk;
  });
  req.on('end', () => {
    if (bytes > MAX_BODY_BYTES) return;
    if (!data) return resolve({});
    let body;
    try { body = JSON.parse(data); } catch { return reject(new SupplyError(400, 'invalid_json', 'the body is not JSON')); }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return reject(new SupplyError(400, 'invalid', 'the body must be a JSON object'));
    resolve(body);
  });
  req.on('error', reject);
});

/** @param {Parameters<typeof createStore>[0]} [options] */
export function createApp(options) {
  const store = createStore(options);

  /** @type {[string, RegExp, (m: RegExpMatchArray, body: any) => Promise<[number, unknown]> | [number, unknown]][]} */
  const routes = [
    ['GET', /^\/health$/, () => [200, { ok: true }]],
    ['POST', /^\/reset$/, () => { store.reset(); return [200, { ok: true }]; }],
    ['GET', /^\/items$/, () => [200, store.items()]],
    ['GET', /^\/items\/([^/]+)$/, (m) => [200, store.item(m[1])]],
    ['POST', /^\/purchase-orders$/, (_, body) => [201, store.createPurchaseOrder(body)]],
    ['GET', /^\/purchase-orders\/([^/]+)$/, (m) => [200, store.purchaseOrder(m[1])]],
    ['POST', /^\/purchase-orders\/([^/]+)\/receipts$/, (m, body) => {
      const result = store.receive(m[1], body);
      return [result.duplicate ? 200 : 201, result];
    }],
    ['POST', /^\/sales-orders$/, async (_, body) => [201, await store.placeOrder(body)]],
    ['GET', /^\/sales-orders\/([^/]+)$/, (m) => [200, store.salesOrder(m[1])]],
    ['POST', /^\/sales-orders\/([^/]+)\/shipments$/, (m, body) => [201, store.ship(m[1], body)]],
  ];

  const server = http.createServer(async (req, res) => {
    // Routes match the raw path; only the captured ids are decoded, inside the try, so an encoded
    // slash cannot change the route and a broken escape (%E0) is a 400, not a crashed process.
    const path = (req.url ?? '/').split('?')[0];
    try {
      const matching = routes.filter(([, re]) => re.test(path));
      if (matching.length === 0) return send(res, 404, { error: 'not_found', message: `no route ${path}` });
      const route = matching.find(([method]) => method === req.method);
      if (!route) return send(res, 405, { error: 'method_not_allowed', message: `${req.method} ${path}` });
      let match;
      try {
        match = path.match(route[1]).map((part, i) => (i === 0 ? part : decodeURIComponent(part)));
      } catch {
        return send(res, 400, { error: 'invalid_path', message: 'the path has a broken % escape' });
      }
      const body = req.method === 'POST' ? await readJson(req) : {};
      const [status, out] = await route[2](/** @type {RegExpMatchArray} */ (match), body);
      send(res, status, out);
    } catch (err) {
      if (err instanceof SupplyError) return send(res, err.status, { error: err.code, message: err.message, ...err.details });
      send(res, 500, { error: 'internal', message: String(err?.message ?? err) });
    }
  });
  return { server, store };
}

/**
 * Starts the app on a port (0 = any free one) and returns its base URL and a close function.
 * @param {{ port?: number, host?: string } & Parameters<typeof createStore>[0]} [options]
 */
export async function start({ port = 0, host = '127.0.0.1', ...options } = {}) {
  const { server, store } = createApp(options);
  await new Promise((resolve) => server.listen(port, host, () => resolve(undefined)));
  const address = server.address();
  const actual = typeof address === 'object' && address ? address.port : port;
  return {
    url: `http://${host}:${actual}`,
    store,
    // fetch keeps connections open; close them, or server.close waits for them to time out
    close: () => new Promise((resolve) => { server.close(() => resolve(undefined)); server.closeAllConnections(); }),
  };
}

// node src/server.js [port]   (SUPPLY_BUGS=last-unit,... plants bugs, for the JMeter break demo)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 3300);
  const bugs = (process.env.SUPPLY_BUGS ?? '').split(',').filter(Boolean);
  const app = await start({ port, bugs });
  console.log(`supply-chain-api on ${app.url}${bugs.length ? ` (planted bugs: ${bugs.join(', ')})` : ''}`);
}
