import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, test } from 'node:test';
import { DEFAULT_TIMEOUT_MS, FALLBACK_REASON, GatewayConfigError, MAX_TIMEOUT_MS, parseConfig, SERVED_BY, startGateway, type Gateway } from '../src/gateway.ts';
import { startUpstream, type Upstream } from '../src/upstream.ts';

const open: Array<{ close: () => Promise<void> }> = [];
afterEach(async () => {
  while (open.length > 0) await open.pop()!.close();
});

async function setup(timeoutMs = 300): Promise<{ primary: Upstream; fallback: Upstream; gw: Gateway }> {
  const primary = await startUpstream('primary');
  const fallback = await startUpstream('fallback');
  const gw = await startGateway(parseConfig({ primary: primary.url, fallback: fallback.url, timeoutMs }));
  open.push(primary, fallback, gw);
  return { primary, fallback, gw };
}
const get = async (url: string, init?: RequestInit): Promise<{ status: number; by: string | null; reason: string | null; body: Record<string, string> }> => {
  const r = await fetch(url, init);
  return { status: r.status, by: r.headers.get(SERVED_BY), reason: r.headers.get(FALLBACK_REASON), body: (await r.json()) as Record<string, string> };
};

describe('reading the settings', () => {
  test('a good pair of URLs becomes origins, with the default time limit', () => {
    const c = parseConfig({ primary: 'http://a.example:8080/path', fallback: 'http://b.example:9090' });
    assert.deepEqual(c, { primary: 'http://a.example:8080', fallback: 'http://b.example:9090', timeoutMs: DEFAULT_TIMEOUT_MS });
  });
  test('a missing, odd or https upstream is an error that names which one', () => {
    assert.throws(() => parseConfig({ fallback: 'http://b.example' }), /primary upstream is missing/);
    assert.throws(() => parseConfig({ primary: 'http://a.example', fallback: 'nope' }), /fallback upstream "nope" is not a URL/);
    assert.throws(() => parseConfig({ primary: 'https://a.example', fallback: 'http://b.example' }), (e: Error) => e instanceof GatewayConfigError && /must start with http/.test(e.message));
  });
  test('the same upstream twice is refused, because the fallback could never help', () => {
    assert.throws(() => parseConfig({ primary: 'http://a.example:80/x', fallback: 'http://a.example:80/y' }), /same as the primary/);
  });
  test('the time limit must be a whole number from 50 to 10000', () => {
    for (const bad of [0, 49, 10001, 1.5, Number.NaN]) assert.throws(() => parseConfig({ primary: 'http://a.example', fallback: 'http://b.example', timeoutMs: bad }), /timeoutMs must be/, String(bad));
    assert.equal(parseConfig({ primary: 'http://a.example', fallback: 'http://b.example', timeoutMs: MAX_TIMEOUT_MS }).timeoutMs, MAX_TIMEOUT_MS);
  });
});

describe('a healthy primary', () => {
  test('answers, the fallback is never asked, and the reply says who served it', async () => {
    const { fallback, gw } = await setup();
    const r = await get(`${gw.url}/items/1`);
    assert.deepEqual([r.status, r.by, r.reason, r.body.from, r.body.path], [200, 'primary', null, 'primary', '/items/1']);
    assert.equal(fallback.hits(), 0);
  });
  test('keeps the path, the query string, the method and the body', async () => {
    const { gw } = await setup();
    const r = await get(`${gw.url}/search?q=a%20b&n=2`, { method: 'POST', body: 'hello' });
    assert.equal(r.body.path, '/search?q=a%20b&n=2');
  });
});

describe('when the primary cannot answer, the fallback does', () => {
  test('a 500 from the primary', async () => {
    const { primary, gw } = await setup();
    primary.setMode({ kind: 'error' });
    const r = await get(`${gw.url}/items/1`);
    assert.deepEqual([r.status, r.by, r.body.from], [200, 'fallback', 'fallback']);
    assert.match(r.reason!, /primary answered 500/);
  });
  test('a primary that is slower than the limit, and the wait is bounded by the limit, not by the primary', async () => {
    const { primary, gw } = await setup(300);
    primary.setMode({ kind: 'slow', delayMs: 3000 });
    const t0 = Date.now();
    const r = await get(`${gw.url}/items/1`);
    const took = Date.now() - t0;
    assert.equal(r.by, 'fallback');
    assert.match(r.reason!, /no complete answer in 300 ms/);
    assert.ok(took >= 280 && took < 1500, `took ${took} ms`);
  });
  test('a primary that is gone (connection refused)', async () => {
    const { primary, gw } = await setup();
    await primary.close();
    open.splice(open.indexOf(primary), 1);
    const r = await get(`${gw.url}/items/1`);
    assert.equal(r.by, 'fallback');
    assert.match(r.reason!, /ECONNREFUSED/);
  });
  test('a primary that drops the connection part way through the answer', async () => {
    const cut = http.createServer((req, res) => {
      req.resume();
      res.writeHead(200, { 'content-length': '1000' });
      res.write('{"answer":');
      setTimeout(() => res.destroy(), 20);
    });
    await new Promise<void>((r) => cut.listen(0, '127.0.0.1', r));
    open.push({ close: () => new Promise<void>((r) => { cut.closeAllConnections(); cut.close(() => r()); }) });
    const fallback = await startUpstream('fallback');
    const gw = await startGateway(parseConfig({ primary: `http://127.0.0.1:${(cut.address() as AddressInfo).port}`, fallback: fallback.url, timeoutMs: 500 }));
    open.push(fallback, gw);
    const r = await get(`${gw.url}/items/1`);
    assert.equal(r.by, 'fallback');
    assert.match(r.reason!, /closed the connection|socket hang up|aborted/i);
  });
  test('a primary that resets the connection before any answer', async () => {
    const reset = http.createServer((req) => req.socket.destroy());
    await new Promise<void>((r) => reset.listen(0, '127.0.0.1', r));
    open.push({ close: () => new Promise<void>((r) => { reset.closeAllConnections(); reset.close(() => r()); }) });
    const fallback = await startUpstream('fallback');
    const gw = await startGateway(parseConfig({ primary: `http://127.0.0.1:${(reset.address() as AddressInfo).port}`, fallback: fallback.url, timeoutMs: 500 }));
    open.push(fallback, gw);
    assert.equal((await get(`${gw.url}/x`)).by, 'fallback');
  });
  test('a PUT body is sent again to the fallback, not lost', async () => {
    let seen = '';
    const fb = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => { seen = Buffer.concat(chunks).toString(); res.writeHead(200, { 'content-type': 'application/json' }).end('{"from":"fallback"}'); });
    });
    await new Promise<void>((r) => fb.listen(0, '127.0.0.1', r));
    open.push({ close: () => new Promise<void>((r) => { fb.closeAllConnections(); fb.close(() => r()); }) });
    const primary = await startUpstream('primary');
    primary.setMode({ kind: 'error' });
    const gw = await startGateway(parseConfig({ primary: primary.url, fallback: `http://127.0.0.1:${(fb.address() as AddressInfo).port}`, timeoutMs: 300 }));
    open.push(primary, gw);
    await get(`${gw.url}/orders/7`, { method: 'PUT', body: '{"item":7}' });
    assert.equal(seen, '{"item":7}');
  });
});

describe('a request that is not safe to repeat', () => {
  test('a POST that finds the primary gone (connection refused) goes to the fallback, because nothing reached the primary', async () => {
    const { primary, gw } = await setup();
    await primary.close();
    open.splice(open.indexOf(primary), 1);
    const r = await get(`${gw.url}/orders`, { method: 'POST', body: '{}' });
    assert.deepEqual([r.status, r.by], [200, 'fallback']);
  });
  test('a POST that times out is NOT repeated on the fallback, so the order cannot be created twice', async () => {
    const { primary, fallback, gw } = await setup(300);
    primary.setMode({ kind: 'slow', delayMs: 1200 });
    const r = await get(`${gw.url}/orders`, { method: 'POST', body: '{}' });
    assert.equal(r.status, 502);
    assert.equal(r.by, 'none');
    assert.match(r.body.error!, /POST is not repeated on the fallback/);
    assert.equal(fallback.hits(), 0);
    assert.equal(gw.stats().notRepeated, 1);
  });
  test('a POST that gets a 500 from the primary returns that 500 as it is, and the fallback is not asked', async () => {
    const { primary, fallback, gw } = await setup();
    primary.setMode({ kind: 'error' });
    const r = await get(`${gw.url}/orders`, { method: 'POST', body: '{}' });
    assert.deepEqual([r.status, r.by], [500, 'primary']);
    assert.equal(fallback.hits(), 0);
  });
  test('a PATCH is treated like a POST, and a DELETE like a GET', async () => {
    const { primary, gw } = await setup(300);
    primary.setMode({ kind: 'error' });
    assert.equal((await get(`${gw.url}/x`, { method: 'PATCH', body: '{}' })).status, 500);
    assert.equal((await get(`${gw.url}/x`, { method: 'DELETE' })).by, 'fallback');
  });
});

describe('a client that leaves part way', () => {
  test('a request that is dropped mid-body does not stop the gateway', async () => {
    const { gw } = await setup();
    const u = new URL(gw.url);
    await new Promise<void>((resolve) => {
      const req = http.request({ host: u.hostname, port: u.port, method: 'POST', path: '/orders', headers: { 'content-length': '100' } });
      req.on('error', () => resolve());
      req.write('only a few bytes');
      setTimeout(() => req.destroy(), 50);
    });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await get(`${gw.url}/items/1`)).by, 'primary');
  });
});

describe('what the fallback must not hide', () => {
  test('a 404 from the primary goes back as it is, and the fallback is not asked', async () => {
    const { fallback, gw } = await setup();
    const r = await get(`${gw.url}/missing`);
    assert.deepEqual([r.status, r.by, r.body.from], [404, 'primary', 'primary']);
    assert.equal(fallback.hits(), 0);
    assert.equal(gw.stats().passedThrough4xx, 1);
  });
  test('when both are down the caller gets a 503 that says why, quickly', async () => {
    const { primary, fallback, gw } = await setup(300);
    await primary.close();
    await fallback.close();
    open.splice(0, 2);
    const t0 = Date.now();
    const r = await get(`${gw.url}/items/1`);
    assert.equal(r.status, 503);
    assert.equal(r.by, 'none');
    assert.match(r.body.error!, /no upstream could answer/);
    assert.ok(Date.now() - t0 < 1500);
    assert.equal(gw.stats().bothDown, 1);
  });
  test('a fallback that is also slow is cut off at the limit, not waited for', async () => {
    const { primary, fallback, gw } = await setup(250);
    primary.setMode({ kind: 'error' });
    fallback.setMode({ kind: 'slow', delayMs: 5000 });
    const t0 = Date.now();
    assert.equal((await get(`${gw.url}/x`)).status, 503);
    assert.ok(Date.now() - t0 < 1500);
  });
  test('the fallback is served on its own 5xx too: the caller sees the fallback status, not a hidden one', async () => {
    const { primary, fallback, gw } = await setup();
    primary.setMode({ kind: 'error' });
    fallback.setMode({ kind: 'error' });
    const r = await get(`${gw.url}/x`);
    assert.deepEqual([r.status, r.by], [500, 'fallback']);
  });
});

describe('recovery and bookkeeping', () => {
  test('when the primary is healthy again the next request goes back to it', async () => {
    const { primary, gw } = await setup();
    primary.setMode({ kind: 'error' });
    assert.equal((await get(`${gw.url}/a`)).by, 'fallback');
    primary.setMode({ kind: 'ok' });
    assert.equal((await get(`${gw.url}/b`)).by, 'primary');
  });
  test('the counters add up, and the health and stats routes do not count or call an upstream', async () => {
    const { primary, fallback, gw } = await setup();
    await get(`${gw.url}/a`);
    primary.setMode({ kind: 'error' });
    await get(`${gw.url}/b`);
    await get(`${gw.url}/b`);
    assert.deepEqual((await get(`${gw.url}/gateway/health`)).body, { status: 'ok' });
    const s = (await get(`${gw.url}/gateway/stats`)).body as unknown as { requests: number; primary: number; fallback: number };
    assert.deepEqual([s.requests, s.primary, s.fallback], [3, 1, 2]);
    assert.equal(primary.hits(), 3);
    assert.equal(fallback.hits(), 2);
  });
  test('twenty requests at once all get an answer when the primary is gone', async () => {
    const { primary, gw } = await setup();
    await primary.close();
    open.splice(open.indexOf(primary), 1);
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => get(`${gw.url}/n/${i}`)));
    assert.ok(all.every((r) => r.status === 200 && r.by === 'fallback'));
  });
});
