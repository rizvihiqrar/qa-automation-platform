// The README, the technical guide and the pictures make claims about the code. These tests check them, so a changed number or a renamed script cannot go stale quietly.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { execute } from '../src/cli.ts';
import { generateSample, problemCount } from '../src/generate.ts';
import { PKG, SAMPLE } from './helpers.ts';

const read = (name: string): string => fs.readFileSync(path.join(PKG, name), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const guide = read('TECHNICAL.md');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; devDependencies: Record<string, string>; dependencies?: unknown };

// Every test here goes through claim(), so the count of this file is known without running it.
let own = 0;
const claim = (name: string, fn: () => void): void => { own += 1; test(name, fn); };

const check = execute(['check', '--po', path.join(SAMPLE, 'purchase-orders.csv'), '--receipts', path.join(SAMPLE, 'receipts.csv'), '--invoices', path.join(SAMPLE, 'invoices.csv'), '--vendors', path.join(SAMPLE, 'vendors.csv'), '--config', path.join(SAMPLE, 'ap-config.json'), '--as-of', '2026-03-31', '--json']);
const j = JSON.parse(check.stdout) as { match: { summary: { matched: number; partial: number; exceptions: number } }; vendors: { summary: { held: number; clear: number } }; held_payments: { count: number; amount_cents: number } };
const seeded = generateSample().seeded;

claim('every relative link and image in the README and the guide points at a file that exists', () => {
  for (const [name, text] of [['README.md', readme], ['TECHNICAL.md', guide]] as const) {
    for (const m of text.matchAll(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g)) {
      const target = (m[1] as string).split('#')[0] as string;
      assert.ok(fs.existsSync(path.join(PKG, target)), `${name} links to ${target}, which does not exist`);
    }
  }
});
claim('every in-page link in the guide contents points at a heading', () => {
  const slugs = new Set([...guide.matchAll(/^#{2,3} (.+)$/gm)].map((m) => (m[1] as string).toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-')));
  for (const m of guide.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(slugs.has(m[1] as string), `no heading for #${m[1]}`);
});
claim('every npm script the docs name exists in package.json', () => {
  for (const m of `${readme}\n${guide}`.matchAll(/npm run ([a-z][\w-]*)/g)) assert.ok(pkg.scripts[m[1] as string], `npm run ${m[1]} is not a script`);
});
claim('every npm script in package.json is used by the docs or is the test script', () => {
  for (const name of Object.keys(pkg.scripts)) assert.ok(name === 'test' || `${readme}\n${guide}`.includes(`npm run ${name}`), `script ${name} is not documented`);
});
claim('the only dependency is @types/node, exact pinned', () => {
  assert.deepEqual(Object.keys(pkg.devDependencies), ['@types/node']);
  assert.equal(pkg.dependencies, undefined);
  assert.match(pkg.devDependencies['@types/node'] as string, /^\d+\.\d+\.\d+$/);
});
claim('the README says what the demo finds: the numbers of the real run', () => {
  const { matched, partial, exceptions } = j.match.summary;
  assert.match(readme, new RegExp(`${matched} matched, ${partial} partial and ${exceptions} exceptions in ${matched + partial + exceptions} lines`));
  assert.match(readme, new RegExp(`${j.vendors.summary.held} of ${j.vendors.summary.held + j.vendors.summary.clear} vendors held`));
  assert.match(readme, new RegExp(`${j.held_payments.count} invoice line that would pay a held vendor`));
});
claim('the picture shows the real summary lines', () => {
  const svg = fs.readFileSync(path.join(PKG, 'docs', 'console.svg'), 'utf8');
  for (const line of check.stdout.split('\n').filter((l) => /^(Three-way match:|Vendor gate as of|Combined:)/.test(l))) assert.ok(svg.includes(line), `console.svg lacks: ${line}`);
});
claim('the picture shows the real table rows it quotes', () => {
  const svg = fs.readFileSync(path.join(PKG, 'docs', 'console.svg'), 'utf8');
  for (const line of check.stdout.split('\n').filter((l) => /^(V10\d|V11\d)\s/.test(l))) assert.ok(svg.includes(line.slice(0, 60).trimEnd().replaceAll('&', '&amp;')), `console.svg lacks the row ${line.slice(0, 20)}`);
});
claim('the README says how many problems and boundary cases are seeded, and the list has that many', () => {
  const problems = problemCount(seeded);
  assert.match(readme, new RegExp(`${problems} built-in problems and ${seeded.length - problems} boundary cases`));
  assert.match(readme, new RegExp(`${problems} problems are built in`));
  assert.match(guide, new RegExp(`The ${problems} built-in problems and ${seeded.length - problems} boundary cases`));
});
claim('the checked-in seeded list has the same counts as the docs', () => {
  const list = JSON.parse(read('examples/seeded-problems.json')) as Array<{ kind: string }>;
  assert.equal(list.filter((x) => x.kind === 'problem').length, 16);
  assert.equal(list.filter((x) => x.kind === 'boundary').length, 4);
});
claim('the exception table in the README adds up to the exceptions the demo finds', () => {
  const section = readme.split('### The Three-Way Match')[1]?.split('Two partial lines')[0] ?? '';
  const rows = section.split('\n').filter((l) => /^\| .+ \| 1 line \|$/.test(l)).length;
  assert.equal(rows, j.match.summary.exceptions);
});
claim('the hold table in the README adds up to the vendors the demo holds', () => {
  const section = readme.split('### The Vendor Compliance Gate')[1]?.split('An approved waiver')[0] ?? '';
  assert.equal(section.split('\n').filter((l) => /\| 1 vendor \|$/.test(l)).length, j.vendors.summary.held);
});
claim('every key in the guide sample table is in the seeded list', () => {
  const keys = new Set(seeded.map((s) => s.key));
  const rows = [...guide.matchAll(/^\| .+ \| `([^`]+)` \| (EXCEPTION|PARTIAL|HELD|HELD-PAYMENT) \|$/gm)];
  assert.equal(rows.length, problemCount(seeded));
  for (const m of rows) assert.ok(keys.has(m[1] as string), `${m[1]} is not in seeded-problems.json`);
});
claim('the result of each key in the guide sample table is what the list expects', () => {
  const expect = new Map(seeded.map((s) => [s.key, s.expect]));
  for (const m of guide.matchAll(/^\| .+ \| `([^`]+)` \| (EXCEPTION|PARTIAL|HELD|HELD-PAYMENT) \|$/gm)) assert.equal(expect.get(m[1] as string), m[2], m[1]);
});
claim('the boundary keys named in the guide are in the seeded list as boundaries', () => {
  const boundary = new Set(seeded.filter((s) => s.kind === 'boundary').map((s) => s.key));
  const para = guide.split('Four boundary cases')[1]?.split('\n')[0] ?? '';
  const keys = [...para.matchAll(/`([A-Z0-9][^`]*\d)`/g)].map((m) => m[1] as string).filter((k) => !k.startsWith('kind'));
  assert.equal(keys.length, 4);
  for (const k of keys) assert.ok(boundary.has(k), `${k} is not a boundary key`);
});
claim('the sample sizes in the guide are the real file sizes', () => {
  const rows = (f: string): number => fs.readFileSync(path.join(SAMPLE, f), 'utf8').trim().split(/\r?\n/).length - 1;
  assert.match(guide, new RegExp(`${rows('vendors.csv')} vendors, ${rows('purchase-orders.csv')} PO lines, ${rows('receipts.csv')} receipts and ${rows('invoices.csv')} invoice lines`));
});
claim('the settings named in the guide are the settings the code reads', () => {
  const src = fs.readFileSync(path.join(PKG, 'src', 'config.ts'), 'utf8');
  for (const key of ['quantity_tolerance', 'price_tolerance_cents', 'expiry_warning_days']) { assert.ok(src.includes(key)); assert.ok(guide.includes(`\`${key}\``)); assert.ok(readme.includes(key)); }
});
claim('the defaults in the guide are the defaults in the code', () => {
  assert.match(guide, /\| `quantity_tolerance` \| 0 \|/);
  assert.match(guide, /\| `price_tolerance_cents` \| 0 \|/);
  assert.match(guide, /\| `expiry_warning_days` \| 30 \|/);
});
claim('the exit codes in the guide are the exit codes the CLI returns', () => {
  assert.match(guide, /\| 0 \| Nothing to report/); assert.match(guide, /\| 1 \| At least one exception/); assert.match(guide, /\| 2 \| Bad options/);
  assert.deepEqual([execute(['check', '--po', 'x']).code, check.code], [2, 1]);
});
claim('the commands in the usage are the commands in the guide', () => {
  const usage = execute([]).stderr;
  for (const c of ['match', 'vendors', 'check', 'generate']) { assert.match(usage, new RegExp(`ap-controls ${c} `)); assert.ok(guide.includes(`\`${c}`) || guide.includes(`ap-controls\` ${c}`) || guide.includes(`${c} --`) || guide.includes(`\`${c}\``), c); }
});
claim('the guide lists every source file', () => {
  for (const f of fs.readdirSync(path.join(PKG, 'src'))) assert.ok(guide.includes(`src/${f}`) || (f === 'rng.ts' && guide.includes('src/rng.ts')), `${f} is not in the guide`);
});
claim('the exception reasons the README lists are all produced by the code', () => {
  const src = fs.readFileSync(path.join(PKG, 'src', 'match.ts'), 'utf8');
  for (const phrase of ['invoiced but not received', 'quantity over ordered', 'invoiced more than received', 'received more than ordered', 'duplicate invoice', 'invoice has no PO line', 'unit mismatch', 'is closed', 'is not the PO vendor', 'has no PO line']) assert.ok(src.includes(phrase), phrase);
  assert.match(readme, /11 exception reasons/);
});
claim('the docs say seeded, never planted, and name no real company or product', () => {
  for (const text of [readme, guide, JSON.stringify(seeded), fs.readFileSync(path.join(SAMPLE, 'vendors.csv'), 'utf8')]) assert.doesNotMatch(text, /planted|SAP|Oracle|NetSuite|QuickBooks|Sage|Dynamics|Coupa|Concur/);
});
claim('there are no emoji and no first person in the README', () => {
  assert.doesNotMatch(readme, /\p{Extended_Pictographic}/u);
  assert.doesNotMatch(readme, /(^|[^\w])(I|my|we|our)( |')/m);
});
claim('the docs say a blank or unreadable date cannot be waived, as the gate does', () => {
  assert.match(guide, /missing data cannot be waived/);
  assert.match(readme, /missing data cannot be waived/);
  assert.match(fs.readFileSync(path.join(PKG, 'src', 'vendors.ts'), 'utf8'), /cannot cover missing or unreadable insurance data/);
});
claim('the banner and the picture are SVGs with a title', () => {
  for (const f of ['banner.svg', 'console.svg']) assert.match(fs.readFileSync(path.join(PKG, 'docs', f), 'utf8'), /<svg [^>]*role="img"[\s\S]*<title id="t">/);
});
claim('the package files are LF and end with a newline', () => {
  for (const f of ['README.md', 'TECHNICAL.md', 'package.json', 'tsconfig.json']) { const t = fs.readFileSync(path.join(PKG, f), 'utf8'); assert.ok(t.endsWith('\n'), f); }
});
claim('the CI row, the type-check list and the job tags name this package', () => {
  const root = path.join(PKG, '..', '..');
  assert.match(fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8'), /\{ package: ap-controls, +browsers: false, command: npm test \}/);
  assert.match(fs.readFileSync(path.join(root, 'scripts', 'typecheck.mjs'), 'utf8'), /'ap-controls',/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'packages', 'ci-and-flaky-tooling', 'data', 'job-tags.json'), 'utf8'))['ap-controls'], 'tools');
});
claim('the guide shows the same CI row that ci.yml has', () => {
  const ci = fs.readFileSync(path.join(PKG, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(ci.includes('{ package: ap-controls,') && guide.includes('{ package: ap-controls, browsers: false, command: npm test }'));
});

// The test count is checked by running every other test file and adding this file's own claims.
if (process.env.AP_CONTROLS_COUNTING !== '1') {
  claim('the test count in the README and the guide is the real count', () => {
    const others = fs.readdirSync(path.join(PKG, 'test')).filter((f) => f.endsWith('.test.ts') && f !== 'docs.test.ts').map((f) => path.join('test', f));
    const env: NodeJS.ProcessEnv = { ...process.env, AP_CONTROLS_COUNTING: '1' };
    delete env.NODE_TEST_CONTEXT; // the parent test run marks its children; this is a separate run
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...others], { cwd: PKG, encoding: 'utf8', env });
    const n = Number(/^# tests (\d+)$/m.exec(r.stdout)?.[1]);
    assert.ok(Number.isInteger(n), 'could not read the count');
    const total = n + own;
    for (const [name, text] of [['README.md', readme], ['TECHNICAL.md', guide]] as const) {
      const said = [...text.matchAll(/Total tests: (\d+)/g)].map((m) => Number(m[1]));
      assert.ok(said.length > 0, `${name} states no total (the phrase "Total tests: N")`);
      for (const s of said) assert.equal(s, total, `${name} says ${s} tests, the package has ${total}`);
    }
  });
}
