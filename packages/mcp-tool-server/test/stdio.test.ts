import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, runSession, renderLog, SESSION, InputError } from '../src/cli.ts';

// Starts the real server as a child process and talks to it the way a client would: one JSON message per line.
function exchange(lines: string[]): Promise<{ out: string[]; err: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../src/stdio.ts', import.meta.url))], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', () => resolve({ out: out.split('\n').filter(Boolean), err }));
    child.stdin.end(lines.join('\n') + '\n');
  });
}

test('the real process answers over standard input and output, one JSON line per request', async () => {
  const { out, err } = await exchange([
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'order_status', arguments: { order_id: 'o-1003' } } }),
  ]);
  assert.equal(err, '');
  assert.equal(out.length, 2);
  assert.equal(JSON.parse(out[0]!).result.serverInfo.name, 'pine-tools');
  assert.equal(JSON.parse(out[1]!).result.content[0].text, 'Order o-1003 (Oak stool) is delivered.');
});
test('every line the process writes is valid JSON, even for bad input, and blank lines are ignored', async () => {
  const { out } = await exchange(['{oops', '', JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'nope' })]);
  assert.equal(out.length, 2);
  for (const l of out) assert.doesNotThrow(() => JSON.parse(l));
  assert.equal(JSON.parse(out[0]!).error.code, -32700);
  assert.equal(JSON.parse(out[1]!).error.code, -32601);
});
test('the real process will not read a file outside the notes folder', async () => {
  const { out } = await exchange([JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_file', arguments: { path: '../secret.txt' } } })]);
  assert.ok(!out.join('').includes('SECRET-NOTE'));
  assert.equal(JSON.parse(out[0]!).result.isError, true);
});

test('the scripted session has 10 steps and every one behaves as expected', () => {
  assert.equal(SESSION.length, 10);
  const r = runSession();
  assert.ok(r.outcomes.every((o) => o.ok));
  assert.equal(r.log.length, 6);
});
test('the demo exits 0 and says 10 of 10', () => {
  const r = run(['demo']);
  assert.equal(r.code, 0);
  assert.match(r.out, /10 of 10 steps behaved as expected; 6 tool calls logged/);
});
test('the call log page lists every call and escapes table characters', () => {
  const md = renderLog(runSession());
  assert.equal(md.split('\n').filter((l) => /^\| \d+ \|/.test(l)).length, 6);
  assert.ok(md.includes('refused'));
  assert.ok(md.includes('order\\_id'), 'underscores in arguments are escaped');
  for (const l of md.split('\n').filter((x) => /^\| \d+ \|/.test(x))) assert.equal(l.split(/(?<!\\)\|/).length, 7, l);
});
test('the demo writes the call log with --out', () => {
  const d = mkdtempSync(join(tmpdir(), 'mcp-'));
  run(['demo', '--out', d]);
  assert.ok(existsSync(join(d, 'call-log.md')));
  assert.match(readFileSync(join(d, 'call-log.md'), 'utf8'), /# Tool Call Log/);
});
test('an unknown command or option is bad input', () => {
  assert.throws(() => run(['nope']), InputError);
  assert.throws(() => run(['demo', '--wat']), InputError);
  assert.throws(() => run(['demo', '--out']), InputError);
});
