import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';

describe('the command line', () => {
  test('with no options it checks the six real projects and exits 0', () => {
    const r = run([], PKG);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /8 of 8 rules passed/);
  });
  test('the broken folder exits 1 and fails all eight rules', () => {
    const r = run(['--dir', 'examples/broken'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /0 of 8 rules passed, 8 failed/);
  });
  test('an unknown option exits 2 with the usage line, and --dir with no value exits 2', () => {
    const r = run(['--fix'], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /usage: arch-check/);
    assert.equal(run(['--dir'], PKG).code, 2);
  });
  test('a missing folder exits 2 and names it', () => {
    const r = run(['--dir', 'nope'], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /cannot read .*nope/);
  });
  test('an empty folder fails rule AD-1 instead of passing quietly', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-empty-'));
    const r = run(['--dir', d], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /0 folders, expected 6/);
  });
});
