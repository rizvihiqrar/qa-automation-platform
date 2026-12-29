import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { build } from '../src/build.ts';
import { defaultSmoke, deploy, KEEP_RELEASES, readCurrent, releases, rollback } from '../src/deploy.ts';
import { makeFixture, type Fixture } from '../src/fixture.ts';
import { decideRelease } from '../src/gate.ts';
import { runTests } from '../src/runTests.ts';
import { scan } from '../src/scan.ts';
import { StageError } from '../src/util.ts';
import { built, ctxOf, distOf, gated } from './helpers.ts';

const open: Fixture[] = [];
const keep = (f: Fixture): Fixture => {
  open.push(f);
  return f;
};
afterEach(() => open.splice(0).forEach((f) => f.cleanup()));
const noSmoke = async (): Promise<void> => {};

// Releases the service as the given version into f.target.
async function release(f: Fixture, version: string, smoke = noSmoke): Promise<void> {
  fs.writeFileSync(path.join(f.service, 'VERSION'), version + '\n');
  build(ctxOf(f));
  await runTests(ctxOf(f));
  scan(ctxOf(f));
  await decideRelease(ctxOf(f));
  await deploy(ctxOf(f), f.target, smoke);
}

describe('deploy refuses without a go for this build', () => {
  test('no verdict at all', async () => {
    const f = keep(built());
    await assert.rejects(deploy(ctxOf(f), f.target), (e: unknown) => e instanceof StageError && /no Release Gate verdict/.test(e.message));
    assert.ok(!fs.existsSync(f.target));
  });
  test('a no-go verdict', async () => {
    const f = keep(await gated('bug'));
    await assert.rejects(deploy(ctxOf(f), f.target), (e: unknown) => e instanceof StageError && /said no-go/.test(e.message));
    assert.ok(!fs.existsSync(f.target));
  });
  test('a verdict for a build that has changed since: an edited file, an added file, a new version', async () => {
    for (const change of [
      (f: Fixture) => fs.appendFileSync(path.join(distOf(f), 'app.mjs'), '\n// sneaky\n'),
      (f: Fixture) => fs.writeFileSync(path.join(distOf(f), 'extra.mjs'), 'x'),
      (f: Fixture) => fs.writeFileSync(path.join(distOf(f), 'VERSION'), '9.9.9\n'),
    ]) {
      const f = keep(await gated());
      change(f);
      await assert.rejects(deploy(ctxOf(f), f.target), (e: unknown) => e instanceof StageError && /changed after the Release Gate decided/.test(e.message));
      assert.ok(!fs.existsSync(f.target));
    }
  });
});

describe('a deploy', () => {
  test('puts the build in releases/<version> and points current at it', async () => {
    const f = keep(await gated());
    const r = await deploy(ctxOf(f), f.target, noSmoke);
    assert.deepEqual(r, { version: '1.4.0', previous: null, kept: ['1.4.0'] });
    assert.deepEqual(fs.readdirSync(path.join(f.target, 'releases', '1.4.0')).sort(), ['VERSION', 'app.mjs', 'manifest.json']);
    assert.deepEqual(readCurrent(f.target), { version: '1.4.0', previous: null });
  });
  test('leaves no temporary file behind', async () => {
    const f = keep(await gated());
    await deploy(ctxOf(f), f.target, noSmoke);
    assert.deepEqual(fs.readdirSync(f.target).sort(), ['current.json', 'releases']);
    assert.deepEqual(fs.readdirSync(path.join(f.target, 'releases')), ['1.4.0']);
  });
  test('the real smoke test passes on the real service', async () => {
    const f = keep(await gated());
    await assert.doesNotReject(deploy(ctxOf(f), f.target));
  });
  test('the next version records the one before it', async () => {
    const f = keep(makeFixture());
    await release(f, '1.4.0');
    await release(f, '1.4.1');
    assert.deepEqual(readCurrent(f.target), { version: '1.4.1', previous: '1.4.0' });
    assert.deepEqual(releases(f.target), ['1.4.0', '1.4.1']);
  });
  test('the same version is never overwritten', async () => {
    const f = keep(await gated());
    await deploy(ctxOf(f), f.target, noSmoke);
    await assert.rejects(deploy(ctxOf(f), f.target, noSmoke), (e: unknown) => e instanceof StageError && /already deployed/.test(e.message));
    assert.deepEqual(readCurrent(f.target), { version: '1.4.0', previous: null });
  });
});

describe('a failed smoke test', () => {
  const failing = async (): Promise<void> => {
    throw new Error('/health answered 500');
  };
  test('keeps the release that was live, and removes the new one', async () => {
    const f = keep(makeFixture());
    await release(f, '1.4.0');
    await assert.rejects(release(f, '1.4.1', failing), (e: unknown) => e instanceof StageError && /smoke test failed \(\/health answered 500\); 1\.4\.0 is still live/.test(e.message));
    assert.deepEqual(readCurrent(f.target), { version: '1.4.0', previous: null });
    assert.deepEqual(releases(f.target), ['1.4.0']);
  });
  test('never points current at a release before its smoke test passes', async () => {
    const f = keep(makeFixture());
    await release(f, '1.4.0');
    let seen: string | undefined;
    await release(f, '1.4.1', async () => {
      seen = readCurrent(f.target)?.version;
    });
    assert.equal(seen, '1.4.0', 'during the smoke test the old release is still current');
    assert.equal(readCurrent(f.target)?.version, '1.4.1');
  });
  test('a failed smoke test keeps the earlier release pointer, so rollback still works', async () => {
    const f = keep(makeFixture());
    for (const v of ['1.0.0', '1.1.0']) await release(f, v);
    await assert.rejects(release(f, '1.2.0', failing));
    assert.deepEqual(readCurrent(f.target), { version: '1.1.0', previous: '1.0.0' });
    assert.equal(rollback(f.target).version, '1.0.0');
  });
  test('on a first deploy leaves nothing live', async () => {
    const f = keep(makeFixture());
    await assert.rejects(release(f, '1.4.0', failing), /nothing was live before/);
    assert.equal(readCurrent(f.target), null);
    assert.deepEqual(releases(f.target), []);
  });
  test('the real smoke test notices a deployed service that reports the wrong version', async () => {
    const f = keep(await gated());
    await deploy(ctxOf(f), f.target, noSmoke);
    const dir = path.join(f.target, 'releases', '1.4.0');
    await assert.rejects(defaultSmoke(dir, '9.9.9'), /\/version says 1\.4\.0, expected 9\.9\.9/);
  });
  test('the real smoke test notices a service that does not answer /health with 200', async () => {
    const f = keep(await gated());
    await deploy(ctxOf(f), f.target, noSmoke);
    const dir = path.join(f.target, 'releases', '1.4.0');
    fs.writeFileSync(path.join(dir, 'app.mjs'), fs.readFileSync(path.join(dir, 'app.mjs'), 'utf8').replace("return send(res, 200, { status: 'ok' })", "return send(res, 500, { status: 'down' })"));
    await assert.rejects(defaultSmoke(dir, '1.4.0'), /\/health answered 500/);
  });
});

describe('keeping and rolling back', () => {
  test('keeps the newest releases, never more than KEEP_RELEASES beyond current and previous', async () => {
    const f = keep(makeFixture());
    for (const v of ['1.0.0', '1.0.1', '1.0.2', '1.0.3', '1.0.4']) await release(f, v);
    assert.equal(KEEP_RELEASES, 3);
    assert.deepEqual(releases(f.target), ['1.0.2', '1.0.3', '1.0.4']);
  });
  test('versions are ordered as numbers: 1.10.0 is newer than 1.9.0', async () => {
    const f = keep(makeFixture());
    for (const v of ['1.9.0', '1.10.0']) await release(f, v);
    assert.deepEqual(releases(f.target), ['1.9.0', '1.10.0']);
  });
  test('rollback makes the previous release current again', async () => {
    const f = keep(makeFixture());
    await release(f, '1.4.0');
    await release(f, '1.4.1');
    assert.deepEqual(rollback(f.target), { version: '1.4.0', previous: null });
    assert.deepEqual(readCurrent(f.target), { version: '1.4.0', previous: null });
    assert.deepEqual(releases(f.target), ['1.4.0', '1.4.1'], 'the rolled-back release stays on disk to look at');
  });
  test('rollback with nothing deployed, with no earlier release, or with the earlier one deleted is refused', async () => {
    const f = keep(makeFixture());
    assert.throws(() => rollback(f.target), /nothing is deployed/);
    await release(f, '1.4.0');
    assert.throws(() => rollback(f.target), /no earlier release/);
    await release(f, '1.4.1');
    fs.rmSync(path.join(f.target, 'releases', '1.4.0'), { recursive: true });
    assert.throws(() => rollback(f.target), /no longer on disk/);
  });
});
