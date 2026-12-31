import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { IMAGE_MAX_MB } from '../src/docker.ts';
import { RULES } from '../src/lint.ts';
import { PKG } from '../src/paths.ts';
import { bannerSvg, consoleSvg } from '../src/render-docs.ts';
// @ts-expect-error the service is plain JavaScript so the image needs no build step
import { MAX_BODY_BYTES, TITLE_MAX } from '../app/server.mjs';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const technical = read('TECHNICAL.md');
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function realTestCount(): number {
  let n = 0;
  for (const f of fs.readdirSync(path.join(PKG, 'test')).filter((x) => x.endsWith('.test.ts'))) {
    const text = read(`test/${f}`);
    n += (text.match(/^\s*test\(/gm) ?? []).length;
  }
  return n;
}

describe('the docs match the code', () => {
  test('the README links its banner, console picture and technical guide, and they exist', () => {
    for (const f of ['docs/banner.svg', 'docs/console.svg', 'TECHNICAL.md']) {
      assert.ok(readme.includes(`(${f})`), `README links ${f}`);
      assert.ok(fs.existsSync(path.join(PKG, f)), `${f} exists`);
    }
    assert.match(technical, /\[← Back to overview\]\(README.md\)/);
  });
  test('the pictures are exactly what npm run docs writes, and show every demo line', () => {
    assert.equal(read('docs/console.svg'), consoleSvg(demoText()));
    assert.equal(read('docs/banner.svg'), bannerSvg());
    for (const l of demoText().split('\n').filter((x) => x !== '')) assert.ok(read('docs/console.svg').includes(`>${xml(l)}</text>`), l);
  });
  test('the README and the technical guide name all nine rule ids', () => {
    assert.equal(RULES.length, 9);
    for (const { id } of RULES) {
      assert.match(readme, new RegExp(`\\| ${id} \\|`), `README ${id}`);
      assert.match(technical, new RegExp(`\\| ${id} \\|`), `TECHNICAL ${id}`);
    }
  });
  test('the limits in the docs are the limits in the code', () => {
    assert.match(readme, new RegExp(`1 to ${TITLE_MAX} characters`));
    assert.match(technical, new RegExp(`over ${TITLE_MAX} characters`));
    assert.match(technical, new RegExp(`over ${MAX_BODY_BYTES} bytes`));
    assert.match(technical, new RegExp(`under ${IMAGE_MAX_MB} MB`));
    assert.match(readme, new RegExp(`${IMAGE_MAX_MB} MB`));
  });
  test('the test count in the docs is the real number', () => {
    const n = realTestCount();
    assert.ok((readme.match(new RegExp(`${n} tests`, 'g')) ?? []).length >= 2, `README says ${n} tests`);
    assert.ok(technical.includes(`# ${n} tests`), `TECHNICAL says ${n} tests`);
    assert.equal((readme.match(/\b[0-9]+ tests/g) ?? []).filter((x) => x !== `${n} tests`).length, 0, 'README quotes only the real count');
  });
  test('the run-it-yourself commands name the image and port the Dockerfile uses', () => {
    const dockerfile = read('Dockerfile');
    assert.match(dockerfile, /EXPOSE 8080/);
    assert.match(readme, /docker run -d --name desk-queue -p 8080:8080 desk-queue/);
    assert.match(readme, /docker build -t desk-queue \./);
  });
  test('the compose commands in the docs match the compose file', () => {
    const compose = read('compose.yaml');
    assert.match(compose, /DESK_QUEUE_PORT:-8080/);
    assert.match(compose, /image: desk-queue-compose:1\.0\.0/);
    for (const text of [readme, technical]) assert.match(text, /docker compose up -d --wait/);
    assert.ok(technical.includes('DESK_QUEUE_PORT'));
    assert.ok(technical.includes('desk-queue-compose:1.0.0'));
  });
});
