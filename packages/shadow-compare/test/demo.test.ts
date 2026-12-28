import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { describe, test } from 'node:test';
import { runDemo } from '../src/demo.ts';
import { EXAMPLES, PKG } from './helpers.ts';

interface Seeded { request: string; kind: string; where: string; what: string }
const seeded = JSON.parse(fs.readFileSync(path.join(EXAMPLES, 'seeded-differences.json'), 'utf8')) as Seeded[];

describe('the demo', () => {
  test('the seeded list has 8 differences of 8 different kinds', () => {
    assert.equal(seeded.length, 8);
    assert.equal(new Set(seeded.map((s) => s.kind)).size, 8);
  });
  test('reports exactly the seeded differences and nothing else', async () => {
    const r = await runDemo();
    const found = r.differences.map((d) => `${d.request} | ${d.kind} | ${d.where}`).sort();
    const want = seeded.map((s) => `${s.request} | ${s.kind} | ${s.where}`).sort();
    assert.deepEqual(found, want);
  });
  test('every noise field is ignored: the noise count is positive and no noise appears as a difference', async () => {
    const r = await runDemo();
    assert.ok(r.noise > 0);
    for (const d of r.differences) {
      assert.doesNotMatch(d.where, /requestId|generatedAt|fetchedAt|x-request-id|x-trace-id|tags/);
    }
  });
  test('the POST is skipped, not sent', async () => {
    const r = await runDemo();
    assert.equal(r.skipped.length, 1);
    assert.match(r.skipped[0]?.request ?? '', /POST/);
    assert.equal(r.compared, 13);
    assert.equal(r.different, 8);
    assert.equal(r.identical, 5);
  });
  test('results are the same three times in a row (times aside)', async () => {
    const key = async (): Promise<string> => JSON.stringify((await runDemo()).differences.map((d) => (d.kind === 'slower' ? [d.request, d.where] : [d.request, d.where, d.old, d.new])));
    const a = await key();
    assert.equal(await key(), a);
    assert.equal(await key(), a);
  });
  test('without the rules file the same requests report noise as differences', async () => {
    // Proves the rules are what keeps the demo quiet.
    const { startService } = await import('../examples/services.ts');
    const { replay } = await import('../src/replay.ts');
    const { loadRequests } = await import('../src/requests.ts');
    const { defaultRules } = await import('../src/rules.ts');
    const [a, b] = await Promise.all([startService(1), startService(2)]);
    try {
      const r = await replay(loadRequests(path.join(EXAMPLES, 'requests.json')), { oldBase: a.url, newBase: b.url, rules: defaultRules() });
      assert.ok(r.differences.length > 8);
    } finally { await Promise.all([a.close(), b.close()]); }
  });
  test('npm run demo exits 1 on purpose and prints the table', async () => {
    const out = await new Promise<{ code: number | null; stdout: string }>((resolve) => {
      const c = spawn(process.execPath, [path.join(PKG, 'src', 'demo.ts')], { cwd: PKG });
      let stdout = '';
      c.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
      c.on('close', (code) => resolve({ code, stdout }));
    });
    assert.equal(out.code, 1);
    assert.match(out.stdout, /Differences: 8\./);
    assert.match(out.stdout, /Request\s+Where\s+Old\s+New\s+Note/);
  });
  test('the services stop: no listener is left after a demo', async () => {
    const { startService } = await import('../examples/services.ts');
    const s = await startService(1);
    await s.close();
    await assert.rejects(fetch(`${s.url}/health`));
  });
});
