import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { captureAll } from '../src/capture.ts';
import { writePack } from '../src/pack.ts';
import { toPlaywrightJson } from '../src/results.ts';
import { SCENARIOS } from '../src/scenarios.ts';

// EP-21 to EP-25: the README, the technical guide, the console picture and the example file say what the code does.
const PKG = path.resolve(import.meta.dirname, '..');
const read = (f: string, base = PKG): string => fs.readFileSync(path.join(base, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const technical = read('TECHNICAL.md');
const svg = read('docs/console.svg');
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const TESTS = 25;

test('EP-21 the README links its banner, console picture and technical guide, the guide links back, and the files exist', async () => {
  for (const f of ['docs/banner.svg', 'docs/console.svg', 'TECHNICAL.md']) {
    expect(readme, f).toContain(`(${f})`);
    expect(fs.existsSync(path.join(PKG, f)), f).toBe(true);
  }
  expect(technical).toMatch(/\[← Back to overview\]\(README\.md\)/);
});

test('EP-22 the console picture shows what a seeded build prints, and the verify messages are the ones in the code', async ({ page }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-docs-'));
  try {
    const m = writePack(dir, await captureAll(page, SCENARIOS, { seededBug: true }), { subject: 's', release: 'r', browser: 'b', generatedAt: 't' });
    const { scenarios, passed, failed, screenshots } = m.summary;
    const line = `Pack written to pack: ${scenarios} scenarios (${passed} passed, ${failed} failed), ${screenshots} screenshots, ${m.files.length} files.`;
    expect(svg).toContain(`>${xml(line)}</text>`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  expect(svg).toMatch(/>Manifest SHA-256: [0-9a-f]{64}<\/text>/);
  const cli = read('src/cli.ts');
  expect(cli).toContain('Manifest SHA-256: ${sha256(');
  expect(svg).toContain('>Pack verified: every file is present and unchanged.</text>');
  expect(cli).toContain('Pack verified: every file is present and unchanged.');
  expect(svg).toContain('>Pack NOT verified:</text>');
  expect(cli).toContain('Pack NOT verified:');
  expect(svg).toContain('>  - evidence.html: changed since the pack was made</text>');
  expect(read('src/pack.ts')).toContain('changed since the pack was made');
});

test('EP-23 the test ids in the specs, the technical guide and the counts all agree', async () => {
  const specs = ['evidence', 'cli', 'docs'].map((n) => read(`tests/${n}.spec.ts`)).join('\n');
  const ids = [...specs.matchAll(/^test\('(EP-\d\d) /gm)].map((m) => m[1]);
  expect(ids).toEqual(Array.from({ length: TESTS }, (_, i) => `EP-${String(i + 1).padStart(2, '0')}`));
  for (const id of ids) expect(technical, id).toContain(`| ${id} |`);
  expect(readme).toContain(`${TESTS} tests`);
  expect(technical).toContain(`${TESTS} tests`);
  const platform = read('README.md', path.resolve(PKG, '../..'));
  expect(platform).toMatch(new RegExp(`\\[evidence-pack\\]\\(packages/evidence-pack\\)[^\\n]*\\| ${TESTS} \\|`));
});

test('EP-24 the example results file is what the seeded build writes', async ({ page }) => {
  const runs = await captureAll(page, SCENARIOS, { seededBug: true });
  expect(JSON.parse(read('examples/seeded-results.json'))).toEqual(JSON.parse(JSON.stringify(toPlaywrightJson(runs))));
});

test('EP-25 every command and option the README shows exists in package.json and the command line', async () => {
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  const cli = read('src/cli.ts');
  for (const script of ['build', 'verify', 'test']) expect(pkg.scripts[script], script).toBeTruthy();
  for (const opt of ['--out', '--seeded-bug', '--dir']) { expect(readme, opt).toContain(opt); expect(cli, opt).toContain(opt.slice(2)); }
  expect(readme).toContain('npm run build -- --out pack');
  expect(readme).toContain('npm run verify -- --dir pack');
  expect(pkg.scripts.build).toBe('node src/cli.ts build');
  expect(pkg.scripts.verify).toBe('node src/cli.ts verify');
});
