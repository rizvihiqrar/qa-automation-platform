import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { bannerSvg, consoleSvg } from '../src/render-docs.ts';
import { PKG } from './helpers.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const technical = read('TECHNICAL.md');
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

describe('the docs match the code', () => {
  test('the README links its banner, console picture and technical guide, and they exist', () => {
    for (const f of ['docs/banner.svg', 'docs/console.svg', 'TECHNICAL.md']) {
      assert.ok(readme.includes(`(${f})`), `README links ${f}`);
      assert.ok(fs.existsSync(path.join(PKG, f)), `${f} exists`);
    }
  });
  test('the technical guide links back to the README', () => assert.match(technical, /\[← Back to overview\]\(README.md\)/));
  test('the pictures are exactly what npm run docs writes (the console picture shows every line of the demo)', () => {
    assert.equal(read('docs/console.svg'), consoleSvg(demoText()).replace(/\r\n/g, '\n'));
    assert.equal(read('docs/banner.svg'), bannerSvg());
    for (const l of demoText().split('\n').filter((x) => x !== '')) assert.ok(read('docs/console.svg').includes(`>${xml(l)}</text>`), l);
  });
  test('the README table lists all 13 check ids, and so do the scripts', () => {
    const ids = ['DISK-1', 'DISK-2', 'LOG-1', 'LOG-2', 'LOG-3', 'LOG-4', 'SVC-1', 'SVC-2', 'PERM-1', 'PERM-2', 'PERM-3', 'PERM-4', 'PERM-5'];
    const scripts = ['disk', 'logs', 'services', 'permissions'].map((c) => read(`checks/${c}.sh`)).join('\n');
    for (const id of ids) {
      assert.match(readme, new RegExp(`\\| ${id} \\|`), `README has ${id}`);
      assert.ok(scripts.includes(`"${id}`) || scripts.includes(`${id} `), `a script prints ${id}`);
    }
  });
  test('the README says 13 checks and 8 seeded failures', () => {
    assert.match(readme, /13 checks/);
    assert.match(readme, /eight built-in problems/);
  });
  test('the failing lines quoted in the README are lines the seeded drill prints', () => {
    const out = demoText();
    const block = /```text\n([\s\S]*?)\n```/.exec(readme)?.[1] ?? '';
    assert.ok(block.length > 0);
    for (const l of block.split('\n')) assert.ok(out.includes(l), `the demo does not print: ${l}`);
  });
  test('every variable in the configuration table is read by a script', () => {
    const scripts = ['disk', 'logs', 'services', 'permissions'].map((c) => read(`checks/${c}.sh`)).join('\n');
    for (const m of technical.matchAll(/^\| `([A-Z_]+)` \|/gm)) assert.ok(scripts.includes(`$\{${m[1]}:-`), `${m[1]} is read`);
  });
  test('the default limits in the configuration table are the ones in the scripts', () => {
    assert.match(technical, /\| `DISK_LIMIT` \| `90` \|/);
    assert.match(read('checks/disk.sh'), /DISK_LIMIT:-90/);
    assert.match(technical, /\| `ERROR_LIMIT` \| `5` \|/);
    assert.match(read('checks/logs.sh'), /ERROR_LIMIT:-5/);
    assert.match(technical, /\| `LOG_MAX_BYTES` \| `52428800` \|/);
    assert.match(read('checks/logs.sh'), /LOG_MAX_BYTES:-52428800/);
  });
  test('every npm script the docs mention exists', () => {
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    for (const m of (readme + technical).matchAll(/npm run (\w+)/g)) assert.ok(m[1] && m[1] in scripts, `npm run ${m[1]}`);
  });
  test('the exit codes in the technical guide are the ones drill.sh uses', () => {
    assert.match(technical, /\| 0 \| All checks passed \|\n\| 1 \| At least one check failed \|\n\| 2 \|/);
    const sh = read('bin/drill.sh');
    assert.match(sh, /exit 2/);
    assert.match(sh, /\[ "\$failed" -eq 0 \]/);
  });
  test('the technical guide lists every source, check and test file', () => {
    for (const dir of ['src', 'checks', 'test']) for (const f of fs.readdirSync(path.join(PKG, dir))) assert.ok(technical.includes(`${dir}/${f}`), `TECHNICAL.md lacks ${dir}/${f}`);
    assert.ok(technical.includes('bin/drill.sh'));
  });
  test('both docs and the snapshots say "seeded", never "planted"', () => {
    for (const text of [readme, technical, read('docs/console.svg'), read('snapshots/seeded/services.txt')]) assert.doesNotMatch(text, /planted/i);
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
  test('the snapshot commands in the technical guide name every file the drill needs', () => {
    for (const f of ['df.txt', 'dfi.txt', 'logs.txt', 'services.txt', 'perms.txt', 'now.txt', 'var/log/app.log']) assert.ok(technical.includes(`\`${f}\``), f);
  });
});

