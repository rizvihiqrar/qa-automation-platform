// DummyJSON is a public API and answers 429 when many CI runs verify against it at
// once. Pact's verifier does not retry, so it talks to this local pass-through, which
// waits as the Retry-After header asks and tries again. Every other answer goes back
// untouched, so a broken contract still fails.
const http = require('http');
const https = require('https');
require('./network'); // the upstream connect needs its longer attempt time

const RETRIES = 4;
// Both stay well inside the provider test's 60 s, so a long limit ends in a 429, not a timeout.
const MAX_WAIT_SECONDS = 10;
const TOTAL_WAIT_SECONDS = 20;
const UPSTREAM_TIMEOUT_MS = 10000;

function send(target, req, body, timeout) {
  const client = target.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const out = client.request(
      new URL(req.url, target),
      { method: req.method, headers: { ...req.headers, host: target.host, connection: 'close' } },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', reject);
      }
    );
    out.setTimeout(timeout, () => out.destroy(new Error(`no answer from ${target.host} in ${timeout} ms`)));
    out.on('error', reject);
    out.end(body);
  });
}

const defaultSleep = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

async function startProxy(upstream, { sleep = defaultSleep, timeout = UPSTREAM_TIMEOUT_MS } = {}) {
  const target = new URL(upstream);
  let budget = TOTAL_WAIT_SECONDS; // shared by every request through this pass-through
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      let answer = await send(target, req, body, timeout);
      for (let attempt = 1; answer.status === 429 && attempt <= RETRIES; attempt++) {
        const wait = Math.min(Number(answer.headers['retry-after']) || attempt * 2, MAX_WAIT_SECONDS);
        if (wait > budget) break;
        budget -= wait;
        await sleep(wait);
        answer = await send(target, req, body, timeout);
      }
      const headers = { ...answer.headers, 'content-length': String(answer.body.length) };
      delete headers['transfer-encoding'];
      delete headers.connection;
      res.writeHead(answer.status, headers);
      res.end(answer.body);
    } catch (error) {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end(String(error));
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const { port } = /** @type {import('net').AddressInfo} */ (server.address());
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((done) => server.close(done)),
  };
}

module.exports = { startProxy, RETRIES, TOTAL_WAIT_SECONDS };
