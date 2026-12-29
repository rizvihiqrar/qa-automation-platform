// Desk Queue: a tiny made-up service that keeps a list of support tickets in memory.
// Plain Node, no libraries, so the image has nothing to install.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const MAX_BODY_BYTES = 1024;
export const TITLE_MAX = 80;

function send(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), ...headers });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return; // keep draining the upload so the 413 answer can be delivered
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        reject(Object.assign(new Error('too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createApp() {
  const tickets = [];
  const startedAt = Date.now();
  return http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    try {
      let url;
      try {
        url = new URL(req.url ?? '/', 'http://localhost');
      } catch {
        return send(res, 400, { error: 'bad request target' });
      }
      const path = url.pathname.replace(/\/+$/, '') || '/';
      if (path === '/health') {
        if (method !== 'GET') return send(res, 405, { error: 'method not allowed' }, { allow: 'GET' });
        return send(res, 200, { status: 'ok', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
      }
      if (path === '/tickets') {
        if (method === 'GET') return send(res, 200, { tickets });
        if (method !== 'POST') return send(res, 405, { error: 'method not allowed' }, { allow: 'GET, POST' });
        let data;
        try {
          data = JSON.parse(await readBody(req));
        } catch (err) {
          if (err && err.status === 413) return send(res, 413, { error: `body is over ${MAX_BODY_BYTES} bytes` }, { connection: 'close' });
          return send(res, 400, { error: 'body must be JSON' });
        }
        const title = typeof data?.title === 'string' ? data.title.trim() : '';
        if (title.length === 0 || title.length > TITLE_MAX) return send(res, 400, { error: `title must be 1 to ${TITLE_MAX} characters` });
        const ticket = { id: `T-${tickets.length + 1}`, title, status: 'open' };
        tickets.push(ticket);
        return send(res, 201, ticket);
      }
      const one = /^\/tickets\/(T-[0-9]+)$/.exec(path);
      if (one) {
        if (method !== 'GET') return send(res, 405, { error: 'method not allowed' }, { allow: 'GET' });
        const found = tickets.find((t) => t.id === one[1]);
        return found ? send(res, 200, found) : send(res, 404, { error: 'no such ticket' });
      }
      return send(res, 404, { error: 'not found' });
    } catch {
      if (!res.headersSent) send(res, 500, { error: 'server error' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 8080);
  const server = createApp();
  server.listen(port, '0.0.0.0', () => console.log(`desk-queue listening on ${port}`));
  // Docker sends SIGTERM on "docker stop": finish open requests and exit 0.
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      console.log(`desk-queue stopping on ${signal}`);
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(1), 5000).unref();
    });
  }
}
