import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';

const tmp = (name: string, text: string): string => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'monitor-check-')), name);
  fs.writeFileSync(f, text);
  return f;
};
const seeded = ['--alerts', 'examples/alerts.seeded.yml', '--prometheus', 'examples/prometheus.seeded.yml', '--dashboard', 'examples/dashboard.seeded.json'];

describe('the command line', () => {
  test('with no options it checks the real files against the live service and exits 0', async () => {
    const r = await run([], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /7 of 7 rules passed/);
  });
  test('the seeded files exit 1 and fail all seven', async () => {
    const r = await run(seeded, PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /0 of 7 rules passed, 7 failed/);
  });
  test('one seeded file at a time fails only the rules it breaks', async () => {
    const r = await run(['--alerts', 'examples/alerts.seeded.yml'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /PASS MP-5/);
    assert.match(r.out, /FAIL MP-4/);
  });
  test('an unknown option, or one with no value, exits 2', async () => {
    assert.match((await run(['--fix'], PKG)).out, /unknown option --fix/);
    assert.match((await run(['constructor', 'x'], PKG)).out, /unknown option constructor/);
    assert.equal((await run(['--fix'], PKG)).code, 2);
    assert.equal((await run(['--alerts'], PKG)).code, 2);
    assert.equal((await run(['--alerts', '--dashboard', 'x'], PKG)).code, 2);
  });
  test('a missing file exits 2 and names it', async () => {
    const r = await run(['--alerts', 'nope.yml'], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /cannot read .*nope\.yml/);
  });
  test('broken YAML or JSON exits 2 and says which file kind', async () => {
    assert.match((await run(['--alerts', tmp('a.yml', 'a: [')], PKG)).out, /the alerts file is not valid YAML/);
    assert.match((await run(['--dashboard', tmp('d.json', '{')], PKG)).out, /the dashboard is not valid JSON/);
  });
});
