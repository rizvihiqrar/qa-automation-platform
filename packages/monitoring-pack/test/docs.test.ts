import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { MIN_FOR_SECONDS, RULES } from '../src/monitor.ts';
import { PKG } from '../src/paths.ts';
import { bannerSvg, consoleSvg } from '../src/render-docs.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const technical = read('TECHNICAL.md');
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function realTestCount(): number {
  let n = 0;
  for (const f of fs.readdirSync(path.join(PKG, 'test')).filter((x) => x.endsWith('.test.ts'))) {
    n += (read(`test/${f}`).match(/^\s*test\(/gm) ?? []).length;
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
  test('the pictures are exactly what npm run docs writes, and show every demo line', async () => {
    const demo = await demoText();
    assert.equal(read('docs/console.svg'), consoleSvg(demo));
    assert.equal(read('docs/banner.svg'), bannerSvg());
    for (const l of demo.split('\n').filter((x) => x !== '')) assert.ok(read('docs/console.svg').includes(`>${xml(l)}</text>`), l);
  });
  test('the README and the technical guide name all seven rule ids', () => {
    assert.equal(RULES.length, 7);
    for (const { id } of RULES) {
      assert.match(readme, new RegExp(`\\| ${id} \\|`), `README ${id}`);
      assert.match(technical, new RegExp(`\\| ${id} \\|`), `TECHNICAL ${id}`);
    }
  });
  test('the test count in the docs is the real number', () => {
    const n = realTestCount();
    assert.ok((readme.match(new RegExp(`${n} tests`, 'g')) ?? []).length >= 2, `README says ${n} tests`);
    assert.ok(technical.includes(`# ${n} tests`), `TECHNICAL says ${n} tests`);
    assert.equal((readme.match(/\b[0-9]+ tests/g) ?? []).filter((x) => x !== `${n} tests`).length, 0, 'README quotes only the real count');
  });
  test('the run-it-yourself commands name the compose file, the ports and the fault switch the stack uses', () => {
    assert.match(readme, /docker compose up -d --build/);
    assert.match(readme, /127\.0\.0\.1:9090/);
    assert.match(readme, /127\.0\.0\.1:3000/);
    assert.match(readme, /curl -X POST localhost:8080\/faults -d '\{"errors":true,"slowMs":700\}'/);
    for (const f of ['docker-compose.yml', 'Dockerfile', 'prometheus/alerts.yml', 'prometheus/alerts.test.yml', 'grafana/dashboards/desk-queue.json', 'examples/alerts.seeded.yml']) assert.ok(fs.existsSync(path.join(PKG, f)), f);
  });
  test('the minimum wait in the docs is the minimum in the code', () => {
    assert.match(readme, new RegExp(`at least ${MIN_FOR_SECONDS} seconds`));
    assert.match(technical, new RegExp(`${MIN_FOR_SECONDS} seconds`));
  });
});
