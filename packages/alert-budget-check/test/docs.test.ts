import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { REQUIRED_THRESHOLDS, RULES } from '../src/alerts.ts';
import { demoText } from '../src/demo.ts';
import { PKG } from '../src/paths.ts';
import { bannerSvg, consoleSvg } from '../src/render-docs.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const technical = read('TECHNICAL.md');
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function realTestCount(): number {
  let n = 0;
  for (const f of fs.readdirSync(path.join(PKG, 'test')).filter((x) => x.endsWith('.test.ts'))) n += (read(`test/${f}`).match(/^\s*test\(/gm) ?? []).length;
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
  test('the banner and the picture describe this package, not another one', () => {
    for (const svg of [bannerSvg(), consoleSvg(demoText())]) {
      assert.match(svg, /alert/i);
      assert.doesNotMatch(svg, /role-assignments|access checker|Owner/);
    }
  });
  test('the budget thresholds in the docs are the ones in the code', () => {
    assert.deepEqual(REQUIRED_THRESHOLDS, [50, 80, 100]);
    assert.ok(readme.includes('50, 80 and 100 percent'));
    assert.ok(technical.includes('50, 80 and 100 percent'));
  });
  test('the package folder holds the files the docs describe', () => {
    for (const f of ['data/resources.json', 'data/alert-rules.json', 'data/action-groups.json', 'data/budgets.json', 'examples/flawed/budgets.json', 'src/alerts.ts', 'src/cli.ts']) assert.ok(fs.existsSync(path.join(PKG, f)), f);
  });
  test('the visible text avoids the words the portfolio does not use', () => {
    for (const text of [readme, technical, read('data/runbooks/vm-cpu.md')]) assert.doesNotMatch(text, /made up|made-up|invented|seeded|planted/i);
  });
});
