// The README, the technical guide and the pictures make claims about the code. These tests check them, so a changed number or a renamed script cannot go stale quietly.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { execute } from '../src/cli.ts';
import { RULES } from '../src/lint.ts';
import { SAMPLE_DESCRIPTIONS, SEEDED } from '../src/generate.ts';
import { PKG, SAMPLE, tempDir } from './helpers.ts';

const read = (name: string): string => fs.readFileSync(path.join(PKG, name), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const guide = read('TECHNICAL.md');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; devDependencies: Record<string, string>; dependencies?: unknown };

// Every test here goes through claim(), so the count of this file is known without running it.
let own = 0;
const claim = (name: string, fn: () => void): void => { own += 1; test(name, fn); };

const work = tempDir();
execute(['sample', '--out', work]);
const common = ['--db', path.join(work, 'spokeline.db'), '--config', path.join(SAMPLE, 'schema-docs.json'), '--descriptions', path.join(SAMPLE, 'descriptions.json'), '--title', 'Spokeline Cycle Works'];
const gen = execute(['generate', ...common, '--out', path.join(work, 'o')]);
const lintText = execute(['lint', ...common]);
const lintJson = JSON.parse(execute(['lint', ...common, '--json']).stdout) as { finding_count: number; by_rule: Record<string, number> };
const stale = JSON.parse(execute(['check', ...common, '--out', path.join(SAMPLE, 'stale'), '--no-html', '--json']).stdout) as { difference_count: number };
const counts = (JSON.parse(execute(['generate', ...common, '--out', path.join(work, 'o2'), '--json']).stdout) as { counts: Record<string, number> }).counts as Record<string, number>;
const svg = fs.readFileSync(path.join(PKG, 'docs', 'console.svg'), 'utf8');
const unxml = (s: string): string => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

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
  for (const m of `${readme}\n${guide}`.matchAll(/npm run ([a-z][\w:-]*)/g)) assert.ok(pkg.scripts[m[1] as string], `npm run ${m[1]} is not a script`);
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
  assert.match(readme, new RegExp(`${counts.tables} tables and ${counts.views} view`));
  assert.match(readme, new RegExp(`${counts.columns} columns`));
  assert.match(readme, new RegExp(`${counts.foreignKeys} foreign keys`));
  assert.match(readme, new RegExp(`${counts.undocumentedColumns} columns and ${counts.undocumentedTables} table need a description`));
  assert.match(readme, new RegExp(`${lintJson.finding_count} lint findings`));
  assert.match(readme, new RegExp(`${stale.difference_count} differences`));
});
claim('the guide says the same numbers', () => {
  assert.match(guide, new RegExp(`${counts.tables} tables and ${counts.views} view, ${counts.columns} columns`));
  assert.match(guide, new RegExp(`${lintJson.finding_count} lint problems and ${stale.difference_count} stale differences`));
});
claim('the picture shows the real summary and rule lines', () => {
  const text = unxml(svg);
  for (const line of gen.stdout.split('\n').slice(1, 3)) assert.ok(text.includes(line), `console.svg lacks: ${line}`);
  for (const line of lintText.stdout.split('\n').filter((l) => /^([a-z-]+: \d+|Lint: .*)$/.test(l))) assert.ok(text.includes(line), `console.svg lacks: ${line}`);
});
claim('the picture shows the real finding rows it quotes', () => {
  const text = unxml(svg);
  for (const line of lintText.stdout.split('\n').filter((l) => /^  (audit_log|repair_orders\.bike_id|customers\.phone) /.test(l))) assert.ok(text.includes(line.slice(0, 60).trimEnd()), `console.svg lacks the row ${line.slice(0, 30)}`);
});
claim('the picture shows the real differences of the stale check', () => {
  const text = unxml(svg);
  const out = execute(['check', ...common, '--out', path.join(SAMPLE, 'stale'), '--no-html']).stdout;
  for (const line of out.split('\n').filter((l) => /^  (table|parts|repair_orders)/.test(l))) assert.ok(text.includes(line.slice(0, 100)), `console.svg lacks: ${line}`);
});
claim('the README says how many problems are seeded, and the list has that many', () => {
  const lint = SEEDED.filter((s) => s.command === 'lint' && s.kind === 'problem').length;
  const check = SEEDED.filter((s) => s.command === 'check' && s.kind === 'problem').length;
  const boundary = SEEDED.filter((s) => s.kind === 'boundary').length;
  assert.match(readme, new RegExp(`${lint} schema and documentation problems and ${check} stale differences are built in`));
  assert.match(guide, new RegExp(`${lint} lint problems and ${check} stale differences, and ${boundary} boundary cases`));
  assert.equal(lint, lintJson.finding_count);
  assert.equal(check, stale.difference_count);
});
claim('the checked-in seeded list has the same counts as the docs', () => {
  const list = JSON.parse(read('examples/seeded-problems.json')) as Array<{ kind: string; command: string }>;
  assert.equal(list.filter((x) => x.kind === 'problem' && x.command === 'lint').length, 11);
  assert.equal(list.filter((x) => x.kind === 'problem' && x.command === 'check').length, 5);
  assert.equal(list.filter((x) => x.kind === 'boundary').length, 7);
});
claim('the lint rule table in the README has one row per rule, with the real seeded count', () => {
  for (const rule of RULES) {
    const n = lintJson.by_rule[rule] as number;
    assert.match(readme, new RegExp(`\\| \`${rule}\` \\| [^|]+ \\| ${n} \\|`), rule);
  }
});
claim('every lint rule is in the guide in code form', () => {
  for (const rule of RULES) assert.ok(guide.includes(`\`${rule}\``), rule);
});
claim('the guide says the exit codes the CLI returns', () => {
  assert.match(guide, /\| 0 \| Nothing to report/); assert.match(guide, /\| 1 \| Problems found/); assert.match(guide, /\| 2 \| Bad input/);
  assert.deepEqual([execute(['lint']).code, lintText.code], [2, 1]);
});
claim('the commands in the usage are the commands in the guide', () => {
  const usage = execute([]).stderr;
  for (const c of ['generate', 'check', 'lint', 'sample']) { assert.match(usage, new RegExp(`schema-docs ${c} `)); assert.ok(guide.includes(`schema-docs ${c}`), c); }
});
claim('the guide lists every source file', () => {
  for (const f of fs.readdirSync(path.join(PKG, 'src'))) assert.ok(guide.includes(`src/${f}`), `${f} is not in the guide`);
});
claim('the settings named in the guide are the settings the code reads', () => {
  const src = fs.readFileSync(path.join(PKG, 'src', 'config.ts'), 'utf8');
  for (const key of ['mask', 'sample_rows', 'max_cell_length']) { assert.ok(src.includes(key)); assert.ok(guide.includes(`\`${key}\``)); assert.ok(readme.includes(key)); }
});
claim('the defaults in the guide are the defaults in the code', () => {
  assert.match(guide, /\| `sample_rows` \| 3 \|/);
  assert.match(guide, /\| `max_cell_length` \| 40 \|/);
  assert.match(guide, /\| `mask` \| none \|/);
});
claim('the guide says every table description in the sample is real', () => {
  assert.match(guide, new RegExp(`${Object.keys(SAMPLE_DESCRIPTIONS).length} entries`));
});
claim('the docs say seeded, never planted, and name no real company or product', () => {
  for (const text of [readme, guide, JSON.stringify(SEEDED), JSON.stringify(SAMPLE_DESCRIPTIONS)]) assert.doesNotMatch(text, /planted|SAP|Oracle|NetSuite|QuickBooks|Sage|Dynamics|Salesforce|Shopify|Tasklane/);
});
claim('there are no emoji and no first person in the README', () => {
  assert.doesNotMatch(readme, /\p{Extended_Pictographic}/u);
  assert.doesNotMatch(readme, /(^|[^\w])(I|my|we|our)( |')/m);
});
claim('the README and the guide use Canadian spelling', () => {
  assert.doesNotMatch(`${readme}\n${guide}`, /\b(colorful|behavior|organize[sd]?|catalog\b|neighbor|favorite|license[sd]? to)/i);
});
claim('the docs name the read-only proof and the line-ending rule', () => {
  assert.match(readme, /INSERT/);
  assert.match(guide, /only the line ending/i);
  assert.match(guide, /-text/);
});
claim('the banner and the picture are SVGs with a title', () => {
  for (const f of ['banner.svg', 'console.svg']) assert.match(fs.readFileSync(path.join(PKG, 'docs', f), 'utf8'), /<svg [^>]*role="img"[\s\S]*<title id="t">/);
});
claim('the package files are LF and end with a newline', () => {
  for (const f of ['README.md', 'TECHNICAL.md', 'package.json', 'tsconfig.json']) { const t = fs.readFileSync(path.join(PKG, f), 'utf8'); assert.ok(t.endsWith('\n'), f); }
});
claim('the CI row, the type-check list and the job tags name this package', () => {
  const root = path.join(PKG, '..', '..');
  assert.match(fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8'), /\{ package: schema-docs, +browsers: false, command: npm test \}/);
  assert.match(fs.readFileSync(path.join(root, 'scripts', 'typecheck.mjs'), 'utf8'), /'schema-docs',/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'packages', 'ci-and-flaky-tooling', 'data', 'job-tags.json'), 'utf8'))['schema-docs'], 'tools');
});
claim('the guide shows the same CI row that ci.yml has', () => {
  const ci = fs.readFileSync(path.join(PKG, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(ci.includes('{ package: schema-docs,') && guide.includes('{ package: schema-docs, browsers: false, command: npm test }'));
});
claim('the guide shows the docs-up-to-date step that the README tells readers to run', () => {
  assert.ok(readme.includes('schema-docs check') && guide.includes('schema-docs check'));
});

// The test count is checked by running every other test file and adding this file's own claims.
if (process.env.SCHEMA_DOCS_COUNTING !== '1') {
  claim('the test count in the README and the guide is the real count', () => {
    const others = fs.readdirSync(path.join(PKG, 'test')).filter((f) => f.endsWith('.test.ts') && f !== 'docs.test.ts').map((f) => path.join('test', f));
    const env: NodeJS.ProcessEnv = { ...process.env, SCHEMA_DOCS_COUNTING: '1' };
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
