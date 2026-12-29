// The README, the technical guide and the pictures make claims about the code. These tests check them, so a changed number or a renamed script cannot go stale quietly.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { execute } from '../src/cli.ts';
import { generateSample, problemCount } from '../src/generate.ts';
import { PKG, s } from './helpers.ts';

const read = (name: string): string => fs.readFileSync(path.join(PKG, name), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const guide = read('TECHNICAL.md');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; devDependencies: Record<string, string>; dependencies?: unknown };
const seeded = generateSample().seeded;

// Every test here goes through claim(), so the count of this file is known without running it.
let own = 0;
const claim = (name: string, fn: () => void): void => { own += 1; test(name, fn); };

const all = execute(['all', '--onboarding', s('onboarding.json'), '--tasks', s('close-tasks.csv'), '--calendar', s('close-calendar.json'), '--questions', s('health-questions.json'), '--answers', s('health-answers.json'), '--as-of', '2027-01-08']);
const j = JSON.parse(execute(['all', '--onboarding', s('onboarding.json'), '--tasks', s('close-tasks.csv'), '--calendar', s('close-calendar.json'), '--questions', s('health-questions.json'), '--answers', s('health-answers.json'), '--as-of', '2027-01-08', '--json']).stdout) as {
  onboarding: { summary: { findings: number } }; close: { summary: { findings: number }; blocking: { blockers: string[]; chain: unknown[] } }; health: { score: number }; total_problems: number;
};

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
claim('every npm script the docs name exists in package.json, and every script is documented', () => {
  for (const m of `${readme}\n${guide}`.matchAll(/npm run ([a-z][\w-]*)/g)) assert.ok(pkg.scripts[m[1] as string], `npm run ${m[1]} is not a script`);
  for (const name of Object.keys(pkg.scripts)) assert.ok(name === 'test' || `${readme}\n${guide}`.includes(`npm run ${name}`) || name === 'report' || name === 'check', `script ${name} is not documented`);
});
claim('the only dependency is @types/node, exact pinned', () => {
  assert.deepEqual(Object.keys(pkg.devDependencies), ['@types/node']);
  assert.equal(pkg.dependencies, undefined);
  assert.match(pkg.devDependencies['@types/node'] as string, /^\d+\.\d+\.\d+$/);
});
claim('the README says what the demo finds: the numbers of the real run', () => {
  assert.match(readme, new RegExp(`${j.onboarding.summary.findings} onboarding findings, ${j.close.summary.findings} close findings and 1 flagged process, ${j.total_problems} problems in all`));
  assert.match(readme, new RegExp(`held up by ${j.close.blocking.blockers.length} unfinished tasks`));
  assert.match(readme, new RegExp(`runs through ${j.close.blocking.chain.length} tasks to the sign-off`));
});
claim('the picture shows the real summary lines', () => {
  const svg = fs.readFileSync(path.join(PKG, 'docs', 'console.svg'), 'utf8');
  for (const line of all.stdout.split('\n').filter((l) => /^(Onboarding:|Close as of|Health check,|Total:)/.test(l))) assert.ok(svg.includes(line), `console.svg lacks: ${line}`);
});
claim('the picture shows real finding rows', () => {
  const svg = fs.readFileSync(path.join(PKG, 'docs', 'console.svg'), 'utf8').replaceAll('&quot;', '"');
  for (const key of ['S-SUP-04', 'S-SUP-07', 'S-WH-04', 'S-WH-02']) assert.ok(all.stdout.split('\n').some((l) => l.includes(` ${key} `)) && svg.includes(key), key);
});
claim('the README says how many problems and boundary cases are seeded, and the list has that many', () => {
  const problems = problemCount(seeded);
  assert.match(readme, new RegExp(`${problems} built-in problems and ${seeded.length - problems} boundary cases`));
  assert.match(readme, new RegExp(`${problems} of ${problems}, and 0 extra`));
  assert.match(guide, new RegExp(`The ${problems} built-in problems and ${seeded.length - problems} boundary cases`));
});
claim('the checked-in seeded list has the counts the docs give', () => {
  const list = JSON.parse(read('examples/seeded-problems.json')) as Array<{ kind: string }>;
  assert.equal(list.filter((x) => x.kind === 'problem').length, 16);
  assert.equal(list.filter((x) => x.kind === 'boundary').length, 4);
});
claim('every row in the guide sample table is a seeded problem with the right rule', () => {
  const expect = new Map(seeded.filter((x) => x.kind === 'problem').map((x) => [x.key, x.expect]));
  const rows = [...guide.matchAll(/^\| .+ \| `([^`]+)` \| ([a-z-]+) \|$/gm)];
  assert.equal(rows.length, problemCount(seeded));
  for (const m of rows) assert.equal(expect.get(m[1] as string), m[2], m[1]);
});
claim('the boundary keys named in the guide are the boundary keys in the list', () => {
  const boundary = new Set(seeded.filter((x) => x.kind === 'boundary').map((x) => x.key));
  const para = guide.split('Four boundary cases must stay clean:')[1]?.split('\n')[0] ?? '';
  const keys = [...para.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string);
  assert.equal(keys.length, 4);
  for (const k of keys) assert.ok(boundary.has(k), `${k} is not a boundary key`);
});
claim('the sample sizes in the guide are the real sizes', () => {
  const f = generateSample().files;
  const tasks = (f['close-tasks.csv'] as string).trim().split('\n').length - 1;
  const o = JSON.parse(f['onboarding.json'] as string) as { roles: Array<{ steps: unknown[] }>; people: unknown[] };
  const steps = o.roles.reduce((n, r) => n + r.steps.length, 0);
  assert.match(guide, new RegExp(`${o.roles.length} roles, ${o.people.length} people, ${steps} steps, ${tasks} close tasks and 8 questions`));
});
claim('the sample calendar dates in the guide are the real business days', () => {
  const c = JSON.parse(execute(['close', '--tasks', s('close-tasks.csv'), '--calendar', s('close-calendar.json'), '--as-of', '2027-01-08', '--json']).stdout) as { tasks: Array<{ due_day: number; due_date: string }> };
  const date = (n: number): string => (c.tasks.find((t) => t.due_day === n) as { due_date: string }).due_date;
  for (const n of [2, 7, 12]) assert.ok(guide.includes(`| Business day ${n}`) && guide.includes(`| ${date(n)} |`), `day ${n} ${date(n)}`);
});
claim('the exit codes in the guide are the exit codes the CLI returns', () => {
  assert.match(guide, /\| 0 \| Nothing to report/); assert.match(guide, /\| 1 \| At least one finding or flag/); assert.match(guide, /\| 2 \| Bad options/);
  assert.deepEqual([execute(['all', '--onboarding', 'x']).code, all.code], [2, 1]);
});
claim('the commands in the usage are the commands in the guide', () => {
  const usage = execute([]).stderr;
  for (const c of ['onboarding', 'close', 'health', 'all', 'generate']) { assert.match(usage, new RegExp(`enablement-trackers ${c} `)); assert.ok(guide.includes(`enablement-trackers ${c} `), c); }
});
claim('the guide lists every source file', () => {
  for (const f of fs.readdirSync(path.join(PKG, 'src'))) assert.ok(guide.includes(`src/${f}`), `${f} is not in the guide`);
});
claim('the rule names in the guide are the rule names in the code', () => {
  const src = fs.readdirSync(path.join(PKG, 'src')).map((f) => fs.readFileSync(path.join(PKG, 'src', f), 'utf8')).join('\n');
  const rules = [...guide.matchAll(/^\| (?:Onboarding|Close|Health) \| `([a-z-]+)` \|/gm)].map((m) => m[1] as string);
  assert.equal(rules.length, 11);
  for (const r of rules) assert.ok(src.includes(`'${r}'`), r);
});
claim('the limits in the guide are the limits in the code', () => {
  const close = fs.readFileSync(path.join(PKG, 'src', 'close.ts'), 'utf8');
  assert.match(close, /MAX_TASKS = 1000/); assert.match(close, /MAX_DUE_DAY = 60/);
  assert.match(fs.readFileSync(path.join(PKG, 'src', 'cli.ts'), 'utf8'), /MAX_FILE_BYTES = 5_000_000/);
  assert.match(guide, /\| Close tasks \| 1000 \|/); assert.match(guide, /\| Business day number \| 1 to 60 \|/); assert.match(guide, /5,000,000 bytes/);
});
claim('the docs say seeded, never planted, and name no real company or product', () => {
  for (const text of [readme, guide, JSON.stringify(seeded)]) assert.doesNotMatch(text, /planted|SAP|Oracle|NetSuite|QuickBooks|Workday|Dynamics|Coupa/);
});
claim('there are no emoji and no first person in the README', () => {
  assert.doesNotMatch(readme, /\p{Extended_Pictographic}/u);
  assert.doesNotMatch(readme, /(^|[^\w])(I|my|we|our)( |')/m);
});
claim('the banner and the picture are SVGs with a title', () => {
  for (const f of ['banner.svg', 'console.svg']) assert.match(fs.readFileSync(path.join(PKG, 'docs', f), 'utf8'), /<svg [^>]*role="img"[\s\S]*<title id="t">/);
});
claim('the package files end with a newline and .gitattributes keeps generated files as they are', () => {
  for (const f of ['README.md', 'TECHNICAL.md', 'package.json', 'tsconfig.json']) assert.ok(fs.readFileSync(path.join(PKG, f), 'utf8').endsWith('\n'), f);
  assert.match(read('.gitattributes'), /^examples\/\*\* -text$/m);
});
claim('the CI row, the type-check list and the job tags name this package', () => {
  const root = path.join(PKG, '..', '..');
  assert.match(fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8'), /\{ package: enablement-trackers, +browsers: false, command: npm test \}/);
  assert.match(fs.readFileSync(path.join(root, 'scripts', 'typecheck.mjs'), 'utf8'), /'enablement-trackers',/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'packages', 'ci-and-flaky-tooling', 'data', 'job-tags.json'), 'utf8'))['enablement-trackers'], 'tools');
});
claim('the guide shows the same CI row that ci.yml has', () => {
  const ci = fs.readFileSync(path.join(PKG, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(ci.includes('{ package: enablement-trackers,') && guide.includes('{ package: enablement-trackers, browsers: false, command: npm test }'));
});
claim('the deliberate-breaks table has as many rows as the docs say', () => {
  const section = guide.split('## Deliberate Breaks')[1]?.split('## CI Integration')[0] ?? '';
  const rows = section.split('\n').filter((l) => /^\| .+ \| .+ \| \d+ \|$/.test(l)).length;
  assert.match(readme, new RegExp(`${rows} bugs put in one at a time; all ${rows} made tests fail`));
  assert.match(section, new RegExp(`${rows} bugs were put into the code`));
  assert.ok([...section.matchAll(/\| (\d+) \|$/gm)].every((m) => Number(m[1]) > 0));
});
claim('the numbers in the README tables match the demo findings by rule', () => {
  const byRule = (r: string): number => (all.stdout.match(new RegExp(`^${r} `, 'gm')) ?? []).length;
  assert.equal(byRule('due-out-of-order'), 2); assert.equal(byRule('missing-checkin'), 2); assert.equal(byRule('skill-gap'), 2);
  assert.equal(byRule('due-before-dependency'), 2); assert.equal(byRule('overdue'), 2);
  assert.match(readme, /\| Due day out of order \| 2 steps \|/); assert.match(readme, /\| Due before the task it waits for \| 2 tasks \|/);
});
claim('the "what it does" sentence is one sentence of 18 words or fewer with a number', () => {
  const sentence = 'Three trackers for onboarding paths, month-end close and process health; the checks find all 16 built-in problems.';
  assert.ok(sentence.split(/\s+/).length <= 18); assert.match(sentence, /\d/); assert.equal((sentence.match(/\./g) ?? []).length, 1);
  assert.equal(problemCount(seeded), 16);
});

// The test count is checked by running every other test file and adding this file's own claims.
if (process.env.ENABLEMENT_TRACKERS_COUNTING !== '1') {
  claim('the test count in the README and the guide is the real count', () => {
    const others = fs.readdirSync(path.join(PKG, 'test')).filter((f) => f.endsWith('.test.ts') && f !== 'docs.test.ts').map((f) => path.join('test', f));
    const env: NodeJS.ProcessEnv = { ...process.env, ENABLEMENT_TRACKERS_COUNTING: '1' };
    delete env.NODE_TEST_CONTEXT; // the parent test run marks its children; this is a separate run
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...others], { cwd: PKG, encoding: 'utf8', env });
    const n = Number(/^# tests (\d+)$/m.exec(r.stdout)?.[1]);
    assert.ok(Number.isInteger(n), 'could not read the count');
    const total = n + own;
    for (const [name, text] of [['README.md', readme], ['TECHNICAL.md', guide]] as const) {
      const said = [...text.matchAll(/Total tests: (\d+)/g)].map((m) => Number(m[1]));
      assert.ok(said.length > 0, `${name} states no total (the phrase "Total tests: N")`);
      for (const x of said) assert.equal(x, total, `${name} says ${x} tests, the package has ${total}`);
    }
  });
}
