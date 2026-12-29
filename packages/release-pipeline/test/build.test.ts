import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { build, checksumOf, SEMVER, SHIPPED_FILES, type Manifest } from '../src/build.ts';
import { makeFixture, type Fixture } from '../src/fixture.ts';
import { sha256, StageError } from '../src/util.ts';
import { ctxOf, distOf } from './helpers.ts';

const open: Fixture[] = [];
const fx = (v: Parameters<typeof makeFixture>[0] = 'good'): Fixture => {
  const f = makeFixture(v);
  open.push(f);
  return f;
};
afterEach(() => open.splice(0).forEach((f) => f.cleanup()));

describe('build', () => {
  test('ships only app.mjs, VERSION and the manifest: no tests', () => {
    const f = fx();
    build(ctxOf(f));
    assert.deepEqual(fs.readdirSync(distOf(f)).sort(), ['VERSION', 'app.mjs', 'manifest.json']);
    assert.deepEqual([...SHIPPED_FILES], ['app.mjs', 'VERSION']);
  });
  test('the manifest names the version and holds the real hash of each file', () => {
    const f = fx();
    const m = build(ctxOf(f));
    assert.equal(m.version, '1.4.0');
    assert.equal(m.name, 'label-service');
    for (const file of m.files) assert.equal(file.sha256, sha256(fs.readFileSync(path.join(distOf(f), file.path))));
    assert.equal(m.checksum, checksumOf(m.files));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(distOf(f), 'manifest.json'), 'utf8')) as Manifest, m);
  });
  test('the same source gives the same checksum, twice', () => {
    const f = fx();
    assert.equal(build(ctxOf(f)).checksum, build(ctxOf(f)).checksum);
  });
  test('a change to the service changes the checksum', () => {
    const a = fx();
    const b = fx('bug');
    assert.notEqual(build(ctxOf(a)).checksum, build(ctxOf(b)).checksum);
  });
  test('a change to the version changes the checksum and the version', () => {
    const a = fx();
    const b = fx('next-version');
    const ma = build(ctxOf(a));
    const mb = build(ctxOf(b));
    assert.equal(mb.version, '1.4.1');
    assert.notEqual(ma.checksum, mb.checksum);
  });
  test('a rebuild removes what an earlier build left in dist', () => {
    const f = fx();
    build(ctxOf(f));
    fs.writeFileSync(path.join(distOf(f), 'stale.txt'), 'old');
    build(ctxOf(f));
    assert.ok(!fs.existsSync(path.join(distOf(f), 'stale.txt')));
  });
  test('a missing app.mjs or VERSION stops the build with a clear message', () => {
    for (const file of ['app.mjs', 'VERSION']) {
      const f = fx();
      fs.rmSync(path.join(f.service, file));
      assert.throws(() => build(ctxOf(f)), (e: unknown) => e instanceof StageError && e.message.includes(`${file} is missing`), file);
    }
  });
  test('a version that is not major.minor.patch stops the build', () => {
    for (const v of ['v1.4.0', '1.4', '1.4.0-beta', '', '1.4.x', ' ']) {
      const f = fx();
      fs.writeFileSync(path.join(f.service, 'VERSION'), v + '\n');
      assert.throws(() => build(ctxOf(f)), StageError, JSON.stringify(v));
    }
    assert.ok(SEMVER.test('10.20.30'));
  });
  test('surrounding spaces and a Windows line ending in VERSION are tolerated', () => {
    const f = fx();
    fs.writeFileSync(path.join(f.service, 'VERSION'), '  2.0.1 \r\n');
    assert.equal(build(ctxOf(f)).version, '2.0.1');
  });
});
