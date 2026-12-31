import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { dockerAvailable } from '../src/docker.ts';
import { FALLBACK_REASON, parseConfig, SERVED_BY, startGateway, type Gateway } from '../src/gateway.ts';
import { imagePresent, startProxy, type Proxy } from '../src/toxiproxy.ts';
import { startUpstream, type Upstream } from '../src/upstream.ts';

// These tests put real Toxiproxy (in Docker) between the gateway and the primary upstream, then cut, slow and reset the
// connection. They are skipped, with a message, when no Docker engine answers.
const available = dockerAvailable();
const skip = available ? false : 'no Docker engine is running';
const LIMIT_MS = 600;

async function get(url: string): Promise<{ status: number; by: string | null; reason: string | null; from: string | undefined; ms: number }> {
  const t0 = Date.now();
  const r = await fetch(url);
  const body = (await r.json().catch(() => ({}))) as { from?: string };
  return { status: r.status, by: r.headers.get(SERVED_BY), reason: r.headers.get(FALLBACK_REASON), from: body.from, ms: Date.now() - t0 };
}

describe('the gateway behind real Toxiproxy', { skip }, () => {
  let primary: Upstream;
  let fallback: Upstream;
  let proxy: Proxy;
  let gw: Gateway;

  before(async () => {
    assert.ok(imagePresent(), 'the Toxiproxy image could not be pulled');
    // 0.0.0.0, not 127.0.0.1: Toxiproxy runs in a container and reaches this computer through host.docker.internal.
    primary = await startUpstream('primary', 0, '0.0.0.0');
    fallback = await startUpstream('fallback');
    proxy = await startProxy('main', primary.port);
    gw = await startGateway(parseConfig({ primary: proxy.proxyUrl, fallback: fallback.url, timeoutMs: LIMIT_MS }));
  });
  after(async () => {
    await gw?.close();
    proxy?.stop();
    await primary?.close();
    await fallback?.close();
  });
  beforeEach(async () => {
    await proxy.restore();
    for (const t of ['slow', 'dead', 'reset', 'short']) await proxy.removeToxic(t).catch(() => {});
  });

  test('with the connection healthy the primary answers through the proxy', async () => {
    const r = await get(`${gw.url}/items/1`);
    assert.deepEqual([r.status, r.by, r.from], [200, 'primary', 'primary']);
  });

  test('cut: the proxy stops accepting connections, and the fallback answers within the limit', async () => {
    await proxy.cut();
    const r = await get(`${gw.url}/items/1`);
    assert.deepEqual([r.status, r.by, r.from], [200, 'fallback', 'fallback']);
    assert.match(r.reason!, /primary failed/);
    assert.ok(r.ms < LIMIT_MS + 1500, `took ${r.ms} ms`);
  });

  test('latency: 3000 ms of delay is more than the limit, so the fallback answers at about the limit', async () => {
    await proxy.addToxic('slow', { type: 'latency', attributes: { latency: 3000 } });
    const r = await get(`${gw.url}/items/1`);
    assert.equal(r.by, 'fallback');
    assert.match(r.reason!, new RegExp(`no complete answer in ${LIMIT_MS} ms`));
    assert.ok(r.ms >= LIMIT_MS - 50 && r.ms < LIMIT_MS + 1500, `took ${r.ms} ms`);
  });

  test('latency under the limit is not a fault: a 100 ms delay is still served by the primary', async () => {
    await proxy.addToxic('slow', { type: 'latency', attributes: { latency: 100 } });
    const r = await get(`${gw.url}/items/1`);
    assert.equal(r.by, 'primary');
    assert.ok(r.ms >= 90, `took ${r.ms} ms`);
  });

  test('timeout: the request goes in and nothing comes back for 5 seconds, so the fallback answers at the limit', async () => {
    await proxy.addToxic('dead', { type: 'timeout', stream: 'upstream', attributes: { timeout: 5000 } });
    const r = await get(`${gw.url}/items/1`);
    assert.equal(r.by, 'fallback');
    assert.match(r.reason!, /no complete answer/);
    assert.ok(r.ms >= LIMIT_MS - 50 && r.ms < LIMIT_MS + 1500, `took ${r.ms} ms`);
  });

  test('reset: the connection is reset on the first byte, and the fallback answers at once', async () => {
    await proxy.addToxic('reset', { type: 'reset_peer', attributes: { timeout: 0 } });
    const r = await get(`${gw.url}/items/1`);
    assert.equal(r.by, 'fallback');
    assert.ok(r.ms < LIMIT_MS, `took ${r.ms} ms: a reset needs no waiting`);
  });

  test('cut off part way: only 10 bytes of the answer arrive, and the fallback answers instead of a broken reply', async () => {
    await proxy.addToxic('short', { type: 'limit_data', attributes: { bytes: 10 } });
    const r = await get(`${gw.url}/items/1`);
    assert.equal(r.status, 200);
    assert.equal(r.by, 'fallback');
  });

  test('recovery: when the connection comes back the very next request is served by the primary again', async () => {
    await proxy.cut();
    assert.equal((await get(`${gw.url}/a`)).by, 'fallback');
    await proxy.restore();
    assert.equal((await get(`${gw.url}/b`)).by, 'primary');
  });

  test('a toxic that is removed stops hurting: the primary is back', async () => {
    await proxy.addToxic('slow', { type: 'latency', attributes: { latency: 3000 } });
    assert.equal((await get(`${gw.url}/a`)).by, 'fallback');
    await proxy.removeToxic('slow');
    assert.equal((await get(`${gw.url}/b`)).by, 'primary');
  });

  test('twenty requests while the connection is cut all get an answer from the fallback, none an error', async () => {
    await proxy.cut();
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => get(`${gw.url}/n/${i}`)));
    assert.ok(all.every((r) => r.status === 200 && r.by === 'fallback'), JSON.stringify(all.filter((r) => r.by !== 'fallback')));
  });

  test('a client mistake is not a fault: a 404 through a healthy proxy is passed back and the fallback is not asked', async () => {
    const before = fallback.hits();
    const r = await get(`${gw.url}/missing`);
    assert.deepEqual([r.status, r.by], [404, 'primary']);
    assert.equal(fallback.hits(), before);
  });

  test('both cut: with the fallback also down the answer is a clear 503, not a hang', async () => {
    await proxy.cut();
    const down = await startUpstream('fallback2');
    const url = down.url;
    await down.close();
    const lonely = await startGateway(parseConfig({ primary: proxy.proxyUrl, fallback: url, timeoutMs: LIMIT_MS }));
    try {
      const r = await get(`${lonely.url}/items/1`);
      assert.deepEqual([r.status, r.by], [503, 'none']);
      assert.ok(r.ms < LIMIT_MS + 1500, `took ${r.ms} ms`);
    } finally {
      await lonely.close();
    }
  });
});
