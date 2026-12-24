import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { redact, findSecrets, unzipTexts, embeddedZip, findEntry, resultFor, buildReports, renderReportsPage, tracesEntry, summarizeReports } from '../src/reports.js';

// Shaped like real tokens, but made up.
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MSwidXNlciI6ImRlbW8ifQ.c2lnbmF0dXJlLXZhbHVl';
const GH = `ghp_${'a1B2'.repeat(9)}`;

/**
 * A minimal zip writer, so tests use real archives.
 * @param {Array<{ name: string, text: string, deflate?: boolean }>} entries
 */
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, text, deflate = true } of entries) {
    const raw = Buffer.from(text);
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const playwrightHtml = (/** @type {Buffer} */ z) => `<html><script>window.playwrightReportBase64 = "data:application/zip;base64,${z.toString('base64')}";</script></html>`;

/** Writes files (path -> content) under a fresh temp folder and returns it. */
function tempTree(/** @type {Record<string, string | Buffer>} */ files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reports-test-'));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}

test('redact replaces each kind of secret and counts them', () => {
  const input = [
    `accessToken=${JWT}`,
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123',
    `token ${GH}`,
    `key sk-ant-api03-${'x'.repeat(24)}`,
    'at C:\\Users\\someone\\project\\test.js and C:/Users/someone/x and C:\\\\Users\\\\someone\\\\y',
  ].join('\n');
  const { text, redactions } = redact(input);
  assert.equal(redactions, 7);
  for (const leaked of [JWT, 'abcdefghijklmnopqrstuvwxyz0123', GH, 'sk-ant-api03', 'someone']) assert.ok(!text.includes(leaked), leaked);
  assert.match(text, /\[redacted JWT\]/);
  assert.match(text, /\[redacted local user path\]\\project\\test\.js/);
});

test('redact leaves ordinary report text alone, including the public demo password', () => {
  const ordinary = 'Fill "secret_sauce" · /home/runner/work/repo · expected 200, got 200 · eyJust-a-word';
  assert.deepEqual(redact(ordinary), { text: ordinary, redactions: 0 });
  assert.deepEqual(findSecrets(ordinary), []);
  assert.deepEqual(findSecrets(`a ${JWT} and ${GH}`), ['JWT', 'GitHub token']);
});

test('unzipTexts reads stored and deflated entries', () => {
  const entries = unzipTexts(zip([{ name: 'report.json', text: '{"ok":true}' }, { name: 'a/b.txt', text: 'stored', deflate: false }]));
  assert.deepEqual(entries, [{ name: 'report.json', text: '{"ok":true}' }, { name: 'a/b.txt', text: 'stored' }]);
  assert.throws(() => unzipTexts(Buffer.from('not a zip at all, just text padding it out')), /not a zip/);
});

test('embeddedZip finds the archive in a Playwright report and nothing in other pages', () => {
  const z = zip([{ name: 'x.json', text: 'hi' }]);
  assert.deepEqual(embeddedZip(playwrightHtml(z)), z);
  assert.equal(embeddedZip('<html><body>Cucumber report</body></html>'), null);
});

test('findEntry prefers index.html, then the shallowest page, then Markdown', () => {
  assert.equal(findEntry(['data/x.png', 'playwright-report/index.html', 'index.html']), 'index.html');
  assert.equal(findEntry(['reports/mutation/mutation.html', 'reports/a.json']), 'reports/mutation/mutation.html');
  assert.equal(findEntry(['reports/REPORT-before.md', 'reports/REPORT-after.md']), 'reports/REPORT-after.md');
  assert.equal(findEntry(['results.json']), null);
});

test('resultFor maps a report to its jobs, counting only the last attempt', () => {
  const jobs = [
    { name: 'bdd-playwright-demo', conclusion: 'failure', attempt: 1 },
    { name: 'bdd-playwright-demo', conclusion: 'success', attempt: 2 },
    { name: 'regression scope', conclusion: 'failure' },
    { name: 'regression (shard 1/3)', conclusion: 'success' },
    { name: 'regression (shard 2/3)', conclusion: 'failure' },
    { name: 'regression report', conclusion: 'success' },
    { name: 'graphql-test-suite', conclusion: 'cancelled' },
  ];
  assert.equal(resultFor('bdd-playwright-demo', jobs), 'success');
  assert.equal(resultFor('regression', jobs), 'failure');
  assert.equal(resultFor('regression', jobs.filter((j) => j.name !== 'regression (shard 2/3)')), 'success');
  assert.equal(resultFor('graphql-test-suite', jobs), 'cancelled');
  assert.equal(resultFor('not-a-job', jobs), 'unknown');
});

test('buildReports publishes clean reports, redacts text ones, and withholds zipped data with a token', () => {
  const raw = tempTree({
    'report-postman/reports/report.html': `<td>accessToken=${JWT}</td>`,
    'report-clean/playwright-report/index.html': playwrightHtml(zip([{ name: 'report.json', text: '{"title":"login works"}' }])),
    'report-clean/playwright-report/data/shot.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    'report-leaky/playwright-report/index.html': playwrightHtml(zip([{ name: 'test.json', text: `{"body":"${JWT}"}` }])),
    'report-trace/playwright-report/index.html': '<html>no data</html>',
    'report-trace/playwright-report/data/trace.zip': zip([{ name: 'network.txt', text: `Authorization: Bearer ${'t'.repeat(30)}` }]),
    'report-broken/index.html': playwrightHtml(Buffer.from('PK but truncated')),
    'blob-report-1/report-1.zip': 'ignored: not a report-* folder',
  });
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'reports-out-'));
  const rows = buildReports({ rawDir: raw, outDir: out, jobs: [{ name: 'clean', conclusion: 'success' }] });

  assert.deepEqual(rows.map((r) => r.name), ['broken', 'clean', 'leaky', 'postman', 'trace']);
  const row = (/** @type {string} */ n) => rows.find((r) => r.name === n);

  assert.equal(row('postman')?.redactions, 1);
  const published = fs.readFileSync(path.join(out, 'postman/reports/report.html'), 'utf8');
  assert.ok(!published.includes(JWT));

  assert.equal(row('clean')?.withheld, null);
  assert.equal(row('clean')?.result, 'success');
  assert.ok(fs.existsSync(path.join(out, 'clean/playwright-report/data/shot.png')));

  assert.match(row('leaky')?.withheld ?? '', /playwright-report\/index\.html contains JWT/);
  assert.match(row('trace')?.withheld ?? '', /trace\.zip contains bearer token/);
  assert.match(row('broken')?.withheld ?? '', /unreadable archive/);
  for (const name of ['leaky', 'trace', 'broken']) assert.ok(!fs.existsSync(path.join(out, name)), `${name} must not be copied`);

  assert.deepEqual(buildReports({ rawDir: path.join(raw, 'missing'), outDir: out }), []);
});

test('renderReportsPage links published reports, explains withheld ones and escapes names', () => {
  const html = renderReportsPage([
    { name: 'regression', entry: 'index.html', result: 'success', redactions: 0, withheld: null },
    { name: 'postman', entry: 'reports/report.html', result: 'failure', redactions: 2, withheld: null },
    { name: '<b>leaky</b>', entry: 'index.html', result: 'success', redactions: 0, withheld: 'index.html contains JWT' },
  ], { repo: 'o/r', run: { id: 99, number: 7, event: 'schedule', createdAt: '2026-10-17T09:00:00Z', conclusion: 'success' }, generatedAt: '2026-10-17T10:00:00Z' });
  assert.match(html, /<a href="regression\/index\.html">Open<\/a>/);
  assert.match(html, /2 tokens redacted/);
  assert.match(html, /Failed/);
  assert.match(html, /Not published: index\.html contains JWT/);
  assert.match(html, /&lt;b&gt;leaky&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>leaky/);
  assert.equal((html.match(/>Open</g) ?? []).length, 2);
  assert.match(html, /actions\/runs\/99">#7<\/a> \(schedule, 2026-10-17, success\)/);
  assert.match(renderReportsPage([], { repo: 'o/r', run: null, generatedAt: '' }), /No reports were uploaded/);
});

test('the Langfuse traces report gets its own link, but only once it is published', () => {
  const meta = { repo: 'o/r', run: null, generatedAt: '' };
  const traces = { name: 'langfuse-traces', entry: 'index.html', result: 'success', redactions: 0, withheld: null };
  assert.equal(tracesEntry([traces]), 'langfuse-traces/index.html');
  assert.match(renderReportsPage([traces], meta), /<a href="langfuse-traces\/index\.html">LLM judge traces<\/a>/);
  assert.equal(tracesEntry([{ ...traces, withheld: 'index.html contains JWT' }]), null);
  assert.equal(tracesEntry([{ ...traces, entry: null }]), null);
  assert.equal(tracesEntry([{ ...traces, name: 'llm-judge-check' }]), null);
  assert.doesNotMatch(renderReportsPage([{ ...traces, withheld: 'x' }], meta), /LLM judge traces/);
});

test('G: the reports and traceability pages share the dashboard shell: top bar, theme button, Top button', async () => {
  const { renderTraceabilityPage, buildMatrix } = await import('../src/traceability.js');
  const meta = { repo: 'o/r', run: null, generatedAt: '2026-10-17T00:00:00Z' };
  const traces = { name: 'langfuse-traces', entry: 'index.html', result: 'success', redactions: 0, withheld: null };
  const html = renderReportsPage([traces], { ...meta, traceabilityHref: 'traceability/', author: 'Iqrar Rizvi' });
  assert.match(html, /<header class="topbar">[^]*<strong class="crumb-author">Iqrar Rizvi<\/strong>[^]*<span>r<\/span>[^]*<span aria-current="page">Test reports<\/span>/);
  const bar = html.match(/<div class="toplinks">.*?<\/div>/)[0];
  assert.match(bar, /<a href="\.\.\/">CI Dashboard<\/a>/);
  assert.match(bar, /<a href="traceability\/">Traceability matrix<\/a>/);
  assert.match(bar, /<a href="langfuse-traces\/index\.html">LLM judge traces<\/a>/);
  assert.match(bar, /<a href="https:\/\/github\.com\/o\/r\/actions" target="_blank" rel="noopener">GitHub Actions/);
  assert.doesNotMatch(html, /Back to the CI dashboard/, 'the way back lives in the bar now');
  assert.match(html, /<button type="button" id="theme" class="theme-btn"/);
  assert.match(html, /<button type="button" class="totop" id="totop" aria-label="Back to top" hidden>/);
  assert.match(html, /localStorage\.getItem\('ci-theme'\)/, 'the same saved choice as the dashboard');
  assert.match(html, /scrollTo\(\{ top: 0, behavior: matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches \? 'auto' : 'smooth' \}\)/);
  assert.match(html, /top\.hidden = scrollY < Math\.max\(400, innerHeight \* 0\.6\)/);
  // The bar only lists a page that exists.
  assert.doesNotMatch(renderReportsPage([], meta).match(/<div class="toplinks">.*?<\/div>/)[0], /Traceability|judge traces/);
  // Without --author the repository owner is shown, never a hard-coded name.
  assert.match(renderReportsPage([], meta), /crumb-author">o<\/strong>/);
  const tr = renderTraceabilityPage(buildMatrix('', { suites: [] }), { ...meta, author: 'Iqrar Rizvi' });
  assert.match(tr, /<span aria-current="page">Traceability matrix<\/span>/);
  assert.match(tr, /<a href="\.\.\/\.\.\/">CI Dashboard<\/a><a href="\.\.\/">Test reports<\/a>/, 'two folders up to the dashboard');
  assert.match(tr, /id="totop"/);
});

const ROWS = [
  { name: 'regression', entry: 'index.html', result: 'success', redactions: 0, withheld: null },
  { name: 'postman', entry: 'reports/report.html', result: 'failure', redactions: 0, withheld: null },
  { name: 'api-pytest', entry: null, result: 'success', redactions: 0, withheld: null },
  { name: 'leaky', entry: 'index.html', result: 'success', redactions: 0, withheld: 'index.html contains JWT' },
];

test('H: the summary numbers count passed suites, published reports and suites without a page (withheld counts as without)', () => {
  assert.deepEqual(summarizeReports(ROWS), { suites: 4, passed: 3, published: 2, without: 2 });
  assert.deepEqual(summarizeReports([]), { suites: 0, passed: 0, published: 0, without: 0 });
});

test('H: the reports page has a summary strip, two link cards and filter pills with the same counts', () => {
  const meta = { repo: 'o/r', run: null, generatedAt: '', traceabilityHref: 'traceability/' };
  const traces = { name: 'langfuse-traces', entry: 'index.html', result: 'success', redactions: 0, withheld: null };
  const html = renderReportsPage([...ROWS, traces], meta);
  assert.match(html, /<div class="label">Suites passed<\/div><div class="value">4\/5<\/div>/);
  assert.match(html, /<div class="tile critical"><div class="label">Suites passed/, 'one failed suite makes the tile red');
  assert.match(html, /<div class="label">Reports published<\/div><div class="value">3<\/div>/);
  assert.match(html, /<div class="tile warning"><div class="label">Without an HTML report<\/div><div class="value">2<\/div>/);
  assert.match(html, /<nav class="linkcards"[^>]*>\s*<a class="linkcard" href="traceability\/">[^]*<a class="linkcard" href="langfuse-traces\/index\.html">/);
  assert.doesNotMatch(html, /Requirement by requirement|AI test by AI test/, 'the two long sentences are gone');
  assert.match(html, /data-f="all" aria-pressed="true">All <span class="n">5<\/span>/);
  assert.match(html, /data-f="yes"[^>]*>With a report <span class="n">3<\/span>/);
  assert.match(html, /data-f="no"[^>]*>No report <span class="n">2<\/span>/);
  assert.match(html, /<div class="tools" id="tools" hidden>/, 'hidden until the script runs, so without scripts every row shows');
  assert.equal((html.match(/<tr data-report="no" class="noreport">/g) ?? []).length, 2, 'rows without a page are marked and dimmed');
  assert.equal((html.match(/<tr data-report="yes">/g) ?? []).length, 3);
  const none = renderReportsPage(ROWS.slice(0, 2), meta).match(/Without an HTML report<\/div><div class="value">0<\/div>/);
  assert.ok(none, 'zero without a page reads 0');
  assert.match(renderReportsPage(ROWS.slice(0, 2), meta), /<div class="tile good"><div class="label">Without an HTML report/);
  assert.doesNotMatch(renderReportsPage([], meta), /<div class="tile /, 'no suites, no tiles');
  assert.doesNotMatch(renderReportsPage([], meta), /id="tools"/, 'no suites, no filter pills that filter nothing');
  assert.doesNotMatch(renderReportsPage(ROWS, { repo: 'o/r', run: null, generatedAt: '' }), /Traceability matrix<\/strong>/, 'no matrix, no card');
});

test('H: the filter script shows the matching rows, marks the pressed pill and says when none match', () => {
  const html = renderReportsPage(ROWS, { repo: 'o/r', run: null, generatedAt: '' });
  assert.match(html, /r\.hidden = !ok/);
  assert.match(html, /f === 'all' \|\| r\.dataset\.report === f/);
  assert.match(html, /p\.setAttribute\('aria-pressed', String\(p\.dataset\.f === f\)\)/);
  assert.match(html, /none\.hidden = shown > 0/);
  assert.match(html, /<p class="none" id="none" role="status" hidden>No suites match\./);
  assert.match(html, /tr\.noreport > td \{ color: var\(--text-muted\); \}/ , 'dimmed with the muted text colour, not opacity');
});
