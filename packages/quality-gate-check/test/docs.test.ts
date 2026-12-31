import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { FLOORS } from '../src/gate.ts';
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
  test('the pictures are exactly what npm run docs writes, and show every demo line', () => {
    assert.equal(read('docs/console.svg'), consoleSvg(demoText()));
    assert.equal(read('docs/banner.svg'), bannerSvg());
    for (const l of demoText().split('\n').filter((x) => x !== '')) assert.ok(read('docs/console.svg').includes(`>${xml(l)}</text>`), l);
  });
  test('the README and the technical guide name all nine conditions and all nine policy checks', () => {
    for (const { id } of FLOORS) {
      assert.match(readme, new RegExp(`\\| ${id} \\|`), `README ${id}`);
      assert.match(technical, new RegExp(`\\| ${id} \\|`), `TECHNICAL ${id}`);
    }
    for (const id of ['GP-1', 'GP-9']) assert.ok(technical.includes(id) && readme.includes(id), id);
  });
  test('every limit in the docs table is the limit in the code', () => {
    for (const f of FLOORS) {
      const row = readme.split('\n').find((l) => l.startsWith(`| ${f.id} |`))!;
      assert.ok(row.includes(f.metric), `${f.id} names ${f.metric}`);
      assert.ok(row.includes(`${f.op === 'LT' ? 'below' : 'above'} ${f.error}`), `${f.id} says ${f.op} ${f.error}: ${row}`);
    }
  });
  test('the test count in the docs is the real number', () => {
    const n = realTestCount();
    assert.ok((readme.match(new RegExp(`${n} tests`, 'g')) ?? []).length >= 2, `README says ${n} tests`);
    assert.ok(technical.includes(`# ${n} tests`), `TECHNICAL says ${n} tests`);
    assert.equal((readme.match(/\b[0-9]+ tests/g) ?? []).filter((x) => x !== `${n} tests`).length, 0, 'README quotes only the real count');
  });
  test('the setup steps name the secret and the variables the workflow reads', () => {
    const wf = fs.readFileSync(path.join(PKG, '../../.github/workflows/sonarcloud.yml'), 'utf8');
    for (const name of ['SONAR_TOKEN', 'SONAR_ORGANIZATION', 'SONAR_PROJECT_KEY', 'QUALITY_GATE_ENFORCE']) {
      assert.ok(wf.includes(name), `the workflow reads ${name}`);
      assert.ok(readme.includes(name), `the README explains ${name}`);
    }
  });
  test('the visible text avoids the words the portfolio does not use', () => {
    for (const text of [readme, technical, read('data/quality-gate.json'), read('data/scanner-report.json'), read('examples/scanner-report.flawed.json'), read('examples/quality-gate.loosened.json')]) assert.doesNotMatch(text, /made up|made-up|invented|seeded|planted/i);
  });
});
