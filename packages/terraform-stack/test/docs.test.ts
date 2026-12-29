import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { CREATE_BUDGET, RULES } from '../src/plan.ts';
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
  test('the README and the technical guide name all eight rule ids', () => {
    assert.equal(RULES.length, 8);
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
  test('the run-it-yourself commands name the folders and files that exist', () => {
    assert.match(readme, /cd infra && terraform init/);
    assert.match(readme, /terraform show -json tfplan > \.\.\/plan\.json/);
    assert.match(readme, /npm run check -- --plan plan\.json/);
    for (const f of ['infra/main.tf', 'infra/.terraform.lock.hcl', 'examples/seeded/main.tf', 'fixtures/plan-clean.json', 'fixtures/plan-destroy.json', 'fixtures/plan-seeded.json']) assert.ok(fs.existsSync(path.join(PKG, f)), f);
  });
  test('the budget in the docs is the budget in the code', () => {
    assert.match(readme, new RegExp(`more than ${CREATE_BUDGET} resources`));
    assert.match(technical, new RegExp(`at most ${CREATE_BUDGET}`));
  });
});
