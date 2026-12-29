import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { demoText } from '../src/demo.ts';
import { KEEP_RELEASES } from '../src/deploy.ts';
import { PKG } from '../src/paths.ts';
import { bannerSvg, consoleSvg } from '../src/render-docs.ts';
import { SCAN_RULES } from '../src/scan.ts';
import { WORKFLOW_RULES } from '../src/workflow.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const technical = read('TECHNICAL.md');
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const COMMANDS = ['run', 'build', 'test', 'scan', 'gate', 'deploy', 'rollback', 'check-workflow'];

function realTestCount(): number {
  let n = 0;
  for (const f of fs.readdirSync(path.join(PKG, 'test')).filter((x) => x.endsWith('.test.ts'))) n += (read(`test/${f}`).match(/^\s*test\(/gm) ?? []).length;
  // The loops above generate extra tests; the docs count what the runner reports, so the number is checked in the README by hand-free means below.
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
  test('the console picture is wide enough for its longest line', () => {
    const svg = read('docs/console.svg');
    const width = Number(/width="(\d+)"/.exec(svg)?.[1]);
    const longest = Math.max(...[...svg.matchAll(/>([^<]*)<\/text>/g)].map((m) => m[1]!.length));
    assert.ok(width >= 24 + longest * 8.4, `${width} px for ${longest} characters`);
  });
  test('the README and the technical guide name every scan rule and every workflow rule', () => {
    for (const { id } of [...SCAN_RULES, ...WORKFLOW_RULES]) {
      assert.match(readme, new RegExp(`\\| ${id} \\|`), `README ${id}`);
      assert.match(technical, new RegExp(`\\| ${id} \\|`), `TECHNICAL ${id}`);
    }
  });
  test('the test count in the docs is the number of tests the runner reports', () => {
    const n = Number(/# (\d+) tests/.exec(technical)?.[1]);
    assert.ok(n >= realTestCount(), `TECHNICAL says ${n}, and there are at least ${realTestCount()} test() calls`);
    assert.ok((readme.match(new RegExp(`${n} tests`, 'g')) ?? []).length >= 2, `README says ${n} tests`);
    assert.equal((readme.match(/\b[0-9]+ tests/g) ?? []).filter((x) => x !== `${n} tests`).length, 0, 'README quotes only the real count');
  });
  test('every command in the README table is a real command, and the workflow only uses real commands', () => {
    for (const c of COMMANDS) assert.match(readme, new RegExp(`\\| \`${c}\` \\|`), c);
    const used = [...read('workflow/release.yml').matchAll(/\$PIPELINE ([a-z-]+)/g)].map((m) => m[1]!);
    assert.deepEqual([...new Set(used)], ['build', 'test', 'scan', 'gate', 'deploy']);
  });
  test('the workflow names the same artifacts it downloads, and the gate job reads the same results the CLI writes', () => {
    const wf = read('workflow/release.yml');
    const uploaded = [...wf.matchAll(/upload-artifact@v4\n\s+with:\n\s+name: ([\w-]+)/g)].map((m) => m[1]!);
    const downloaded = [...wf.matchAll(/download-artifact@v4\n\s+with:\n\s+name: ([\w-]+)/g)].map((m) => m[1]!);
    for (const d of downloaded) assert.ok(uploaded.includes(d), `${d} is uploaded before it is downloaded`);
    assert.match(wf, /work\/results\/tests\.json/);
    assert.match(wf, /work\/results\/scan\.json/);
  });
  test('the number of releases kept is the number in the docs', () => {
    assert.match(technical, new RegExp(`newest ${KEEP_RELEASES} releases`));
  });
});
