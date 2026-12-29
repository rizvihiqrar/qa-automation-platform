import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { main } from '../src/cli.ts';
import { makeFixture, type Fixture, type Variant } from '../src/fixture.ts';
import { PKG } from '../src/paths.ts';

const open: Fixture[] = [];
const fx = (v: Variant = 'good'): Fixture => {
  const f = makeFixture(v);
  open.push(f);
  return f;
};
afterEach(() => open.splice(0).forEach((f) => f.cleanup()));
const args = (f: Fixture): string[] => ['--service', f.service, '--work', f.work, '--target', f.target];

describe('the command line', () => {
  test('no command, an unknown command, an unknown option and a missing value exit 2', async () => {
    assert.equal((await main([], PKG)).code, 2);
    assert.equal((await main(['launch'], PKG)).code, 2);
    assert.equal((await main(['build', '--wat', 'x'], PKG)).code, 2);
    assert.equal((await main(['build', '--work'], PKG)).code, 2);
    assert.equal((await main(['build', '--work', '--target', 'x'], PKG)).code, 2);
  });
  test('the stages run one at a time in the order the workflow runs them', async () => {
    const f = fx();
    const a = args(f);
    assert.match((await main(['build', ...a], PKG)).out, /^built label-service 1\.4\.0: 2 files/);
    assert.match((await main(['test', ...a], PKG)).out, /^PASS 11 passed/);
    assert.match((await main(['scan', ...a], PKG)).out, /^PASS 5 of 5/);
    const gate = await main(['gate', ...a], PKG);
    assert.deepEqual([gate.code, gate.out], [0, 'GO for 1.4.0\n']);
    const dep = await main(['deploy', ...a], PKG);
    assert.equal(dep.code, 0);
    assert.match(dep.out, /^deployed 1\.4\.0; releases kept: 1\.4\.0/);
  });
  test('test and scan record a failure and still exit 0: the gate is what decides', async () => {
    const f = fx('bug');
    const a = args(f);
    await main(['build', ...a], PKG);
    const t = await main(['test', ...a], PKG);
    assert.equal(t.code, 0);
    assert.match(t.out, /^FAIL 9 passed, 2 failed/);
    assert.equal((await main(['scan', ...a], PKG)).code, 0);
    const g = await main(['gate', ...a], PKG);
    assert.equal(g.code, 1);
    assert.match(g.out, /^NO-GO for 1\.4\.0\n- service-tests: 2 failed test\(s\), limit is 0/);
  });
  test('deploy straight after a no-go exits 1 and writes nothing', async () => {
    const f = fx('bug');
    const a = args(f);
    for (const c of ['build', 'test', 'scan', 'gate']) await main([c, ...a], PKG);
    const d = await main(['deploy', ...a], PKG);
    assert.equal(d.code, 1);
    assert.match(d.out, /said no-go/);
    assert.ok(!fs.existsSync(f.target));
  });
  test('gate before test and scan exits 1 and says what to run first', async () => {
    const f = fx();
    const a = args(f);
    await main(['build', ...a], PKG);
    const g = await main(['gate', ...a], PKG);
    assert.equal(g.code, 1);
    assert.match(g.out, /run the test and scan stages first/);
  });
  test('run releases a good service (exit 0) and stops a bad one (exit 1)', async () => {
    assert.equal((await main(['run', ...args(fx())], PKG)).code, 0);
    assert.equal((await main(['run', ...args(fx('secret'))], PKG)).code, 1);
  });
  test('build with a service folder that has nothing in it exits 2', async () => {
    const f = fx();
    fs.rmSync(path.join(f.service, 'app.mjs'));
    const r = await main(['build', ...args(f)], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /app\.mjs is missing/);
  });
  test('rollback goes back one release, then says there is nothing further', async () => {
    const f = fx();
    await main(['run', ...args(f)], PKG);
    fs.writeFileSync(path.join(f.service, 'VERSION'), '1.4.1\n');
    await main(['run', ...args(f)], PKG);
    const r = await main(['rollback', '--target', f.target], PKG);
    assert.deepEqual([r.code, r.out], [0, 'rolled back: 1.4.0 is live again\n']);
    assert.equal((await main(['rollback', '--target', f.target], PKG)).code, 1);
  });
  test('check-workflow passes the real file, fails the seeded one, and exits 2 for a missing one', async () => {
    assert.equal((await main(['check-workflow'], PKG)).code, 0);
    const seeded = await main(['check-workflow', '--workflow', 'examples/release.seeded.yml'], PKG);
    assert.equal(seeded.code, 1);
    assert.match(seeded.out, /1 of 7 passed/);
    assert.equal((await main(['check-workflow', '--workflow', 'nope.yml'], PKG)).code, 2);
  });
  test('as a real process: the exit code is the same as the function result', () => {
    const ok = spawnSync(process.execPath, [path.join(PKG, 'src/cli.ts'), 'check-workflow'], { encoding: 'utf8' });
    assert.equal(ok.status, 0);
    assert.match(ok.stdout, /7 of 7 passed/);
    const bad = spawnSync(process.execPath, [path.join(PKG, 'src/cli.ts'), 'check-workflow', '--workflow', path.join(PKG, 'examples/release.seeded.yml')], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
  });
});
