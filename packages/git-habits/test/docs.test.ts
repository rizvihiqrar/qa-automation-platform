import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { PKG } from '../src/fixture.ts';
import { bannerSvg, consoleSvg } from '../src/render-docs.ts';
import { BRANCH_PATTERN, SUBJECT_MAX, SUBJECT_MIN } from '../src/rules.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const technical = read('TECHNICAL.md');
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const IDS = ['GIT-1', 'GIT-2', 'GIT-3', 'GIT-4', 'GIT-5', 'GIT-6', 'PROT-1', 'PROT-2', 'PROT-3', 'PROT-4', 'PROT-5', 'PROT-6', 'PROT-7', 'PROT-8'];

describe('the docs match the code', () => {
  test('the README links its banner, console picture and technical guide, and they exist', () => {
    for (const f of ['docs/banner.svg', 'docs/console.svg', 'TECHNICAL.md']) {
      assert.ok(readme.includes(`(${f})`), `README links ${f}`);
      assert.ok(fs.existsSync(path.join(PKG, f)), `${f} exists`);
    }
  });
  test('the technical guide links back to the README', () => assert.match(technical, /\[← Back to overview\]\(README.md\)/));
  test('the pictures are exactly what npm run docs writes, and the console picture shows every demo line', () => {
    assert.equal(read('docs/console.svg'), consoleSvg(demoText()));
    assert.equal(read('docs/banner.svg'), bannerSvg());
    for (const l of demoText().split('\n').filter((x) => x !== '')) assert.ok(read('docs/console.svg').includes(`>${xml(l)}</text>`), l);
  });
  test('the README table and the technical guide name all 14 habit ids', () => {
    for (const id of IDS) assert.match(readme, new RegExp(`\\| ${id} \\|`), id);
    for (const id of ['GIT-1', 'GIT-2', 'GIT-3', 'GIT-4', 'GIT-5', 'GIT-6']) assert.match(technical, new RegExp(`\\| ${id} \\|`), id);
  });
  test('the limits in the docs are the limits in the code', () => {
    assert.match(readme, new RegExp(`under ${SUBJECT_MIN} or over ${SUBJECT_MAX} characters`));
    assert.match(technical, new RegExp(`${SUBJECT_MIN} to ${SUBJECT_MAX} characters`));
    assert.ok(technical.includes(BRANCH_PATTERN.source.replace(/\\\//g, '/').replace(/\|/g, '\\|')), 'the pattern is quoted in the guide');
  });
  test('the failing lines quoted in the README are lines the demo prints', () => {
    const out = demoText();
    const block = /```text\n([\s\S]*?)\n```/.exec(readme)?.[1] ?? '';
    assert.ok(block.length > 0);
    for (const l of block.split('\n')) assert.ok(out.includes(l), `the demo does not print: ${l}`);
  });
  test('the README says what the seeded examples break', () => {
    assert.match(readme, /breaks five habits on purpose and keeps GIT-2/);
    assert.match(readme, /fails 7 of 8 and keeps PROT-7/);
  });
  test('every npm script the docs mention exists', () => {
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    for (const m of (readme + technical).matchAll(/npm run (\w+)/g)) assert.ok(m[1] && m[1] in scripts, `npm run ${m[1]}`);
  });
  test('the exit codes in the technical guide are the ones the CLI uses', () => assert.match(technical, /\| 0 \| Every habit passed \|\n\| 1 \| At least one habit failed \|\n\| 2 \|/));
  test('every settings key in the technical guide is read by the rules', () => {
    const rules = read('src/rules.ts');
    for (const m of technical.matchAll(/^\| `([a-z_.]+)`/gm)) for (const part of (m[1] as string).split('.')) assert.ok(rules.includes(part), `${part} is read`);
  });
  test('the technical guide lists every source, test, template and example file', () => {
    for (const dir of ['src', 'test']) for (const f of fs.readdirSync(path.join(PKG, dir))) assert.ok(technical.includes(`${dir}/${f}`), `TECHNICAL.md lacks ${dir}/${f}`);
    for (const f of fs.readdirSync(path.join(PKG, 'examples'))) assert.ok(technical.includes(`examples/${f}`), f);
    assert.ok(technical.includes('`templates/`'));
  });
  test('the README lists every template file', () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(path.join(PKG, 'templates'))) assert.ok(readme.includes(path.relative(PKG, f).replace(/\\/g, '/')), f);
  });
  test('both docs say "seeded", never "planted"', () => {
    for (const text of [readme, technical, read('docs/console.svg')]) assert.doesNotMatch(text, /planted/i);
  });
  test('the test count in the README matches the technical guide', () => {
    const a = /(\d+) tests, including/.exec(readme)?.[1];
    const b = /npm test +# (\d+) tests/.exec(technical)?.[1];
    assert.ok(a && b);
    assert.equal(a, b);
  });
  test('the package has no runtime dependencies', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies?: unknown; devDependencies: Record<string, string> };
    assert.equal(pkg.dependencies, undefined);
    assert.deepEqual(Object.keys(pkg.devDependencies), ['@types/node']);
    assert.match(pkg.devDependencies['@types/node'] as string, /^\d+\.\d+\.\d+$/);
  });
  test('every relative link in the README resolves', () => {
    for (const m of readme.matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) assert.ok(fs.existsSync(path.join(PKG, m[1] as string)), `missing ${m[1]}`);
  });
});
