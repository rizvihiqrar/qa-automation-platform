[![QA Automation Platform: one repository of tests, one CI pipeline, live results](docs/assets/banner.svg)](https://rizvihiqrar.github.io/qa-automation-platform/)

# QA Automation Platform

[![CI](https://github.com/rizvihiqrar/qa-automation-platform/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rizvihiqrar/qa-automation-platform/actions/workflows/ci.yml)
[![Dashboard](https://github.com/rizvihiqrar/qa-automation-platform/actions/workflows/dashboard.yml/badge.svg?branch=main)](https://rizvihiqrar.github.io/qa-automation-platform/)
[![Release v1.0.0](https://img.shields.io/github/v/release/rizvihiqrar/qa-automation-platform)](https://github.com/rizvihiqrar/qa-automation-platform/releases/tag/v1.0.0)

One repository of test automation work, run by one CI pipeline: browser tests, API tests, contract tests, AI-assisted test generation, test data, SQL data-integrity checks, and the tooling that keeps a suite trustworthy. It is a working example of how a team catches broken changes automatically, and it has found real bugs in the code it tests (see [Results](#results)).

**[Technical guide →](TECHNICAL.md)**

> **If you have five minutes**, open these three packages. Together they show the depth behind the list below:
>
> - [**banking-api**](packages/banking-api): exact money in whole minor units (cents, yen, fils), transfers that move money once even when sent twice, and 197 of 197 planted bugs caught
> - [**qa-practice-api**](packages/qa-practice-api): 119 cases designed from a written [test strategy](docs/test-strategy/README.md), run in memory and on a real Postgres
> - [**ai-test-generator**](packages/ai-test-generator): AI-written browser tests, reviewed before they count: 42 of 43 passed on their first run, and the review caught one that checked nothing
>
> Then read [one root-cause write-up](docs/rca/01-login-hashing-blocked-the-api.md): how load testing found why one login slowed down every other request.

## In plain English

Software teams change their product every day, and each change can break something that used to work. This project is a working example of how a team catches those breaks automatically, before customers do.

Each folder under `packages/` is a small project that either tests something (a website, an API, a database, an AI feature) or helps testers do their job (finding unreliable tests, checking bug reports, generating test data). [The packages](#the-packages) says what each one does.

<a href="https://raw.githubusercontent.com/rizvihiqrar/qa-automation-platform/screenshots/dashboard.png">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/rizvihiqrar/qa-automation-platform/screenshots/dashboard-dark.png">
    <img src="https://raw.githubusercontent.com/rizvihiqrar/qa-automation-platform/screenshots/dashboard.png" alt="The CI dashboard: pass rate, run time and flaky jobs, with charts of jobs passed per run and run duration">
  </picture>
</a>

*The [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/): pass rate, run time and flaky jobs, rebuilt after every run on main. This picture is retaken every Monday by the [Refresh README screenshots](.github/workflows/screenshots.yml) workflow; the live page has today's figures. Shown in the viewer's light or dark theme.*

## At a glance

- 38 packages, about 3,300 automated tests and checks, all run by one CI workflow
- One CI job per package, so one failure never hides another
- A live [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) of pass rate, run time and flaky jobs, rebuilt after every run on main
- [Published test reports](https://rizvihiqrar.github.io/qa-automation-platform/reports/) for every suite, with tokens redacted before publishing
- A [traceability matrix](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/): each API requirement, the test cases that check it, and their latest results
- Flaky tests tracked across the last 14 runs, with one GitHub issue per flaky test, opened and closed automatically
- Pull requests run a quick smoke set; main and the nightly run do everything
- Load testing that found a real performance bug, now fixed
- AI-written tests reviewed before they count, and an AI grader checked against a person's answers
- Every AI test linked to the record of what the AI was asked and answered, in a self-hosted Langfuse
- Mutation testing that deliberately breaks code to prove the tests would notice
- Playwright and Cypress both: a banking UI tested by Cypress in Chrome and Firefox, where a double click or a lost reply still moves money once
- A release gate that blocks a deployment, with reasons, when a rule is broken
- A daily CI health check, and an automatic one-time re-run when CI fails on main
- Uptime monitoring: a real browser checks four public sites every 30 minutes, the history sits on the dashboard, and a site that fails twice in a row opens a GitHub issue that closes itself on recovery
- Strict TypeScript in seventeen packages, type-checked in CI with no build step

## The packages

Strongest first within each area. Counts are automated checks. The [full descriptions](TECHNICAL.md#package-reference) are in the technical guide.

### UI

| Package | What it does | Checks |
|---|---|---:|
| [multi-user-flow-patterns](packages/multi-user-flow-patterns) | Runs several users at once to catch bugs that only appear when people share a system | 9 |
| [visual-regression-demo](packages/visual-regression-demo) | Compares screenshots of the banking UI with baselines in light, dark and phone width, in two browsers, and proves it by planting visual bugs | 46 |
| [selector-drill](packages/selector-drill) | Finds 30 elements three ways (a recorder's path, CSS, XPath), changes the page layout four ways and measures which selectors still find the right element | 11 |
| [browser-matrix](packages/browser-matrix) | A cross-browser matrix without a paid grid: 11 probes of things browsers do differently (input types, validation wording, number formats, tab order) asked in Chromium, Firefox and WebKit through Playwright, each browser's answer recorded so a change is noticed, and a table of where they differ | 39 |
| [bdd-playwright-demo](packages/bdd-playwright-demo) | Tests written as plain-language scenarios that a product owner can read | 9 scenarios + 4 |
| [a11y-aoda-audit](packages/a11y-aoda-audit) | Audits a demo store against the WCAG 2.0 AA standard Ontario's AODA requires, before and after fixes, with a drag and drop upload page | 30 |

### API

| Package | What it does | Checks |
|---|---|---:|
| [qa-practice-api](packages/qa-practice-api) | A small REST API built to be tested: 119 designed cases, run in memory and on a real Postgres in Docker, with race, fault-injection, tracing, logs joined to traces, a real OpenTelemetry Collector in Docker, head against tail sampling measured on a load run, migration, OWASP Top 10, form-data upload and HTTPS certificate tests, a live incident game day with a postmortem and a ZAP scan in CI. One OWASP test caught a real SQL injection hole put back on purpose | 490 + 4 on the Collector + 5 on sampling + 17 properties + ZAP scan |
| [banking-api](packages/banking-api) | A small banking API where every cent is exact: accounts in four currencies and transfers on a double-entry ledger, with no floating-point maths. Retried requests move money once, requests at the same time can't overdraw an account, 14 SQL checks prove every transfer balances, and payment scheme limits and a reference alphabet are tested at every boundary, and so are anti-money-laundering rules (a cash report, the 24-hour rule, a sanctions list and an audit row for every decision) and a role-by-action matrix checked for missing and excessive permissions. A real proxy (mitmproxy in Docker) records the traffic, so tests check what is on the wire, replay a captured request and change one in flight. A small banking UI on top is tested by Cypress in Chrome and Firefox | 439 + 14 runner checks + 8 properties + 34 on Postgres + 69 Cypress + 30 proxy |
| [api-drift-checker](packages/api-drift-checker) | Checks a live API against its written contract; its first run found two real bugs | 17 + 39-step live check |
| [api-pytest](packages/api-pytest) | The same designed cases as the Playwright API suite, written again in Python with pytest and requests, under the same case IDs. A fixture starts the API, so one command runs it | 40 |
| [repro-from-logs](packages/repro-from-logs) | Rebuilds customer-style failures from request logs: reads a log, replays it against qa-practice-api and says whether the same failure came back. Two fixes are replayed and verified, and one case honestly does not reproduce | 48 |
| [webhook-harness](packages/webhook-harness) | Proves a webhook receiver rejects forged or replayed messages and processes each one only once | 21 |
| [graphql-test-suite](packages/graphql-test-suite) | Tests a GraphQL API: queries, errors, and partial results | 33 |
| [postman-api-collection](packages/postman-api-collection) | API checks in Postman, runnable from the command line | 25 |
| [food-truck-postman](packages/food-truck-postman) | A food truck API tested from Postman: test-card payments, a chained order flow, data-driven runs and schema checks in Newman. Nine planted bugs must go red on every run | 39 + 266 Postman tests |
| [contract-testing-demo](packages/contract-testing-demo) | Checks that a live API still returns what the app that uses it expects | 5 |
| [sql-data-integrity](packages/sql-data-integrity) | Runs 15 SQL rules over an orders database and lists the exact rows that break them | 35 |
| [test-data-factory](packages/test-data-factory) | Generates realistic, repeatable test data as JSON, CSV, or SQL | 36 |

### Data conversion

| Package | What it does | Checks |
|---|---|---:|
| [hcm-conversion-validation](packages/hcm-conversion-validation) | HR and payroll data conversion checks in Python: a legacy extract with 20 seeded defects is mapped, validated, loaded through a Workday-style mock API's bulk load and reconciled by row counts, hash totals and a hash of every record. Three mock cycles take the exceptions from 22 to 0, with an Excel exception report. A payroll parallel pays 537 old payslips again and proves every cent of difference by a replay, and a keyed masked copy hides every person but still breaks the same rules. The load also runs through Toxiproxy in Docker with a slow reply, a reset mid-upload, a silent line and a reply lost after the save, and still ends reconciled with nothing loaded twice. A test plan with 63 numbered requirements, a traceability matrix built from the JUnit results (every test names its requirements), a defect log worked out from the evidence, and a go or no-go report on the plan's 7 exit criteria | 194 + 6 fault tests |

### Performance

| Package | What it does | Checks |
|---|---|---:|
| [k6-performance](packages/k6-performance) | Load and spike tests with per-endpoint limits; found that each login froze every other request for about 70 ms | 5 + 3 k6 tests |
| [supply-chain-api](packages/supply-chain-api) | Purchasing, inventory and shipping on invented data: four worked examples (over-receipt, a duplicate shipping notice, two orders for the last unit, a partial shipment), each with a planted bug its test catches, and a JMeter plan over the same flow that fails the build on a wrong answer or a slow p95 | 52 + JMeter run |
| [worker-scaling-benchmark](packages/worker-scaling-benchmark) | Measures whether running tests in parallel actually makes a suite faster | 12 |

### AI quality

| Package | What it does | Checks |
|---|---|---:|
| [ai-test-generator](packages/ai-test-generator) | Uses Claude to write browser tests from a feature description, reviews them for weak tests, and measures how many are usable as they are | 146 |
| [llm-judge-check](packages/llm-judge-check) | Checks an AI grader against a person's answers before trusting it, and traces every AI test result | 81 |
| [qa-for-ai-features](packages/qa-for-ai-features) | Tests an AI feature's response format, response time, and safety refusals | 12 |

### CI tooling and helpers

| Package | What it does | Checks |
|---|---|---:|
| [ci-dashboard](packages/ci-dashboard) | The live web page of this repo's CI health, plus the published reports, the traceability matrix and the uptime of four public sites | 70 |
| [synthetic-monitor](packages/synthetic-monitor) | A real browser checks four public sites every 30 minutes and keeps 30 days of history: down after two failed runs, slow at three times a site's own median, and a GitHub issue that opens and closes itself | 56 |
| [flaky-test-analyzer](packages/flaky-test-analyzer) | Points out the tests that only pass after a retry, and keeps one GitHub issue per flaky test | 37 |
| [ci-and-flaky-tooling](packages/ci-and-flaky-tooling) | A one-page quality report for a manager (escaped bugs, flaky rate, time to fix a red main, CI run time), each with how it can mislead, and the escaped-bug log behind it, every quality gate in one checked policy file, a fix-the-pipeline log, a Playwright reporter that stops a run that is already lost, a sprint burndown, an estimate-against-actuals page and a CI cost audit in billed minutes | 124 |
| [release-gate](packages/release-gate) | Reads smoke, contract and performance results, applies a policy, and blocks a deployment with clear reasons. Writes the go / no-go memo, applies ITIL change types, builds a release readiness page, checks the release plan, checks that release notes promise only what a passing test backs, flags release drift and moves the release tag only after smoke passes on the exact image | 215 |
| [mutation-testing-demo](packages/mutation-testing-demo) | Deliberately breaks the code to prove the tests would notice (89.2% caught) | 89 |
| [pipeline-templates-demo](packages/pipeline-templates-demo) | One reusable CI/CD pipeline written for GitHub Actions, GitLab CI, and Azure DevOps | 28 |
| [matrix-build-demo](packages/matrix-build-demo) | Runs the same tests across several Node versions and operating systems | 99 |
| [defect-report-linter](packages/defect-report-linter) | Checks bug reports for missing steps, results, severity and evidence | 20 |
| [test-management-kit](packages/test-management-kit) | Keeps test cases as plain data with a validator and exporters for TestRail and other tools, then sends run results to TestRail and files Jira issues for failed cases, each tested against a local mock | 128 |
| [log-signature-grouper](packages/log-signature-grouper) | Groups thousands of log errors into a few patterns and flags patterns that are new since the last release | 15 |
| [exploratory-session-tracker](packages/exploratory-session-tracker) | Structures exploratory testing (charters, timeboxes, tagged notes) and turns sessions into a team debrief | 14 |

### Learning

| Package | What it does | Checks |
|---|---|---:|
| [money-course](packages/money-course) | A short course, Testing money in software, built on the banking API: six objectives, a quiz for each, and an ungraded practical with six planted bugs and a model answer. Being run as a pilot | 30 |

## Process documents

Not code: the thinking around it. Each keeps its facts in a data file that a test compares with the repository.

| Document | What it shows |
|---|---|
| [Backlog and acceptance criteria](docs/product-and-support/backlog/README.md) | User stories for qa-practice-api tied to tests and recorded gaps, in a checked priority order, with a sprint review |
| [AI tool use on product tasks](docs/product-and-support/ai-use/README.md) | A draft specification, a feedback summary and a prototype from free AI models, with the errors caught in each |
| [NIST CSF 2.0 self-assessment](docs/program-management/nist-csf/README.md) | The practice API scored on 22 categories, two gaps closed with a [security policy](SECURITY.md) and an incident plan, and the scores before and after |
| [AI tool governance](docs/program-management/ai-governance/README.md) | A usage policy and assessment of the AI test generator: eight risks drafted from its README, three more found in its code |
| [Operating cadence](docs/program-management/operating-cadence/README.md) | Forums, decision rights and quality gates for an invented three-team program, with a checklist that finds the missing records and evidence |
| [Strategic account review](docs/program-management/account-review/README.md) | A review template and three warning rules over invented customer histories: 3 of 5 escalations seen coming, and why the other 2 were not |
| [Sprint metrics](docs/program-management/scrum-metrics/README.md) | Velocity, predictability and cycle time for two invented sprints, and what they cannot forecast |
| [Process redesign](docs/program-management/process-redesign/README.md) | A refund process: four suspected causes tested against invented tickets, one rejected, and the redesign modelled on the same tickets |
| [Change readiness](docs/program-management/change-readiness/README.md) | A survey scored by team (small teams not shown), a plan for the lowest team shown, a change plan and a thirty-day adoption check |
| [Business case](docs/program-management/business-case/README.md) | Three options for password resets with payback, and the two assumptions out of ten that change the decision |
| [Statement of work](docs/program-management/statement-of-work/README.md) | A statement of work and a change-request template, and a scope-change test that caught 5 of 5 planted unapproved changes in an invented work log |
| [Document review](docs/program-management/document-review/README.md) | A ten-line checklist for a set of documents, with a script that caught 6 of 6 planted mismatches in figures, references and revisions |
| [Feedback synthesis](docs/program-management/feedback-synthesis/README.md) | Forty invented tickets and reviews grouped by an AI draft: 3 of 5 themes wrong on the check, and 36 of 40 items in the right one |

## How a change gets tested

```mermaid
flowchart TD
  A["Someone proposes a change<br/>(a pull request)"] --> B["Quick checks, about 1.5 minutes<br/>unit, API and performance tests,<br/>plus the browser smoke tests"]
  B -->|"all green"| C["Reviewed and merged"]
  B -->|"something failed"| A
  C --> D["Full test run on the main version<br/>and again every night"]
  D --> E["Live dashboard<br/>is the suite healthy?"]
  D --> F["Published test reports<br/>what exactly ran and passed"]
  D --> G["Flaky-test issues<br/>tests that pass only on a retry"]
  D -.->|"when releasing"| H["Release gate<br/>go or no-go for a deployment"]
```

[![The test reports page: one row per suite with its CI result and a link to the HTML report](docs/assets/reports-index.png)](docs/assets/reports-index.png)

*The [test reports](https://rizvihiqrar.github.io/qa-automation-platform/reports/) page: one report per suite, from the latest full run.*

[![The traceability matrix: 18 of 18 requirements passing, 119 of 119 cases passed, each requirement listed with its test cases](docs/assets/traceability-matrix.png)](docs/assets/traceability-matrix.png)

*The [traceability matrix](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/): each API requirement, the test cases that check it, and their latest results.*

[![The LLM judge traces page: 900 AI tests, 900 with a trace, 0 problems](docs/assets/langfuse-traces.png)](docs/assets/langfuse-traces.png)

*[Every AI test](https://rizvihiqrar.github.io/qa-automation-platform/reports/langfuse-traces/) linked to the record of what the AI was asked and answered, from a self-hosted Langfuse.*

Flaky-test issues are opened and closed automatically: see [the `flaky-test` label](https://github.com/rizvihiqrar/qa-automation-platform/issues?q=label%3Aflaky-test).

## Results

Each number links to where it comes from. The CI figures are as of 2026-11-09; the live dashboard always has today's.

| Result | Number | Source |
|---|---|---|
| CI jobs passing on main | 44 of 44 (every package has at least one job; the rest are lint, type-check, test shards, the ZAP scan and similar) | [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) |
| CI runs fully green on main | 100% of the 31 runs in the dashboard's window (the nightly run of 2026-10-31, which failed in two jobs that call a public API and passed on the next run of the same commit, has left the window) | [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) |
| Flaky job results | 1 in the dashboard's window of about 77 runs on all branches, in the banking UI job: on 2026-11-08 Firefox never connected to Cypress and no test ran, fixed in PR #147: the job now retries Cypress once, and only when that message appears. It has not come back in the runs since. (A Cypress test that read a reply before it arrived on 2026-10-30, fixed the same day, has left the window.) A failure in the dependency audit alone isn't counted as flaky, since a new advisory says nothing about the job | [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) |
| Mutation score, shopping cart module | 89.2% (198 of 222 changes caught) | [mutation-testing-demo](packages/mutation-testing-demo/README.md) |
| Mutation score, AI-written discount code | 93.9% of 412 changes caught by designed cases and properties together | [scoreboard](docs/ai-written-code/scoreboard.md#and-mutation-testing) |
| Flaky-test tracking | Last 14 runs on main; catches a test failing 1 run in 5 about 96% of the time, 1 in 100 only 13% | [flaky-test-analyzer](packages/flaky-test-analyzer#how-sure-are-we-run-to-run-variance) |
| Money, race, ledger-check and UI mistakes put back on purpose and caught, banking API | 197 of 197 | [banking-api](packages/banking-api/TECHNICAL.md#deliberate-breaks) |
| Visual bugs planted in the banking UI and caught by the screenshot comparison (a button a few shades off, a 4 px shift, a missing button, a clipped amount, unreadable dark mode, a wrapped column) | 6 of 6 | [visual-regression-demo](packages/visual-regression-demo/TECHNICAL.md#planted-visual-bugs) |
| Planted bugs in the course practical caught by the model answer, each by its own check only | 6 of 6 | [money-course](packages/money-course/TECHNICAL.md#the-model-answer-is-proven-against-each-bug) |
| Requirements traced to passing tests | 18 of 18, 119 of 119 cases | [traceability matrix](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/) |
| AI tests with a matching trace | 900 of 900 | [Langfuse traces](https://rizvihiqrar.github.io/qa-automation-platform/reports/langfuse-traces/) |
| Bugs found and fixed | Real ones, each with its fix | [full list](TECHNICAL.md#bugs-found-and-fixed-while-building-this) |

**What it has found so far:** real bugs, not just green ticks. A login that froze every other user for 70 milliseconds, an API that sold more stock than it had and let delivered orders go back to pending, an API anyone could sign admin tokens for with a secret printed in this repository, a webhook processed twice, a tool that rejected every rule on Windows, and test reports that would have published live access tokens. Five have full [root-cause write-ups](docs/rca/README.md).

**Two results in numbers**

- **A performance bug found by load testing** ([k6-performance](packages/k6-performance)): browsing slowed to 67–84 ms (p95) whenever users logged in, because password hashing blocked Node's main thread. Moving the hashing to a thread pool brought p95 down to 1 ms and logins from 72 to 40 ms. The first threshold (250 ms) had passed the bug, so the limits are now set from measurements.
- **AI-written tests, reviewed before they count** ([ai-test-generator](packages/ai-test-generator)): 10 of 10 generated specs passed the automated review and 42 of 43 tests passed on their first run. The review caught a test with no assertion that Playwright reported as passing. The 43 tests now run as a regression suite split across 3 CI runners, with a check that no test was lost or run twice.

## Words used on this page

| Term | Meaning |
|---|---|
| CI (continuous integration) | A service (here, GitHub Actions) that runs every test automatically whenever the code changes |
| Pull request | A proposed change, checked and reviewed before it becomes part of the main version |
| Smoke test | A short check of the most important paths, run first because it's fast |
| Regression test | A test that makes sure something that used to work still works |
| Flaky test | A test that sometimes passes and sometimes fails without any code change; it erodes trust in the whole suite |
| Shard | One slice of a test suite; slices run on separate machines at the same time |
| API | The way programs talk to each other, without a screen |

## Roadmap

See [ROADMAP.md](ROADMAP.md): one module a day for 30 days, each through its own pull request. The plan is complete and released as [v1.0.0](https://github.com/rizvihiqrar/qa-automation-platform/releases/tag/v1.0.0); [RETROSPECTIVE.md](RETROSPECTIVE.md) covers what worked, what didn't, and what v1.0 doesn't prove. Phase 2 (Days 31–60) is planned in the same file.

No employer code or data is included. Everything here targets public demo apps or local mock services. See the [technical guide](TECHNICAL.md#notes) for the notes on live services.
