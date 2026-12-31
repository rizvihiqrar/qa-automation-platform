import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { describe, test } from 'node:test';
import { parseArgs } from '../src/cli.ts';
import { GatewayConfigError } from '../src/gateway.ts';
import { PKG } from '../src/paths.ts';
import { startUpstream } from '../src/upstream.ts';

describe('the options', () => {
  test('read in any order, with port 8088 as the default', () => {
    assert.deepEqual(parseArgs(['--fallback', 'http://b.example', '--primary', 'http://a.example', '--timeout', '400']), { primary: 'http://a.example', fallback: 'http://b.example', timeoutMs: 400, port: 8088 });
    assert.equal(parseArgs(['--port', '9000']).port, 9000);
  });
  test('an unknown option, a missing value or a bad port is an error with the usage line', () => {
    assert.throws(() => parseArgs(['--fix', 'x']), (e: Error) => e instanceof GatewayConfigError && /unknown option --fix\nusage: fallback-gateway/.test(e.message));
    assert.throws(() => parseArgs(['--primary']), /--primary needs a value/);
    assert.throws(() => parseArgs(['--primary', '--fallback']), /needs a value/);
    assert.throws(() => parseArgs(['--port', 'abc']), /--port must be a whole number/);
    assert.throws(() => parseArgs(['--port', '70000']), /--port must be a whole number/);
  });
});

describe('the real command', () => {
  function run(args: string[]): Promise<{ code: number | null; out: string }> {
    return new Promise((resolve) => {
      const p = spawn(process.execPath, ['src/cli.ts', ...args], { cwd: PKG });
      let out = '';
      p.stdout.on('data', (d: Buffer) => { out += d.toString(); });
      p.stderr.on('data', (d: Buffer) => { out += d.toString(); });
      p.on('close', (code) => resolve({ code, out }));
    });
  }
  test('with a missing fallback it prints the reason and exits 2', async () => {
    const r = await run(['--primary', 'http://127.0.0.1:1']);
    assert.equal(r.code, 2);
    assert.match(r.out, /fallback upstream is missing/);
  });
  test('started on a free port it answers through to the primary, then falls back when the primary stops', async () => {
    const primary = await startUpstream('primary');
    const fallback = await startUpstream('fallback');
    const child = spawn(process.execPath, ['src/cli.ts', '--primary', primary.url, '--fallback', fallback.url, '--port', '0', '--timeout', '300'], { cwd: PKG });
    try {
      const url = await new Promise<string>((resolve, reject) => {
        let out = '';
        child.stdout.on('data', (d: Buffer) => {
          out += d.toString();
          const m = /listening on (http:\/\/\S+)/.exec(out);
          if (m) resolve(m[1]!);
        });
        child.on('close', () => reject(new Error(`the gateway stopped: ${out}`)));
      });
      assert.equal((await fetch(`${url}/a`)).headers.get('x-served-by'), 'primary');
      await primary.close();
      assert.equal((await fetch(`${url}/a`)).headers.get('x-served-by'), 'fallback');
    } finally {
      child.kill();
      await fallback.close();
    }
  });
});
