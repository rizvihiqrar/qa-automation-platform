import assert from 'node:assert/strict';
import net from 'node:net';
import { after, before, describe, test } from 'node:test';
import { docker, dockerAvailable, IMAGE_MAX_MB, waitForHealth } from '../src/docker.ts';
import { PKG } from '../src/paths.ts';
import fs from 'node:fs';
import path from 'node:path';

const available = dockerAvailable();
const skip = available ? false : 'no Docker engine is running';
const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');

interface Service {
  build?: { context: string };
  image?: string;
  ports?: Array<{ host_ip?: string; published?: string; target?: number }>;
  read_only?: boolean;
  cap_drop?: string[];
  security_opt?: string[];
  privileged?: boolean;
  volumes?: Array<{ source?: string }>;
  mem_limit?: string | number;
  restart?: string;
  user?: string;
}

const compose = (project: string, args: string[], env: Record<string, string> = {}, timeout = 600000): ReturnType<typeof docker> => {
  // docker compose reads the environment of this process, so the setting is put there for this one call and put back after.
  const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  try {
    return docker(['compose', '-f', path.join(PKG, 'compose.yaml'), '-p', project, ...args], timeout);
  } finally {
    for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

describe('the compose file as text', () => {
  const text = read('compose.yaml');
  test('names the project and uses the Dockerfile in this folder, with the image name the quick start uses', () => {
    assert.match(text, /^name: desk-queue$/m);
    assert.match(text, /^\s+build: \.$/m);
    assert.match(text, /^\s+image: desk-queue-compose:1\.0\.0$/m);
  });
  test('says why each hardening line is there', () => {
    for (const line of ['read_only: true', 'cap_drop:', 'no-new-privileges:true', 'mem_limit:', 'pids_limit:']) assert.ok(text.includes(line), line);
  });
  test('has no secret, no privileged mode and no Docker socket', () => {
    assert.doesNotMatch(text, /privileged:\s*true|docker\.sock|password|secret|token/i);
  });
});

describe('the compose file, resolved by Docker', { skip }, () => {
  let service: Service;
  before(() => {
    const r = compose('dq-config', ['config', '--format', 'json']);
    assert.equal(r.code, 0, r.err);
    service = (JSON.parse(r.out) as { services: Record<string, Service> }).services['desk-queue']!;
  });

  test('is valid and builds from this folder', () => {
    assert.equal(path.resolve(service.build!.context), path.resolve(PKG));
  });
  test('publishes the port on this computer only, never on every address', () => {
    assert.equal(service.ports!.length, 1);
    assert.equal(service.ports![0]!.host_ip, '127.0.0.1');
    assert.equal(service.ports![0]!.target, 8080);
  });
  test('is read-only, drops every Linux power, blocks new privileges and is not privileged', () => {
    assert.equal(service.read_only, true);
    assert.deepEqual(service.cap_drop, ['ALL']);
    assert.ok(service.security_opt!.includes('no-new-privileges:true'));
    assert.notEqual(service.privileged, true);
  });
  test('mounts no host folder, and sets no user that would override the image user', () => {
    assert.equal(service.volumes, undefined);
    assert.equal(service.user, undefined);
  });
  test('limits memory and restarts the service unless it is stopped on purpose', () => {
    const m = /^(\d+)([kmg]?)b?$/i.exec(String(service.mem_limit));
    assert.ok(m, String(service.mem_limit));
    const bytes = Number(m[1]) * ({ '': 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 } as Record<string, number>)[m[2]!.toLowerCase()]!;
    assert.ok(bytes > 0 && bytes <= 256 * 1024 * 1024, String(service.mem_limit));
    assert.equal(service.restart, 'unless-stopped');
  });
});

describe('the compose stack, running', { skip }, () => {
  const project = `dq-test-${process.pid}`;
  let port = 0;
  let container = '';
  before(async () => {
    port = await freePort();
    const up = compose(project, ['up', '-d', '--build', '--wait', '--wait-timeout', '120'], { DESK_QUEUE_PORT: String(port) });
    assert.equal(up.code, 0, up.err);
    container = docker(['compose', '-f', path.join(PKG, 'compose.yaml'), '-p', project, 'ps', '-q', 'desk-queue']).out;
    assert.notEqual(container, '');
  });
  after(() => {
    compose(project, ['down', '--volumes', '--remove-orphans', '--rmi', 'local'], { DESK_QUEUE_PORT: String(port) });
  });

  test('comes up healthy with one command, because the health check comes from the Dockerfile', async () => {
    assert.equal(await waitForHealth(container, 'healthy', 40), 'healthy');
  });
  test('answers on the chosen port', async () => {
    const r = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as { status: string }).status, 'ok');
  });
  test('runs as an unprivileged user, not root', () => {
    const id = docker(['exec', container, 'id', '-u']);
    assert.equal(id.code, 0, id.err);
    assert.notEqual(id.out, '0');
  });
  test('cannot write anywhere: the root file system is read-only', () => {
    assert.notEqual(docker(['exec', container, 'sh', '-c', 'touch /tmp/x']).code, 0);
  });
  test('has no Linux powers left', () => {
    const caps = docker(['exec', container, 'sh', '-c', "grep CapEff /proc/1/status | awk '{print $2}'"]).out;
    assert.match(caps, /^0+$/, `CapEff ${caps}`);
  });
  test('the built image is under the size limit', () => {
    const bytes = Number(docker(['image', 'inspect', '-f', '{{.Size}}', 'desk-queue-compose:1.0.0']).out);
    assert.ok(bytes > 0 && bytes < IMAGE_MAX_MB * 1024 * 1024, `${Math.round(bytes / 1048576)} MB`);
  });
  test('the container has the health check from the Dockerfile and the memory limit from the file', () => {
    const cfg = JSON.parse(docker(['inspect', '-f', '{{json .}}', container]).out) as { Config: { Healthcheck?: { Test: string[] } }; HostConfig: { Memory: number; ReadonlyRootfs: boolean } };
    assert.equal(cfg.Config.Healthcheck?.Test[0], 'CMD-SHELL');
    assert.equal(cfg.HostConfig.Memory, 128 * 1024 * 1024);
    assert.equal(cfg.HostConfig.ReadonlyRootfs, true);
  });
  test('compose down stops and removes it', () => {
    const down = compose(project, ['down'], { DESK_QUEUE_PORT: String(port) });
    assert.equal(down.code, 0, down.err);
    assert.notEqual(docker(['inspect', container]).code, 0, 'the container is gone');
  });
});
