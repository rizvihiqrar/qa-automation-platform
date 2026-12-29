import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { checkDockerfile, parseDockerfile } from '../src/lint.ts';
import { PKG } from '../src/paths.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8');

describe('the real Dockerfile and .dockerignore', () => {
  const findings = checkDockerfile(read('Dockerfile'), read('.dockerignore'));
  test('pass all nine rules', () => {
    assert.equal(findings.length, 9);
    for (const f of findings) assert.ok(f.pass, `${f.id}: ${f.detail}`);
  });
  test('copy only the one file the service needs', () => {
    const copies = parseDockerfile(read('Dockerfile')).filter((i) => i.name === 'COPY');
    assert.deepEqual(copies.map((c) => c.args), ['app/server.mjs ./server.mjs']);
  });
  test('use the same port in EXPOSE, PORT and the health check', () => {
    const text = read('Dockerfile');
    assert.match(text, /EXPOSE 8080/);
    assert.match(text, /PORT=8080/);
    assert.match(text, /127\.0\.0\.1:' \+ \(process\.env\.PORT \|\| 8080\) \+ '\/health/);
  });
  test('keep the health check timing short enough to notice a dead service in under a minute', () => {
    const text = read('Dockerfile');
    const interval = Number(/--interval=(\d+)s/.exec(text)?.[1]);
    const retries = Number(/--retries=(\d+)/.exec(text)?.[1]);
    assert.ok(interval * retries <= 60, `${interval}s x ${retries} retries`);
  });
  test('have no libraries to install, so no package.json is needed in the image', () => {
    assert.ok(!/npm (ci|install)/.test(read('Dockerfile')));
    assert.ok(!/^\s*import .* from '(?!node:)/m.test(read('app/server.mjs')), 'the service imports only node: modules');
  });
});

describe('the seeded Dockerfile', () => {
  const findings = checkDockerfile(read('examples/Dockerfile.seeded'), read('examples/dockerignore.seeded'));
  test('fails exactly eight rules and keeps DK-9', () => {
    assert.deepEqual(findings.filter((f) => !f.pass).map((f) => f.id), ['DK-1', 'DK-2', 'DK-3', 'DK-4', 'DK-5', 'DK-6', 'DK-7', 'DK-8']);
    assert.equal(findings.find((f) => f.id === 'DK-9')?.pass, true);
  });
});
