import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { startService } from '../examples/services.ts';
import { checkBase, isLocalHost, label, replay, sampled, UnreachableError, type Fetcher } from '../src/replay.ts';
import { InputError, parseRequests, type RequestSpec } from '../src/requests.ts';
import { rulesOf } from './helpers.ts';

const OLD = 'http://127.0.0.1:41001';
const NEW = 'http://127.0.0.1:41002';

const reqs = (...items: Array<[string, string]>): RequestSpec[] => items.map(([method, path]) => ({ method, path, headers: {}, body: null, name: null }));

/** A fetcher that records every call and answers like a tiny service. */
function spy(answer: (url: string) => { status?: number; body?: string; headers?: Record<string, string> } = () => ({})) {
  const calls: Array<{ url: string; method: string; body: string | undefined }> = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body });
    const a = answer(url);
    return new Response(a.body ?? '{"ok":true}', { status: a.status ?? 200, headers: a.headers ?? { 'content-type': 'application/json' } });
  };
  return { calls, fetcher };
}

describe('safety: where requests go', () => {
  test('only the two base URLs ever receive a request', async () => {
    const s = spy();
    await replay(reqs(['GET', '/a'], ['GET', '/b?x=http://elsewhere.test/'], ['GET', '/c/@elsewhere.test'], ['GET', '/..%2f..%2f']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.equal(s.calls.length, 8);
    for (const c of s.calls) assert.ok(c.url.startsWith(`${OLD}/`) || c.url.startsWith(`${NEW}/`), c.url);
  });
  test('each request goes to both, old and new', async () => {
    const s = spy();
    await replay(reqs(['GET', '/a']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.deepEqual(s.calls.map((c) => c.url).sort(), [`${OLD}/a`, `${NEW}/a`]);
  });
  test('requests are replayed in file order', async () => {
    const s = spy();
    await replay(reqs(['GET', '/1'], ['GET', '/2'], ['GET', '/3']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.deepEqual(s.calls.filter((c) => c.url.startsWith(OLD)).map((c) => c.url.slice(OLD.length)), ['/1', '/2', '/3']);
  });
  test('a base URL with a path prefix keeps the prefix', async () => {
    const s = spy();
    await replay(reqs(['GET', '/a']), { oldBase: checkBase('http://localhost:1/v1/', false, 'old'), newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.ok(s.calls.some((c) => c.url === 'http://localhost:1/v1/a'));
  });
  test('non-local base URLs are refused without --allow-remote', () => {
    for (const u of ['http://example.com', 'https://api.example.com/v1', 'http://10.0.0.5', 'http://localhost.evil.test', 'http://api.localhost', 'http://192.168.1.1:8080']) {
      assert.throws(() => checkBase(u, false, 'old'), /not on this computer/, u);
    }
  });
  test('local base URLs are accepted', () => {
    for (const u of ['http://localhost:3000', 'http://127.0.0.1', 'http://[::1]:8080']) assert.doesNotThrow(() => checkBase(u, false, 'old'), u);
  });
  test('--allow-remote accepts a remote base URL', () => assert.equal(checkBase('https://api.example.com/v1/', true, 'new'), 'https://api.example.com/v1'));
  test('a base URL with a password is refused even with --allow-remote', () => assert.throws(() => checkBase('http://u:p@localhost', true, 'old'), /user name or password/));
  test('other schemes and non-URLs are refused', () => {
    assert.throws(() => checkBase('ftp://localhost', false, 'old'), /http/);
    assert.throws(() => checkBase('not a url', false, 'old'), /not a URL/);
    assert.throws(() => checkBase('', false, 'old'), InputError);
  });
  test('isLocalHost knows the local names', () => {
    assert.equal(isLocalHost('localhost'), true);
    assert.equal(isLocalHost('127.0.0.1'), true);
    assert.equal(isLocalHost('example.com'), false);
  });
});

describe('safety: writes', () => {
  const writes: Array<[string, string]> = [['POST', '/q'], ['PUT', '/q'], ['PATCH', '/q'], ['DELETE', '/q']];
  test('POST, PUT, PATCH and DELETE are skipped by default and never sent', async () => {
    const s = spy();
    const r = await replay(reqs(...writes, ['GET', '/ok']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.equal(s.calls.length, 2);
    assert.ok(s.calls.every((c) => c.method === 'GET'));
    assert.equal(r.skipped.length, 4);
    assert.match(r.skipped[0]?.reason ?? '', /--allow-writes/);
    assert.equal(r.compared, 1);
  });
  test('with --allow-writes each write goes to both services', async () => {
    const s = spy();
    await replay(reqs(['POST', '/q']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), allowWrites: true, fetcher: s.fetcher });
    assert.deepEqual(s.calls.map((c) => c.method), ['POST', 'POST']);
    assert.deepEqual(s.calls.map((c) => c.url).sort(), [`${OLD}/q`, `${NEW}/q`]);
  });
  test('the body is sent with a write', async () => {
    const s = spy();
    const r = parseRequests('[{"method":"POST","path":"/q","body":{"a":1}}]');
    await replay(r, { oldBase: OLD, newBase: NEW, rules: rulesOf(), allowWrites: true, fetcher: s.fetcher });
    assert.deepEqual(s.calls.map((c) => c.body), ['{"a":1}', '{"a":1}']);
  });
  test('GET and HEAD never carry a body', async () => {
    const s = spy();
    const r = parseRequests('[{"method":"GET","path":"/q","body":"x"},{"method":"HEAD","path":"/q","body":"x"}]');
    await replay(r, { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.ok(s.calls.every((c) => c.body === undefined));
  });
  test('--scan-only sends GET and HEAD only, even OPTIONS is skipped', async () => {
    const s = spy();
    const r = await replay(reqs(['GET', '/a'], ['HEAD', '/a'], ['OPTIONS', '/a'], ['POST', '/a']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), scanOnly: true, fetcher: s.fetcher });
    assert.deepEqual([...new Set(s.calls.map((c) => c.method))].sort(), ['GET', 'HEAD']);
    assert.equal(r.skipped.length, 2);
    assert.match(r.skipped[0]?.reason ?? '', /--scan-only/);
  });
  test('OPTIONS is sent by default', async () => {
    const s = spy();
    await replay(reqs(['OPTIONS', '/a']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.equal(s.calls.length, 2);
  });
});

describe('sampling', () => {
  test('rate 1 keeps every request', () => assert.equal(Array.from({ length: 50 }, (_, i) => sampled(i, 1)).every(Boolean), true));
  test('rate 0.5 keeps every other request, starting with the first', () => {
    assert.deepEqual(Array.from({ length: 6 }, (_, i) => sampled(i, 0.5)), [true, false, true, false, true, false]);
  });
  test('the same index and rate always give the same answer', () => {
    for (const rate of [0.1, 0.25, 0.33, 0.5, 0.9]) {
      const a = Array.from({ length: 200 }, (_, i) => sampled(i, rate));
      const b = Array.from({ length: 200 }, (_, i) => sampled(i, rate));
      assert.deepEqual(a, b);
    }
  });
  test('the share kept is close to the rate', () => {
    for (const rate of [0.1, 0.25, 0.5, 0.7]) {
      const kept = Array.from({ length: 1000 }, (_, i) => sampled(i, rate)).filter(Boolean).length;
      assert.ok(Math.abs(kept - 1000 * rate) <= 1, `${rate}: ${kept}`);
    }
  });
  test('rate 0.1 keeps the first of each ten', () => {
    assert.deepEqual(Array.from({ length: 20 }, (_, i) => i).filter((i) => sampled(i, 0.1)), [0, 10]);
  });
  test('a replay compares only the sampled requests and counts the rest', async () => {
    const s = spy();
    const r = await replay(reqs(['GET', '/1'], ['GET', '/2'], ['GET', '/3'], ['GET', '/4']), { oldBase: OLD, newBase: NEW, rules: rulesOf({ sampleRate: 0.5 }), fetcher: s.fetcher });
    assert.equal(r.compared, 2);
    assert.equal(r.sampledOut, 2);
    assert.equal(r.total, 4);
    assert.deepEqual(s.calls.filter((c) => c.url.startsWith(OLD)).map((c) => c.url.slice(OLD.length)), ['/1', '/3']);
  });
});

describe('replay results', () => {
  test('identical answers give no differences', async () => {
    const r = await replay(reqs(['GET', '/a'], ['GET', '/b']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: spy().fetcher });
    assert.equal(r.identical, 2);
    assert.equal(r.different, 0);
    assert.deepEqual(r.differences, []);
  });
  test('a difference carries the request, and counts by kind', async () => {
    const s = spy((u) => (u.startsWith(NEW) ? { status: 500, body: '{"ok":false}' } : {}));
    const r = await replay(reqs(['GET', '/a']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.deepEqual(r.byKind, { status: 1, changed: 1 });
    assert.equal(r.differences[0]?.request, 'GET /a');
    assert.equal(r.different, 1);
  });
  test('a request name is used as its label', () => {
    assert.equal(label({ method: 'GET', path: '/a', headers: {}, body: null, name: 'first' }), 'first');
    assert.equal(label({ method: 'GET', path: '/a', headers: {}, body: null, name: null }), 'GET /a');
  });
  test('a service that cannot be reached is an UnreachableError naming it', async () => {
    const down: Fetcher = async (url) => { if (url.startsWith(NEW)) throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') }); return new Response('{}'); };
    await assert.rejects(replay(reqs(['GET', '/a']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: down }), (e: unknown) => e instanceof UnreachableError && /new service/.test(e.message) && /ECONNREFUSED/.test(e.message));
  });
  test('a real closed port is unreachable', async () => {
    const svc = await startService(1);
    const url = svc.url;
    await svc.close();
    await assert.rejects(replay(reqs(['GET', '/health']), { oldBase: url, newBase: url, rules: rulesOf(), timeoutMs: 3000 }), UnreachableError);
  });
  test('a slow service times out', async () => {
    const slow: Fetcher = (_u, init) => new Promise((_res, rej) => { init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
    await assert.rejects(replay(reqs(['GET', '/a']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), timeoutMs: 30, fetcher: slow }), /timed out/);
  });
  test('redirects are compared as answers, not followed', async () => {
    const s = spy((u) => (u.startsWith(NEW) ? { status: 302, body: '', headers: { location: '/b' } } : { status: 302, body: '', headers: { location: '/a' } }));
    const r = await replay(reqs(['GET', '/x']), { oldBase: OLD, newBase: NEW, rules: rulesOf(), fetcher: s.fetcher });
    assert.deepEqual(r.differences.map((d) => d.where), ['header location']);
  });
});
