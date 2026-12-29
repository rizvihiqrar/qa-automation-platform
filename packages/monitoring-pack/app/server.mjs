// Desk Queue with metrics: the same made-up ticket service, plus GET /metrics in the Prometheus text format and two
// switches that make it misbehave on purpose, so alerts can be seen firing. Plain Node, no libraries.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5];
export const METRIC_NAMES = ['deskqueue_http_requests_total', 'deskqueue_http_request_duration_seconds', 'deskqueue_tickets_open', 'deskqueue_uptime_seconds'];

function send(res, status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain; version=0.0.4; charset=utf-8' : 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), ...headers });
  res.end(text);
}

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 4096) return req.destroy(new Error('body too large')); // faults and tickets are tiny
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

export function createApp() {
  const tickets = [];
  const startedAt = Date.now();
  const counts = new Map(); // "route|status" -> n
  const hist = new Map(); // route -> { buckets: number[], sum, count }
  const faults = { errors: false, slowMs: 0 };

  function observe(route, status, seconds) {
    counts.set(`${route}|${status}`, (counts.get(`${route}|${status}`) ?? 0) + 1);
    const h = hist.get(route) ?? { buckets: BUCKETS.map(() => 0), sum: 0, count: 0 };
    BUCKETS.forEach((b, i) => { if (seconds <= b) h.buckets[i] += 1; });
    h.sum += seconds;
    h.count += 1;
    hist.set(route, h);
  }

  function metricsText() {
    const out = [];
    out.push('# HELP deskqueue_http_requests_total Requests handled, by route and status.', '# TYPE deskqueue_http_requests_total counter');
    for (const [k, n] of [...counts].sort()) {
      const [route, status] = k.split('|');
      out.push(`deskqueue_http_requests_total{route="${route}",status="${status}"} ${n}`);
    }
    out.push('# HELP deskqueue_http_request_duration_seconds Time to answer a request, by route.', '# TYPE deskqueue_http_request_duration_seconds histogram');
    for (const [route, h] of [...hist].sort()) {
      BUCKETS.forEach((b, i) => out.push(`deskqueue_http_request_duration_seconds_bucket{route="${route}",le="${b}"} ${h.buckets[i]}`));
      out.push(`deskqueue_http_request_duration_seconds_bucket{route="${route}",le="+Inf"} ${h.count}`);
      out.push(`deskqueue_http_request_duration_seconds_sum{route="${route}"} ${h.sum}`, `deskqueue_http_request_duration_seconds_count{route="${route}"} ${h.count}`);
    }
    out.push('# HELP deskqueue_tickets_open Tickets that are open now.', '# TYPE deskqueue_tickets_open gauge', `deskqueue_tickets_open ${tickets.filter((t) => t.status === 'open').length}`);
    out.push('# HELP deskqueue_uptime_seconds Seconds since the service started.', '# TYPE deskqueue_uptime_seconds gauge', `deskqueue_uptime_seconds ${Math.floor((Date.now() - startedAt) / 1000)}`);
    return out.join('\n') + '\n';
  }

  const server = http.createServer(async (req, res) => {
    const began = process.hrtime.bigint();
    const method = req.method ?? 'GET';
    let route = 'other';
    const done = (status, body, headers) => {
      send(res, status, body, headers);
      observe(route, status, Number(process.hrtime.bigint() - began) / 1e9);
    };
    try {
      const path = (new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\/+$/, '')) || '/';
      if (path === '/metrics') return send(res, 200, metricsText()); // not counted: scraping must not move the numbers it reports
      if (path === '/faults' && method === 'POST') {
        let f;
        try { f = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'body must be JSON' }); }
        faults.errors = f?.errors === true;
        faults.slowMs = Number.isFinite(f?.slowMs) && f.slowMs > 0 ? Math.min(f.slowMs, 5000) : 0;
        return send(res, 200, faults);
      }
      route = path === '/health' ? '/health' : path === '/tickets' ? '/tickets' : 'other';
      if (route !== '/health') {
        if (faults.slowMs > 0) await new Promise((r) => setTimeout(r, faults.slowMs));
        if (faults.errors) return done(500, { error: 'fault switched on' });
      }
      if (path === '/health') return done(200, { status: 'ok', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
      if (path === '/tickets' && method === 'GET') return done(200, { tickets });
      if (path === '/tickets' && method === 'POST') {
        let data;
        try { data = JSON.parse(await readBody(req)); } catch { return done(400, { error: 'body must be JSON' }); }
        const title = typeof data?.title === 'string' ? data.title.trim() : '';
        if (title.length === 0 || title.length > 80) return done(400, { error: 'title must be 1 to 80 characters' });
        const t = { id: `T-${tickets.length + 1}`, title, status: 'open' };
        tickets.push(t);
        return done(201, t);
      }
      return done(404, { error: 'not found' });
    } catch {
      if (!res.headersSent) done(500, { error: 'server error' });
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 8080);
  const server = createApp();
  server.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`desk-queue listening on ${port}`));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}
