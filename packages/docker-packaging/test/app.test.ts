import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
// @ts-expect-error the service is plain JavaScript so the image needs no build step
import { createApp, MAX_BODY_BYTES, TITLE_MAX } from '../app/server.mjs';

let base = '';
let server: import('node:http').Server;

before(async () => {
  server = createApp();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((resolve) => server.close(() => resolve())));

const post = (body: string, headers: Record<string, string> = { 'content-type': 'application/json' }): Promise<Response> => fetch(`${base}/tickets`, { method: 'POST', body, headers });

describe('health', () => {
  test('GET /health is 200 with status ok', async () => {
    const r = await fetch(`${base}/health`);
    assert.equal(r.status, 200);
    const body = (await r.json()) as { status: string; uptimeSeconds: number };
    assert.equal(body.status, 'ok');
    assert.ok(Number.isInteger(body.uptimeSeconds) && body.uptimeSeconds >= 0);
  });
  test('a trailing slash is the same route', async () => assert.equal((await fetch(`${base}/health/`)).status, 200));
  test('POST /health is 405 and says GET is allowed', async () => {
    const r = await fetch(`${base}/health`, { method: 'POST' });
    assert.equal(r.status, 405);
    assert.equal(r.headers.get('allow'), 'GET');
  });
  test('answers with JSON', async () => assert.match((await fetch(`${base}/health`)).headers.get('content-type') ?? '', /^application\/json/));
});

describe('tickets', () => {
  test('a new ticket is open, numbered and echoed back', async () => {
    const r = await post(JSON.stringify({ title: '  Printer on 3 is jammed  ' }));
    assert.equal(r.status, 201);
    const t = (await r.json()) as { id: string; title: string; status: string };
    assert.match(t.id, /^T-[0-9]+$/);
    assert.equal(t.title, 'Printer on 3 is jammed');
    assert.equal(t.status, 'open');
  });
  test('ids count up and the list shows every ticket in order', async () => {
    const a = (await (await post(JSON.stringify({ title: 'first' }))).json()) as { id: string };
    const b = (await (await post(JSON.stringify({ title: 'second' }))).json()) as { id: string };
    assert.equal(Number(b.id.slice(2)), Number(a.id.slice(2)) + 1);
    const list = (await (await fetch(`${base}/tickets`)).json()) as { tickets: Array<{ id: string }> };
    const ids = list.tickets.map((t) => t.id);
    assert.ok(ids.indexOf(a.id) >= 0 && ids.indexOf(a.id) < ids.indexOf(b.id));
  });
  test('one ticket can be fetched by id', async () => {
    const made = (await (await post(JSON.stringify({ title: 'fetch me' }))).json()) as { id: string };
    const r = await fetch(`${base}/tickets/${made.id}`);
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as { title: string }).title, 'fetch me');
  });
  test('an unknown ticket is 404', async () => assert.equal((await fetch(`${base}/tickets/T-99999`)).status, 404));
  test('a malformed ticket id is 404', async () => {
    for (const p of ['/tickets/abc', '/tickets/T-', '/tickets/T-1x', '/tickets/t-1']) assert.equal((await fetch(`${base}${p}`)).status, 404, p);
  });
  test('the title limit is TITLE_MAX characters, tested on both sides', async () => {
    assert.equal((await post(JSON.stringify({ title: 'a'.repeat(TITLE_MAX) }))).status, 201);
    assert.equal((await post(JSON.stringify({ title: 'a'.repeat(TITLE_MAX + 1) }))).status, 400);
  });
  test('an empty, blank, missing or non-text title is 400', async () => {
    for (const body of [{ title: '' }, { title: '   ' }, {}, { title: 5 }, { title: null }, { title: ['x'] }]) assert.equal((await post(JSON.stringify(body))).status, 400, JSON.stringify(body));
  });
  test('a body that is not JSON, or is JSON null, is 400', async () => {
    for (const body of ['not json', '', '{', 'null', '[]']) assert.equal((await post(body)).status, 400, body);
  });
  test('the body limit is MAX_BODY_BYTES, tested on both sides', async () => {
    const pad = (n: number): string => JSON.stringify({ title: 'ok', pad: 'x'.repeat(n) });
    const overhead = Buffer.byteLength(pad(0));
    const exact = pad(MAX_BODY_BYTES - overhead);
    assert.equal(Buffer.byteLength(exact), MAX_BODY_BYTES);
    assert.equal((await post(exact)).status, 201);
    const over = await post(pad(MAX_BODY_BYTES - overhead + 1));
    assert.equal(over.status, 413);
    assert.match(((await over.json()) as { error: string }).error, /over 1024 bytes/);
  });
  test('a much larger body is also answered with 413, and the service keeps working', async () => {
    const r = await post(JSON.stringify({ title: 'x', pad: 'y'.repeat(200000) }));
    assert.equal(r.status, 413);
    assert.equal((await fetch(`${base}/health`)).status, 200);
  });
  test('a failed ticket is not stored', async () => {
    const before = ((await (await fetch(`${base}/tickets`)).json()) as { tickets: unknown[] }).tickets.length;
    await post(JSON.stringify({ title: '' }));
    const after = ((await (await fetch(`${base}/tickets`)).json()) as { tickets: unknown[] }).tickets.length;
    assert.equal(after, before);
  });
  test('PUT and DELETE on /tickets are 405 with the allowed methods', async () => {
    for (const method of ['PUT', 'DELETE']) {
      const r = await fetch(`${base}/tickets`, { method });
      assert.equal(r.status, 405, method);
      assert.equal(r.headers.get('allow'), 'GET, POST');
    }
  });
  test('POST on one ticket is 405', async () => assert.equal((await fetch(`${base}/tickets/T-1`, { method: 'POST' })).status, 405));
});

describe('anything else', () => {
  test('a request target that is not a valid URL is a 400 and does not stop the service', async () => {
    const { request } = await import('node:http');
    const status = await new Promise<number>((resolve, reject) => {
      const u = new URL(base);
      const req = request({ host: u.hostname, port: u.port, path: '//', method: 'GET' }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 400);
    assert.equal((await fetch(`${base}/health`)).status, 200);
  });
  test('an unknown path is a JSON 404', async () => {
    const r = await fetch(`${base}/nope`);
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { error: 'not found' });
  });
  test('two servers do not share tickets', async () => {
    const other = createApp();
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    try {
      const url = `http://127.0.0.1:${(other.address() as AddressInfo).port}/tickets`;
      assert.deepEqual(await (await fetch(url)).json(), { tickets: [] });
    } finally {
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
  });
});
