import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { docker, dockerAvailable, IMAGE_MAX_MB, sleep, waitForHealth } from '../src/docker.ts';
import { PKG } from '../src/paths.ts';

// These tests build and run the real image. They are skipped, with a message, when no Docker engine answers.
const available = dockerAvailable();
const skip = available ? false : 'no Docker engine is running';

const tag = `docker-packaging-test:${process.pid}-${Date.now()}`;
const containers: string[] = [];
const name = (suffix: string): string => {
  const n = `dp-test-${process.pid}-${suffix}`;
  containers.push(n);
  return n;
};

function start(suffix: string, extra: string[] = [], command: string[] = []): string {
  const n = name(suffix);
  const r = docker(['run', '-d', '--name', n, '-p', '127.0.0.1::8080', '--health-interval=1s', '--health-start-period=1s', '--health-timeout=2s', '--health-retries=2', ...extra, tag, ...command]);
  assert.equal(r.code, 0, r.err);
  return n;
}
function baseUrl(container: string): string {
  const mapped = docker(['port', container, '8080/tcp']).out.split('\n')[0] ?? '';
  const port = mapped.slice(mapped.lastIndexOf(':') + 1);
  assert.match(port, /^[0-9]+$/, mapped);
  return `http://127.0.0.1:${port}`;
}

describe('the real image', { skip }, () => {
  before(() => {
    const r = docker(['build', '-q', '-t', tag, PKG], 600000);
    assert.equal(r.code, 0, r.err);
  });
  after(() => {
    for (const c of containers) docker(['rm', '-f', c]);
    docker(['rmi', '-f', tag]);
  });

  test('is small: under IMAGE_MAX_MB', () => {
    const bytes = Number(docker(['image', 'inspect', '-f', '{{.Size}}', tag]).out);
    assert.ok(bytes > 0 && bytes < IMAGE_MAX_MB * 1024 * 1024, `${Math.round(bytes / 1048576)} MB`);
  });

  test('is configured as the Dockerfile says: user, port, health check and exec-form command', () => {
    const cfg = JSON.parse(docker(['image', 'inspect', '-f', '{{json .Config}}', tag]).out) as { User: string; ExposedPorts: Record<string, unknown>; Healthcheck?: { Test: string[] }; Cmd: string[]; Env: string[] };
    assert.equal(cfg.User, 'node');
    assert.ok('8080/tcp' in cfg.ExposedPorts);
    assert.equal(cfg.Healthcheck?.Test[0], 'CMD-SHELL');
    assert.deepEqual(cfg.Cmd, ['node', 'server.mjs']);
    assert.ok(cfg.Env.includes('NODE_ENV=production'));
  });

  test('holds only the service file in /srv: no tests, docs or notes leaked in', () => {
    const r = docker(['run', '--rm', '--entrypoint', 'ls', tag, '-A', '/srv']);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.out.split('\n'), ['server.mjs']);
  });

  test('starts, turns healthy, and answers health, create and list requests', async () => {
    const c = start('main');
    assert.equal(await waitForHealth(c, 'healthy', 40), 'healthy');
    const url = baseUrl(c);
    const health = await fetch(`${url}/health`);
    assert.equal(health.status, 200);
    assert.equal(((await health.json()) as { status: string }).status, 'ok');
    const made = await fetch(`${url}/tickets`, { method: 'POST', body: JSON.stringify({ title: 'From the container' }), headers: { 'content-type': 'application/json' } });
    assert.equal(made.status, 201);
    const list = (await (await fetch(`${url}/tickets`)).json()) as { tickets: Array<{ title: string }> };
    assert.deepEqual(list.tickets.map((t) => t.title), ['From the container']);
  });

  test('runs as an unprivileged user, not root', () => {
    const c = start('user');
    const id = docker(['exec', c, 'id', '-u']);
    assert.equal(id.code, 0, id.err);
    assert.notEqual(id.out, '0');
  });

  test('cannot write to its own program folder', () => {
    const c = start('readonly');
    const r = docker(['exec', c, 'sh', '-c', 'touch /srv/x']);
    assert.notEqual(r.code, 0, 'the node user must not own /srv');
  });

  test('PORT changes the port inside the container', async () => {
    const n = name('port');
    const r = docker(['run', '-d', '--name', n, '-e', 'PORT=9090', '-p', '127.0.0.1::9090', '--health-interval=1s', '--health-start-period=1s', tag]);
    assert.equal(r.code, 0, r.err);
    const mapped = docker(['port', n, '9090/tcp']).out.split('\n')[0] ?? '';
    const port = mapped.slice(mapped.lastIndexOf(':') + 1);
    let ok = false;
    for (let i = 0; i < 40 && !ok; i += 1) {
      ok = await fetch(`http://127.0.0.1:${port}/health`).then((x) => x.ok).catch(() => false);
      if (!ok) await sleep(250);
    }
    assert.ok(ok, 'answered on 9090');
    assert.equal(await waitForHealth(n, 'healthy', 40), 'healthy', 'the health check follows PORT');
  });

  test('stops cleanly on docker stop: exit code 0, well inside the 10 second limit', async () => {
    const c = start('stop');
    assert.equal(await waitForHealth(c, 'healthy', 40), 'healthy');
    const t0 = Date.now();
    assert.equal(docker(['stop', c]).code, 0);
    const took = Date.now() - t0;
    assert.equal(docker(['inspect', '-f', '{{.State.ExitCode}}', c]).out, '0');
    assert.ok(took < 8000, `stop took ${took} ms`);
    assert.match(docker(['logs', c]).out + docker(['logs', c]).err, /stopping on SIGTERM/);
  });

  test('the health check notices a dead service: a container that is up but not answering goes unhealthy', async () => {
    const c = start('dead', [], ['node', '-e', 'setInterval(() => {}, 1000)']);
    assert.equal(await waitForHealth(c, 'unhealthy', 40), 'unhealthy');
  });
});
