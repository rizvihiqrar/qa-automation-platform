import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { startService, type Running } from '../examples/services.ts';
import { parseArgs, run, UsageError, type Io } from '../src/cli.ts';
import type { Fetcher } from '../src/replay.ts';
import { EXAMPLES, runCli, tempDir } from './helpers.ts';

let v1: Running;
let v2: Running;
let dir: string;
before(async () => {
  [v1, v2] = await Promise.all([startService(1), startService(2)]);
  dir = tempDir();
});
after(async () => { await Promise.all([v1.close(), v2.close()]); });

const write = (name: string, text: string): string => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, text);
  return f;
};
const good = (): string => write('good.json', '[{"method":"GET","path":"/quotes/q-1002"},{"method":"GET","path":"/health"}]');
const rules = (): string => write('rules.json', JSON.stringify({ ignoreFields: ['$.requestId', '$.generatedAt'], ignoreHeaders: ['x-request-id', 'x-trace-id'] }));
const diffReq = (): string => write('diff.json', '[{"method":"GET","path":"/quotes/q-9999"}]');

describe('exit codes (real process)', () => {
  test('0 when there are no differences beyond the rules', async () => {
    const r = await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url, '--rules', rules()]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /No differences beyond the rules\./);
  });
  test('1 when there are differences', async () => {
    const r = await runCli(['--requests', diffReq(), '--old', v1.url, '--new', v2.url, '--rules', rules()]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /status\s+404\s+410/);
  });
  test('without a rules file the noise is reported', async () => {
    const r = await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /header x-request-id/);
  });
  test('2 for a missing option', async () => {
    const r = await runCli(['--requests', good(), '--old', v1.url]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--new/);
    assert.match(r.stderr, /Usage:/);
  });
  test('2 for an unknown option', async () => assert.equal((await runCli(['--nope'])).status, 2));
  test('2 for a missing requests file', async () => assert.equal((await runCli(['--requests', 'nope.json', '--old', v1.url, '--new', v2.url])).status, 2));
  test('2 for a bad requests file, listing every bad entry with its line', async () => {
    const f = write('bad.jsonl', '{"method":"GET","path":"/a"}\nnope\n{"method":"GET"}\n');
    const r = await runCli(['--requests', f, '--old', v1.url, '--new', v2.url]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Line 2/);
    assert.match(r.stderr, /Line 3/);
  });
  test('2 for a bad rules file, listing every problem', async () => {
    const f = write('badrules.json', '{"sampleRate": 0, "oops": 1}');
    const r = await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url, '--rules', f]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /sampleRate/);
    assert.match(r.stderr, /oops/);
  });
  test('2 for a rules file that is not JSON', async () => {
    const r = await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url, '--rules', write('x.json', '{')]);
    assert.equal(r.status, 2);
  });
  test('2 when a service is down, naming it', async () => {
    const dead = await startService(1);
    const url = dead.url;
    await dead.close();
    const r = await runCli(['--requests', good(), '--old', v1.url, '--new', url, '--timeout', '3000']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /new service/);
  });
  test('2 for a remote base URL, and nothing is sent', async () => {
    const n = v2.seen.length;
    const r = await runCli(['--requests', good(), '--old', 'http://example.com', '--new', v2.url]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /not on this computer/);
    assert.equal(v2.seen.length, n);
  });
});

describe('--json', () => {
  test('writes the report and still exits 1', async () => {
    const out = path.join(dir, 'out.json');
    const r = await runCli(['--requests', diffReq(), '--old', v1.url, '--new', v2.url, '--rules', rules(), '--json', out]);
    assert.equal(r.status, 1);
    const j = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(j.summary.differences, 1);
    assert.equal(j.differences[0].kind, 'status');
  });
  test('refuses to overwrite the requests file or the rules file', async () => {
    const req = good();
    const r = await runCli(['--requests', req, '--old', v1.url, '--new', v2.url, '--json', req]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /would overwrite/);
    assert.match(fs.readFileSync(req, 'utf8'), /quotes/);
    const rf = rules();
    const r2 = await runCli(['--requests', req, '--old', v1.url, '--new', v2.url, '--rules', rf, '--json', rf]);
    assert.equal(r2.status, 2);
  });
  test('an unwritable path exits 2', async () => {
    const r = await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url, '--rules', rules(), '--json', path.join(dir, 'no', 'such', 'dir', 'o.json')]);
    assert.equal(r.status, 2);
  });
});

describe('--scan-only', () => {
  test('refuses --json, exits 2 and writes nothing', async () => {
    const out = path.join(dir, 'scan.json');
    const r = await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url, '--scan-only', '--json', out]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /never writes a file/);
    assert.equal(fs.existsSync(out), false);
  });
  test('refuses --allow-writes', async () => {
    assert.equal((await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url, '--scan-only', '--allow-writes'])).status, 2);
  });
  test('sends GET only and writes no file in the folder', async () => {
    const before = v1.seen.length;
    const f = write('mixed.json', '[{"method":"GET","path":"/health"},{"method":"POST","path":"/quotes"}]');
    const files = fs.readdirSync(dir).sort();
    const r = await runCli(['--requests', f, '--old', v1.url, '--new', v2.url, '--rules', rules(), '--scan-only']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Skipped POST \/quotes: --scan-only/);
    assert.deepEqual(v1.seen.slice(before), ['GET /health']);
    assert.deepEqual(fs.readdirSync(dir).sort(), [...files].sort());
  });
});

describe('writes are skipped unless allowed (real services)', () => {
  const post = (): string => write('post.json', '[{"method":"POST","path":"/quotes","body":{"a":1}}]');
  test('by default a POST reaches neither service', async () => {
    const a = v1.seen.length;
    const b = v2.seen.length;
    const r = await runCli(['--requests', post(), '--old', v1.url, '--new', v2.url]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /NOTHING WAS COMPARED/);
    assert.match(r.stdout, /Skipped POST \/quotes: it can change data/);
    assert.equal(v1.seen.length, a);
    assert.equal(v2.seen.length, b);
  });
  test('with --allow-writes it reaches both', async () => {
    const a = v1.seen.length;
    const b = v2.seen.length;
    const r = await runCli(['--requests', post(), '--old', v1.url, '--new', v2.url, '--rules', rules(), '--allow-writes']);
    assert.equal(r.status, 0, r.stdout);
    assert.deepEqual(v1.seen.slice(a), ['POST /quotes']);
    assert.deepEqual(v2.seen.slice(b), ['POST /quotes']);
  });
});

describe('a run that compares nothing is not clean', () => {
  test('only writes, skipped: exit 1', async () => {
    const r = await runCli(['--requests', write('w.json', '[{"method":"DELETE","path":"/a"}]'), '--old', v1.url, '--new', v2.url]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /NOTHING WAS COMPARED/);
  });
  test('--scan-only over writes only: exit 1', async () => {
    const r = await runCli(['--requests', write('w2.json', '[{"method":"PUT","path":"/a"}]'), '--old', v1.url, '--new', v2.url, '--scan-only']);
    assert.equal(r.status, 1);
  });
});

describe('--json is checked before anything is sent', () => {
  test('a missing folder exits 2 with no request sent and no file made', async () => {
    const a = v1.seen.length;
    const out = path.join(dir, 'nofolder', 'o.json');
    const r = await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url, '--json', out]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Nothing was sent/);
    assert.equal(v1.seen.length, a);
    assert.equal(fs.existsSync(path.dirname(out)), false);
  });
  test('a folder as the path exits 2', async () => {
    const a = v1.seen.length;
    assert.equal((await runCli(['--requests', good(), '--old', v1.url, '--new', v2.url, '--json', dir])).status, 2);
    assert.equal(v1.seen.length, a);
  });
  test('a good path is not created by the check when the run is refused for another reason', async () => {
    const out = path.join(dir, 'later.json');
    const r = await runCli(['--requests', 'nope.json', '--old', v1.url, '--new', v2.url, '--json', out]);
    assert.equal(r.status, 2);
    assert.equal(fs.existsSync(out), false);
  });
});

describe('in-process run with a spy', () => {
  const capture = (): { io: Io; out: string[]; err: string[] } => {
    const out: string[] = [];
    const err: string[] = [];
    return { io: { out: (t) => out.push(t), err: (t) => err.push(t) }, out, err };
  };
  const spyFetch = (): { calls: string[]; fetcher: Fetcher } => {
    const calls: string[] = [];
    return { calls, fetcher: async (url) => { calls.push(url); return new Response('{}'); } };
  };
  test('a remote base URL is refused before any request is sent', async () => {
    const s = spyFetch();
    const c = capture();
    assert.equal(await run(['--requests', good(), '--old', 'http://example.com', '--new', 'http://example.org'], c.io, s.fetcher), 2);
    assert.deepEqual(s.calls, []);
  });
  test('--allow-remote sends only to the two given hosts', async () => {
    const s = spyFetch();
    const c = capture();
    assert.equal(await run(['--requests', good(), '--old', 'http://example.com', '--new', 'http://example.org:81', '--allow-remote'], c.io, s.fetcher), 0);
    assert.equal(s.calls.length, 4);
    for (const u of s.calls) assert.ok(u.startsWith('http://example.com/') || u.startsWith('http://example.org:81/'), u);
  });
  test('a bad requests file sends nothing', async () => {
    const s = spyFetch();
    assert.equal(await run(['--requests', write('b.json', '[1]'), '--old', v1.url, '--new', v2.url], capture().io, s.fetcher), 2);
    assert.deepEqual(s.calls, []);
  });
  test('a bad rules file sends nothing', async () => {
    const s = spyFetch();
    assert.equal(await run(['--requests', good(), '--old', v1.url, '--new', v2.url, '--rules', write('r.json', '[]')], capture().io, s.fetcher), 2);
    assert.deepEqual(s.calls, []);
  });
});

describe('argument parsing', () => {
  const base = ['--requests', 'r.json', '--old', 'http://localhost:1', '--new', 'http://localhost:2'];
  test('all options', () => {
    const o = parseArgs([...base, '--rules', 'x.json', '--json', 'o.json', '--allow-writes', '--allow-remote', '--timeout', '500']);
    assert.deepEqual([o.rules, o.json, o.allowWrites, o.allowRemote, o.timeoutMs, o.scanOnly], ['x.json', 'o.json', true, true, 500, false]);
  });
  test('safe defaults', () => {
    const o = parseArgs(base);
    assert.deepEqual([o.allowWrites, o.allowRemote, o.scanOnly, o.json], [false, false, false, null]);
  });
  test('a value that looks like an option is refused', () => assert.throws(() => parseArgs(['--requests', '--old']), UsageError));
  test('a bad timeout is refused', () => {
    for (const t of ['0', '-1', 'abc', '1.5', '99999999']) assert.throws(() => parseArgs([...base, '--timeout', t]), UsageError, t);
  });
  test('a stray argument is refused', () => assert.throws(() => parseArgs([...base, 'extra']), /Unexpected argument/));
  test('a flag at the end with no value is refused', () => assert.throws(() => parseArgs([...base, '--rules']), /needs a value/));
});
