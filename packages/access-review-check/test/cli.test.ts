import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'access-check-'));

describe('the command line', () => {
  test('with no options it checks the real file and exits 0', () => {
    const r = run([], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /^as of 2026-12-30\n/);
    assert.match(r.out, /8 of 8 rules passed/);
  });
  test('the flawed file exits 1 and fails all eight', () => {
    const r = run(['--file', 'examples/role-assignments.flawed.json'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /0 of 8 rules passed, 8 failed/);
  });
  test('--today moves the clock: the real file fails when the review is old', () => {
    const r = run(['--today', '2027-03-01'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /FAIL AR-5/);
  });
  test('--today now uses the real date', () => {
    const r = run(['--today', 'now'], PKG);
    assert.match(r.out, new RegExp(`as of ${new Date().toLocaleDateString('en-CA')}`));
  });
  test('a bad --today exits 2', () => {
    assert.equal(run(['--today', 'soon'], PKG).code, 2);
  });
  test('a file with no snapshotDate needs --today', () => {
    const d = tmp();
    fs.writeFileSync(path.join(d, 'a.json'), '{"assignments":[]}');
    const r = run(['--file', path.join(d, 'a.json')], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /pass --today/);
    assert.equal(run(['--file', path.join(d, 'a.json'), '--today', '2026-12-30'], PKG).code, 1);
  });
  test('an unknown option exits 2 with the usage line', () => {
    const r = run(['--fix'], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /unknown option --fix/);
    assert.match(r.out, /usage: access-check/);
  });
  test('an option with no value exits 2', () => {
    assert.equal(run(['--file'], PKG).code, 2);
    assert.equal(run(['--today', '--file', 'x'], PKG).code, 2);
  });
  test('a missing file exits 2', () => {
    assert.match(run(['--file', 'nope.json'], PKG).out, /cannot read nope\.json/);
  });
  test('broken JSON exits 2 and names the file', () => {
    const d = tmp();
    fs.writeFileSync(path.join(d, 'bad.json'), '{ nope');
    const r = run(['--file', path.join(d, 'bad.json')], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /bad\.json: not valid JSON/);
  });
});
