import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { formatDemo, runDemo } from '../src/demo.ts';
import { loadScenarios } from '../src/scenarios.ts';
import { PKG, SCENARIOS } from './helpers.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const technical = read('TECHNICAL.md');
const svg = read('docs/console.svg');
const scenarios = loadScenarios(SCENARIOS);
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

describe('the docs match the code', () => {
  test('the README links its banner, console picture and technical guide, and they exist', () => {
    for (const f of ['docs/banner.svg', 'docs/console.svg', 'TECHNICAL.md']) {
      assert.ok(readme.includes(`(${f})`), `README links ${f}`);
      assert.ok(fs.existsSync(path.join(PKG, f)), `${f} exists`);
    }
  });
  test('the technical guide links back to the README', () => assert.match(technical, /\[← Back to overview\]\(README.md\)/));
  test('the console picture shows every line of the demo output', () => {
    const lines = formatDemo(runDemo()).split('\n').filter((l) => l.trim() !== '');
    for (const l of lines) assert.ok(svg.includes(`>${xml(l)}</text>`), `console.svg lacks: ${l}`);
  });
  test('the README names every seeded scenario', () => {
    for (const s of scenarios) assert.ok(readme.includes(`\`${s.name}\``), `README names ${s.name}`);
  });
  test('the README says 6 scenarios and the file has 6', () => {
    assert.equal(scenarios.length, 6);
    assert.match(readme, /6 scenarios/);
    assert.match(technical, /6 scenarios/);
  });
  test('the README outcomes for the scenarios are the engine outcomes', () => {
    const wording: Record<string, string> = { completed: 'Completed at 100%', held: 'Held at 5%', 'rolled-back': 'Rolled back at' };
    for (const run of runDemo()) {
      const line = readme.split('\n').find((l) => l.includes(`\`${run.scenario.name}\``) && l.startsWith('|')) ?? '';
      assert.ok(line.toLowerCase().includes((wording[run.result.outcome] as string).toLowerCase()), `${run.scenario.name}: ${line}`);
      if (run.result.rollback) assert.ok(line.toLowerCase().includes(`rolled back at ${run.result.rollback.stage}`), line);
    }
  });
  test('the README example config is a valid config', async () => {
    const { parseConfig } = await import('../src/config.ts');
    const block = /```json\n(\{\n  "service"[\s\S]*?)\n```/.exec(readme)?.[1] ?? '';
    assert.equal(parseConfig(JSON.parse(block)).stages.length, 4);
  });
  test('the README gates example is valid inside a config', async () => {
    const { parseConfig } = await import('../src/config.ts');
    const block = /```json\n(\{\n  "defaults": \{[\s\S]*?\n\})\n```/.exec(readme)?.[1] ?? '';
    const defaults = (JSON.parse(block) as { defaults: Record<string, unknown> }).defaults;
    assert.equal(parseConfig({ service: 'x', release: '1', defaults: { minRequests: 1, ...defaults }, stages: [{ percent: 100 }] }).stages[0]?.gates.maxP95Ms, 800);
  });
  test('the CSV example in the technical guide reads', async () => {
    const { parseCsv } = await import('../src/observations.ts');
    const block = /```csv\n([\s\S]*?)```/.exec(technical)?.[1] ?? '';
    assert.deepEqual(parseCsv(block).map((o) => o.stage), ['5%', '25%']);
  });
  test('the rollback lines in the README are the lines the tool prints', () => {
    const out = formatDemo(runDemo());
    const block = /```text\n([\s\S]*?)\n```/.exec(readme)?.[1] ?? '';
    for (const l of block.split('\n')) assert.ok(out.includes(l), `the demo does not print: ${l}`);
  });
  test('every npm script the docs mention exists', () => {
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    for (const m of (readme + technical).matchAll(/npm run (\w+)/g)) assert.ok(m[1] && m[1] in scripts, `npm run ${m[1]}`);
  });
  test('the exit codes in the technical guide are the ones the CLI uses', () => assert.match(technical, /\| 0 \| The rollout completed \|\n\| 1 \| It was rolled back, or it is on hold \|\n\| 2 \|/));
  test('the technical guide lists every source file', () => {
    for (const f of fs.readdirSync(path.join(PKG, 'src'))) assert.ok(technical.includes(`src/${f}`) || (f === 'rng.ts' && technical.includes('src/rng.ts')), `TECHNICAL.md lacks src/${f}`);
  });
  test('both docs and the example file use "seeded", never "planted"', () => {
    for (const text of [readme, technical, read('examples/seeded-scenarios.json'), svg]) assert.doesNotMatch(text, /planted/i);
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
