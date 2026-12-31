import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';
import { changedDir } from './helpers.ts';

describe('the command line', () => {
  test('with no options it checks the real files and exits 0', () => {
    const r = run([], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /7 of 7 rules passed/);
  });
  test('the flawed set exits 1 and fails all seven', () => {
    const r = run(['--dir', 'examples/flawed'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /0 of 7 rules passed, 7 failed/);
  });
  test('--dir takes a full path too, and runbooks are found next to the files', () => {
    assert.equal(run(['--dir', changedDir(() => {})], os.tmpdir()).code, 0);
  });
  test('a folder with a file missing exits 2 and names it', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'alert-empty-'));
    const r = run(['--dir', d], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /cannot read resources\.json/);
  });
  test('broken JSON exits 2 and names the file', () => {
    const d = changedDir(() => {});
    fs.writeFileSync(path.join(d, 'alert-rules.json'), '{ nope');
    const r = run(['--dir', d], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /alert-rules\.json: not valid JSON/);
  });
  test('an unknown option exits 2 with the usage line', () => {
    const r = run(['--fix'], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /unknown option --fix/);
    assert.match(r.out, /usage: alert-check/);
  });
  test('--dir with no value exits 2', () => {
    assert.equal(run(['--dir'], PKG).code, 2);
    assert.equal(run(['--dir', '--x'], PKG).code, 2);
  });
});
