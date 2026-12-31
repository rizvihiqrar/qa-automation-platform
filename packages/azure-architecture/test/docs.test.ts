import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { PKG } from '../src/paths.ts';
import { loadProjects, RULES, statusOf } from '../src/projects.ts';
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
  test('the README and the technical guide name all eight rule ids', () => {
    assert.equal(RULES.length, 8);
    for (const { id } of RULES) {
      assert.match(readme, new RegExp(`\\| ${id} \\|`), `README ${id}`);
      assert.match(technical, new RegExp(`\\| ${id} \\|`), `TECHNICAL ${id}`);
    }
  });
  test('the table of six projects links every project folder and states the same status as its README', () => {
    const rows = readme.split('\n').filter((l) => /^\| [1-6] \|/.test(l));
    assert.equal(rows.length, 6);
    for (const p of loadProjects(path.join(PKG, 'projects'))) {
      const row = rows.find((r) => r.includes(`(projects/${p.dir}/README.md)`));
      assert.ok(row, `${p.dir} is in the table`);
      assert.ok(row!.includes(statusOf(p.readme!)!), `${p.dir} has the status ${statusOf(p.readme!)} in the table`);
    }
  });
  test('the test count in the docs is the real number', () => {
    const n = realTestCount();
    assert.ok((readme.match(new RegExp(`${n} tests`, 'g')) ?? []).length >= 2, `README says ${n} tests`);
    assert.ok(technical.includes(`# ${n} tests`), `TECHNICAL says ${n} tests`);
    assert.equal((readme.match(/\b[0-9]+ tests/g) ?? []).filter((x) => x !== `${n} tests`).length, 0, 'README quotes only the real count');
  });
  test('the example drawing in the README is valid for this checker', async () => {
    const { parseDiagram } = await import('../src/diagrams.ts');
    const block = /```mermaid\n([\s\S]*?)\n```/.exec(readme)![1]!;
    assert.deepEqual(parseDiagram(block).problems, []);
  });
  test('the visible text avoids the words the portfolio does not use', () => {
    for (const text of [readme, technical, ...loadProjects(path.join(PKG, 'projects')).map((p) => p.readme!)]) assert.doesNotMatch(text, /made up|made-up|invented|seeded|planted/i);
  });
});
