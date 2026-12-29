import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// EP-18 to EP-20: the command line, run as a real process. It always uses Chromium, so these run once.
const CLI = path.resolve(import.meta.dirname, '../src/cli.ts');
const run = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 90000 });
let dir: string;
test.beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-cli-')); });
test.afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

test('EP-18 build makes the pack and exits 0 when every scenario passes; verify then says the pack is intact', async ({}, info) => {
  test.skip(info.project.name !== 'chromium', 'the command line always uses Chromium');
  test.setTimeout(120000);
  const out = path.join(dir, 'pack');
  const b = run('build', '--out', out);
  expect(b.status, b.stderr).toBe(0);
  expect(b.stdout).toContain('3 scenarios (3 passed, 0 failed), 10 screenshots, 12 files');
  const v = run('verify', '--dir', out);
  expect(v.status).toBe(0);
  expect(v.stdout).toContain('Pack verified');
  const kept = /Manifest SHA-256: ([0-9a-f]{64})/.exec(b.stdout)?.[1] ?? '';
  expect(kept).toHaveLength(64);
  expect(run('verify', '--dir', out, '--expect', kept).status).toBe(0);
  expect(run('verify', '--dir', out, '--expect', '0'.repeat(64)).status).toBe(1);
});

test('EP-19 build with the seeded defect exits 1, still writes the pack, and the pack says what failed', async ({}, info) => {
  test.skip(info.project.name !== 'chromium', 'the command line always uses Chromium');
  test.setTimeout(120000);
  const out = path.join(dir, 'pack');
  const b = run('build', '--out', out, '--seeded-bug');
  expect(b.status).toBe(1);
  expect(b.stdout).toContain('3 scenarios (2 passed, 1 failed)');
  const results = JSON.parse(fs.readFileSync(path.join(out, 'results.json'), 'utf8'));
  expect(results.stats).toMatchObject({ expected: 2, unexpected: 1 });
  expect(fs.readFileSync(path.join(out, 'evidence.html'), 'utf8')).toContain('✖ 1 of 3 scenarios failed');
});

test('EP-20 verify exits 1 and names the file when a pack was changed, and 2 when it is given nothing to check', async ({}, info) => {
  test.skip(info.project.name !== 'chromium', 'the command line always uses Chromium');
  test.setTimeout(120000);
  const out = path.join(dir, 'pack');
  expect(run('build', '--out', out).status).toBe(0);
  fs.appendFileSync(path.join(out, 'evidence.html'), ' ');
  const v = run('verify', '--dir', out);
  expect(v.status).toBe(1);
  expect(v.stdout).toContain('evidence.html: changed since the pack was made');
  expect(run('verify').status).toBe(2);
  expect(run('nonsense').status).toBe(2);
  // An option with no value, or with another option where the value should be, is bad usage and writes nothing.
  const odd = spawnSync(process.execPath, [CLI, 'build', '--out', '--seeded-bug'], { encoding: 'utf8', cwd: dir, timeout: 30000 });
  expect(odd.status).toBe(2);
  expect(odd.stderr).toContain('--out needs a value');
  expect(fs.readdirSync(dir)).not.toContain('--seeded-bug');
});
