// A tiny upstream for the tests and the demo: it answers every request with its own name, so a test can tell who replied.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Upstream {
  url: string;
  port: number;
  hits: () => number;
  setMode: (mode: Mode) => void;
  close: () => Promise<void>;
}

// ok: normal answers. slow: answers after delayMs. error: always 500. bad: 404 on /missing, as a client mistake would be.
export type Mode = { kind: 'ok' } | { kind: 'slow'; delayMs: number } | { kind: 'error' };

export async function startUpstream(name: string, port = 0, host = '127.0.0.1'): Promise<Upstream> {
  let mode: Mode = { kind: 'ok' };
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    const reply = (): void => {
      if (mode.kind === 'error') {
        res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `${name} is broken` }));
      } else if (req.url === '/missing') {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'no such item', from: name }));
      } else {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ answer: 'ok', from: name, path: req.url }));
      }
    };
    req.resume();
    if (mode.kind === 'slow') setTimeout(reply, mode.delayMs);
    else reply();
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  const actual = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${actual}`,
    port: actual,
    hits: () => hits,
    setMode: (m) => { mode = m; },
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
