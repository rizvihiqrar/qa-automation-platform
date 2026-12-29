import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, run, QUESTIONS, SOURCE, BUDGET } from './helpers.ts';
import { buildReport, parseQuestions, parseRun, dollars, dollarsFine } from '../src/report.ts';
import { parseBudget } from '../src/budget.ts';

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const readme = read('README.md');
const guide = read('TECHNICAL.md');
const questions = parseQuestions(QUESTIONS);
const report = (n: string) => buildReport(parseRun(run(n), questions), questions, SOURCE, parseBudget(BUDGET));

test('every link and image in the README and the technical guide points at a file that exists', () => {
  for (const [name, text] of [['README.md', readme], ['TECHNICAL.md', guide]] as const) {
    for (const m of text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      const target = m[1]!;
      if (/^https?:/.test(target)) continue;
      assert.ok(fs.existsSync(path.resolve(ROOT, target)), `${name}: ${target} does not exist`);
    }
  }
});

test('the results table in the README is what the three runs give', () => {
  for (const n of ['steady', 'inventive', 'slow']) {
    const r = report(n);
    const row = readme.split('\n').find((l) => l.startsWith(`| ${n} |`));
    assert.ok(row, `${n} has a row`);
    assert.ok(row.includes(`${r.correct} of ${r.questions}`), `${n}: correct`);
    assert.ok(row.includes(`| ${r.flagged} |`), `${n}: unsupported`);
    assert.ok(row.includes(`${r.average_latency_ms} ms`), `${n}: average`);
    assert.ok(row.includes(`${r.max_latency_ms.toLocaleString('en-US')} ms`), `${n}: slowest`);
    assert.ok(row.includes(dollars(r.total_cost_microdollars)), `${n}: cost`);
    assert.ok(row.includes(dollarsFine(r.cost_per_correct_microdollars!)), `${n}: cost per correct answer`);
    assert.ok(row.includes(r.breaches.length ? `${r.breaches.length} limits over` : 'within'), `${n}: budget`);
  }
});

test('the test count in the README and the guide is the number of tests that run', () => {
  const dir = path.join(ROOT, 'test');
  const count = fs.readdirSync(dir).filter((f) => f.endsWith('.test.ts')).reduce((n, f) => n + (fs.readFileSync(path.join(dir, f), 'utf8').match(/^test\(/gm) ?? []).length, 0);
  assert.match(readme, new RegExp(`Total tests: ${count}\\b`));
  assert.match(readme, new RegExp(`# ${count} tests`));
  assert.match(guide, new RegExp(`^${count} tests, no network`, 'm'));
});

test('the budget table in the guide lists every setting the budget accepts', () => {
  for (const key of ['max_latency_ms', 'max_average_latency_ms', 'max_tokens_out', 'max_question_cost_microdollars', 'max_total_cost_microdollars', 'max_cost_per_correct_microdollars', 'max_flagged_answers', 'min_correct', 'pricing']) {
    assert.ok(guide.includes(`\`${key}\``), key);
  }
  for (const reason of ['number-not-in-source', 'name-not-in-source', 'no-source-sentence', 'answered-without-source']) assert.ok(guide.includes(reason), reason);
});

test('the pictures say the numbers the demo gives', () => {
  const svg = read('docs/console.svg');
  for (const n of ['steady', 'inventive', 'slow']) {
    const r = report(n);
    assert.ok(svg.includes(`stub-${n}: ${r.correct} of ${r.questions} correct`), n);
  }
});
