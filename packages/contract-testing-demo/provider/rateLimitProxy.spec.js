/** The pass-through that keeps a rate limit from failing the provider check. */
const http = require('http');
const { startProxy, RETRIES, TOTAL_WAIT_SECONDS } = require('./rate-limit-proxy');

// A stand-in API that answers with each status in turn, then repeats the last.
async function against(statuses, run, retryAfter = '1') {
  let calls = 0;
  const upstream = http.createServer((req, res) => {
    const status = statuses[Math.min(calls++, statuses.length - 1)];
    res.writeHead(status, status !== 429 ? { 'content-type': 'application/json' } : retryAfter ? { 'retry-after': retryAfter } : {});
    res.end(JSON.stringify({ path: req.url }));
  });
  await new Promise((done) => upstream.listen(0, '127.0.0.1', () => done(undefined)));
  const { port } = /** @type {import('net').AddressInfo} */ (upstream.address());
  const waits = [];
  const proxy = await startProxy(`http://127.0.0.1:${port}`, { sleep: async (s) => void waits.push(s) });
  try {
    const response = await fetch(`${proxy.url}/users?limit=5`);
    await run({ status: response.status, body: await response.json(), calls, waits });
  } finally {
    await proxy.close();
    await new Promise((done) => upstream.close(done));
  }
}

describe('Rate limit pass-through', () => {
  it('waits and tries again after a 429, then returns the real answer', () =>
    against([429, 429, 200], ({ status, body, calls, waits }) => {
      expect(status).toBe(200);
      expect(body).toEqual({ path: '/users?limit=5' });
      expect(calls).toBe(3);
      expect(waits).toEqual([1, 1]);
    }));

  it('gives up after its retries, and passes any other status through at once', async () => {
    await against([429], ({ status, calls }) => {
      expect(status).toBe(429);
      expect(calls).toBe(RETRIES + 1);
    });
    await against([500, 200], ({ status, calls }) => {
      expect(status).toBe(500);
      expect(calls).toBe(1);
    });
  });

  it('backs off without a Retry-After, caps a long one and stops at its total wait', async () => {
    await against([429], ({ waits }) => expect(waits).toEqual([2, 4, 6, 8]), '');
    await against([429], ({ status, waits }) => {
      expect(status).toBe(429);
      expect(waits).toEqual([10, 10]);
      expect(waits.reduce((a, b) => a + b)).toBeLessThanOrEqual(TOTAL_WAIT_SECONDS);
    }, '60');
  });

  it('answers 502 when the API never replies', async () => {
    const silent = http.createServer(() => {});
    await new Promise((done) => silent.listen(0, '127.0.0.1', () => done(undefined)));
    const { port } = /** @type {import('net').AddressInfo} */ (silent.address());
    const proxy = await startProxy(`http://127.0.0.1:${port}`, { timeout: 200 });
    try {
      expect((await fetch(`${proxy.url}/users`)).status).toBe(502);
    } finally {
      await proxy.close();
      silent.closeAllConnections();
      await new Promise((done) => silent.close(done));
    }
  });
});
