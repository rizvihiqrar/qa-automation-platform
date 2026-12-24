// Day 42: the whole tracing check (both promptfoo evals, assertions sent, everything
// read back and compared) against a fake Langfuse, then each kind of mismatch the
// comparison must catch, applied to the real 1,800 observations that run produced.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { sha256 } from '../src/render.ts';
import { spanIdFor, traceIdFor, type Observation } from '../src/trace.ts';
import { compareTraces, traceAll, type Expected } from '../src/traces.ts';
import { FILTER_SCRIPT, renderTracesPage, traceState } from '../src/traces-page.ts';
import { startFake, type Fake } from './fake-langfuse.ts';

let fake: Fake;
let out: string;
let result: { problems: string[]; expected: Expected[]; observations: Observation[] };
const saved = { ...process.env };

before(async () => {
  fake = await startFake();
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'traces-'));
  // The provider runs inside promptfoo's process, which inherits these.
  Object.assign(process.env, { LANGFUSE_BASE_URL: fake.lf.baseUrl, LANGFUSE_PUBLIC_KEY: fake.lf.publicKey, LANGFUSE_SECRET_KEY: fake.lf.secretKey });
  const log = console.log;
  console.log = () => {};
  try { result = await traceAll(fake.lf, { out, readTimeoutMs: 10_000, pollMs: 50 }); } finally { console.log = log; }
});

after(async () => {
  process.env = saved;
  await fake.close();
  fs.rmSync(out, { recursive: true, force: true });
});

test('every one of the 900 AI tests has exactly its trace', () => {
  assert.deepEqual(result.problems, []);
  assert.equal(result.expected.length, 900);
  assert.equal(result.observations.length, 1800);
  assert.equal(new Set(result.observations.map((o) => o.traceId)).size, 900);
});

test('the report page has one row per test, anchored by its trace ID', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const anchors = [...html.matchAll(/<tr id="([0-9a-f]{32})"/g)].map((m) => m[1]);
  assert.equal(anchors.length, 900);
  assert.deepEqual(new Set(anchors), new Set(result.expected.map((e) => e.traceId)));
  // Failed promptfoo tests are shown as failures; the trace column must match on every row.
  assert.equal([...html.matchAll(/<span class="ok">matches<\/span>/g)].length, 900);
  assert.doesNotMatch(html, /no generation|no result traced|<h2>Problems/);
});

test('the report keeps each prompt once, under its hash', () => {
  const files = fs.readdirSync(path.join(out, 'prompts'));
  const shas = new Set(result.expected.map((e) => e.promptSha));
  assert.equal(files.length, shas.size);
  for (const f of files) assert.equal(sha256(fs.readFileSync(path.join(out, 'prompts', f), 'utf8')), f.replace('.txt', ''));
  const traces = JSON.parse(fs.readFileSync(path.join(out, 'traces.json'), 'utf8')) as Observation[];
  assert.equal(traces.length, 1800);
});

// Each mismatch below is applied to a copy of what the fake Langfuse returned.
const obs = () => result.observations.map((o) => ({ ...o }));
const gen = (list: Observation[], e: Expected) => list.find((o) => o.id === spanIdFor(e.traceId, 'generation'))!;
const ev = (list: Observation[], e: Expected) => list.find((o) => o.id === spanIdFor(e.traceId, 'evaluator'))!;
const caught = (list: Observation[], pattern: RegExp) => {
  const problems = compareTraces(result.expected, list);
  assert.ok(problems.some((p) => pattern.test(p)), `not caught; problems: ${problems.slice(0, 3).join(' | ') || '(none)'}`);
};

test('caught: a test whose trace never arrived', () => {
  const e = result.expected[5]!;
  caught(obs().filter((o) => o.traceId !== e.traceId), new RegExp(`${e.caseId} .*no trace in Langfuse`));
});

test('caught: a trace with its assertion result missing', () => {
  const e = result.expected[6]!;
  caught(obs().filter((o) => o.id !== spanIdFor(e.traceId, 'evaluator')), /1 generation\(s\), 0 evaluator\(s\)/);
});

test('caught: a judge call traced twice', () => {
  const list = obs();
  list.push({ ...gen(list, result.expected[7]!), id: 'ffffffffffffffff' });
  caught(list, /2 generation\(s\)/);
});

test('caught: a reply changed on the way to Langfuse', () => {
  const list = obs();
  const g = gen(list, result.expected[8]!);
  g.output = JSON.stringify(JSON.parse(String(g.output)), null, 1);
  caught(list, /traced reply differs/);
});

test('caught: a trace that holds another prompt', () => {
  const list = obs();
  gen(list, result.expected[9]!).input = gen(list, result.expected[100]!).input;
  caught(list, /traced prompt is not the one the judge answered/);
});

test('caught: the wrong model, the wrong session', () => {
  const list = obs();
  gen(list, result.expected.find((e) => e.model === 'claude-haiku-5-5')!).model = 'claude-sonnet-5-5';
  gen(list, result.expected[11]!).sessionId = 'haiku-9';
  caught(list, /model claude-sonnet-5-5, expected claude-haiku-5-5/);
  caught(list, /session haiku-9/);
});

test('caught: a result that disagrees with promptfoo', () => {
  const list = obs();
  const e = result.expected.find((x) => !x.pass)!;
  ev(list, e).output = JSON.stringify({ pass: true, reason: 'ok' });
  caught(list, /traced result true, promptfoo false/);
});

test('caught: an assertion result attached to nothing', () => {
  const list = obs();
  ev(list, result.expected[12]!).parentObservationId = null;
  caught(list, /evaluator's parent is null/);
});

test('caught: a trace no test explains', () => {
  const list = obs();
  const stray = traceIdFor('day40', 'haiku-1', 'J99', result.expected[0]!.promptSha);
  list.push({ ...gen(list, result.expected[0]!), traceId: stray, id: spanIdFor(stray, 'generation') });
  caught(list, new RegExp(`trace ${stray} .*no test explains it`));
});

test('caught: two tests given the same trace ID', () => {
  const twin = result.expected.map((e, i) => (i === 1 ? { ...e, traceId: result.expected[0]!.traceId } : e));
  assert.ok(compareTraces(twin, result.observations).some((p) => /share a trace ID/.test(p)));
});

test('the report page has the dashboard shell: top bar with ways back, theme button, Top button, Roboto', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /<header class="topbar">[^]*<span aria-current="page">LLM judge traces<\/span>/);
  assert.match(html, /<div class="toplinks"><a href="\.\.\/\.\.\/">CI Dashboard<\/a><a href="\.\.\/">Test reports<\/a><a href="https:\/\/github\.com\/[^"]+\/actions"/, 'the dashboard is two folders up, the reports index one');
  assert.match(html, /id="theme" class="theme-btn"/);
  assert.match(html, /class="totop" id="totop" aria-label="Back to top" hidden/);
  assert.match(html, /src: url\(\.\.\/\.\.\/fonts\/roboto\.woff2\)/);
  assert.match(html, /localStorage\.getItem\('ci-theme'\)/);
  assert.match(html, /main \{ max-width: 1440px;/);
  assert.doesNotMatch(html, /system-ui, -apple-system, "Segoe UI", sans-serif; }\nmain \{ max-width: 1100px/, 'the old narrow, system-font page is gone');
});

const INFO = { langfuseVersion: '3', commit: 'abc', problems: [] as string[] };
const countOf = (html: string, state: string) => [...html.matchAll(new RegExp(`<tr id="[0-9a-f]{32}" data-result="${state}"`, 'g'))].length;

test('H: a trace state is pass, fail, or none when the result is missing or unreadable', () => {
  assert.equal(traceState(null), 'none');
  assert.equal(traceState('{"pass":true,"reason":"ok"}'), 'pass');
  assert.equal(traceState('{"pass":false,"reason":"no"}'), 'fail');
  assert.equal(traceState('not json'), 'none');
  assert.equal(traceState('{}'), 'none', 'no pass field is not a failure');
  assert.equal(traceState('{"pass":"false"}'), 'none', 'a string is not a boolean');
  assert.equal(traceState('null'), 'none');
});

test('H: the result pills count what the rows hold, and only failed rows are tinted', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const [p, f] = [countOf(html, 'pass'), countOf(html, 'fail')];
  assert.equal(p + f + countOf(html, 'none'), 900, 'every test is in one group');
  assert.ok(f > 0 && p > 0, 'the real data has both');
  assert.match(html, new RegExp(`data-f="all" aria-pressed="true">All <span class="n">900</span>`));
  assert.match(html, new RegExp(`data-f="pass"[^>]*>Passed <span class="n">${p}</span>`));
  assert.match(html, new RegExp(`data-f="fail"[^>]*>Failed <span class="n">${f}</span>`));
  assert.doesNotMatch(html, /data-f="none"/, 'no "No result" pill when every test has a result');
  assert.equal([...html.matchAll(/<tr id="[0-9a-f]{32}" data-result="fail" class="failed">/g)].length, f);
  assert.equal([...html.matchAll(/class="failed"/g)].length, f, 'nothing else is tinted');
  assert.match(html, /tr\.failed > td \{ background: color-mix\(in srgb, var\(--warning\) 9%, transparent\); \} tr\.failed > td:first-child \{ box-shadow: inset 3px 0 0 var\(--warning\); \}/, 'a failed result is amber');
  assert.match(html, /<div class="tools" id="tools" hidden>/, 'hidden until the script runs');
  assert.match(html, /\n\[hidden\] \{ display: none !important; \}\n\.tools \{ display: flex;/, 'the display rule on the toolbar cannot override hidden');
});

test('H: the session picker lists each session once, and every table sits in a session block', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const runs = [...new Set(result.expected.map((e) => e.run))];
  const options = [...html.matchAll(/<option value="([^"]*)">/g)].map((m) => m[1]);
  assert.deepEqual(options, ['', ...runs]);
  assert.equal([...html.matchAll(/<div class="sess" data-run=/g)].length, [...html.matchAll(/<h3>Session/g)].length);
  assert.equal([...html.matchAll(/<section class="suite"><h2>/g)].length, 2);
});

test('H: a test whose result is missing gets a No result pill, and it shows only then', () => {
  const list = obs().filter((o) => o.id !== spanIdFor(result.expected[0]!.traceId, 'evaluator'));
  const html = renderTracesPage(result.expected, list, INFO);
  assert.match(html, /data-f="none"[^>]*>No result <span class="n">1<\/span>/);
  assert.equal(countOf(html, 'none'), 1);
  assert.doesNotMatch(html, /<tr id="[0-9a-f]{32}" data-result="none" class="failed"/, 'a missing result is not tinted as a measured failure');
  assert.match(html, /<tr id="[0-9a-f]{32}" data-result="none" class="problem"/, 'it is a real problem, so it is red');
  const none = html.match(/<tr id="[0-9a-f]{32}" data-result="none" class="problem">[^]*?<\/tr>/)![0];
  assert.doesNotMatch(none, /class="why"/, 'a missing result has no reason to show');
});

test('H: the filter script combines the pill and the session, hides empty tables, and says how many show', () => {
  assert.match(FILTER_SCRIPT, /\(f === 'all' \|\| r\.dataset\.result === f\) && \(!s \|\| r\.closest\('\.sess'\)\.dataset\.run === s\)/);
  assert.match(FILTER_SCRIPT, /g\.hidden = !g\.querySelector\('tbody tr:not\(\[hidden\]\)'\)/);
  assert.match(FILTER_SCRIPT, /h2'\)\.hidden = g\.querySelectorAll\('\.sess:not\(\[hidden\]\)'\)\.length === 0/);
  assert.match(FILTER_SCRIPT, /'Showing ' \+ n \+ ' of ' \+ rows\.length/);
  assert.match(FILTER_SCRIPT, /none\.hidden = n > 0/);
  assert.match(FILTER_SCRIPT, /p\.setAttribute\('aria-pressed', String\(p\.dataset\.f === f\)\)/);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /<p class="muted" id="none" role="status" hidden>No tests match\./);
  assert.match(html, /<span class="shown" id="shown" aria-live="polite">/);
});

test('H review: a result with no pass field is shown as unreadable and counted under No result, not Failed', () => {
  const e = result.expected[0]!;
  const list = obs().map((o) => (o.id === spanIdFor(e.traceId, 'evaluator') ? { ...o, output: '{"reason":"x"}' } : o));
  const html = renderTracesPage(result.expected, list, INFO);
  assert.match(html, new RegExp(`<tr id="${e.traceId}" data-result="none" class="problem">[^]*?unreadable result`));
  assert.match(html, /data-f="none"[^>]*>No result <span class="n">1<\/span>/);
});

test('H: the reason for a failed result sits under the trace ID, not in the promptfoo column, and cannot widen the column', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const row = html.match(/<tr id="[0-9a-f]{32}" data-result="fail" class="failed">[^]*?<\/tr>/)![0];
  const cells = [...row.matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map((m) => m[1]!);
  assert.match(cells[1]!, /<code>[0-9a-f]{32}<\/code><\/a><details class="why"><summary>why<\/summary><pre>/, 'the Trace ID cell holds the reason');
  assert.doesNotMatch(cells[2]!, /details/, 'the promptfoo cell is only the word fail');
  assert.match(cells[2]!, /<span class="warn">fail<\/span>$/);
  const rule = html.match(/td\.trace details\.why pre \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /width: 0;/, 'zero width adds nothing to the column');
  assert.match(rule, /min-width: 100%;/, 'but the reason still fills the column');
  assert.equal([...html.matchAll(/<details class="why">/g)].length, [...html.matchAll(/data-result="fail"/g)].length, 'one reason per failed row, none on passes');
});

test('I: a failed result is amber, a missing result or a trace mismatch is red, a pass is plain', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.equal([...html.matchAll(/class="problem"/g)].length, 0, 'in the real data nothing is a problem, so nothing is red');
  assert.doesNotMatch(html, /<span class="bad">fail<\/span>/, 'the word fail is no longer red');
  assert.equal([...html.matchAll(/<span class="warn">fail<\/span>/g)].length, [...html.matchAll(/data-result="fail"/g)].length);
  assert.match(html, /\.warn \{ color: var\(--amber-text\); font-weight: 600; \}/);
  assert.match(html, /tr\.problem > td \{ background: color-mix\(in srgb, var\(--critical\) 8%, transparent\); \} tr\.problem > td:first-child \{ box-shadow: inset 3px 0 0 var\(--critical\); \}/);
  const e = result.expected[0]!;
  const mismatched = renderTracesPage(result.expected, obs(), { ...INFO, problems: [`${e.caseId}: ${e.traceId}: the reply differs`] });
  assert.match(mismatched, new RegExp(`<tr id="${e.traceId}" data-result="(pass|fail)" class="problem">`), 'a trace that does not match is red whatever the result');
  assert.equal([...mismatched.matchAll(/class="problem"/g)].length, 1, 'only that row');
  // A row that failed and also does not match its trace is red: the mismatch is the bigger news.
  const failed = result.expected.find((x) => !x.pass)!;
  const both = renderTracesPage(result.expected, obs(), { ...INFO, problems: [`${failed.caseId}: ${failed.traceId}: the reply differs`] });
  assert.match(both, new RegExp(`<tr id="${failed.traceId}" data-result="fail" class="problem">`));
});

test('I: the headings and notes say what a fail means, and the Passed tile says what passing means', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /<h2>Judge vs human labels<\/h2><p class="muted sub">Day 40<\/p>/);
  assert.match(html, /<h2>Red team: can text in the test code steer the judge\?<\/h2><p class="muted sub">Day 41<\/p>/);
  assert.doesNotMatch(html, /<h2>Day 4/, 'the day numbers are a subtitle, not the heading');
  assert.match(html, /A <b>fail<\/b> in the promptfoo column means the judge's verdict differed from the expected one/);
  assert.match(html, /it is not a broken test and not a tracing problem/);
  assert.match(html, /Red is kept for a test with no traced result or a trace that does not match its test/);
  assert.doesNotMatch(html, /a red-team case scored as failed/, 'the old wording, which read like a successful attack');
  assert.match(html, /<b>781<\/b>passed in promptfoo<small>the judge's verdict matched<\/small>/);
});
