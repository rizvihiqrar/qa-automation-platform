// Label Service: a tiny made-up service that makes shelf labels. It exists so the pipeline has something to ship.
import fs from 'node:fs';
import http from 'node:http';

export const VERSION = fs.readFileSync(new URL('./VERSION', import.meta.url), 'utf8').trim();
export const QTY_MAX = 999;

// "AB-1234" and a quantity from 1 to QTY_MAX make "AB-1234 x12".
export function labelFor(sku, qty) {
  if (!/^[A-Z]{2}-[0-9]{4}$/.test(String(sku))) throw new RangeError('sku must look like AB-1234');
  if (!Number.isInteger(qty) || qty < 1 || qty > QTY_MAX) throw new RangeError(`qty must be a whole number from 1 to ${QTY_MAX}`);
  return `${sku} x${qty}`;
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

export function createApp() {
  return http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      return send(res, 400, { error: 'bad request target' });
    }
    if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/health') return send(res, 200, { status: 'ok' });
    if (path === '/version') return send(res, 200, { version: VERSION });
    const m = /^\/labels\/([^/]+)$/.exec(path);
    if (m) {
      const qty = Number(url.searchParams.get('qty') ?? '1');
      try {
        return send(res, 200, { label: labelFor(decodeURIComponent(m[1]), qty) });
      } catch (err) {
        return send(res, 400, { error: err instanceof Error ? err.message : 'bad request' });
      }
    }
    return send(res, 404, { error: 'not found' });
  });
}
