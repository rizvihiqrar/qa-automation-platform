import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeMetrics, distinctPackages, listPackageFolders, quantile } from '../src/metrics.js';
import { normalizeRun, fetchRuns } from '../src/github.js';
import { renderHtml, esc, niceMax, statusOf, stamp } from '../src/render.js';

const job = (name, conclusion, seconds = 10, attempt = 1) => ({ name, conclusion, seconds, attempt });
const run = (number, sha, conclusion, jobs, seconds = 60) => ({
  id: number, number, event: 'push', branch: 'main', sha, conclusion, seconds,
  createdAt: `2026-10-${String(10 + number).padStart(2, '0')}T08:00:00Z`, jobs,
});

const runs = [
  run(1, 'aaa', 'success', [job('api', 'success', 10), job('ui', 'success', 40)], 60),
  // ui failed on its first attempt and passed on a re-run: flaky on re-run.
  run(2, 'bbb', 'success', [job('api', 'success', 12), job('ui', 'failure', 41, 1), job('ui', 'success', 39, 2)], 120),
  // api failed on commit ccc ...
  run(3, 'ccc', 'failure', [job('api', 'failure', 11), job('ui', 'success', 42), job('lint', 'cancelled', 1)], 90),
  // ... and passed on a later run of the same commit: flaky on the same commit.
  run(4, 'ccc', 'success', [job('api', 'success', 13), job('ui', 'success', 38)], 75),
];

test('quantile uses nearest rank and ignores missing values', () => {
  assert.equal(quantile([3, 1, 2, null, 4], 0.5), 2);
  assert.equal(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9);
  assert.equal(quantile([], 0.5), null);
});

test('per-package pass rate counts only the last attempt and ignores cancelled jobs', () => {
  const { packages } = computeMetrics(runs);
  const api = packages.find((p) => p.name === 'api');
  const ui = packages.find((p) => p.name === 'ui');
  assert.deepEqual([api.results, api.passRate, api.lastFailure], [4, 75, '2026-10-13T08:00:00Z']);
  assert.deepEqual([ui.results, ui.passRate], [4, 100]);
  assert.equal(packages.find((p) => p.name === 'lint'), undefined);
});

test('flaky jobs are found both on re-run and on the same commit', () => {
  const { packages, overall } = computeMetrics(runs);
  assert.equal(packages.find((p) => p.name === 'ui').flaky, 1);
  assert.equal(packages.find((p) => p.name === 'api').flaky, 1);
  assert.equal(overall.flakyJobs, 2);
});

test('durations: median and p90 per package', () => {
  const ui = computeMetrics(runs).packages.find((p) => p.name === 'ui');
  assert.equal(ui.medianSeconds, 39);
  assert.equal(ui.p90Seconds, 42);
});

test('a feature branch failure counts for nothing but flakiness', () => {
  const onBranch = (r) => ({ ...r, branch: 'feature', event: 'pull_request' });
  const mixed = [
    ...runs,
    // A change still in progress fails ui on a branch ...
    onBranch(run(5, 'ddd', 'failure', [job('api', 'success', 10), job('ui', 'failure', 40)])),
    // ... and a branch run that failed, then passed on a re-run, is flaky like on main.
    onBranch(run(6, 'eee', 'success', [job('api', 'failure', 10, 1), job('api', 'success', 11, 2)])),
  ];
  const { packages, overall, trend } = computeMetrics(mixed);
  const ui = packages.find((p) => p.name === 'ui');
  const api = packages.find((p) => p.name === 'api');
  assert.deepEqual([ui.results, ui.passRate, ui.lastFailure], [4, 100, null], 'pass rate from main only');
  assert.deepEqual([api.results, api.flaky], [4, 2], 'flaky counted on every branch');
  assert.deepEqual([overall.branch, overall.runs, overall.otherRuns], ['main', 4, 2]);
  assert.deepEqual(trend.map((t) => t.number), [1, 2, 3, 4]);
  const html = renderHtml(computeMetrics(mixed), { repo: 'o/r', generatedAt: '2026-10-16T09:00:00Z' });
  assert.match(html, /4 CI runs on <code>main<\/code>/);
  assert.match(html, /2 runs on other branches were checked for flaky jobs only/);
  assert.doesNotMatch(html, /Langfuse trace/);
  const linked = renderHtml(computeMetrics(mixed), { repo: 'o/r', generatedAt: '', reportsHref: 'reports/', tracesHref: 'reports/langfuse-traces/index.html' });
  assert.match(linked, /<a href="reports\/langfuse-traces\/index\.html">Langfuse traces <span aria-hidden="true">↗<\/span><\/a>/);
  assert.match(linked, /<a href="reports\/">Test reports /);
  assert.doesNotMatch(linked.split('<div class="wrap">')[1], /<a href="reports\//, 'the links moved out of the intro paragraph and into the top bar');
});

test('status is the package now: failing, flaky, recovered or stable', () => {
  const history = [
    run(1, 'a1', 'success', [job('broken', 'success'), job('fixed', 'failure'), job('steady', 'success')]),
    run(2, 'a2', 'failure', [job('broken', 'failure'), job('fixed', 'success'), job('steady', 'success')]),
  ];
  const { packages, overall } = computeMetrics(history);
  const by = (n) => packages.find((p) => p.name === n);
  assert.deepEqual([by('broken').latest, by('broken').latestAt], ['failure', '2026-10-12T08:00:00Z']);
  assert.equal(statusOf(by('broken')).label, 'Failing');
  assert.equal(statusOf(by('fixed')).label, 'Recovered', 'failed in the window, passing now');
  assert.equal(statusOf(by('steady')).label, 'Stable');
  assert.equal(statusOf({ latest: 'success', flaky: 2, passRate: 90 }).label, 'Flaky (2)');
  assert.equal(statusOf({ latest: 'failure', flaky: 2, passRate: 90 }).label, 'Failing', 'failing outranks flaky');
  assert.equal(overall.failingNow, 1);
  assert.match(renderHtml(computeMetrics(history), { repo: 'o/r', generatedAt: '2026-10-16T09:00:00Z' }), /Failing now<\/span><\/div><div class="value">1</);
});

test('overall totals and the run trend are in date order', () => {
  const { overall, trend } = computeMetrics([...runs].reverse());
  assert.deepEqual([overall.runs, overall.runPassRate, overall.medianRunMinutes], [4, 75, 1.3]);
  assert.deepEqual(trend.map((t) => t.number), [1, 2, 3, 4]);
  assert.deepEqual(trend.map((t) => t.jobPassPct), [100, 100, 50, 100]);
});

test('normalizeRun computes durations from timestamps', () => {
  const r = normalizeRun(
    { id: 9, run_number: 9, event: 'pull_request', head_branch: 'x', head_sha: 's', created_at: '2026-10-16T08:00:00Z', run_started_at: '2026-10-16T08:00:00Z', updated_at: '2026-10-16T08:01:30Z', conclusion: 'success' },
    [{ name: 'api', conclusion: 'success', run_attempt: 2, started_at: '2026-10-16T08:00:10Z', completed_at: '2026-10-16T08:00:40Z' }],
  );
  assert.equal(r.seconds, 90);
  assert.deepEqual(r.jobs, [{ name: 'api', conclusion: 'success', attempt: 2, seconds: 30, failedSteps: [] }]);
});

test('fetchRuns asks for completed runs and all job attempts, with the token', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization });
    if (url.includes('/workflows/')) return { ok: true, json: async () => ({ workflow_runs: [{ id: 1, run_number: 1, created_at: '2026-10-16T08:00:00Z', updated_at: '2026-10-16T08:01:00Z', conclusion: 'success', head_sha: 'a' }] }) };
    return { ok: true, json: async () => ({ jobs: [] }) };
  };
  const out = await fetchRuns({ repo: 'o/r', token: 't', limit: 5, fetchImpl });
  assert.equal(out.length, 1);
  assert.match(calls[0].url, /\/repos\/o\/r\/actions\/workflows\/ci\.yml\/runs\?status=completed&per_page=5$/);
  assert.match(calls[1].url, /\/runs\/1\/jobs\?filter=all&per_page=50&page=1$/);
  assert.equal(calls[0].auth, 'Bearer t');
});

test('fetchRuns reports API errors clearly', async () => {
  const fetchImpl = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(fetchRuns({ repo: 'o/r', fetchImpl }), /GitHub API returned 403/);
});

// A fake GitHub: `runs` run IDs, `jobsOf(id, page)` answers each jobs page (a status
// number means that response fails).
const fakeGitHub = (ids, jobsOf) => {
  const calls = [];
  const fetchImpl = async (url, _init) => {
    calls.push(url);
    if (url.includes('/workflows/')) {
      return { ok: true, json: async () => ({ workflow_runs: ids.map((id) => ({ id, run_number: id, conclusion: 'success', head_sha: 'a' })) }) };
    }
    const [, id, page] = url.match(/\/runs\/(\d+)\/jobs\?.*page=(\d+)/) ?? [];
    const answer = jobsOf(Number(id), Number(page), calls.length);
    if (typeof answer === 'number') return { ok: false, status: answer, json: async () => ({}) };
    return { ok: true, json: async () => answer };
  };
  return { fetchImpl, calls };
};
const noSleep = async () => {};
const jobs = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ name: `job ${from + i}`, conclusion: 'success' }));

test('fetchRuns reads every page of jobs (93 jobs: 50 + 43)', async () => {
  const { fetchImpl, calls } = fakeGitHub([1], (_id, page) => ({ total_count: 93, jobs: page === 1 ? jobs(50) : jobs(43, 50) }));
  const [run] = await fetchRuns({ repo: 'o/r', fetchImpl, sleep: noSleep });
  assert.equal(run.jobs.length, 93);
  assert.equal(calls.filter((u) => u.includes('/jobs')).length, 2);
});

test('fetchRuns retries a 502 and succeeds', async () => {
  let failures = 2;
  const waits = [];
  const { fetchImpl } = fakeGitHub([1], () => (failures-- > 0 ? 502 : { total_count: 1, jobs: jobs(1) }));
  const [run] = await fetchRuns({ repo: 'o/r', fetchImpl, sleep: async (ms) => { waits.push(ms); } });
  assert.equal(run.jobs.length, 1);
  assert.deepEqual(waits, [2000, 4000]);
});

test('fetchRuns leaves out one run that keeps failing with 5xx, and says so', async () => {
  const warnings = [];
  const { fetchImpl } = fakeGitHub([1, 2, 3], (id) => (id === 2 ? 502 : { total_count: 1, jobs: jobs(1) }));
  const out = await fetchRuns({ repo: 'o/r', fetchImpl, sleep: noSleep, warn: (m) => warnings.push(m) });
  assert.deepEqual(out.map((r) => r.id), [1, 3]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /::warning::Left out CI run 2: GitHub API returned 502 .* after 3 tries/);
});

test('fetchRuns does not retry or skip a 4xx: it fails at once', async () => {
  let jobCalls = 0;
  const { fetchImpl } = fakeGitHub([1, 2], () => { jobCalls++; return 404; });
  await assert.rejects(fetchRuns({ repo: 'o/r', fetchImpl, sleep: noSleep }), /GitHub API returned 404/);
  assert.equal(jobCalls, 1);
});

test('fetchRuns retries a dropped connection (run 40940825524: terminated) and succeeds', async () => {
  let drops = 2;
  const waits = [];
  const { fetchImpl: ok } = fakeGitHub([1], () => ({ total_count: 1, jobs: jobs(1) }));
  const fetchImpl = async (url, init) => {
    if (url.includes('/jobs') && drops-- > 0) throw new TypeError('terminated');
    return ok(url, init);
  };
  const [run] = await fetchRuns({ repo: 'o/r', fetchImpl, sleep: async (ms) => { waits.push(ms); } });
  assert.equal(run.jobs.length, 1);
  assert.deepEqual(waits, [2000, 4000]);
});

test('fetchRuns retries a body that drops while it is read', async () => {
  let drops = 1;
  const { fetchImpl: ok } = fakeGitHub([1], () => ({ total_count: 1, jobs: jobs(1) }));
  const fetchImpl = async (url, init) => {
    const res = await ok(url, init);
    if (!url.includes('/jobs') || drops-- <= 0) return res;
    return { ok: true, json: async () => { throw new TypeError('terminated'); } };
  };
  const [run] = await fetchRuns({ repo: 'o/r', fetchImpl, sleep: noSleep });
  assert.equal(run.jobs.length, 1);
});

test('fetchRuns gives every request a timeout', async () => {
  const signals = [];
  const { fetchImpl: ok } = fakeGitHub([1], () => ({ total_count: 1, jobs: jobs(1) }));
  await fetchRuns({ repo: 'o/r', fetchImpl: async (url, init) => { signals.push(init.signal); return ok(url, init); } });
  assert.ok(signals.length >= 2 && signals.every((s) => s instanceof AbortSignal));
});

test('fetchRuns leaves out one run whose connection keeps dropping, and says so', async () => {
  const warnings = [];
  const { fetchImpl: ok } = fakeGitHub([1, 2], () => ({ total_count: 1, jobs: jobs(1) }));
  const fetchImpl = async (url, init) => {
    if (url.includes('/runs/2/jobs')) throw new TypeError('terminated');
    return ok(url, init);
  };
  const out = await fetchRuns({ repo: 'o/r', fetchImpl, sleep: noSleep, warn: (m) => warnings.push(m) });
  assert.deepEqual(out.map((r) => r.id), [1]);
  assert.match(warnings[0], /Left out CI run 2: GitHub API unreachable \(terminated\)/);
});

test('fetchRuns fails when no run at all could be read', async () => {
  const { fetchImpl } = fakeGitHub([1, 2], () => 503);
  await assert.rejects(fetchRuns({ repo: 'o/r', fetchImpl, sleep: noSleep, warn: () => {} }), /failed for every run/);
});

test('niceMax rounds axis maxima up to clean numbers', () => {
  assert.deepEqual([niceMax(0), niceMax(1.4), niceMax(37), niceMax(56)], [1, 2, 50, 100]);
});

test('renderHtml shows the summary, a row per package, and escapes names', () => {
  const tricky = [...runs, run(5, 'ddd', 'success', [job('<img src=x onerror=alert(1)>', 'success')])];
  const html = renderHtml(computeMetrics(tricky), { repo: 'o/r', generatedAt: '2026-10-16T09:00:00Z' });
  assert.match(html, /<title>CI Dashboard<\/title>/);
  assert.match(html, /Runs fully green<\/div><div class="value">80%/);
  assert.match(html, /<td data-v="api">api<\/td>/);
  assert.ok(!html.includes('<img src=x'), 'job names must be escaped');
  assert.ok(html.includes(esc('<img src=x onerror=alert(1)>')));
});

test('renderHtml is self-contained and theme-aware', () => {
  const html = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '2026-10-16T09:00:00Z' });
  assert.ok(!/<script[^>]+src=|<link[^>]+href=/i.test(html), 'no external scripts or styles');
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /:root\[data-theme="dark"\]/);
  assert.match(html, /Show run-by-run data/);
});

test('embedded chart data cannot close the script tag', () => {
  const html = renderHtml(computeMetrics([run(1, 'a', 'success', [job('x</script><b>', 'success')])]), { repo: 'o/r', generatedAt: '2026-10-16T09:00:00Z' });
  const script = html.slice(html.lastIndexOf('<script>'));
  assert.equal((script.match(/<\/script>/g) ?? []).length, 1);
});

// 2026-11-05: contract-testing-demo and postman-api-collection read "flaky" for days after a nightly run failed their
// dependency audit on a commit that had passed the day before. A new advisory is not an unstable job.
const audit = (name, conclusion, attempt = 1) => ({ ...job(name, conclusion, 10, attempt), failedSteps: conclusion === 'failure' ? ['Dependency audit'] : [] });
const failedTest = (name, conclusion, attempt = 1) => ({ ...job(name, conclusion, 10, attempt), failedSteps: conclusion === 'failure' ? ['Test'] : [] });

test('a failure in the dependency audit step alone is not flaky, on the same commit or on a re-run', () => {
  const { packages } = computeMetrics([
    run(1, 'aaa', 'success', [audit('contract', 'success'), audit('postman', 'success')]),
    // the nightly run of the same commit: the audit fails on a new advisory ...
    run(2, 'aaa', 'failure', [audit('contract', 'failure'), audit('postman', 'failure')]),
    // ... and a re-run of another commit fails the audit, then passes once the allowlist is updated
    run(3, 'bbb', 'success', [audit('contract', 'failure', 1), audit('contract', 'success', 2), audit('postman', 'success')]),
  ]);
  assert.deepEqual(packages.map((p) => [p.name, p.flaky]), [['contract', 0], ['postman', 0]]);
  assert.equal(packages.find((p) => p.name === 'contract').lastFailure, '2026-10-12T08:00:00Z', 'the failure still shows in the history');
});

test('a test failure still counts as flaky, and so does a job that failed both the audit and a test', () => {
  const { packages } = computeMetrics([
    run(1, 'aaa', 'success', [failedTest('ui', 'success'), { ...job('mixed', 'success'), failedSteps: [] }]),
    run(2, 'aaa', 'failure', [failedTest('ui', 'failure'), { ...job('mixed', 'failure'), failedSteps: ['Dependency audit', 'Test'] }]),
  ]);
  assert.deepEqual(packages.map((p) => [p.name, p.flaky]), [['mixed', 1], ['ui', 1]]);
});

test('a job read before steps were recorded counts as before', () => {
  const { packages } = computeMetrics([run(1, 'aaa', 'success', [job('api', 'success')]), run(2, 'aaa', 'failure', [job('api', 'failure')])]);
  assert.equal(packages[0].flaky, 1);
});

test('normalizeRun keeps the names of the failed steps', () => {
  const n = normalizeRun({ id: 1, run_number: 1, created_at: '2026-10-16T08:00:00Z', updated_at: '2026-10-16T08:01:00Z', head_sha: 'a', head_branch: 'main', event: 'push' },
    [{ name: 'api', conclusion: 'failure', run_attempt: 1, steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Dependency audit', conclusion: 'failure' }, { name: 'Test', conclusion: 'skipped' }] }, { name: 'ui', conclusion: 'success' }]);
  assert.deepEqual(n.jobs.map((j) => j.failedSteps), [['Dependency audit'], []]);
});

test('a re-run that failed the audit and a test on its first attempt is still flaky; a "(root)" audit step is exempt like the others', () => {
  const both = { ...job('mixed', 'failure', 10, 1), failedSteps: ['Dependency audit', 'Test'] };
  const root = { ...job('root', 'failure', 10, 1), failedSteps: ['Dependency audit (root)'] };
  const { packages } = computeMetrics([
    run(1, 'aaa', 'success', [both, { ...job('mixed', 'success', 10, 2), failedSteps: [] }, root, { ...job('root', 'success', 10, 2), failedSteps: [] }]),
  ]);
  assert.deepEqual(packages.map((p) => [p.name, p.flaky]), [['mixed', 1], ['root', 0]]);
});

// The exemption matches on the step name, so a rename in the workflow would quietly bring the false positive back (code review, 2026-11-05).
test('every audit step in ci.yml is named "Dependency audit", the name the dashboard exempts', async () => {
  const { readFile } = await import('node:fs/promises');
  const yml = await readFile(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const steps = yml.split(/\r?\n\s*- name: /).slice(1).filter((s) => /\n\s*run: .*(audit\.mjs|npm audit)/.test(s));
  // One dependency-audit job now runs the audit for every package (it was a step in each test job)
  assert.ok(steps.length >= 1, `expected the audit step, found ${steps.length}`);
  for (const s of steps) assert.match(s.split(/\r?\n/)[0], /dependency audit/i, s.split(/\r?\n/)[0]);
});

// H1: the headline said "47 packages" for 47 CI jobs. A job belongs to the longest folder name
// it equals or starts with plus a dash; typecheck and playwright lint belong to none.
test('H1 jobs are counted apart from the packages they belong to', () => {
  const folders = ['banking-api', 'qa-practice-api', 'money-course'];
  const names = ['banking-api', 'banking-api-ui', 'qa-practice-api', 'qa-practice-api-postgres', 'qa-practice-api-collector', 'money-course', 'typecheck', 'playwright lint'];
  assert.equal(distinctPackages(names, folders), 3);
  assert.equal(distinctPackages(['banking-api-ui'], folders), 1, 'a job named after a package and a suffix is that package');
  // a longer folder wins: qa-practice-api-collector's own folder, if it existed, would be its package
  assert.equal(distinctPackages(['qa-practice-api-collector'], ['qa-practice-api', 'qa-practice-api-collector']), 1);
  assert.equal(distinctPackages(['api-extra'], ['api', 'api-extra']), 1);
  assert.equal(distinctPackages(['apiary'], ['api']), 0, 'a name that only begins with the folder name is not that package');
});

test('H1 the headline shows both counts, and only jobs when the folders are unknown', () => {
  const folders = ['api', 'ui'];
  const withFolders = computeMetrics([...runs, run(5, 'ddd', 'success', [job('api', 'success'), job('api-slow', 'success'), job('ui', 'success'), job('lint', 'success')])], { packageFolders: folders });
  assert.deepEqual([withFolders.overall.jobs, withFolders.overall.distinctPackages], [4, 2]);
  assert.match(renderHtml(withFolders, { repo: 'o/r', generatedAt: '2026-11-14T00:00:00Z' }), /across 4 CI jobs from 2 packages/);
  const without = computeMetrics(runs);
  assert.equal(without.overall.distinctPackages, null);
  assert.match(renderHtml(without, { repo: 'o/r', generatedAt: '2026-11-14T00:00:00Z' }), /across 2 CI jobs[;.]/);
});

test('H1 every folder is a package whatever its language, hidden folders are not, and a missing directory means unknown', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkgs-'));
  try {
    fs.mkdirSync(path.join(dir, 'a-pkg')); fs.writeFileSync(path.join(dir, 'a-pkg', 'package.json'), '{}');
    fs.mkdirSync(path.join(dir, 'py-pkg')); fs.writeFileSync(path.join(dir, 'py-pkg', 'requirements.txt'), '');
    for (const skipped of ['.cache', '_templates', 'node_modules']) fs.mkdirSync(path.join(dir, skipped));
    fs.writeFileSync(path.join(dir, 'a-file.txt'), '');
    assert.deepEqual(listPackageFolders(dir).sort(), ['a-pkg', 'py-pkg']);
    assert.equal(listPackageFolders(path.join(dir, 'nope')), null);
    // the real repository: the packages are found from ci-dashboard/test, the Python ones (no package.json) included
    const real = listPackageFolders(path.join(import.meta.dirname, '..', '..'));
    assert.ok(real.includes('ci-dashboard') && real.length > 20, 'the repository packages are found from ci-dashboard/test');
    assert.ok(real.includes('api-pytest') && real.includes('hcm-conversion-validation'), 'the Python packages count too');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('H1 one package reads "1 package", and zero matches still shows both counts', () => {
  const one = computeMetrics(runs, { packageFolders: ['api'] });
  assert.match(renderHtml(one, { repo: 'o/r', generatedAt: '2026-11-14T00:00:00Z' }), /across 2 CI jobs from 1 package[;.]/);
  const none = computeMetrics(runs, { packageFolders: [] });
  assert.match(renderHtml(none, { repo: 'o/r', generatedAt: '2026-11-14T00:00:00Z' }), /across 2 CI jobs from 0 packages[;.]/);
});

// The live page said 33 packages for 35 folders (2026-11-14) because the folder list asked for a
// package.json and the Python packages have none. The root README has one row per package folder
// (scripts/readme-totals.test.mjs), so the two counts are compared here.
test('H1 the folders counted as packages are the ones the root README lists', () => {
  const root = path.join(import.meta.dirname, '..', '..', '..');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const rows = readme.split(/\r?\n/).filter((l) => /^\| \[[^\]]+\]\(packages\//.test(l)).length;
  assert.equal(listPackageFolders(path.join(root, 'packages')).length, rows);
});

// The 2-second scan: a banner under the title, coloured tiles, a median line and a marked slow run, plain-English help.
const steady = (n, conclusion = 'success', seconds = 60) => run(n, `s${n}`, conclusion, [job('api', conclusion === 'success' ? 'success' : 'failure', 10), job('ui', 'success', 30)], seconds);
// The page without its style block, so a class name in the CSS is not mistaken for the mark on the chart.
const page = (rs, opts = {}) => renderHtml(computeMetrics(rs), { repo: 'o/r', generatedAt: '2026-12-22T18:11:51.240Z', ...opts }).split('</style>')[1];

test('the banner says how things stand in one line, and the colour is backed by words', () => {
  const healthy = page([steady(1), steady(2), steady(3)]);
  assert.match(healthy, /class="banner good"[^>]*>[^]*?<strong>Healthy:<\/strong> every package passed its latest run; 3\/3 main runs passed; 0 flaky[^]*?Updated 2026-12-22/);
  const failing = page([steady(1), steady(2, 'failure')]);
  assert.match(failing, /class="banner critical"[^>]*>[^]*?<strong>Needs attention:<\/strong> 1 package failing now \(api\); 1\/2 main runs passed \(#2 push failed\); 0 flaky/);
  assert.ok(healthy.indexOf('class="banner') > healthy.indexOf('<h1>') && healthy.indexOf('class="banner') < healthy.indexOf('class="lede"'));
});

test('the five tiles carry a colour and a badge in words', () => {
  const html = page([steady(1), steady(2), steady(3)]);
  assert.equal((html.match(/<div class="tile /g) || []).length, 5);
  assert.match(html, /<div class="tile good"><div class="label">Runs fully green<\/div><div class="value">100%<\/div><span class="badge">✓ 3\/3 passing<\/span>/);
  assert.match(html, /<div class="tile good"><div class="label"><span class="tip"[^>]*>Failing now<\/span><\/div><div class="value">0<\/div><span class="badge">✓ Stable<\/span>/);
  const bad = page([steady(1), steady(2, 'failure')]);
  assert.match(bad, /class="tile critical"><div class="label"><span class="tip"[^>]*>Failing now<\/span><\/div><div class="value">1<\/div><span class="badge">✕ 1 failing/, 'a failing package turns its tile red');
});

test('a run that took more than twice the median is marked with its numbers and no invented cause', () => {
  const html = page([steady(1), steady(2), steady(3), steady(4, 'success', 360), steady(5)]);
  assert.match(html, /class="slow-ring"/);
  assert.match(html, /Run #4: 6 min, 6x the median/);
  assert.match(html, /class="tile warning"><div class="label">Median run time<\/div>[^]*?1 slow run/);
  assert.match(html, /class="median-line"/);
  assert.doesNotMatch(page([steady(1), steady(2), steady(3)]), /slow-ring/, 'no outlier, no mark');
  assert.doesNotMatch(html, /dependency install|because|caused by/i);
});

test('the pass-rate card replaces the flat line chart, with a dot for every run', () => {
  const html = page([steady(1), steady(2, 'failure'), steady(3)]);
  assert.doesNotMatch(html, /Jobs passed per run/);
  assert.match(html, /<h2 id="pass-h">Job pass rate<\/h2>/);
  assert.equal((html.match(/<i class="[^"]*" title="Run #\d/g) || []).length, 3);
  assert.match(html, /<i class="critical" title="Run #2/);
});

test('p90 and flaky are explained in plain words, and the spelling is North American', () => {
  const html = page([steady(1), steady(2)]);
  assert.match(html, /class="tip info" tabindex="0" data-tip="90% of runs finish faster than this\.">p90</);
  assert.match(html, /class="tip info" tabindex="0" data-tip="Failed, then passed on a re-run or on the same commit, on any branch\.">Flaky</);
  assert.match(html, /data-tip="Failed earlier in these \d+ runs and has passed since\.">Recovered</);
  assert.doesNotMatch(html, /How to read this/, 'the long paragraphs became short captions with an info mark');
  assert.match(html, /data-tip="90% of runs finish faster than this\."/);
  assert.match(html, /data-tip="Failed, then passed on a re-run or on the same commit, on any branch\."/);
  for (const file of ['render.js', 'monitoring.js', 'reports.js', '../README.md']) {
    assert.doesNotMatch(fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), /analys(e|ed|ing)\b/i, `${file} uses a British spelling`);
  }
});

test('the theme button sits at the end of the top bar, and the run-by-run drawer shows its count', () => {
  const html = page([steady(1), steady(2), steady(3)]);
  assert.match(html, /<h1>CI Dashboard<\/h1><\/div>/, 'the title stands alone now');
  assert.match(html, /GitHub Actions <span aria-hidden="true">↗<\/span><\/a><\/div>\s*<button type="button" id="theme"/);
  assert.match(html, /Show run-by-run data <span class="count">3 runs<\/span>/);
  assert.match(renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' }), /--page: #0e1013; --surface-1: #15181d;/);
});

test('every table collapses to labelled cards on a phone, so nothing scrolls sideways', () => {
  const html = page([steady(1), steady(2)]);
  assert.equal((html.match(/<table class="stack"[^>]*>/g) || []).length, 2);
  assert.match(html, /<td class="num" data-label="p90"[^>]*>/);
  assert.match(renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' }), /@media \(max-width: 720px\)[^]*?table\.stack td::before \{ content: attr\(data-label\)/);
});

test('a time is shown for people, not as raw ISO text', () => {
  assert.equal(stamp('2026-12-22T18:11:51.240Z'), 'Dec 22, 2026 · 18:11 UTC');
  assert.equal(stamp('2026-01-05T09:03:00Z'), 'Jan 5, 2026 · 09:03 UTC');
  assert.equal(stamp(undefined), 'unknown');
  assert.equal(stamp('not a time'), 'not a time');
});

test('review fixes: every slow run is counted, a run with no job data is not a dip, and the saved theme is set before the first paint', () => {
  const many = [steady(1), steady(2), steady(3), steady(4), steady(5), steady(6, 'success', 400), steady(7, 'success', 410), steady(8, 'success', 420), steady(9, 'success', 430), steady(10, 'success', 440)];
  const html = page(many);
  assert.match(html, /5 slow runs \(over 2x median\)/);
  assert.equal((html.match(/class="slow-ring"/g) || []).length, 3, 'the chart marks only the three slowest');
  const m = computeMetrics([steady(1), steady(2)]);
  m.trend[1].jobPassPct = null;
  const out = renderHtml(m, { repo: 'o/r', generatedAt: '' });
  assert.match(out, /<i class="" title="Run #2/);
  const head = out.split('</head>')[0];
  assert.match(head, /localStorage\.getItem\('ci-theme'\)/);
  assert.match(out, /id="theme"[^>]*hidden>/);
});

test('packages can be searched and filtered, and the toolbar stays hidden until the script runs', () => {
  const html = page([steady(1), steady(2, 'failure')]);
  assert.match(html, /<div class="tools" id="tools" hidden>/);
  assert.match(html, /<input type="search" id="q" placeholder="Search packages" aria-label="Search packages"/);
  for (const k of ['all', 'slowest', 'failing', 'flaky', 'recovered']) assert.match(html, new RegExp(`data-f="${k}" aria-pressed="${k === 'all'}"`));
  assert.match(html, /<tr data-name="api" data-group="failing"/);
  assert.match(html, /<tr data-name="ui" data-group="stable"/);
  assert.match(html, /<p class="none" id="none" hidden>No packages match/);
});

test('pill counts match the rows, and Slowest marks at most five packages', () => {
  const html = page([steady(1), steady(2, 'failure')]);
  assert.match(html, /data-f="all"[^>]*>All<span class="n">2<\/span>/);
  assert.match(html, /data-f="failing"[^>]*>Failing<span class="n">1<\/span>/);
  assert.match(html, /data-f="recovered"[^>]*>Recovered<span class="n">0<\/span>/);
  assert.ok((html.match(/data-slow="1"/g) || []).length <= 5);
});

test('every column header sorts, with a value to sort on in each cell', () => {
  const html = page([steady(1), steady(2)]);
  const heads = html.match(/<th[^>]*data-sort="(num|text)"/g) || [];
  assert.equal(heads.length, 7 + 6, 'seven package columns and six run columns');
  assert.match(html, /<td class="num" data-label="Median" data-v="\d+/);
  assert.match(html, /<tr id="run-1"><td data-v="1">#1<\/td>/);
  assert.match(html, /aria-label="Sort packages"/);
  assert.match(renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' }), /th\[aria-sort=descending\] button::after/);
});

test('a point on Run duration to its run row', () => {
  const html = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(html, /function openRun\(label\)/);
  assert.match(html, /const pick = \(i\) => openRun\(pts\[i\]\.label\)/);
  assert.match(html, /getElementById\('run-' \+/);
  assert.match(html, /tr\.closest\('details'\)\.open = true/);
  assert.match(html, /\.bar-row\[data-name\] \{ cursor: pointer; \}/);
});

test('review fixes: text columns carry sort values, hidden really hides, dates sort as numbers', () => {
  const html = page([steady(1), steady(2)]);
  assert.match(html, /<td data-label="Trigger" data-v="push">push<\/td><td data-label="Result" data-v="success"><span class="status good">/);
  assert.match(html, /<th data-sort="num">Last failure<\/th>/);
  assert.match(html, /<tr data-name="api"[^>]*data-i|data-v="api"/);
  const full = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  // A rule with display:flex or grid beats the browser's [hidden], so hidden must win on purpose (phone cards too).
  assert.match(full, /\[hidden\] \{ display: none !important; \}/);
  assert.match(full, /b\.title = tip\.dataset\.tip/, 'the p90 hint moves onto the sort button, not a second tab stop inside it');
});

test('truth fixes: the page says what Failing now counts, even when an earlier run failed', () => {
  // Run 2 failed, run 3 passed: nothing is failing now, but the page must not hide run 2.
  const html = page([steady(1), steady(2, 'failure'), steady(3)]);
  assert.match(html, /<strong>Healthy:<\/strong> every package passed its latest run; 2\/3 main runs passed \(#2 push failed, since recovered\); 0 flaky/);
  assert.match(html, /data-tip="Packages whose latest run on main failed\. A run that failed earlier and has since passed does not count here; it shows as a red mark on Run duration and in the run list\."/);
  assert.match(html, /<p class="dots-key"><span><i><\/i> passed<\/span><span><i class="warning"><\/i> some jobs failed<\/span><span><i class="critical"><\/i> run failed<\/span><\/p>/);
  assert.match(html, /One dot per run, oldest first\./);
  assert.match(html, /<i class="critical" title="Run #2 /, 'the red dot is for the failed run, and the key says so');
});

test('a failed run is marked on Run duration, and not marked when every run passed', () => {
  const html = page([steady(1), steady(2, 'failure'), steady(3)]);
  assert.equal((html.match(/<g class="fail-mark">/g) || []).length, 1);
  assert.match(html, /<text class="fail-lbl"[^>]*>Run #2 failed<\/text>/);
  assert.doesNotMatch(page([steady(1), steady(2), steady(3)]), /fail-mark/);
  const full = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(full, /\.fail-mark circle \{ fill: var\(--critical\)/);
  assert.match(full, /'Run ' \+ p\.label \+ ' · ' \+ p\.event \+ ' · ' \+ p\.pass \+ ' of jobs passed · ' \+ p\.date \+ \(p\.note \|\| ''\)/, 'hover and arrow keys also say failed');
});

test('wide screens get more room, and the by-package bars stay one full-width column', () => {
  const full = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(full, /\.wrap \{ max-width: 1440px; margin: 0 auto; padding: 24px 24px 0; \}/);
  assert.doesNotMatch(full, /\.bars \{ display: block; columns: 2/, 'one column, as in the mockup: rank 1, 2, 3 read straight down');
  assert.match(full, /\.p90m \{ color: var\(--text-muted\)/);
});

test('review fixes: a cancelled run is not called failed, and the banner never contradicts the latest run', () => {
  // The metrics keep only passed and failed runs today, so feed the page a cancelled one directly.
  const m = computeMetrics([steady(1), steady(2), steady(3)]);
  m.trend[1].conclusion = 'cancelled';
  const cancelled = renderHtml(m, { repo: 'o/r', generatedAt: '2026-12-22T18:11:51.240Z' }).split('</style>')[1];
  assert.match(cancelled, /#2 push cancelled, since recovered/);
  assert.match(cancelled, /<text class="fail-lbl"[^>]*>Run #2 cancelled<\/text>/);
  assert.doesNotMatch(cancelled, /#2 push failed/);
  // The latest run did not pass but no package job failed (for example a setup job): say so, never "every package passed".
  const odd = page([steady(1), run(2, 's2', 'failure', [job('api', 'success'), job('ui', 'success')])]);
  assert.match(odd, /no package failed its latest run, but the latest run \(#2\) failed/);
  assert.doesNotMatch(odd, /every package passed its latest run/);
});

test('review fixes: a failed run that is also slow has one label, and one with no timing still gets a mark', () => {
  const html = page([steady(1), steady(2), steady(3), run(4, 's4', 'failure', [job('api', 'failure'), job('ui', 'success')], 600), steady(5)]);
  assert.equal((html.match(/<text class="fail-lbl"/g) || []).length, 1);
  assert.match(html, /<text class="fail-lbl"[^>]*>Run #4 failed, \d+(\.\d+)?x the median<\/text>/);
  assert.doesNotMatch(html, /<text class="slow-lbl"[^>]*>Run #4:/, 'no second label at the same point');
  const noTime = page([steady(1), { ...steady(2, 'failure'), seconds: null }, steady(3)]);
  assert.equal((noTime.match(/<g class="fail-mark">/g) || []).length, 1, 'the banner names it, so the chart marks it too');
});

// A package list long enough to need the top 8 and the 12-row pages.
const many = (n, slowOne = true) => [
  run(1, 'm1', 'success', Array.from({ length: n }, (_, i) => job(`pkg-${String(i + 1).padStart(2, '0')}`, 'success', 10 + i * 5))),
  run(2, 'm2', 'success', Array.from({ length: n }, (_, i) => job(`pkg-${String(i + 1).padStart(2, '0')}`, 'success', 10 + i * 5 + (slowOne && i === 3 ? 200 : 0)))),
  run(3, 'm3', 'success', Array.from({ length: n }, (_, i) => job(`pkg-${String(i + 1).padStart(2, '0')}`, 'success', 10 + i * 5))),
];

test('B: Median job time by package starts as a top 8, with a sort menu and a Show all button', () => {
  const html = page(many(14));
  assert.match(html, /<div class="bar-tools" id="bar-tools" hidden>/, 'hidden until the script runs: without it every bar is shown, in rank order');
  for (const v of ['med', 'p90', 'gap', 'var']) assert.match(html, new RegExp(`<option value="${v}">`));
  assert.match(html, /Slowest median<\/option><option value="p90">Highest p90<\/option><option value="gap">Highest p90 spread<\/option><option value="var">Most variable/);
  assert.match(html, /id="barmore" aria-expanded="false">Show all 14</);
  assert.equal((html.match(/class="bar-row"/g) || []).length, 14, 'every bar is in the page; the script folds it');
  assert.match(html, /r\.hidden = !allBars && i >= 8/);
  assert.match(html, /<input type="search" id="bq"/);
  assert.match(html, /Slowest first, 8 at a time with Show all for the rest/);
  assert.match(page([steady(1), steady(2)]), /<p class="sub">Slowest first; hover or focus a bar/, 'a short list says nothing about folding');
  // A short list needs no button.
  assert.match(page([steady(1), steady(2)]), /id="barmore"[^>]*hidden>/);
});

test('B: every bar carries the numbers each sort needs, and the gap and ratio are right', () => {
  const html = page(many(5));
  // pkg-04: median 25s, p90 225s (one run 200s slower) -> gap 200s, 9x.
  const row = html.match(/<div class="bar-row"[^>]*data-name="pkg-04"[^>]*>/)[0];
  assert.match(row, /data-m-med="25" data-m-p90="225" data-m-gap="200" data-m-var="9"/);
  assert.match(row, /data-t-gap="\+3m 20s" data-t-var="9x"/);
  assert.match(html, /const NOTES = \{ med: [^}]*gap: 'Bar length is p90 minus median[^}]*var: 'Bar length is p90 divided by median/);
});

test('B: a Needs attention strip counts what to look at, and each pill filters the Packages table', () => {
  const html = page([steady(1), steady(2, 'failure')]);
  assert.match(html, /<div class="attn" id="attn" role="group" aria-label="Needs attention" hidden><span class="lead">Needs attention<\/span>/);
  assert.match(html, /class="critical" data-f="failing" data-n="1" aria-pressed="false">1 failing now</);
  for (const k of ['flaky', 'recovered', 'wide']) assert.match(html, new RegExp(`data-f="${k}" data-n="\\d+" aria-pressed="false"`));
  assert.match(html, /filter === 'wide' \? r\.dataset\.wide === '1'/);
  assert.match(html, /setFilter\(filter === b\.dataset\.f \? 'all' : b\.dataset\.f\)/, 'pressing a pill again clears it');
  assert.match(html, /<section class="card wide" id="packages">/);
  // Nothing wrong: it says so, and every count is zero and muted.
  const calm = page([steady(1), steady(2)]);
  assert.match(calm, /<span class="lead">Nothing needs attention<\/span>/);
  assert.equal((calm.match(/data-n="0"/g) || []).length, 4);
});

test('B: a wide p90 means the slowest 1 run in 10 takes over twice the median', () => {
  const html = page(many(5));
  assert.match(html, /<tr data-name="pkg-04"[^>]*data-wide="1"/);
  assert.doesNotMatch(html, /<tr data-name="pkg-01"[^>]*data-wide/);
  assert.match(html, /data-f="wide" data-n="1"/);
  assert.match(html, /data-f="wide" aria-pressed="false">Wide p90<span class="n">1<\/span>/);
  assert.equal((page(many(5, false)).match(/data-wide="1"/g) || []).length, 0);
});

test('B: the Packages table shows 12 rows and one button for the rest', () => {
  const html = page(many(20));
  assert.match(html, /const PAGE = 12/);
  assert.match(html, /r\.hidden = !ok \|\| \(!expanded && n > PAGE\)/);
  assert.match(html, /<button type="button" class="more" id="pkmore" aria-expanded="false" hidden><\/button>/);
  assert.equal((html.match(/<tr data-name="pkg-/g) || []).length, 20, 'every row is in the page; no script means no folding');
  // Sorting and the bar jump must re-apply the page limit.
  assert.match(html, /if \(table === pkgs\) apply\(\);/);
  assert.match(html, /q\.value = ''; setFilter\('all'\); expanded = true; apply\(\);/);
});

test('B: run-by-run has a Failures only toggle, and a point on Run duration still opens its row', () => {
  const html = page([steady(1), steady(2, 'failure'), steady(3)]);
  assert.match(html, /<label class="fonly" id="fonlyl" title="Every run that did not pass, cancelled ones included" hidden><input type="checkbox" id="fonly"> Failures only <span class="count">1<\/span><\/label>/);
  assert.match(html, /r\.hidden = fonly\.checked && r\.cells\[3\]\.dataset\.v === 'success'/);
  assert.match(html, /if \(tr\.hidden\) \{ fonly\.checked = false; applyRuns\(\); \}/, 'jumping to a passed run switches the filter off');
});

test('B: long paragraphs became one-line captions with info marks, and the Packages caption fits one line', () => {
  const html = page([steady(1), steady(2)]);
  const sub = html.match(/<section class="card wide" id="packages">\s*<h2>Packages<\/h2>\s*<p class="sub">([^<]*(?:<code>[^<]*<\/code>[^<]*)*)<\/p>/)[1];
  assert.ok(sub.replace(/<[^>]+>/g, '').length < 140, 'one short line, not a paragraph');
  assert.equal((html.match(/class="tip info"/g) || []).length, 5, 'p90, Flaky, Recovered, Failing and Wide p90');
  assert.match(renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' }), /\.info::before \{ content: 'i'/);
});

test('B: a p90 only 1.5x the median is not wide, and exactly 2x is not either', () => {
  const at = (n, a, b) => run(n, `w${n}`, 'success', [job('mild', 'success', a), job('edge', 'success', b)]);
  const html = page([at(1, 100, 100), at(2, 100, 100), at(3, 150, 200)]);
  assert.doesNotMatch(html, /data-name="mild"[^>]*data-wide/, 'median 100, p90 150');
  assert.doesNotMatch(html, /data-name="edge"[^>]*data-wide/, 'median 100, p90 200: "more than twice" means over 2x');
  assert.match(html, /data-f="wide" data-n="0"/);
});

test('C: the address keeps the view: status, search, sort, bars, failures only and the open package', () => {
  const html = page([steady(1), steady(2, 'failure')]);
  for (const key of ['status', 'q', 'sort', 'bars', 'barq', 'barf', 'failures', 'pkg']) assert.match(html, new RegExp(`p\\.set\\('${key}'`), `${key} is written to the address`);
  for (const key of ['status', 'sort', 'bars', 'barf', 'barq', 'failures', 'pkg', 'q']) assert.match(html, new RegExp(`params\\.get\\('${key}'\\)`), `${key} is read back`);
  assert.match(html, /history\.replaceState\(null, '', location\.pathname/, 'replaceState, so Back does not step through every click');
  assert.match(html, /if \(!ready\) return;/, 'nothing is written while the page is still being set up');
  assert.match(html, /try \{ history\.replaceState[^]*?catch/, 'a page that cannot change its address still works');
  assert.match(html, /location\.hash\)/, 'a #fragment is kept');
  assert.match(html, /const p = new URLSearchParams\(location\.search\);\s*\['status', 'q', 'sort', 'bars', 'barq', 'barf', 'failures', 'pkg'\]\.forEach\(\(k\) => p\.delete\(k\)\)/, 'a utm_source on the link is not thrown away');
  assert.match(html, /opener = from \|\| r\.cells\[0\]\.querySelector\('\.namebtn'\)/, 'a shared link that opens a package still hands focus back');
});

test('C: the sort key in the address names the same column as the header it came from', () => {
  const html = page([steady(1), steady(2)]);
  const keys = html.match(/const SORTKEYS = \[([^\]]*)\]/)[1].split(',').map((k) => k.trim().replace(/'/g, ''));
  const heads = [...html.match(/<table class="stack" id="pkgs">[^]*?<\/thead>/)[0].matchAll(/<th[^>]*>(?:<span[^>]*>)?([^<]+)</g)].map((m) => m[1].toLowerCase().replace(/[^a-z0-9]/g, ''));
  assert.equal(keys.length, heads.length);
  keys.forEach((k, i) => assert.ok(heads[i].startsWith(k), `column ${i} is "${heads[i]}" but the address calls it "${k}"`));
  assert.deepEqual(html.match(/const STATUSES = \[([^\]]*)\]/)[1].split(',').map((k) => k.trim().replace(/'/g, '')), ['all', 'slowest', 'failing', 'flaky', 'recovered', 'wide'], 'the same filters as the pills');
});

test('C: a made-up address is ignored, never trusted', () => {
  const html = page([steady(1), steady(2)]);
  assert.match(html, /if \(STATUSES\.includes\(st\)\) setFilter\(st\)/);
  assert.match(html, /Object\.hasOwn\(NOTES, bs \?\? ''\)/, 'bars=constructor must not reach the sort');
  assert.match(html, /params\.get\('q'\)\.slice\(0, 80\)/, 'a very long search is cut');
  assert.match(html, /BARFILTERS\.includes\(bf\)/, 'barf=anything is ignored');
  assert.match(html, /params\.get\('barq'\)\.slice\(0, 80\)/);
  assert.match(html, /if \(soCol >= 0\) sortBy/, 'an unknown sort column is ignored');
  assert.match(html, /const r = pkgRows\(\)\.find\(\(x\) => x\.dataset\.name === name\);\s*if \(!r\) return;/, 'pkg=nope opens nothing');
  assert.doesNotMatch(html, /innerHTML = [^;]*params/, 'nothing from the address is put in as markup');
});

test('C: a package name opens a native dialog drawer with its numbers, and Escape or Close brings the focus back', () => {
  const html = page([steady(1), steady(2, 'failure')]);
  assert.match(html, /<dialog class="drawer" id="drawer" aria-labelledby="dr-h">/);
  assert.match(html, /<dialog class="drawer"[^]*<\/dialog>\s*<button[^>]*id="totop"[^]*?<\/button>\s*<\/div>\s*<script>/, 'inside the page wrapper, so the colours follow the theme');
  assert.match(html, /b\.className = 'namebtn'/);
  assert.match(html, /drawer\.showModal\(\)/, 'a modal dialog: Escape closes it and focus stays inside');
  for (const [label, cell] of [['Status', 5], ['Pass rate', 1], ['Results', 2], ['Median job time', 3], ['p90', 4], ['Last failure', 6]]) assert.ok(html.includes(`['${label}', c[${cell}].`), `${label} comes from column ${cell}`);
  assert.match(html, /opener\.focus\(\)/, 'focus goes back to the name that opened it');
  assert.match(html, /e\.target !== drawer\) return/, 'only a click on the backdrop closes it');
  assert.match(html, /dr-note/);
  const css = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(css, /dialog\.drawer \{ margin: 0 0 0 auto; height: 100%;[^}]*width: min\(380px, 100%\)/, 'a panel on the right, full width on a phone');
  assert.match(css, /\.namebtn:focus-visible/);
});

test('D: a sticky top bar names where you are and carries the links and the theme button', () => {
  const html = page([steady(1), steady(2)], { reportsHref: 'reports/', tracesHref: 'reports/langfuse-traces/index.html' });
  assert.match(html, /<header class="topbar">\s*<div class="topbar-in">\s*<nav class="crumbs" aria-label="You are here"><strong class="crumb-author">o<\/strong>[^]*?<span>r<\/span>[^]*?<span aria-current="page">CI Dashboard<\/span><\/nav>/);
  assert.match(html, /<a href="https:\/\/github\.com\/o\/r\/actions" target="_blank" rel="noopener">GitHub Actions /);
  assert.ok(html.indexOf('<header class="topbar">') < html.indexOf('<div class="wrap">'), 'the bar is above the page, not inside its column');
  const css = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(css, /\.topbar \{ position: sticky; top: 0; z-index: 40; background: color-mix\(in srgb, var\(--page\) 90%, transparent\);[^}]*backdrop-filter: blur\(10px\);[^}]*border-bottom: 1px solid var\(--grid\)/);
  assert.match(css, /\.topbar-in \{ max-width: 1440px;/);
  const bare = page([steady(1)]);
  assert.doesNotMatch(bare, /Test reports|Langfuse traces/, 'a link to a page that was not published is not shown');
});

test('D: the breadcrumb names the repository owner unless the build says otherwise, and the offsets follow the real bar height', () => {
  assert.match(page([steady(1)]), /<strong class="crumb-author">o<\/strong>/, 'o/r: the owner is o, not a made-up name');
  assert.match(page([steady(1)], { author: 'Iqrar Rizvi' }), /<strong class="crumb-author">Iqrar Rizvi<\/strong>/);
  assert.match(page([steady(1)], { author: '<b>x</b>' }), /crumb-author">&lt;b&gt;x&lt;\/b&gt;</, 'escaped');
  const html = page([steady(1)]);
  assert.match(html, /root\.style\.setProperty\('--bar-h', navH\(\) \+ 44 \+ 'px'\)/);
  assert.match(html, /rootMargin: '-' \+ navH\(\) \+ 'px 0px 0px 0px'/);
  assert.match(html, /new ResizeObserver\(watchTiles\)/, 'a rotated phone or a wrapped bar is measured again');
  assert.match(renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' }), /scroll-margin-top: calc\(var\(--bar-h, 96px\) \+ 16px\)/);
});

test('D: a compact summary slides into the bar once the tiles have scrolled away', () => {
  const html = page([steady(1), steady(2, 'failure'), steady(3)]);
  assert.match(html, /<div class="sumbar" id="sumbar" aria-hidden="true">/);
  const bar = html.match(/<div class="sumbar"[^]*?<\/header>/)[0];
  for (const part of [/Healthy|Watch|Needs attention/, /3 runs/, /% green/, /min median/, /\d+ failing/, /\d+ flaky/]) assert.match(bar, part);
  assert.match(html, /new IntersectionObserver\(/);
  assert.match(html, /!e\.isIntersecting && e\.boundingClientRect\.bottom < 0/, 'on only when the tiles are above the screen, not when they are below it');
  assert.match(html, /sumbar\.setAttribute\('aria-hidden', String\(!on\)\)/);
  const css = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(css, /\.sumbar \{ max-height: 0; opacity: 0; overflow: hidden; visibility: hidden;/, 'collapsed without the script');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.sumbar, \.sumbar\.on \{ transition: none; \} \}/);
  assert.match(css, /scroll-margin-top: calc\(var\(--bar-h, 96px\) \+ 16px\)/, 'a jump to a row stops below the bar, not under it');
});

test('D: the page uses Roboto from a file shipped beside it, with its licence', async () => {
  const css = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(css, /@font-face \{ font-family: "Roboto"; font-style: normal; font-weight: 100 900; font-display: swap; src: url\(fonts\/roboto\.woff2\) format\("woff2"\); \}/);
  assert.match(css, /font-family: "Roboto", system-ui/);
  assert.doesNotMatch(css, /fonts\.googleapis|fonts\.gstatic|<link[^>]*font/i, 'no request to a font service');
  const { copyFonts, FONT_FILES } = await import('../src/fonts.js');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-fonts-'));
  const dir = copyFonts(out);
  assert.deepEqual(FONT_FILES, ['roboto.woff2', 'OFL-Roboto.txt']);
  for (const name of FONT_FILES) assert.ok(fs.statSync(path.join(dir, name)).size > 1000, name + ' is copied');
  assert.equal(fs.readFileSync(path.join(dir, 'roboto.woff2')).subarray(0, 4).toString(), 'wOF2', 'a real woff2 file');
  assert.match(fs.readFileSync(path.join(dir, 'OFL-Roboto.txt'), 'utf8'), /SIL OPEN FONT LICENSE/);
});

test('D: the report pages find the font from where they sit', async () => {
  const { pageStyle } = await import('../src/render.js');
  assert.match(pageStyle('../fonts/'), /url\(\.\.\/fonts\/roboto\.woff2\)/);
  const { renderReportsPage } = await import('../src/reports.js');
  const rows = [{ name: 'regression', entry: 'index.html', result: 'success', redactions: 0, withheld: null }];
  assert.match(renderReportsPage(rows, { repo: 'o/r', run: null, generatedAt: '' }), /url\(\.\.\/fonts\/roboto\.woff2\)/, 'reports/index.html sits one folder below the fonts');
  // The traceability page carries its own copy, so it works inside the site and when built on its own.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-trace-'));
  const planFile = path.join(dir, 'plan.md');
  fs.writeFileSync(planFile, '| Req | Risk | Cases |\n|---|---|---|\n');
  const { writeTraceability } = await import('../src/traceability.js');
  writeTraceability({ planFile, resultsFile: null, outDir: path.join(dir, 'out', 'traceability'), repo: 'o/r' });
  assert.match(fs.readFileSync(path.join(dir, 'out', 'traceability', 'index.html'), 'utf8'), /url\(fonts\/roboto\.woff2\)/);
  assert.ok(fs.existsSync(path.join(dir, 'out', 'traceability', 'fonts', 'roboto.woff2')), 'the font is next to the page');
});

test('D: links use a muted colour in both themes, not the browser blue', () => {
  const css = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(css, /--link: #3d5a73;/);
  assert.equal((css.match(/--link: #86b6c6;/g) || []).length, 2, 'dark by system setting and dark by the button');
  assert.match(css, /\na \{ color: var\(--link\);/);
});

test('D: on a phone the bar is two short lines: the crumb and the theme button, then the links', () => {
  const css = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(css, /@media \(max-width: 640px\) \{[^]*?\.crumb-author, \.sum-opt \{ display: none; \}[^]*?\.toplinks \{ order: 3; flex-basis: 100%;/);
  const html = page([steady(1)]);
  assert.match(html, /<strong class="crumb-author">o<\/strong>/);
  assert.equal((html.match(/class="sum-opt"/g) || []).length, 2, 'runs and median drop out of the strip on a phone so it stays on one line');
});

test('E: metrics keep each package last results and its last failed run, for the sparkline and the run link', () => {
  const m = computeMetrics([steady(1), steady(2, 'failure'), steady(3)]);
  const api = m.packages.find((p) => p.name === 'api');
  assert.deepEqual(api.history.map((h) => [h.run, h.passed]), [[1, true], [2, false], [3, true]]);
  assert.equal(api.lastFailureRun.number, 2);
  assert.ok(api.lastFailureRun.id);
  const ui = m.packages.find((p) => p.name === 'ui');
  assert.equal(ui.history.length, 3);
  assert.equal(computeMetrics([steady(1)]).packages[0].lastFailureRun, null, 'no failure, no link');
  const long = computeMetrics(Array.from({ length: 30 }, (_, i) => steady(i + 1)));
  assert.equal(long.packages[0].history.length, 20, 'only the last 20 are kept');
  assert.equal(long.packages[0].history.at(-1).run, 30);
});

test('E: the bars get a toolbar with search, filter pills with counts, sort and Show all', () => {
  const html = page(many(14));
  const tools = html.match(/<div class="bar-tools" id="bar-tools" hidden>[^]*?<p class="none" id="barnone" hidden>/)[0];
  assert.match(tools, /<input type="search" id="bq" placeholder="Search packages\.\.\."/);
  for (const k of ['all', 'slow', 'fast', 'recovered', 'wide']) assert.match(tools, new RegExp(`data-bf="${k}" aria-pressed="${k === 'all'}"`));
  assert.match(tools, /data-bf="all" aria-pressed="true">All<span class="n">14<\/span>/);
  assert.match(tools, /Slowest &gt; 1m/);
  assert.match(tools, /Fastest &lt; 30s/);
  assert.match(tools, /<label>Sort by <select id="barsel"/);
  assert.match(tools, /id="barmore"/);
  // The pill counts match the rows they filter: one package here is slow (median over a minute).
  const slow = Number(tools.match(/data-bf="slow"[^>]*>[^<]*<span class="n">(\d+)/)[1]);
  const rows = [...html.matchAll(/<div class="bar-row"[^>]*data-m-med="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(slow, rows.filter((v) => v > 60).length);
  const fast = Number(tools.match(/data-bf="fast"[^>]*>[^<]*<span class="n">(\d+)/)[1]);
  assert.equal(fast, rows.filter((v) => v < 30).length);
});

test('E: each bar shows its exact time and a muted p90, and the bar leaves room for the label', () => {
  const html = page(many(5));
  const row = html.match(/<div class="bar-row"[^>]*data-name="pkg-04"[^]*?<\/div>/)[0];
  assert.match(row, /data-group="[a-z]+"/);
  assert.match(row, /<span class="value">25s<\/span><span class="p90m">\(p90 3m 45s\)<\/span>/);
  const widths = [...html.matchAll(/<span class="bar" style="width:([\d.]+)%/g)].map((m) => Number(m[1]));
  assert.equal(widths.length, 5);
  assert.ok(Math.max(...widths) <= 78 && Math.max(...widths) > 40, 'the scale tops out at 78% so a label fits beside the longest bar');
  assert.match(html, /\* 78\)\.toFixed\(1\) \+ '%'/, 'the script rescales to the same 78%');
  assert.match(html, /m === 'p90' \? '\(median ' \+ r\.dataset\.tMed/, 'sorted by p90, the muted part shows the median instead');
  assert.doesNotMatch(renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' }), /columns: 2/);
});

test('E: the search and the pills decide which bars show, then the top 8 of those', () => {
  const html = page(many(14));
  assert.match(html, /r\.dataset\.name\.toLowerCase\(\)\.includes\(term\)/);
  assert.match(html, /barFilter === 'slow' \? med > 60 :/);
  assert.match(html, /barFilter === 'fast' \? med >= 0 && med < 30/);
  assert.match(html, /barFilter === 'recovered' \? r\.dataset\.group === 'recovered'/);
  assert.match(html, /r\.dataset\.wide === '1'/);
  assert.match(html, /barnone\.hidden = match\.length > 0/, 'nothing matching says so');
  assert.match(html, /barmore\.hidden = match\.length <= 8/, 'the button follows the matches, not the total');
  assert.match(html, /'Show all ' \+ match\.length/);
  assert.match(html, /bq\.addEventListener\('input', \(\) => \{ allBars = false; paintBars\(\); \}\)/, 'a new search starts folded again');
  assert.match(html, /<p class="none" id="barnone" hidden>No packages match\./);
});

test('E: every run dot carries what its tooltip says, opens its run, and works from the keyboard', () => {
  const html = page([steady(1), steady(2, 'failure'), steady(3)]);
  assert.match(html, /<i class="critical" title="Run #2 [^"]*" data-run="#2" data-event="push" data-pct="[^"]*" data-min="[^"]*" data-date="[^"]*"><\/i>/);
  assert.match(html, /<div class="dots" id="dots" tabindex="0" role="img"/);
  assert.match(html, /d\.removeAttribute\('title'\)/, 'the floating tooltip replaces the browser one, which would show twice');
  assert.match(html, /d\.addEventListener\('click', \(\) => openRun\(d\.dataset\.run\)\)/);
  assert.match(html, /e\.key === 'ArrowLeft'[^]*e\.key === 'ArrowRight'[^]*e\.key === 'Enter'/);
  const full = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(full, /\.dots \{ position: relative;/, 'the tooltip is placed against the strip');
  // The Run duration chart tooltip names the trigger and the pass rate too.
  assert.match(html, /"event":"push"/);
  assert.match(html, /"pass":"[^"]*"/);
});

test('E: a bar or a table row opens the details panel, with a sparkline, the last failed run and a way to the table', () => {
  const html = page([steady(1), steady(2, 'failure'), steady(3)]);
  assert.match(html, /bars\.forEach\(\(row\) => \{\s*row\.addEventListener\('click', \(\) => openDrawer\(row\.dataset\.name, row\)\)/);
  assert.match(html, /r\.addEventListener\('click', \(e\) => \{ if \(!e\.target\.closest\('\.namebtn'\)\) openDrawer/, 'the name button keeps its own click');
  assert.match(html, /<div class="dr-spark" id="dr-spark"><\/div>/);
  assert.match(html, /id="dr-show">Show in the table</);
  assert.match(html, /'https:\/\/github\.com\/' \+ encodeURI\(data\.repo\) \+ '\/actions\/runs\/' \+ Number\(info\.lf\.id\)/, 'the link is built from numbers and the repo only');
  assert.match(html, /a\.rel = 'noopener'/);
  const data = JSON.parse(html.match(/const data = (\{[^\n]*\});/)[1]);
  assert.equal(data.repo, 'o/r');
  assert.equal(data.pkgs.api.lf.number, 2);
  assert.equal(data.pkgs.api.h.length, 3);
  assert.equal(data.pkgs.ui.lf, null);
  const full = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(full, /\.sp-fail \{ fill: var\(--critical\)/);
  assert.match(full, /\.rowlink \{ cursor: pointer; \}|#pkgs tbody tr\.rowlink \{ cursor: pointer; \}/);
});

test('E: the bar search and filter are kept in the address and a made-up one is ignored', () => {
  const html = page([steady(1), steady(2)]);
  assert.match(html, /if \(bq\.value\.trim\(\)\) p\.set\('barq', bq\.value\.trim\(\)\)/);
  assert.match(html, /if \(barFilter !== 'all'\) p\.set\('barf', barFilter\)/);
  assert.match(html, /const BARFILTERS = \['all', 'slow', 'fast', 'recovered', 'wide'\]/);
});

test('E review fixes: Show in the table keeps the page on the row, a tap opens the run, counts follow the search', () => {
  const html = page([steady(1), steady(2, 'failure')]);
  assert.match(html, /opener = null;[^\n]*\n\s*drawer\.close\(\);/, 'focus is not handed back to the bar, which would scroll the page up again');
  assert.match(html, /if \(e\.pointerType === 'mouse'\) showDot\(i\)/, 'a tap goes to the run instead of showing a tooltip that vanishes');
  assert.match(html, /if \(k === 'Last failure'\) lastDd = dd;/, 'the run link sits beside the Last failure value, not whatever row is last');
  assert.match(html, /dd = lastDd;/);
  assert.match(html, /b\.querySelector\('\.n'\)\.textContent = bars\.filter\(\(r\) => barOk\(r, term\)\)\.length/, 'a pill count is what that pill would show for this search');
  assert.match(html, /runs with a recorded time; a red dot is a failed run/);
});

test('G: a run result is green, red or yellow, with an icon and words', () => {
  const html = page([steady(1), steady(2, 'failure'), steady(3)]);
  const cell = (n) => html.match(new RegExp(`<tr id="run-${n}">[^]*?<td data-label="Result"[^>]*>(.*?)</td>`))[1];
  assert.equal(cell(1), '<span class="status good"><span class="icon" aria-hidden="true">✓</span>success</span>');
  assert.equal(cell(2), '<span class="status critical"><span class="icon" aria-hidden="true">✕</span>failure</span>');
  // Passed, but a job failed in it: yellow, and the words say so.
  const m = computeMetrics([steady(1), steady(2)]);
  m.trend[1].jobPassPct = 50;
  const out = renderHtml(m, { repo: 'o/r', generatedAt: '' });
  assert.match(out, /<tr id="run-2">[^]*?<span class="status warning"><span class="icon" aria-hidden="true">!<\/span>success, some jobs failed<\/span>/);
  // Anything else (cancelled, timed out) is yellow too, not left plain.
  m.trend[0].conclusion = 'cancelled';
  assert.match(renderHtml(m, { repo: 'o/r', generatedAt: '' }), /<tr id="run-1">[^]*?<span class="status warning"><span class="icon" aria-hidden="true">!<\/span>cancelled<\/span>/);
  assert.match(html, /<td data-label="Result" data-v="failure">/, 'sorting still uses the plain word');
});

test('G: the dashboard has a Top button that appears after scrolling and returns to the top', () => {
  const full = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(full, /<button type="button" class="totop" id="totop" aria-label="Back to top" hidden><span aria-hidden="true">↑<\/span> Top<\/button>/);
  assert.match(full, /\.totop \{ position: fixed; right: 20px; bottom: 20px;/);
  assert.match(full, /\.totop\[hidden\] \{ display: none; \}/, 'hidden really hides: the rule above would otherwise win');
  assert.match(full, /top\.hidden = scrollY < Math\.max\(400, innerHeight \* 0\.6\)/, 'shown a screen down, not at the top');
  assert.match(full, /h\.focus\(\{ preventScroll: true \}\)/, 'focus follows to the heading, so a keyboard user is not left on a hidden button');
});

test('G review fixes: no focus ring on the heading after Top, room under the last row, shell does not import render', () => {
  const full = renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' });
  assert.match(full, /h1\[tabindex="-1"\]:focus \{ outline: none; \}/);
  assert.match(full, /min-height: 100vh; padding: 0 0 80px;/, 'the Top button never covers the last row');
  const shell = fs.readFileSync(new URL('../src/shell.js', import.meta.url), 'utf8');
  assert.doesNotMatch(shell, /from '\.\/render\.js'/, 'no import cycle between the shell and the page');
  assert.match(shell, /from '\.\/escape\.js'/);
});

test('G fix: the Top button sits inside the page wrapper on every page, so it gets the colours and the Roboto font', async () => {
  const { renderReportsPage } = await import('../src/reports.js');
  const pages = {
    dashboard: renderHtml(computeMetrics(runs), { repo: 'o/r', generatedAt: '' }),
    reports: renderReportsPage([], { repo: 'o/r', run: null, generatedAt: '' }),
  };
  for (const [name, html] of Object.entries(pages)) {
    assert.match(html, /<div class="viz-root">[^]*<button[^>]*id="totop"[^]*?<\/button>\s*<\/div>\s*<script>/, `${name}: the button is the last thing inside the wrapper, which defines the colours and the font`);
    assert.match(html, /\.totop \{ position: fixed;/, `${name}: the button style is on the page`);
  }
});

test('H: the dates say UTC, and links inside tables are quiet until hovered', async () => {
  const { renderReportsPage } = await import('../src/reports.js');
  const m = computeMetrics(runs);
  const dash = renderHtml(m, { repo: 'o/r', generatedAt: '2026-12-24T02:50:03Z' });
  assert.match(dash, /Updated 2026-12-24 UTC/, 'the banner names the zone');
  assert.match(dash, /Generated 2026-12-24 UTC\./);
  assert.doesNotMatch(dash, /(Updated|Generated) 2026-12-24(?! UTC)/, 'no bare date is left');
  assert.match(renderReportsPage([], { repo: 'o/r', run: null, generatedAt: '2026-12-24T02:50:03Z' }), /Generated 2026-12-24 UTC\./);
  assert.match(renderHtml(m, { repo: 'o/r', generatedAt: '' }), /Generated —\./, 'no date still reads as a dash, not "— UTC"');
  assert.match(dash, /td a, \.dr-list a \{ text-decoration-color: color-mix\(in srgb, currentColor 35%, transparent\); \}/, 'a faint underline stays, so colour is not the only cue');
  assert.doesNotMatch(dash, /td a[^{]*\{ text-decoration: none/, 'links in tables are never left without an underline');
  assert.match(renderHtml(m, { repo: 'o/r', generatedAt: 'unknown' }), /Generated —\./, 'text that is not a date is not shown as one');
  assert.match(dash, /td a:hover, td a:focus-visible[^}]*text-decoration-color: currentColor;/, 'hover and keyboard focus make it solid');
});
