import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';

describe('dockerfile-check', () => {
  test('the real Dockerfile exits 0', () => {
    const r = run([], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /9 of 9 passed/);
  });
  test('the seeded Dockerfile exits 1 and prints the eight failures', () => {
    const r = run(['--dockerfile', 'examples/Dockerfile.seeded', '--ignore', 'examples/dockerignore.seeded'], PKG);
    assert.equal(r.code, 1);
    assert.equal(r.out.split('\n').filter((l) => l.startsWith('FAIL')).length, 8);
    assert.match(r.out, /1 of 9 passed/);
  });
  test('a missing Dockerfile, a missing option value and an unknown option exit 2', () => {
    assert.equal(run(['--dockerfile', 'nope/Dockerfile'], PKG).code, 2);
    assert.equal(run(['--dockerfile'], PKG).code, 2);
    assert.equal(run(['--dockerfile', '--ignore', 'x'], PKG).code, 2);
    assert.equal(run(['--wat'], PKG).code, 2);
  });
  test('a named .dockerignore that is missing exits 2, but an absent default one is a DK-5 failure', () => {
    assert.equal(run(['--ignore', 'nope'], PKG).code, 2);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dockercheck-'));
    try {
      fs.copyFileSync(path.join(PKG, 'Dockerfile'), path.join(dir, 'Dockerfile'));
      const r = run([], dir);
      assert.equal(r.code, 1);
      assert.match(r.out, /FAIL DK-5 .*no \.dockerignore/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  test('a Dockerfile in another folder uses the .dockerignore beside it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dockercheck-'));
    try {
      fs.copyFileSync(path.join(PKG, 'Dockerfile'), path.join(dir, 'Dockerfile'));
      fs.copyFileSync(path.join(PKG, '.dockerignore'), path.join(dir, '.dockerignore'));
      assert.equal(run(['--dockerfile', path.join(dir, 'Dockerfile')], os.tmpdir()).code, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
