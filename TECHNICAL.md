# QA Automation Platform: technical guide

[← Back to overview](README.md)

How the platform is built and run: the CI design, every workflow, how to run a package locally, the configuration that exists, and the problems seen so far. For what it is and what it has found, start with the [overview](README.md).

> **In 30 seconds**
> - **What:** 74 packages of QA work in one repo (API, browser, performance, accessibility, CI tooling), each runnable on its own.
> - **CI shape:** one job per package. A pull request runs 16 of the 65 live-site browser tests; main, nightly and manual runs run all of them ([`scripts/test-scope.mjs`](scripts/test-scope.mjs)).
> - **Flaky rule:** in CI a test that passes only on a retry fails the job, and new specs run 3 times before merge.
> - **After main:** the Dashboard publishes reports, Flaky tests keeps one issue per flaky test, CI health keeps one `ci-health` issue while anything is red.
> - **Where to look:** [CI workflows](#ci-workflows), then [Package reference](#package-reference).
> - **Limits:** [Notes](#notes) says what the live checks depend on (public demo sites).

## Contents

- [Architecture](#architecture)
- [CI workflows](#ci-workflows)
- [Flaky test rules](#flaky-test-rules)
- [Package reference](#package-reference)
- [Running locally](#running-locally)
- [Configuration](#configuration)
- [Type-checking](#type-checking)
- [Bugs found and fixed while building this](#bugs-found-and-fixed-while-building-this)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Roadmap](#roadmap)
- [Notes](#notes)

## Architecture

**What CI runs, and what the tests talk to**

```mermaid
flowchart LR
  T["CI run<br/>PR · main · nightly · manual"]
  T --> TC["Typecheck"]
  T --> Z["ZAP scan"]
  T --> P["Package jobs"]
  T --> SC{"Smoke<br/>or full?"}
  P --> L[("Local servers")]
  Z --> L
  P --> DJ[("DummyJSON")]
  SC --> BR["Browser suites"]
  SC --> RS["Regression<br/>shards"]
  BR --> S[("Sauce Demo")]
  RS --> S
  RS --> RR["Merged report"]
```

**What happens after a run on main**

```mermaid
flowchart LR
  R["Run on main"] --> ART[("Artifacts")]
  ART --> DW["Dashboard"] --> PG["Pages"]
  ART --> FW["Flaky tests"] --> IS["flaky-test issues"]
  M["Release<br/>(manual)"] --> RG["Release gate"] -->|GO| DEP["Deploy<br/>(simulated)"]
```

Each package keeps its own `package.json`, so it can be read, installed, and run on its own. The root workflow (`.github/workflows/ci.yml`) runs every package as a separate job, so one failure doesn't hide the others.

The Sauce Demo regression suite (43 tests) is split across 3 runners with Playwright's `--shard`, and a `regression report` job merges the shards into one HTML report. It also checks that every test ran exactly once, because a lost or doubled shard still produces a green merged report. Sharding only pays when it removes more test time than the ~25 seconds of setup each runner repeats; the measurements are in the [ai-test-generator README](packages/ai-test-generator/README.md#does-sharding-pay-off-here).

Pull requests and main run different amounts of the live-site browser tests. A pull request runs only the `@smoke` tests of each browser suite (16 of 65 tests), unless it changes that suite, changes how CI picks tests, or has the `full-regression` label. Pushes to main, the nightly run and manual runs always run everything. `scripts/test-scope.mjs` makes the call and writes the reason in the job summary; when in doubt it runs everything. Measured: a smoke run makes 75% fewer live-site test runs but isn't faster to go green, because the k6 performance job (about 60 seconds) is the slowest either way. What smoke buys is fewer runs against a public site that can be slow or flaky.

After each CI run on main, two workflows read its artifacts. **Dashboard** rebuilds the [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) and publishes that run's [test reports](https://rizvihiqrar.github.io/qa-automation-platform/reports/), after redacting tokens and withholding any report it can't clean. **Flaky tests** reads the regression results of the last 14 runs and keeps one issue per flaky test, labelled [`flaky-test`](https://github.com/rizvihiqrar/qa-automation-platform/issues?q=label%3Aflaky-test). Retries still run, so a flaky test's report shows both tries, but in CI a pass on retry fails the job (see the prevention list below); across runs, the issues show which tests keep doing it. How far 14 runs can see is measured, not assumed: they catch a test that fails 1 run in 5 about 96% of the time, but one that fails 1 run in 100 only 13% of the time ([the numbers](packages/flaky-test-analyzer#how-sure-are-we-run-to-run-variance)). The manual **Variance** workflow repeats the regression suite many times on GitHub's runners when a quicker, sharper answer is needed.

The `zap-baseline` job scans the practice API with OWASP ZAP's passive rules on every run: every operation in its OpenAPI spec is requested once, and a finding nobody has triaged fails the job. The triage, and why it uses ZAP's API scan rather than the plain baseline, is in the [practice API README](packages/qa-practice-api/README.md#security-scan).

The `langfuse-traces` job starts a self-hosted Langfuse (its own compose stack, pinned) on every run, replays the AI judge tests into it with no model calls, and fails unless each of the 900 AI tests has exactly one trace holding its prompt, its reply and its result. Each test's trace ID is derived from the test, so a report can link to it without asking Langfuse. Details: [llm-judge-check](packages/llm-judge-check/README.md#tracing-day-42).

One `dependency audit` job audits every package, the root and the lint tool from their lockfiles, with no install, in a single run (`node scripts/audit.mjs --all`, [`scripts/audit.mjs`](scripts/audit.mjs)). It used to be a step in every test job, so an advisory published outside the repo (picomatch, 2026-11-17 and 11-18) turned eight jobs red at once. Now it turns one job red: on main and in the nightly run a finding opens or updates the `ci-health` issue, and a pull request runs the job only when it changes a lockfile, a `package.json`, the audit or `ci.yml`, so every other pull request never meets the advisory feed. The job blocks a pull request that does change dependencies. A high or critical advisory fails it unless it is triaged in [`scripts/audit-allowlist.json`](scripts/audit-allowlist.json) with the reason it can't reach anything here and a date to look again. When the gate was added, eight packages had 3 critical and about 150 high advisories, all in test tooling or reached through express. Upgrades (Jest 30, Stryker 10, Faker 10) and same-major overrides fixed all but three (the Pact overrides were dropped once Pact 17 no longer needed them), inside Newman and its HTML reporter, which have no fixed release; those three are on the allowlist, with two more inside promptfoo (llm-judge-check) that nothing here can reach.

The documents are checked against the code too ([`scripts/docs-claims.test.mjs`](scripts/docs-claims.test.mjs), part of the root `npm test`): every `npm run` any tracked Markdown file names (the READMEs and guides, 104 files) must be a script in a `package.json` it can point at, and every relative link or image (Markdown or HTML) must land on a file git tracks. Tracked, not just present: the two monthly reports linked from [ci-and-flaky-tooling](packages/ci-and-flaky-tooling/README.md) sat in a folder `.gitignore` hid, so the links worked on one disk and returned 404 on GitHub for four days. The check found it on its first run. Package totals stay with [`scripts/readme-totals.test.mjs`](scripts/readme-totals.test.mjs). The root README's 2-second scan rule is checked by [`scripts/readme-scan.test.mjs`](scripts/readme-scan.test.mjs): each "what it does" cell is one sentence of at most 20 words, and the CI figures carry an as-of date that is a real date and not in the future (the figures themselves come from the live dashboard, so they are not compared).

A daily [CI health check](.github/workflows/ci-health.yml) runs after the nightly regression: it reads the latest run of every workflow on `main` in this repo, cicd-pipeline-demo and the profile repo ([`scripts/ci-health.mjs`](scripts/ci-health.mjs)), and keeps one `ci-health` issue open, with a new comment each day, while any of them is failing a scheduled workflow hasn't run on time, a run on main needed a re-run, or a Dependabot Updates workflow failed twice in a row (one failed run is only one dependency that could not be bumped, and runs from different ecosystems alternate, so a stuck job beside a passing one is not caught; GitHub switches schedules off in a quiet repo without failing anything). A workflow that only runs when started by hand (`workflow_dispatch` alone in its file, such as the AI generator eval) shows as `manual` until its first run, not as a problem. The issue's body always holds the latest report. The check also runs after every CI run on `main`, where it only refreshes the body or closes the issue (comments stay daily, so no extra email), so a merged fix clears it within minutes. The daily report also goes to the "Daily CI status" issue, which stays closed on purpose: GitHub still emails each comment to anyone watching the repo, and the repo shows no open issues while everything is green.

When CI fails on `main`, a [recheck](.github/workflows/ci-recheck.yml) re-runs the failed jobs once. If they pass, nothing is reported as broken, and the dashboard counts the job as flaky rather than hiding it. If they fail again, [`scripts/ci-diagnose.mjs`](scripts/ci-diagnose.mjs) posts the failing jobs, their error lines, the commits since the last green run and a prompt to paste into a Claude Code session on the `ci-health` issue. A person makes and reviews the fix; nothing is re-run more than once, since re-running until green would hide real failures.

Flaky tests are stopped before they merge, not only counted after. Each check below was added after a real flake and is proven by a deliberately flaky or broken test that it catches:

- **Unawaited Playwright calls** (`playwright lint` job, [`tools/playwright-lint`](tools/playwright-lint)): `eslint-plugin-playwright`'s `missing-playwright-await` runs on every package that depends on Playwright. An unawaited `expect` races the end of the test, so it can fail a correct page with "Test ended." (the llm-judge-check H01 flake, 4 CI runs in 80). Its tests lint a deliberately unawaited fixture, check the rule is on in every Playwright package, and fail if a new Playwright package isn't in the list. The two deliberate unawaited expects in the H01 evidence are marked with a reason.
- **Passing only on a retry** (`failOnFlakyTests` in every Playwright config): in CI, a test that fails and then passes on its retry fails the job instead of going green. The retry still runs, so the report has a trace of both tries. ai-test-generator RV-17 passed on retry 3 times before anyone looked. [`scripts/fail-on-flaky.test.mjs`](scripts/fail-on-flaky.test.mjs) runs a deliberately flaky test (fails on the first try, passes on the retry) through each of the 9 Playwright configs: with `CI` set the run must be red, without it green. The Cypress suite already runs with no retries, and Cucumber (bdd-playwright-demo) has none configured.
- **A job on main that needed a re-run** ([CI health](.github/workflows/ci-health.yml)): CI recheck re-runs a failed job on main once, and a pass on that second attempt keeps main green, so a flaky job used to show up only as a count on the dashboard. The daily check now flags any run on main that took more than one attempt in the last 25 hours as a problem, naming the jobs that failed on attempt 1, so the ci-health issue opens. Its first live run found 4, including the H01 flake from 03:02 that morning. A re-run stops counting once a PR merged after it names the run's ID in its description or a comment, and the row then reads "fixed in #N". So every flake needs a fix PR to clear, and the fix prompt CI recheck posts asks for the run ID.
- **New or changed specs, run 3 times before merge** (`burn-in` job, pull requests only, [`scripts/burn-in.mjs`](scripts/burn-in.mjs)): every Playwright spec the PR adds or changes runs with `--repeat-each=3 --retries=0` through its own config, and every Cypress spec runs 3 times in Chrome and 3 times in Firefox. A flaky test usually passes once; three clean runs in a row catch a 1-in-3 flake 70% of the time. The Day 46 two-tabs race merged after a single green run. Proven on its own PR: two deliberately flaky specs that pass a single run (one fails only on its third repeat, one only on Cypress run 2) left every package job green, and burn-in failed on both. A test fails if a Playwright config isn't in its table.
- **A pooled connection closed under a test** ([`tests/keep-alive.spec.ts`](packages/qa-practice-api/tests/keep-alive.spec.ts)): Playwright's request pool keeps idle keep-alive sockets with no time limit, and Node closed them on the server after 6 s. A burst of parallel requests that reused one at that moment failed with "socket hang up" (qa-practice-api DC-ST-06, once in CI, never on Windows). A temporary sweep reproduced it on the Linux runner: every burst after 5980–5992 ms idle hit it, in all 3 burn-in repeats. qa-practice-api now keeps idle sockets for 65 s, longer than any test. The check holds a raw socket idle for 7 s and expects it to stay open. It failed on the unfixed server, both locally and on Linux.

The `.github/workflows` folders inside `matrix-build-demo` and `pipeline-templates-demo` are example content for those demos. GitHub only runs the root workflow.

## CI workflows

Eleven workflows live in [`.github/workflows`](.github/workflows). Only `ci.yml` runs the tests; the others read its results (or, for Monitor, watch public sites).

| Workflow | Runs when | What it does |
|---|---|---|
| [CI](.github/workflows/ci.yml) | Pull request, push to main, nightly at 09:00 UTC, by hand | Type-check, one job per package, ZAP scan, Langfuse traces, regression shards and their merged report |
| [Dashboard](.github/workflows/dashboard.yml) | After every CI run on main, on a 3-hourly schedule (often delayed by GitHub), by hand | Rebuilds the [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/), the [test reports](https://rizvihiqrar.github.io/qa-automation-platform/reports/) and the [traceability matrix](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/), adds the uptime section from the `monitoring-data` branch, then publishes to GitHub Pages |
| [Monitor](.github/workflows/monitor.yml) | Every 30 minutes (at :07 and :37), by hand | Opens four public sites in a real browser, saves the result to the `monitoring-data` branch, and opens or closes one `monitoring` issue per site. A down site is a result, not a failure: the run fails only when the monitor itself breaks. See [synthetic-monitor](packages/synthetic-monitor/TECHNICAL.md) |
| [Flaky tests](.github/workflows/flaky.yml) | After every CI run on main | Reads the regression results of the last 14 runs; opens, refreshes and closes one `flaky-test` issue per flaky test |
| [Mutation](.github/workflows/mutation.yml) | Mondays 06:00 UTC, by hand | Stryker on the AI-written discount code in qa-practice-api, with the Playwright set and the property set run separately and then combined (a full first run takes about 50 minutes; later runs reuse results) |
| [CI health](.github/workflows/ci-health.yml) | Daily at 09:45 UTC, after CI on main, by hand | Reads the latest run of every workflow on main in three repos; keeps one `ci-health` issue open while anything fails, is overdue, or needed a re-run no merged fix names |
| [CI recheck](.github/workflows/ci-recheck.yml) | When CI, Dashboard, Flaky tests, Mutation, CI health or Monitor fails on main | Re-runs the failed jobs once; if they fail again, posts a diagnosis on the `ci-health` issue |
| [Release](.github/workflows/release.yml) | By hand | Verifies a release candidate, lets the release gate decide, deploys (simulated) only on GO |
| [Variance](.github/workflows/variance.yml) | By hand | Repeats the regression suite many times with no retries and reports each test's first-try pass rate with a 95% confidence interval |
| [AI generator eval](.github/workflows/ai-eval.yml) | By hand only | Runs ai-test-generator against the real Claude API (10 paid calls per run); needs the `ANTHROPIC_API_KEY` repository secret |

### CI triggers

```yaml
on:
  push:
    branches: [main]
  pull_request:
    # labeled: adding the full-regression label reruns CI with the full suites
    types: [opened, synchronize, reopened, labeled]
  schedule:
    - cron: '0 9 * * *'   # nightly regression, 09:00 UTC
  workflow_dispatch:
```

### What a run produces

The regression suite writes one Playwright HTML report, merged from the three shards. The latest one is [on the reports page](https://rizvihiqrar.github.io/qa-automation-platform/reports/regression/index.html).

[![Playwright HTML report of the 43-test regression suite: 43 passed, 0 failed, 0 flaky](docs/assets/playwright-report.png)](docs/assets/playwright-report.png)

*The merged Playwright report for the Sauce Demo regression suite: every test grouped by spec file and tagged `@smoke` or `@regression`.*

### Dashboard and flaky-job tracking

[![Packages table of the CI dashboard: pass rate, median time, p90 and a Stable, Flaky or Recovered status for each package](docs/assets/dashboard-packages.png)](docs/assets/dashboard-packages.png)

*The dashboard's per-package table. Flaky counts jobs that failed and then passed on a re-run, or failed and passed on the same commit.*

## Flaky test rules

Eight rules keep a test from passing or failing at random. Rules 2 and 4 fail a pull request when broken. Rules 1, 7 and 8 are covered in part by a check. Rules 3, 5 and 6 are practice, with no check; the table says which is which.

| Rule | Enforced by |
|---|---|
| 1. Wait for state, not time | The test generator's review rules flag `waitForTimeout` and `setTimeout` in generated tests ([`review.ts`](packages/ai-test-generator/src/review.ts)). Hand-written tests rely on review: the last fixed wait (two discount specs) now waits on the server's clock. |
| 2. Use retrying assertions | [playwright-lint](tools/playwright-lint/README.md) fails an unawaited `expect` and a bare `count()` read, on every Playwright package. |
| 3. Isolate test data | Practice: each test makes its own account, product or code. `burn-in` and `fullyParallel` runs expose a test that shares data. |
| 4. Retries are not a fix | `failOnFlakyTests: !!process.env.CI` in every Playwright config fails a test that passes only on a retry. [`playwright-config.test.mjs`](scripts/playwright-config.test.mjs) fails if a config drops it. |
| 5. Mock what you do not own | Practice: the AI-feature tests run against one local mock server ([`qa-for-ai-features`](packages/qa-for-ai-features)), not a paid service. |
| 6. Control time and randomness | Practice: the data factory takes `--seed`, and expiry tests wait for the server's clock instead of guessing. |
| 7. Do not race the loader | Rule 2's lint covers the common case (a check still running when the test ends). Playwright's own auto-waiting does the rest. |
| 8. Reproduce before you fix | `burn-in` repeats every new or changed spec 3 times with no retries. The manual [variance workflow](.github/workflows/variance.yml) gives a pass rate with a 95% confidence interval, and the [flaky-test-analyzer](packages/flaky-test-analyzer/README.md) tracks repeats across runs. |

Every Playwright config also keeps a trace on failure (`trace: 'retain-on-failure'`), and CI uploads each package's `test-results/` with its reports, so a flake that fails once in CI can be opened in the trace viewer instead of guessed at. [`playwright-config.test.mjs`](scripts/playwright-config.test.mjs) fails if a config lacks it.

**Older red runs that have left the dashboard's window:** the nightly run of 2026-10-31 failed in two jobs that call a public API and passed on the next run of the same commit. A Cypress test read a reply before it arrived on 2026-10-30 and was fixed the same day. The flaky result counted as of 2026-11-09 was Firefox never connecting to Cypress in the banking UI job on 2026-11-08 (PR #147 retries Cypress once, only on that message).

## Package reference

One sentence per package, with its check count. A longer description, where there is one, is in the package's own guide under "Full description (moved from the platform guide)". The [overview](README.md#the-packages) has the same short versions.

| Package | In plain English | Checks |
|---|---|---:|
| [ai-test-generator](packages/ai-test-generator) | AI-written browser tests, reviewed before they count: 42 of 43 passed first run. | 146 |
| [llm-judge-check](packages/llm-judge-check) | Checks an AI grader against a person’s answers; 900 of 900 AI tests traced. | 91 |
| [qa-for-ai-features](packages/qa-for-ai-features) | Tests an AI feature's response format, response time, and safety refusals | 12 |
| [ai-eval-gate](packages/ai-eval-gate) | Blocks a prompt change that makes an AI worse; 2 eval sets, 40 real log windows, every quote checked. | 67 |
| [ai-feature-checks](packages/ai-feature-checks) | Three offline checks on recorded AI output: tokens, latency and cost against a budget (p95, monthly projection, rise since a baseline); a model update blocked on regressions, drift or a lost refusal; and an experiment record checked, then repeated, for model pin, seed, commit and file hashes | 76 |
| [ci-dashboard](packages/ci-dashboard) | Live page of CI health, published reports, traceability matrix and uptime of 4 sites. | 135 |
| [synthetic-monitor](packages/synthetic-monitor) | A real browser checks four public sites every 30 minutes and files its own issues. | 56 |
| [flaky-test-analyzer](packages/flaky-test-analyzer) | Finds tests that only pass on a retry and keeps one GitHub issue per test; 37 tests cover it. | 37 |
| [ci-and-flaky-tooling](packages/ci-and-flaky-tooling) | A manager’s quality report, a quality gate policy file and a CI cost audit; the November report covers 124 runs. | 124 |
| [worker-scaling-benchmark](packages/worker-scaling-benchmark) | Measures whether running tests in parallel actually makes a suite faster | 12 |
| [webhook-harness](packages/webhook-harness) | Proves a webhook receiver rejects forged or replayed messages, processes each one only once, and that the sender retries failures correctly | 21 |
| [api-drift-checker](packages/api-drift-checker) | Checks a live API against its written contract; its first run found two real bugs in the practice API, now fixed. Checks: 17 + 39-step live check. | 56 |
| [api-pytest](packages/api-pytest) | The same 40 designed API cases written again in Python with pytest, under the same case IDs. | 40 |
| [repro-from-logs](packages/repro-from-logs) | Replays request logs to rebuild customer-style failures; 5 of 6 cases reproduce. | 48 |
| [k6-performance](packages/k6-performance) | Load and spike tests that found each login froze other requests for about 70 ms. | 8 |
| [supply-chain-api](packages/supply-chain-api) | Purchasing, inventory and shipping: 4 worked examples, each with a built-in bug its test catches. | 52 |
| [contract-testing-demo](packages/contract-testing-demo) | Checks a live API still returns what the app expects, then asks a local Pact Broker if that version can ship (36 tests). | 36 |
| [qa-practice-api](packages/qa-practice-api) | A REST API built to be tested: 119 designed cases, in memory and on real Postgres. | 554 |
| [banking-api](packages/banking-api) | Banking API and UI with exact money and safe retries; 197 of 197 built-in bugs caught. | 594 |
| [a11y-aoda-audit](packages/a11y-aoda-audit) | Audits a demo store against WCAG 2.0 AA, as Ontario’s AODA requires, before and after fixes. | 30 |
| [multi-user-flow-patterns](packages/multi-user-flow-patterns) | Runs several users at once to catch bugs that only appear when people share a system | 9 |
| [visual-regression-demo](packages/visual-regression-demo) | Compares screenshots of the banking UI with baselines in light, dark and phone width, in two browsers, and proves it by building in visual bugs | 46 |
| [selector-drill](packages/selector-drill) | Finds 30 elements three ways (a recorder's path, CSS, XPath), changes the page layout four ways and measures which selectors still find the right element | 11 |
| [browser-matrix](packages/browser-matrix) | 11 probes of where Chromium, Firefox and WebKit differ, with no paid grid. | 39 |
| [bdd-playwright-demo](packages/bdd-playwright-demo) | Tests written as plain-language scenarios that a product owner can read. Checks: 9 scenarios + 4. | 13 |
| [sql-data-integrity](packages/sql-data-integrity) | Runs 15 SQL rules over an orders database and lists the exact rows that break them: orphans, duplicates, wrong totals, mismatched payments | 35 |
| [hcm-conversion-validation](packages/hcm-conversion-validation) | HR and payroll conversion checks in Python: three mock cycles take 22 exceptions to 0. | 200 |
| [exploratory-session-tracker](packages/exploratory-session-tracker) | Structures exploratory testing (charters, timeboxes, tagged notes) and turns sessions into a team debrief | 14 |
| [sentry-error-demo](packages/sentry-error-demo) | Reports a handled and an unhandled error to Sentry with the right release and no secrets; 29 checks send nothing. | 29 |
| [schema-docs](packages/schema-docs) | Read-only SQLite catalogue to a Markdown and HTML data dictionary, with masked sample rows, a docs-up-to-date check and a 7-rule schema lint | 716 |
| [evidence-pack](packages/evidence-pack) | Scripted checks with a numbered screenshot per step, one self-contained HTML report, a Playwright-style results file the Release Gate reads, and a SHA-256 manifest that shows later edits | 25 |
| [llm-run-report](packages/llm-run-report) | One readable report for a recorded LLM run: each answer checked against its expected phrases and the source text (an illustrative number, name or unsupported claim is flagged), plus latency, token cost per question and cost per correct answer; exits 1 when a set limit is passed | 75 |
| [linux-drill](packages/linux-drill) | Four plain-sh scripts check disk, logs, services and permissions on a practice VM snapshot: 13 pass or fail lines, two practice VMs, one with built-in faults, limits set from the shell | 146 |
| [git-habits](packages/git-habits) | Pull request, CODEOWNERS, branch and review templates, and an audit of 14 habits read from a repository and its branch protection settings | 186 |
| [docker-packaging](packages/docker-packaging) | A mock service packaged with a pinned base, non-root user and health check, a nine-rule Dockerfile checker, and tests that build and run the image, plus a hardened compose file that is built, run and checked | 101 |
| [release-pipeline](packages/release-pipeline) | Build, test, scan, Release Gate verdict and a release-folder deploy with smoke test and rollback, plus a checker for the GitHub Actions workflow that runs it | 135 |
| [kubernetes-starter](packages/kubernetes-starter) | Six manifests for the Desk Queue service, a twelve-rule manifest checker with a deny-all network policy rule, and tests that start a real kind cluster, roll out a bad tag, show drift and check the schema on the cluster itself | 110 |
| [terraform-stack](packages/terraform-stack) | Two environments written as Terraform files, an eight-rule plan checker, and tests that run a real plan, apply, drift and destroy | 76 |
| [monitoring-pack](packages/monitoring-pack) | Three alert rules, a six-panel dashboard, a seven-rule checker that reads the service's real metrics, and tests that run the Prometheus and Grafana stack | 72 |
| [gitops-demo](packages/gitops-demo) | A Git folder, a sync command with six rules and a heal mode, and tests that drift a real kind cluster five ways and heal it | 65 |
| [playwright-reporter](packages/playwright-reporter) | A Playwright reporter class that groups failures by a signature of the error, lists tests that passed only on a retry with their flaky history, ranks the slowest tests and compares with the last run, in one page with no outside loads | 35 |
| [self-healing-check](packages/self-healing-check) | Three ways of finding a button (id only, best look-alike, and a guarded heal) measured on 13 harmless page changes and 8 real defects, so a healed locator that hides a bug is counted | 26 |
| [access-review-check](packages/access-review-check) | A mock role-assignments file and eight rules: no standing Owner, roles to groups not people, break-glass accounts listed and tested, access review under 90 days old, no expired assignments, a blast radius of at most two resource groups, and least privilege | 81 |
| [alert-budget-check](packages/alert-budget-check) | Alert rules, action groups, budgets and runbooks held as files, and seven rules: every resource type has an alert, every alert has an action group and a runbook file, budgets warn at 50, 80 and 100 percent, a cost tag is set, dev machines shut down at night | 65 |
| [gateway-fallback-test](packages/gateway-fallback-test) | A small gateway that asks a primary and then a fallback, and tests that cut, slow, reset and cut off the primary with real Toxiproxy faults in Docker and check the fallback answers within the time limit | 47 |
| [azure-architecture](packages/azure-architecture) | Six Azure projects drawn as Mermaid in the repository, one README each with what was tested and what was not deployed on purpose, and an eight-rule checker that keeps the drawings, the claims and the links honest | 54 |
| [quality-gate-check](packages/quality-gate-check) | A SonarCloud-style quality gate for new code (nine conditions), nine policy checks that stop it being loosened, a runner that judges a saved scanner report, and a workflow that stays switched off until a token is added | 57 |
| [spec-to-tests](packages/spec-to-tests) | A spec parsed into requirements, test cases drafted by rules, and a gate that blocks until a named person approves or rejects every case, with an approval log and a plan that names who approved each | 37 |
| [qa-agent-skill](packages/qa-agent-skill) | A skill file that teaches an AI helper to triage a failing test, tested like code: a lint of the file, 24 prompts for when it fires (22 right) and a benchmark of 8 failure logs (7 right with the skill, 0 without), using plain stand-ins so no key is needed. | 42 |
| [multi-agent-handoff](packages/multi-agent-handoff) | A request split between research, analysis, planning and execution roles that share one context, with checks that each role has its input, writes only its own field, stops the run on failure and names itself in the combined result, plus a trace page and 4 built-in mistakes. | 34 |
| [knowledge-graph-demo](packages/knowledge-graph-demo) | Entities and relationships read from six mock documents into a graph where every edge keeps its source sentences, negations and pronouns are left out and not guessed, shortest-path queries show their sources, and 4 built-in mistakes are caught. | 34 |
| [mcp-tool-server](packages/mcp-tool-server) | A small tool server speaking JSON-RPC over standard input and output (a minimal subset of the Model Context Protocol) with three tools, input schemas, two layers of file-path checks, standard error codes and a call log, tested through the real process. | 44 |
| [secure-rag-check](packages/secure-rag-check) | A small question-answering system over 12 mock private documents where access is checked before search, with a matrix of 6 people and 10 questions, checks for leaks in what is retrieved, cited and written, and 5 built-in mistakes that the checks catch. | 37 |
| [agent-limits-check](packages/agent-limits-check) | Rules around a stand-in tool-calling research helper: a step limit, a spend limit, approval before every write and state kept across a failed call, checked on the trace of each run, with 8 scenarios and 5 built-in bugs that the rules catch. | 36 |
| [validation-pack](packages/validation-pack) | A computer system validation pack on the practice API: numbered requirements, installation, operation and performance scripts, a traceability matrix, an approvals gateway with a hash-chained audit trail and signature checks, and a summary that says Qualified or Not qualified | 66 |
| [python-ops-toolkit](packages/python-ops-toolkit) | Standard-library Python tools: access-log findings, CSV data checks against a spec, and an HTML report builder | 186 |
| [enablement-trackers](packages/enablement-trackers) | Three small trackers on plain files: onboarding paths with a skills matrix, a month-end close with business-day maths and a critical path, and an eight-question health check | 625 |
| [ap-controls](packages/ap-controls) | Two read-only accounts payable checks on CSV files: a three-way match of order, receipt and invoice lines with tolerances, and a vendor compliance gate that holds payments | 577 |
| [rollout-gate](packages/rollout-gate) | Quality-gated progressive rollout checker: per-stage gates decide continue, hold or roll back, and a rollback is final | 494 |
| [upload-audit](packages/upload-audit) | Read-only SQL queries on a mock service database find gaps, late entries, duplicates, cost drift and closed-order charges, with a static dashboard | 507 |
| [shadow-compare](packages/shadow-compare) | Replays the same requests against a live service and its replacement and reports only the differences, ignoring noise such as timestamps and ids | 233 |
| [import-checks](packages/import-checks) | Checks bulk-upload files (tab or CSV) against a YAML or JSON column spec, generates the column docs from the same spec, and fails CI when they are out of date | 261 |
| [log-signature-grouper](packages/log-signature-grouper) | Groups thousands of log errors into a few patterns and flags error patterns that are new since the last release | 15 |
| [defect-report-linter](packages/defect-report-linter) | Checks bug reports for missing steps, results, severity and evidence, and scores whether a developer could act on them | 20 |
| [test-management-kit](packages/test-management-kit) | 52 test cases as plain data, sent to TestRail and Jira, each tested against a local mock. | 128 |
| [test-data-factory](packages/test-data-factory) | Generates realistic, repeatable test data as JSON, CSV, or SQL | 36 |
| [mutation-testing-demo](packages/mutation-testing-demo) | Deliberately breaks the code to prove the tests would notice (89.2% caught) | 89 |
| [postman-api-collection](packages/postman-api-collection) | API checks in Postman, runnable from the command line | 25 |
| [food-truck-postman](packages/food-truck-postman) | Payments and order flows tested from Postman and Newman; 9 built-in bugs must fail every run. | 305 |
| [graphql-test-suite](packages/graphql-test-suite) | Tests a GraphQL API: queries, errors, and partial results | 33 |
| [release-gate](packages/release-gate) | Reads smoke, contract and performance results and blocks a deployment with reasons; its plan check caught all 23 built-in faults. | 235 |
| [pipeline-templates-demo](packages/pipeline-templates-demo) | One reusable CI/CD pipeline written for GitHub Actions, GitLab CI, and Azure DevOps | 28 |
| [matrix-build-demo](packages/matrix-build-demo) | Runs the same tests across several Node versions and operating systems | 99 |
| [money-course](packages/money-course) | A short course on testing money: 6 objectives, quizzes and 6 built-in bugs. | 30 |

74 packages, about 8,890 automated tests and checks in total. Live CI health: **[CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/)**. Latest test reports: **[reports](https://rizvihiqrar.github.io/qa-automation-platform/reports/)**. Requirement by requirement: **[traceability matrix](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/)**. AI test by AI test: **[Langfuse traces](https://rizvihiqrar.github.io/qa-automation-platform/reports/langfuse-traces/)**.

## Running locally

```bash
cd packages/<package>
npm ci
npx playwright install chromium   # browser packages only
npm test
```

Requires Node 24, the version CI uses: the TypeScript packages run their `.ts` files directly, with no build step.

To run only the quick set CI uses on pull requests: `npm run smoke` in multi-user-flow-patterns and bdd-playwright-demo, or add `--grep @smoke` to a Playwright command (for example `npm run test:regression -- --grep @smoke` in ai-test-generator).

## Configuration

There is no central config file: each package keeps its own `package.json`. These are the settings that exist, and where they are read.

| Setting | Default | What it does |
|---|---|---|
| `BASE_URL` | `https://www.saucedemo.com` (browser suites); the local server (qa-practice-api) | Where the browser or API tests point |
| `PORT` | `4000` (qa-practice-api), `4100` (banking-api), `3002` (pipeline-templates-demo) | Port a local server listens on |
| `DATABASE_URL` | none: data in memory (banking-api: SQLite) | A Postgres connection string for qa-practice-api or banking-api; `npm run test:postgres` in either starts one with Testcontainers and sets it |
| `DATABASE_SCHEMA` | `public` | banking-api on Postgres: the schema for the ledger's tables (each test server gets its own) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | none: nothing sent | Where qa-practice-api sends its OpenTelemetry traces and metrics; its tests set their own receiver |
| `DATABASE_PATH` | none: the ledger is in memory | A SQLite file for banking-api to keep its ledger in; several servers can share one |
| `SCREENING_DELAY_MS` | `0` | banking-api: how long the screening before each movement takes, so requests overlap (the race tests use it) |
| `JWT_SECRET` | A random secret per start | Signs qa-practice-api tokens; set it to keep tokens valid across restarts (with `DATABASE_URL`, where accounts survive one) |
| `AI_MODEL` | `mock-model-1.0` (qa-for-ai-features); the generator's default model (ai-test-generator) | Model name sent to the AI client |
| `ANTHROPIC_API_KEY` | none | Repository secret; only the manual [AI generator eval](.github/workflows/ai-eval.yml) uses it |
| `MUTATION_CONCURRENCY` | 4 for the properties set, 1 for the Playwright set | Parallel Stryker workers in qa-practice-api |
| `full-regression` label | none | On a pull request, runs the full browser suites instead of `@smoke` ([`scripts/test-scope.mjs`](scripts/test-scope.mjs)) |
| [`scripts/audit-allowlist.json`](scripts/audit-allowlist.json) | the triaged advisories | Dependency advisories allowed through the audit gate, each with a reason and a `review_by` date |
| `WATCH` in [`scripts/ci-health.mjs`](scripts/ci-health.mjs) | three repos | Which repos the CI health check reads, and how late a scheduled workflow may be |

## Type-checking

Every JavaScript and TypeScript package with code is type-checked in CI (30 of 30; the first Postman collection has no code, and the two Python packages are not type-checked). The CI `typecheck` job runs it on every push:

```bash
npm ci
npm run typecheck   # the list of packages is in scripts/typecheck.mjs
```

Eleven packages are strict TypeScript, run directly by Node 24, which strips types at load time, so there's no build step: test-data-factory, flaky-test-analyzer, worker-scaling-benchmark, ai-test-generator, qa-for-ai-features, qa-practice-api, multi-user-flow-patterns, bdd-playwright-demo, sql-data-integrity, llm-judge-check, banking-api. They use `tsconfig.ts.json`: strict mode, unchecked index access, and only syntax Node can strip (no enums or namespaces). The other packages are JavaScript checked by the same type-checker (`checkJs`, shared `tsconfig.base.json`). The CI demos stay JavaScript on purpose: they exist to show pipeline patterns.

What `checkJs` does and doesn't catch: it catches wrong use of anything typed, such as Node's APIs (`fs.readFilSync` fails with "Did you mean readFileSync?") and functions with JSDoc types. In plain JavaScript, TypeScript treats every parameter as optional, so a call missing an argument to an untyped function passes. That gap is why the main packages moved to strict TypeScript (Days 16–21), and the move found bugs of its own, listed below.

The first `checkJs` pass found 19 errors. Two were real: code assumed `server.address()` always returns an object, but it returns a string for pipe and socket listeners. Both are fixed (webhook-harness, api-drift-checker), along with the same pattern in two packages not yet type-checked (k6-performance, a11y-aoda-audit). The rest were types that only needed writing down (JSDoc), and one test that passes bad input on purpose is marked `@ts-expect-error`.

## Bugs found and fixed while building this

Bringing these projects together surfaced real defects. Each fix is described in the package README; five have full [root-cause write-ups](docs/rca/README.md) (symptom, cause in the code, fix, regression tests, prevention). Nine of the qa-practice-api rows came from it being tested on purpose: five from designing cases for the practice API with named techniques, described in its [test strategy](docs/test-strategy/README.md), and four from testing who may do what in it and scanning it with OWASP ZAP.

<details>
<summary><b>Show the 34 fixes</b> (package, problem, fix)</summary>

| Package | Problem | Fix |
|---|---|---|
| bdd-playwright-demo | All 9 scenarios failed: the ESM config was nested one level too deep, so Cucumber ignored it and never loaded the browser setup | Flattened the config |
| bdd-playwright-demo | The product count sometimes read 0 before the page rendered | Wait for the first product, then count |
| contract-testing-demo | Provider check could run before the contract existed; then failed to parse brotli-compressed responses | Run consumer first; request uncompressed responses |
| contract-testing-demo | Provider check failed about 1 CI run in 80: Node gave the first IPv4 connect only 250 ms, then tried an IPv6 address the runner cannot reach (`AggregateError [ETIMEDOUT, ENETUNREACH]`), and the verifier hung for 30 s | Give each address 5 s; a test checks the setting; a repro script shows the failure on any machine |
| contract-testing-demo | Provider check failed when the public API answered 429 to a burst of CI runs | A local pass-through waits as `Retry-After` asks and tries again; other answers pass through |
| qa-for-ai-features | Parallel workers fought over the mock server's port | Start the server once for the whole run |
| postman-api-collection | "No token" request was still authenticated through a cookie | Disable cookies for that request |
| test-data-factory | Orders shipped before they were placed; bad `--count` values produced empty files | Fixed the date rules; validate input |
| ai-test-generator | No tests at all | Added unit tests and a review step for generated output |
| qa-practice-api | Accepted a text price (saved as `null`) and negative stock, found by api-drift-checker | Validate both; two new API tests |
| webhook-harness | Two copies of one delivery arriving together were both processed | Track deliveries in progress; answer the second with `409` |
| qa-practice-api | Password hashing blocked the event loop: browsing p95 went from ~1 ms to 67–84 ms whenever users logged in, found by k6 | Hash with `crypto.scrypt` in the thread pool; browsing p95 back to 1 ms |
| webhook-harness, api-drift-checker | Code assumed `server.address()` always returns an object; it returns a string for pipe and socket listeners, found by the first type-check | Check the type before reading the port |
| qa-practice-api | Updating a product skipped the checks that creating one had (a text price was stored as `null`, negative stock accepted); an order with the same product on two lines could oversell (two lines of 6 against stock of 10 left -2), found moving to TypeScript | Same validation on update; stock checked against the combined quantity |
| qa-for-ai-features | The mock AI server crashed on malformed JSON; a test passed its timeout as an argument Playwright doesn't have, so it was silently ignored | Answer `400` on bad JSON; `test.setTimeout(15_000)` |
| multi-user-flow-patterns | A logout check (`toHaveURL(/$/)`) matched every URL, so it could never fail; a sort check only compared two users' first items | Check the login button is visible and the page left the inventory; assert each user's exact first item |
| sql-data-integrity | On Windows, CRLF line endings made the tool reject every SQL check file; CI on Linux never saw it | Split headers on `\r?\n`; a test covers CRLF input |
| CI (regression shards) | A lost or doubled shard still produced a green merged report (29 or 58 "passed" instead of 43) | Shard check: every listed test must run exactly once |
| bdd-playwright-demo | `cucumber-js --tags` passes when a tag matches nothing, so a mistyped smoke tag would test nothing and stay green | Fail first when a tag selects no scenarios |
| ci-dashboard (published reports) | The Postman report contained live access tokens from the demo API, about to be published on a public page | Redact tokens before publishing; withhold any report that can't be cleaned |
| postman-api-collection | The raw CI artifact still held those 19 tokens after the publish scan was added, found writing the root-cause analysis | The report leaves out the auth and cookie headers and the login response body |
| webhook-harness | The sender gave up on `409 in-progress`, so a slow first attempt that then failed meant the event was never processed, found writing the root-cause analysis | Retry `409` like `408` and `429`; an end-to-end test reproduces the sequence |
| flaky-test-analyzer | Test names left out the `describe` block, so two tests with the same title in different blocks would have been counted as one test (no suite here has such a pair yet), found adding per-test statistics | Names include the `describe` titles, as Playwright shows them; a test with three same-named tests |
| qa-practice-api | Any order status could be set from any other (a delivered order went back to pending, a cancelled one shipped), and cancelling kept the stock, found by state-transition testing | Allowed moves only, otherwise `409`; cancelling returns the stock; all 25 status pairs tested |
| qa-practice-api | Updating a user accepted an email another account already had, so two accounts shared one and sign-in picked the older, found by a decision table | `409` for a taken email, `400` for an empty name or email |
| qa-practice-api | Values were converted instead of checked: price `""` saved as 0, `true` as 1; quantity 1.5 left stock at 8.5; quantities sent as text were joined, so `"2"` + `"3"` was checked as 23, found by equivalence partitioning | Prices, stock and quantities must be JSON numbers (whole numbers where it matters) |
| qa-practice-api | A `null` order line crashed the route, a malformed body got an HTML error page, and a numeric password at sign-up got a `500`, found by equivalence partitioning | JSON `{ error }` for every failure; `400` for wrong field types |
| qa-practice-api | `limit=0` gave 10 items per page while `limit=-1` gave 1, found by boundary value analysis | Only a missing or non-numeric limit takes the default |
| qa-practice-api | Any signed-in customer could create, reprice or delete any product, read every account's email, and mark their own order delivered, found by an access-control matrix | Admin-only routes answer `403` to customers; a customer may only cancel |
| qa-practice-api | With no `JWT_SECRET` set (and none ever was), tokens were signed with a fallback secret written in this public repository, so anyone could sign an admin token; a deleted account's token kept working for its hour | A random secret per start; every request checks that the account still exists |
| qa-practice-api | Sign-in had no limit on attempts. A limit that counts only finished failures would still let a burst through: put in as a check, it let all 20 simultaneous guesses have their password checked | 5 attempts per email and client in 15 minutes, counted as they start; `429` with `Retry-After` |
| qa-practice-api, api-drift-checker | The ZAP scan found responses without `nosniff` or `Cross-Origin-Resource-Policy`, and showed it had reached only 5 of the 13 operations: the OpenAPI spec had no request bodies or path parameters | Both headers on every response; bodies and parameters in the spec; the drift checker no longer counts `parameters` as an operation |
| qa-practice-api (discount codes written by an AI) | Impossible dates such as 30 February accepted as an expiry; amounts like `10.000000000001` passed a two-decimal check, so a minimum shown as 49.999999999999 was enforced as 50.00; a bad `discount_code` replaced an unknown product's `404`; a list sent as a PATCH body answered `200`. All four passed typecheck, the 165 earlier tests and the drift check; found by a [code review](docs/ai-written-code/code-review.md) and confirmed by boundary-value, decision-table and equivalence cases | Real calendar dates only; an exact whole-cents check; item errors first; a JSON object or `400`. Product prices must now be whole cents too: the AI's cents arithmetic had quietly changed the total for three items at 0.333 from 1.00 to 0.99 |
| banking-api | Two server processes on one database file: 1 to 4 of 60 simultaneous withdrawals answered `500 database is locked`, because SQLite's default busy timeout is zero, found by the first real race test | A 5 second busy timeout on every connection; `503 busy` with `Retry-After` if it runs out |
| banking-api | The UI's statement table scrolls sideways at phone width but couldn't be reached by keyboard, so keyboard users couldn't scroll it, found by axe-core in the Cypress run at 375 px | The scrolling wrapper takes focus (`tabindex="0"`) and is a labelled region |

</details>

## FAQ

### Why does a live-site test sometimes fail without a code change?

The browser suites run against public demo services (DummyJSON, Sauce Demo). When those change or are slow, a test can fail for reasons outside this repo. Several fixes in the table above came from exactly that.

### Why does a pull request run fewer browser tests than main?

A pull request runs only the `@smoke` tests (16 of 65) unless it changes that suite, changes how CI picks tests, or carries the `full-regression` label. Main, the nightly run and manual runs always run everything. A smoke run makes 75% fewer live-site test runs, though it isn't faster to go green.

### Why is a failed job re-run only once?

Re-running until green would hide real failures. A pass on the re-run is counted as flaky on the dashboard, never hidden; a second failure is reported with a diagnosis.

### The dashboard counts more packages than the repo has. Which is right?

Both. There are 74 packages. The dashboard counts CI jobs, which also include the type-check, the ZAP scan, the Langfuse traces job, the regression report and similar.

### Does running the tests call a paid AI service?

No. The AI judge tests replay recorded runs, with no model calls. Only the manual AI generator eval calls the Claude API.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| A `.ts` file fails to run directly | Node older than 24; the packages rely on Node stripping types | Use Node 24, the version CI uses |
| Playwright says the browser executable doesn't exist | Chromium isn't installed | `npx playwright install chromium` |
| A browser test fails on the live shop | The public demo site was slow or changed | Re-run; if it keeps failing, check the site by hand |
| A pull request didn't run a test you expected | It ran the `@smoke` set | Add the `full-regression` label |
| A report is missing from the published reports | It contained a token and was withheld | See the Notes column on the [reports page](https://rizvihiqrar.github.io/qa-automation-platform/reports/) |
| The AI generator eval fails at once | The `ANTHROPIC_API_KEY` secret isn't set | Add it under the repository's Actions secrets |
| Port 4000 is already in use when starting qa-practice-api | Another process holds the port | Set `PORT` to a free one |

## Development

Root scripts (the CI scripts and their tests):

```bash
npm ci
npm test            # node --test scripts/*.test.mjs
npm run typecheck   # every package; the list is in scripts/typecheck.mjs
```

A single package:

```bash
cd packages/<package>
npm ci
npm test
```

Refresh the screenshots used in the docs from the live pages:

```bash
cd scripts/screenshots
npm ci
npx playwright install chromium
npm run capture            # or: npm run capture -- dashboard reports-index
npm run terminal           # real terminal output as images (banking-api's README)
npm run ui                 # the banking UI, light and dark, from a real server
```

### Documents with a data file

The pages under [docs/product-and-support](docs/product-and-support/README.md) and [docs/program-management](docs/program-management/README.md) hold their facts in JSON. A script writes the tables (`node scripts/backlog.mjs --write`, `node scripts/ai-use.mjs --write`, `node scripts/nist-csf.mjs --write`, `node scripts/ai-governance.mjs --write`, `node scripts/operating-cadence.mjs --write`, `node scripts/account-review.mjs --write`, `node scripts/scrum-metrics.mjs --write`, `node scripts/process-redesign.mjs --write`, `node scripts/change-readiness.mjs --write`, `node scripts/business-case.mjs --write`, `node scripts/statement-of-work.mjs --write`, `node scripts/document-review.mjs --write`, `node scripts/feedback-synthesis.mjs --write`) and its test, run by `npm test`, fails when a page differs from the data, a cited test is gone or skipped, or a quoted sentence has left its source file. [`scripts/doc-blocks.mjs`](scripts/doc-blocks.mjs) holds the shared checks. [`scripts/doc-voice.test.mjs`](scripts/doc-voice.test.mjs) fails if one of these pages speaks in the first person, or if a page other than a folder index stops saying that an AI assistant wrote it. A saved AI answer is pinned by a hash and only ever read as text: the prototype among them is code from a model, and nothing in the repository runs it.

## Roadmap

See [ROADMAP.md](ROADMAP.md): one module a day for 30 days, each through its own pull request. The plan is complete and released as [v1.0.0](https://github.com/rizvihiqrar/qa-automation-platform/releases/tag/v1.0.0); [RETROSPECTIVE.md](RETROSPECTIVE.md) covers what worked, what didn't, and what v1.0 doesn't prove. Phase 2 (Days 31–60) is planned in the same file: test design and root-cause analysis, testing AI-written code, a banking API, mobile, and backend infrastructure.

## Notes

- Live checks run against public demo services (DummyJSON, Sauce Demo). When those services change, tests can fail for reasons outside this repo. Several fixes above came from exactly that.
- No employer code or data is included. Everything here targets public demo apps or local mock services.
