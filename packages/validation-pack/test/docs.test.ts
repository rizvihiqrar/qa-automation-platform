import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFECTS } from '../src/gateway.ts';
import { SCRIPTS } from '../src/scripts.ts';
import { staticFindings, parseRequirements } from '../src/trace.ts';
import { FAULTS, REQUIREMENTS, ROOT } from './helpers.ts';

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const guide = read('TECHNICAL.md');

test('every link and image in the README and the guide points at a file that exists', () => {
  for (const [name, text] of [['README.md', readme], ['TECHNICAL.md', guide]] as const) {
    for (const m of text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      if (/^https?:/.test(m[1]!)) continue;
      assert.ok(fs.existsSync(path.resolve(ROOT, m[1]!)), `${name}: ${m[1]} does not exist`);
    }
  }
});

test('the counts the README gives are the counts of the requirements, scripts and steps', () => {
  const reqs = parseRequirements(REQUIREMENTS).requirements;
  const steps = SCRIPTS.flatMap((s) => s.steps).length;
  const phase = (p: string) => SCRIPTS.filter((s) => s.phase === p).length;
  assert.equal(reqs.length, 11);
  assert.equal(SCRIPTS.length, 12);
  assert.equal(steps, 34);
  assert.match(readme, new RegExp(`${reqs.length} numbered requirements`));
  assert.match(readme, new RegExp(`${SCRIPTS.length} qualification scripts, ${steps} numbered steps: ${phase('IQ')} installation \\(IQ\\), ${phase('OQ')} operation \\(OQ\\), ${phase('PQ')} performance \\(PQ\\)`));
  assert.match(readme, new RegExp(`runs ${SCRIPTS.length} scripts of ${steps} numbered steps`));
  assert.match(readme, new RegExp(`Qualified: ${reqs.length} of ${reqs.length} requirements, ${steps} of ${steps} steps`));
  assert.match(guide, new RegExp(`${reqs.length} numbered requirements`));
  assert.match(guide, new RegExp(`The ${SCRIPTS.length} qualification scripts`));
});

test('the shipped requirements have no gaps against the shipped scripts', () => {
  assert.deepEqual(staticFindings(parseRequirements(REQUIREMENTS), SCRIPTS), []);
});

test('each seeded fault is in the README results table and the guide table with the scripts that fail', () => {
  assert.deepEqual([...DEFECTS].sort(), Object.keys(FAULTS).sort());
  for (const [fault, failing] of Object.entries(FAULTS)) {
    const readmeRow = readme.split('\n').find((l) => l.startsWith(`| \`${fault}\``));
    const guideRow = guide.split('\n').find((l) => l.startsWith(`| \`${fault}\``));
    assert.ok(readmeRow && guideRow, `${fault} has a row in both`);
    assert.ok(readmeRow.endsWith(`| ${failing.join(', ')} |`), `${fault}: README row`);
    assert.ok(guideRow.endsWith(`| ${failing.join(', ')} |`), `${fault}: guide row`);
  }
});

test('the test count in the README and the guide is the number of tests that run', () => {
  const dir = path.join(ROOT, 'test');
  const count = fs.readdirSync(dir).filter((f) => f.endsWith('.test.ts')).reduce((n, f) => n + (fs.readFileSync(path.join(dir, f), 'utf8').match(/^test\(/gm) ?? []).length, 0);
  assert.match(readme, new RegExp(`Total tests: ${count}\\b`));
  assert.match(readme, new RegExp(`# ${count} tests`));
  assert.match(guide, new RegExp(`^${count} tests\\. They cover`, 'm'));
});

test('the guide lists every kind of gap and every kind of trail finding the code produces', () => {
  for (const k of ['no-script', 'unknown-requirement', 'duplicate-script', 'high-risk-thin', 'failed', 'not-run', 'edited', 'link-broken', 'sequence', 'time-backwards', 'shape', 'head']) assert.ok(guide.includes(`\`${k}\``), k);
});

test('the picture shows the verdict for the clean run and each fault', () => {
  const svg = read('docs/console.svg');
  assert.match(svg, />no seeded fault {8}Qualified</);
  for (const [fault, failing] of Object.entries(FAULTS)) assert.ok(svg.includes(`${fault}`) && svg.includes(`failed: ${failing.join(', ')}`), fault);
});
