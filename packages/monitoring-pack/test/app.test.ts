import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, afterEach, before, describe, test } from 'node:test';
import { exportedMetrics } from '../src/monitor.ts';
// @ts-expect-error the service is plain JavaScript so the image needs no build step
import { BUCKETS, createApp, METRIC_NAMES } from '../app/server.mjs';

let server: Server;
let base = '';
before(async () => {
  server = createApp();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => server.close());

const metrics = async (): Promise<string> => (await fetch(`${base}/metrics`)).text();
const value = (text: string, series: string): number => Number(new RegExp(`^${series.replace(/[{}"+.*?()[\]|\\^$]/g, '\\$&')} ([0-9.e+-]+)$`, 'm').exec(text)?.[1] ?? NaN);
const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('the service', () => {
  test('answers /health, creates and lists tickets, and refuses a bad title', async () => {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await post('/tickets', { title: 'Printer on 3 is jammed' })).status, 201);
    assert.equal((await post('/tickets', { title: '' })).status, 400);
    assert.equal((await post('/tickets', { title: 'x'.repeat(81) })).status, 400);
    assert.equal(((await (await fetch(`${base}/tickets`)).json()) as { tickets: unknown[] }).tickets.length, 1);
  });
  test('answers 404 for an unknown path', async () => {
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  });
});

describe('GET /metrics', () => {
  test('is plain text in the Prometheus format and exports exactly the documented names', async () => {
    const r = await fetch(`${base}/metrics`);
    assert.match(r.headers.get('content-type') ?? '', /^text\/plain; version=0\.0\.4/);
    assert.deepEqual([...exportedMetrics(await r.text())].filter((n) => !/_(bucket|sum|count)$/.test(n)).sort(), [...METRIC_NAMES].sort());
  });
  test('counts requests by route and status', async () => {
    const before1 = value(await metrics(), 'deskqueue_http_requests_total{route="/health",status="200"}') || 0;
    await fetch(`${base}/health`);
    await fetch(`${base}/health`);
    assert.equal(value(await metrics(), 'deskqueue_http_requests_total{route="/health",status="200"}'), before1 + 2);
  });
  test('does not count its own scrapes, so a scrape cannot move the numbers it reports', async () => {
    const counters = (text: string): string => text.split('\n').filter((l) => l.startsWith('deskqueue_http_request')).join('\n');
    const first = counters(await metrics());
    await metrics();
    await metrics();
    assert.equal(counters(await metrics()), first);
    assert.ok(!/route="\/metrics"/.test(first));
  });
  test('the histogram buckets only ever grow, end at +Inf, and +Inf equals the count', async () => {
    await fetch(`${base}/tickets`);
    const text = await metrics();
    const row = (le: string): number => value(text, `deskqueue_http_request_duration_seconds_bucket{route="/tickets",le="${le}"}`);
    let prev = 0;
    for (const b of BUCKETS) {
      assert.ok(row(String(b)) >= prev, `le ${b}`);
      prev = row(String(b));
    }
    assert.equal(row('+Inf'), value(text, 'deskqueue_http_request_duration_seconds_count{route="/tickets"}'));
    assert.ok(row('+Inf') >= prev);
  });
  test('the open-ticket gauge follows the tickets', async () => {
    const n = value(await metrics(), 'deskqueue_tickets_open');
    await post('/tickets', { title: 'One more' });
    assert.equal(value(await metrics(), 'deskqueue_tickets_open'), n + 1);
  });
  test('the uptime gauge is a whole number of seconds', async () => {
    assert.match(await metrics(), /^deskqueue_uptime_seconds \d+$/m);
  });
});

describe('the fault switches', () => {
  afterEach(async () => {
    await post('/faults', { errors: false, slowMs: 0 });
  });
  test('errors true makes /tickets answer 500 and counts them, but /health stays 200', async () => {
    assert.equal((await post('/faults', { errors: true })).status, 200);
    assert.equal((await fetch(`${base}/tickets`)).status, 500);
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.ok(value(await metrics(), 'deskqueue_http_requests_total{route="/tickets",status="500"}') >= 1);
    await post('/faults', { errors: false });
    assert.equal((await fetch(`${base}/tickets`)).status, 200);
  });
  test('slowMs adds a delay and the histogram records it', async () => {
    await post('/faults', { slowMs: 120 });
    const began = Date.now();
    await fetch(`${base}/tickets`);
    assert.ok(Date.now() - began >= 110);
    const text = await metrics();
    assert.ok(value(text, 'deskqueue_http_request_duration_seconds_bucket{route="/tickets",le="0.05"}') < value(text, 'deskqueue_http_request_duration_seconds_bucket{route="/tickets",le="+Inf"}'));
    await post('/faults', { slowMs: 0 });
  });
  test('slowMs is capped at five seconds and bad input is refused', async () => {
    assert.equal(((await (await post('/faults', { slowMs: 999999 })).json()) as { slowMs: number }).slowMs, 5000);
    assert.equal(((await (await post('/faults', { slowMs: -5 })).json()) as { slowMs: number }).slowMs, 0);
    assert.equal((await fetch(`${base}/faults`, { method: 'POST', body: 'nope' })).status, 400);
    await assert.rejects(fetch(`${base}/faults`, { method: 'POST', body: 'x'.repeat(100000) }), 'a large body is cut off');
    assert.equal((await fetch(`${base}/health`)).status, 200);
  });
});
