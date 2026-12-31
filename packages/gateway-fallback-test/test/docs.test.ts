import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS } from '../src/gateway.ts';
import { PKG } from '../src/paths.ts';
import { bannerSvg, consoleSvg } from '../src/render-docs.ts';
import { TOXIPROXY_IMAGE } from '../src/toxiproxy.ts';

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
  test('the pictures are exactly what npm run docs writes, and show every demo line', async () => {
    const text = await demoText();
    assert.equal(read('docs/console.svg'), consoleSvg(text));
    assert.equal(read('docs/banner.svg'), bannerSvg());
    for (const l of text.split('\n').filter((x) => x !== '')) assert.ok(read('docs/console.svg').includes(`>${xml(l)}</text>`), l);
  });
  test('the banner and the picture describe this package, not another one', async () => {
    for (const svg of [bannerSvg(), consoleSvg(await demoText())]) {
      assert.match(svg, /gateway/i);
      assert.doesNotMatch(svg, /role-assignments|access checker|Owner/);
    }
  });
  test('the demo text is the same on every run, so the picture does not drift', async () => {
    assert.equal(await demoText(), await demoText());
  });
  test('the test count in the docs is the real number', () => {
    const n = realTestCount();
    assert.ok((readme.match(new RegExp(`${n} tests`, 'g')) ?? []).length >= 2, `README says ${n} tests`);
    assert.ok(technical.includes(`# ${n} tests`), `TECHNICAL says ${n} tests`);
    assert.equal((readme.match(/\b[0-9]+ tests/g) ?? []).filter((x) => x !== `${n} tests`).length, 0, 'README quotes only the real count');
  });
  test('the time limits and the Toxiproxy tag in the docs are the ones in the code, and CI pulls the same tag', () => {
    assert.ok(technical.includes(`${DEFAULT_TIMEOUT_MS} ms`));
    assert.ok(technical.includes(`${MAX_TIMEOUT_MS}`));
    assert.ok(technical.includes(TOXIPROXY_IMAGE));
    const ci = fs.readFileSync(path.join(PKG, '../../.github/workflows/ci.yml'), 'utf8');
    assert.ok(ci.includes(`docker pull --quiet ${TOXIPROXY_IMAGE}`), 'ci.yml pulls the same tag for the other packages');
  });
  test('the visible text avoids the words the portfolio does not use', () => {
    for (const text of [readme, technical, read('src/upstream.ts'), read('src/demo.ts')]) assert.doesNotMatch(text, /made up|made-up|invented|seeded|planted/i);
  });
});
