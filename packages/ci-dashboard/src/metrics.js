import fs from 'fs';
import path from 'path';
// Turns normalized runs into the numbers the dashboard shows.

const COUNTED = new Set(['success', 'failure']);
// How many recent results per package go into metrics.json (about 50 bytes each).
const HISTORY = 20;

export function quantile(values, q) {
  const v = values.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  if (v.length === 0) return null;
  return v[Math.min(v.length - 1, Math.ceil(q * v.length) - 1)];
}

// A job whose only failed step is the dependency audit failed because an advisory was published, not because the job is
// unstable: the same commit that passed yesterday fails today with no code change (contract-testing-demo and
// postman-api-collection, 2026-10-31, counted as flaky for days). Such a failure is a real failure for the pass rate, but it
// is not flakiness.
const timeDependent =(job) => Array.isArray(job.failedSteps) && job.failedSteps.length > 0 && job.failedSteps.every((s) => /dependency audit/i.test(s));
const realFailure = (job) => job.conclusion === 'failure' && !timeDependent(job);

// The last attempt of each job in a run is its result.
function finalJobs(run) {
  const latest = new Map();
  for (const j of run.jobs) {
    if (!latest.has(j.name) || j.attempt > latest.get(j.name).attempt) latest.set(j.name, j);
  }
  return [...latest.values()];
}

// Pass rates, durations, last failures and the trend count runs on main only (pushes,
// the nightly run, manual runs on main): a failure on a feature branch is usually a
// change still being worked on, not something broken, and counting it made healthy
// packages read "Has failures". Flaky detection uses every run: a job that fails and
// then passes on the same commit is flaky whichever branch it ran on.
// A CI job is not always one package: qa-practice-api also runs as qa-practice-api-postgres and
// qa-practice-api-collector, banking-api as banking-api-ui, and some jobs (typecheck, playwright
// lint) belong to no package. The headline said "47 packages" for 47 jobs, and a reader who
// counted the folders found 35 (H1). A job belongs to the longest folder name it equals or starts
// with followed by a dash.
export function distinctPackages(jobNames, folders) {
  const longestFirst = [...folders].sort((a, b) => b.length - a.length);
  const found = new Set();
  for (const name of jobNames) {
    const match = longestFirst.find((f) => name === f || name.startsWith(`${f}-`));
    if (match) found.add(match);
  }
  return found.size;
}

/**
 * The package folders under a directory. Every folder counts, whatever the language: api-pytest and
 * hcm-conversion-validation are Python and have no package.json (the first version of this asked for
 * one and the live page said 33 packages for 35 folders). Hidden and underscore folders and
 * node_modules are not packages.
 */
export function listPackageFolders(dir) {
  if (!fs.existsSync(dir)) return null;
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !/^[._]/.test(d.name) && d.name !== 'node_modules')
    .map((d) => d.name);
}

export function computeMetrics(runsInput, { branch = 'main', packageFolders = null } = {}) {
  const all = [...runsInput].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const runs = all.filter((r) => r.branch === branch);
  const pkgs = new Map();
  const pkg = (name) => {
    if (!pkgs.has(name)) pkgs.set(name, { name, results: 0, passed: 0, durations: [], history: [], lastFailureRun: null, flakyRerun: 0, flakyCommit: 0, lastFailure: null, latest: null, latestAt: null });
    return pkgs.get(name);
  };

  for (const run of runs) {
    for (const j of finalJobs(run)) {
      if (!COUNTED.has(j.conclusion)) continue;
      const p = pkg(j.name);
      p.results += 1;
      if (j.conclusion === 'success') p.passed += 1;
      else { p.lastFailure = run.createdAt; p.lastFailureRun = { number: run.number, id: run.id }; }
      if (j.seconds !== null) p.durations.push(j.seconds);
      // The last results in order, for the sparkline in the package panel.
      p.history.push({ run: run.number, seconds: j.seconds, passed: j.conclusion === 'success' });
      // Runs are in date order, so this ends as the package's latest result on main:
      // what its status says now, while the pass rate keeps the history.
      p.latest = j.conclusion;
      p.latestAt = run.createdAt;
    }
  }

  for (const run of all) {
    // Flaky on re-run: an earlier attempt failed and the last one passed.
    for (const j of finalJobs(run)) {
      if (j.conclusion === 'success' && run.jobs.some((o) => o.name === j.name && o.attempt < j.attempt && realFailure(o))) {
        pkg(j.name).flakyRerun += 1;
      }
    }
  }

  // Flaky on the same commit: one run failed and another run of the same commit passed.
  const bySha = new Map();
  for (const run of all) {
    for (const j of finalJobs(run)) {
      if (!COUNTED.has(j.conclusion)) continue;
      const key = `${run.sha}|${j.name}`;
      if (j.conclusion === 'failure' && !realFailure(j)) continue;   // an audit-only failure is not a flaky outcome
      const s = bySha.get(key) ?? new Set();
      s.add(j.conclusion);
      bySha.set(key, s);
    }
  }
  for (const [key, outcomes] of bySha) {
    if (outcomes.has('success') && outcomes.has('failure')) pkg(key.split('|')[1]).flakyCommit += 1;
  }

  const packages = [...pkgs.values()]
    .map((p) => ({
      name: p.name,
      results: p.results,
      passRate: p.results ? Math.round((p.passed / p.results) * 1000) / 10 : null,
      medianSeconds: quantile(p.durations, 0.5),
      p90Seconds: quantile(p.durations, 0.9),
      flaky: p.flakyRerun + p.flakyCommit,
      lastFailure: p.lastFailure,
      lastFailureRun: p.lastFailureRun,
      history: p.history.slice(-HISTORY),
      latest: p.latest,
      latestAt: p.latestAt,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const completed = runs.filter((r) => COUNTED.has(r.conclusion));
  const trend = completed.map((r) => {
    const jobs = finalJobs(r).filter((j) => COUNTED.has(j.conclusion));
    return {
      number: r.number,
      createdAt: r.createdAt,
      event: r.event,
      conclusion: r.conclusion,
      jobPassPct: jobs.length ? Math.round((jobs.filter((j) => j.conclusion === 'success').length / jobs.length) * 1000) / 10 : null,
      minutes: r.seconds === null ? null : Math.round((r.seconds / 60) * 10) / 10,
    };
  });

  return {
    overall: {
      branch,
      runs: completed.length,
      // Runs on other branches, read for flaky jobs only.
      otherRuns: all.length - runs.length,
      runPassRate: completed.length ? Math.round((completed.filter((r) => r.conclusion === 'success').length / completed.length) * 1000) / 10 : null,
      medianRunMinutes: quantile(trend.map((t) => t.minutes), 0.5),
      flakyJobs: packages.reduce((n, p) => n + p.flaky, 0),
      failingNow: packages.filter((p) => p.latest === 'failure').length,
      // Jobs, one row each in the table. `packages` keeps its old meaning (the same number)
      // for anything that already reads it; `distinctPackages` is the number of folders.
      jobs: packages.length,
      packages: packages.length,
      distinctPackages: packageFolders ? distinctPackages(packages.map((p) => p.name), packageFolders) : null,
    },
    packages,
    trend,
  };
}
