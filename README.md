[![QA Automation Platform: one repository of tests, one CI pipeline, live results](docs/assets/banner.svg)](https://rizvihiqrar.github.io/qa-automation-platform/)

# QA Automation Platform

[![CI](https://github.com/rizvihiqrar/qa-automation-platform/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rizvihiqrar/qa-automation-platform/actions/workflows/ci.yml)
[![Dashboard](https://github.com/rizvihiqrar/qa-automation-platform/actions/workflows/dashboard.yml/badge.svg?branch=main)](https://rizvihiqrar.github.io/qa-automation-platform/)
[![Release v1.0.0](https://img.shields.io/github/v/release/rizvihiqrar/qa-automation-platform)](https://github.com/rizvihiqrar/qa-automation-platform/releases/tag/v1.0.0)

One repository of test automation work, run by one CI pipeline: browser tests, API tests, contract tests, AI-assisted test generation, test data, SQL data-integrity checks, and the tooling that keeps a suite trustworthy. It is a working example of how a team catches broken changes automatically, and it has found real bugs in the code it tests (see [Results](#results)).

**[Technical guide →](TECHNICAL.md)**


## Start here

- **What it is:** One repository of 74 test projects run by one CI pipeline, with a live page of the results.
- **Open first:** [the live CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/)
- **Run it:** `npm ci`, then `cd packages/qa-practice-api && npm ci && npm test`

> **If you have five minutes**, open these three packages. Together they show the depth behind the list below:
>
> - [**banking-api**](packages/banking-api): exact money in whole minor units (cents, yen, fils), transfers that move money once even when sent twice, and 197 of 197 built-in bugs caught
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

- **Scale:** 74 packages, about 8,890 automated tests and checks, one CI pipeline with a job per package, so one failure never hides another
- **Live:** a [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) of pass rate, run time and flaky jobs, rebuilt after every run on main
- **Flaky tests:** tracked across the last 14 runs, one GitHub issue each, opened and closed automatically
- **AI tests reviewed** before they count, and an AI grader checked against a person’s answers
- **Release gate:** blocks a deployment, with reasons, when a rule is broken

<details>
<summary><b>More about how it runs</b></summary>

- [Published test reports](https://rizvihiqrar.github.io/qa-automation-platform/reports/) for every suite, with tokens redacted before publishing
- A [traceability matrix](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/): each API requirement, the test cases that check it, and their latest results
- Pull requests run a quick smoke set; main and the nightly run do everything
- Load testing that found a real performance bug, now fixed
- Every AI test linked to the record of what the AI was asked and answered, in a self-hosted Langfuse
- Mutation testing that deliberately breaks code to prove the tests would notice
- Playwright and Cypress both: a banking UI tested by Cypress in Chrome and Firefox, where a double click or a lost reply still moves money once
- A daily CI health check, and an automatic one-time re-run when CI fails on main
- Uptime monitoring: a real browser checks four public sites every 30 minutes, the history sits on the dashboard, and a site that fails twice in a row opens a GitHub issue that closes itself on recovery
- Strict TypeScript in twenty-six packages, type-checked in CI with no build step

</details>

## The packages

Counts are automated checks. The [full descriptions](TECHNICAL.md#package-reference) are in the technical guide.

### Flagship packages

| Package | What it does | Checks |
|---|---|---:|
| [banking-api](packages/banking-api) | Banking API and UI with exact money and safe retries; 197 of 197 built-in bugs caught. | 594 |
| [qa-practice-api](packages/qa-practice-api) | A REST API built to be tested: 119 designed cases, in memory and on real Postgres. | 554 |
| [ai-test-generator](packages/ai-test-generator) | AI-written browser tests, reviewed before they count: 42 of 43 passed first run. | 146 |
| [hcm-conversion-validation](packages/hcm-conversion-validation) | HR and payroll conversion checks in Python: three mock cycles take 22 exceptions to 0. | 200 |
| [k6-performance](packages/k6-performance) | Load and spike tests that found each login froze other requests for about 70 ms. | 8 |
| [release-gate](packages/release-gate) | Reads smoke, contract and performance results and blocks a deployment with reasons; its plan check caught all 23 built-in faults. | 235 |
| [llm-judge-check](packages/llm-judge-check) | Checks an AI grader against a person’s answers; 900 of 900 AI tests traced. | 91 |
| [flaky-test-analyzer](packages/flaky-test-analyzer) | Finds tests that only pass on a retry and keeps one GitHub issue per test; 37 tests cover it. | 37 |

<details>
<summary><b>The other 32 packages, by area</b></summary>

### UI

| Package | What it does | Checks |
|---|---|---:|
| [multi-user-flow-patterns](packages/multi-user-flow-patterns) | Runs several users at once to catch bugs that only appear when people share a system; 9 tests. | 9 |
| [visual-regression-demo](packages/visual-regression-demo) | Screenshot comparisons of the banking UI; catches 6 of 6 built-in visual bugs. | 46 |
| [selector-drill](packages/selector-drill) | Measures which of three selector styles still find 30 elements after four layout changes. | 11 |
| [browser-matrix](packages/browser-matrix) | 11 probes of where Chromium, Firefox and WebKit differ, with no paid grid. | 39 |
| [bdd-playwright-demo](packages/bdd-playwright-demo) | Plain-language scenarios a product owner can read: 9 scenarios, 30 steps. | 13 |
| [a11y-aoda-audit](packages/a11y-aoda-audit) | Audits a demo store against WCAG 2.0 AA, as Ontario’s AODA requires, before and after fixes. | 30 |

### API

| Package | What it does | Checks |
|---|---|---:|
| [api-drift-checker](packages/api-drift-checker) | Checks a live API against its written contract; its first run found 2 real bugs. | 56 |
| [api-pytest](packages/api-pytest) | The same 40 designed API cases written again in Python with pytest, under the same case IDs. | 40 |
| [repro-from-logs](packages/repro-from-logs) | Replays request logs to rebuild customer-style failures; 5 of 6 cases reproduce. | 48 |
| [webhook-harness](packages/webhook-harness) | Proves a webhook receiver rejects forged or replayed messages and processes each once; 301 seconds old fails, 299 passes. | 21 |
| [graphql-test-suite](packages/graphql-test-suite) | Tests a GraphQL API: queries, errors and partial results, in 33 tests. | 33 |
| [postman-api-collection](packages/postman-api-collection) | API checks in Postman, runnable from the command line: 12 requests, 25 checks. | 25 |
| [food-truck-postman](packages/food-truck-postman) | Payments and order flows tested from Postman and Newman; 9 built-in bugs must fail every run. | 305 |
| [contract-testing-demo](packages/contract-testing-demo) | Checks a live API matches what the app expects; asks a Pact Broker if it can ship (36 tests). | 36 |
| [sql-data-integrity](packages/sql-data-integrity) | 15 SQL rules over an orders database that list the exact rows breaking them. | 35 |
| [test-data-factory](packages/test-data-factory) | Generates realistic, repeatable test data as JSON, CSV or SQL, with 36 tests. | 36 |

### Performance

| Package | What it does | Checks |
|---|---|---:|
| [supply-chain-api](packages/supply-chain-api) | Purchasing, inventory and shipping: 4 worked examples, each with a built-in bug its test catches. | 52 |
| [worker-scaling-benchmark](packages/worker-scaling-benchmark) | Measures whether parallel workers make a suite faster; on one real suite, 4 workers ran at 0.75x. | 12 |

### AI quality

| Package | What it does | Checks |
|---|---|---:|
| [qa-for-ai-features](packages/qa-for-ai-features) | Tests an AI feature’s response format, response time and safety refusals in 12 tests. | 12 |
| [ai-eval-gate](packages/ai-eval-gate) | Blocks a prompt change that makes an AI worse; 2 eval sets, 40 real log windows, every quote checked. | 67 |
| [ai-feature-checks](packages/ai-feature-checks) | Checks an AI feature's cost, speed and model updates, and repeatable experiments; a risky update is blocked on 4 regressions. | 76 |

### CI tooling and helpers

| Package | What it does | Checks |
|---|---|---:|
| [ci-dashboard](packages/ci-dashboard) | Live page of CI health, published reports, traceability matrix and uptime of 4 sites. | 135 |
| [synthetic-monitor](packages/synthetic-monitor) | A real browser checks four public sites every 30 minutes and files its own issues. | 56 |
| [ci-and-flaky-tooling](packages/ci-and-flaky-tooling) | A manager’s quality report, a quality gate policy file and a CI cost audit; the November report covers 124 runs. | 124 |
| [mutation-testing-demo](packages/mutation-testing-demo) | Deliberately breaks code to prove the tests notice: 89.2% of changes caught. | 89 |
| [pipeline-templates-demo](packages/pipeline-templates-demo) | One reusable pipeline written for 3 CI platforms: GitHub Actions, GitLab CI and Azure DevOps. | 28 |
| [matrix-build-demo](packages/matrix-build-demo) | Runs the same 99 tests across several Node versions and operating systems. | 99 |
| [defect-report-linter](packages/defect-report-linter) | Checks bug reports for missing steps, results, severity and evidence, with 20 tests. | 20 |
| [test-management-kit](packages/test-management-kit) | 52 test cases as plain data, sent to TestRail and Jira, each tested against a local mock. | 128 |
| [schema-docs](packages/schema-docs) | Writes a data dictionary from a database, fails when it goes stale, and finds 11 built-in problems. | 716 |
| [evidence-pack](packages/evidence-pack) | Saves a screenshot per step into one report the Release Gate reads, and shows later edits (25 tests). | 25 |
| [llm-run-report](packages/llm-run-report) | Reports one LLM run: right answers, mock claims, speed and cost per question; fails over budget (3 stub runs). | 75 |
| [linux-drill](packages/linux-drill) | Thirteen pass or fail checks on a practice VM's disk, logs, services and permissions; finds 8 built-in faults. | 146 |
| [git-habits](packages/git-habits) | Git templates and an audit of 14 habits, 6 from a repository and 8 from branch protection (186 tests). | 186 |
| [docker-packaging](packages/docker-packaging) | A service image and hardened compose file; 9 Dockerfile rules checked and tests that build and run both. | 101 |
| [release-pipeline](packages/release-pipeline) | A release pipeline where the Release Gate must say go before deploy; 7 workflow rules checked (135 tests). | 135 |
| [kubernetes-starter](packages/kubernetes-starter) | Desk Queue on a local kind cluster; 12 manifest rules checked and 9 cluster tests run it for real. | 110 |
| [terraform-stack](packages/terraform-stack) | The Desk Queue stack as Terraform; 8 plan rules checked and real apply, drift and destroy run in 76 tests. | 76 |
| [monitoring-pack](packages/monitoring-pack) | Prometheus alerts and a Grafana dashboard checked by 7 rules; the real stack fires them in 72 tests. | 72 |
| [gitops-demo](packages/gitops-demo) | A Git-to-cluster sync loop; 5 kinds of hand-made drift caught and healed on a real kind cluster in 65 tests. | 65 |
| [playwright-reporter](packages/playwright-reporter) | A Playwright reporter: failures grouped by cause, flaky tests, slowest tests and changes since the last run (35 tests). | 35 |
| [self-healing-check](packages/self-healing-check) | Measures three self-healing locators on 21 page changes: the guarded one heals 12 of 13, hides 1 of 8 defects. | 26 |
| [access-review-check](packages/access-review-check) | A mock role-assignments file checked by 8 rules: no standing Owner, small blast radius, least privilege. | 81 |
| [alert-budget-check](packages/alert-budget-check) | Alert and budget files checked by 7 rules: every resource type alerted, budgets warn at 50, 80 and 100 percent. | 65 |
| [gateway-fallback-test](packages/gateway-fallback-test) | A gateway that falls back when the primary is cut, slow or reset, proved with 12 real Toxiproxy faults. | 47 |
| [azure-architecture](packages/azure-architecture) | Six Azure projects drawn in Mermaid, each saying what was tested and not deployed; 8 rules check the claims. | 52 |
| [quality-gate-check](packages/quality-gate-check) | A new-code quality gate of 9 conditions, 9 checks against loosening it, and a workflow that skips until connected. | 57 |
| [spec-to-tests](packages/spec-to-tests) | Drafts 13 test cases from a spec and blocks release until a named person decides each one (37 tests). | 37 |
| [qa-agent-skill](packages/qa-agent-skill) | Tests an AI skill file with a lint, a trigger check and a benchmark: 7 of 8 right (42 tests). | 42 |
| [multi-agent-handoff](packages/multi-agent-handoff) | Four assistant roles share one context and every hand-off is checked: 4 of 4 built-in mistakes caught. | 34 |
| [knowledge-graph-demo](packages/knowledge-graph-demo) | Builds a graph from text with a source on every link; 12 of 12 labelled facts found, none guessed. | 34 |
| [mcp-tool-server](packages/mcp-tool-server) | A small local tool server for AI assistants with checked inputs and a call log: 10 of 10 steps right. | 44 |
| [secure-rag-check](packages/secure-rag-check) | Tests that a document Q&A system never shows a person a document they cannot open: 5 of 5 mistakes caught. | 37 |
| [agent-limits-check](packages/agent-limits-check) | Tests an AI helper stops at its limits and asks before writing: 5 of 5 built-in bugs caught. | 36 |
| [validation-pack](packages/validation-pack) | Qualifies the practice API against 11 requirements in 34 scripted steps with an audit trail; 4 built-in faults fail it. | 66 |
| [python-ops-toolkit](packages/python-ops-toolkit) | Python tools that check a web log and a CSV file, then report; find 3 and 8 built-in problems. | 186 |
| [enablement-trackers](packages/enablement-trackers) | Three trackers for onboarding paths, month-end close and process health; the checks find all 16 built-in problems. | 625 |
| [ap-controls](packages/ap-controls) | Three-way match of orders, receipts and invoices plus a vendor payment-hold gate, finding all 16 built-in problems. | 577 |
| [rollout-gate](packages/rollout-gate) | Checks each rollout stage against 4 gates, and a breach rolls back for good (6 built-in scenarios). | 494 |
| [upload-audit](packages/upload-audit) | Read-only SQL queries audit uploaded work lines for gaps, late entries, duplicates and cost drift, finding all 20 built-in problems. | 507 |
| [shadow-compare](packages/shadow-compare) | Compares a live service with its replacement on the same requests and reports only differences: all 8 built-in ones. | 233 |
| [import-checks](packages/import-checks) | Checks bulk-upload files against a column spec and writes the column docs from it; finds all 15 built-in problems. | 261 |
| [log-signature-grouper](packages/log-signature-grouper) | Groups thousands of log errors into patterns and flags those new since last release; 15 tests. | 15 |
| [exploratory-session-tracker](packages/exploratory-session-tracker) | Charters, timeboxes and tagged notes that turn exploratory sessions into a team debrief; 14 tests. | 14 |
| [sentry-error-demo](packages/sentry-error-demo) | Reports a handled and an unhandled error to Sentry with the right release and no secrets; 29 checks send nothing. | 29 |

### Learning

| Package | What it does | Checks |
|---|---|---:|
| [money-course](packages/money-course) | A short course on testing money: 6 objectives, quizzes and 6 built-in bugs. | 30 |

</details>

## Process documents

<details>
<summary><b>13 documents: the thinking around the code</b></summary>

Not code: the thinking around it. Each keeps its facts in a data file that a test compares with the repository.

| Document | What it shows |
|---|---|
| [Backlog and acceptance criteria](docs/product-and-support/backlog/README.md) | User stories for qa-practice-api tied to tests and recorded gaps, in a checked priority order, with a sprint review |
| [AI tool use on product tasks](docs/product-and-support/ai-use/README.md) | A draft specification, a feedback summary and a prototype from free AI models, with the errors caught in each |
| [NIST CSF 2.0 self-assessment](docs/program-management/nist-csf/README.md) | The practice API scored on 22 categories, two gaps closed with a [security policy](SECURITY.md) and an incident plan, and the scores before and after |
| [AI tool governance](docs/program-management/ai-governance/README.md) | A usage policy and assessment of the AI test generator: eight risks drafted from its README, three more found in its code |
| [Operating cadence](docs/program-management/operating-cadence/README.md) | Forums, decision rights and quality gates for a mock three-team program, with a checklist that finds the missing records and evidence |
| [Strategic account review](docs/program-management/account-review/README.md) | A review template and three warning rules over mock customer histories: 3 of 5 escalations seen coming, and why the other 2 were not |
| [Sprint metrics](docs/program-management/scrum-metrics/README.md) | Velocity, predictability and cycle time for two mock sprints, and what they cannot forecast |
| [Process redesign](docs/program-management/process-redesign/README.md) | A refund process: four suspected causes tested against mock tickets, one rejected, and the redesign modelled on the same tickets |
| [Change readiness](docs/program-management/change-readiness/README.md) | A survey scored by team (small teams not shown), a plan for the lowest team shown, a change plan and a thirty-day adoption check |
| [Business case](docs/program-management/business-case/README.md) | Three options for password resets with payback, and the two assumptions out of ten that change the decision |
| [Statement of work](docs/program-management/statement-of-work/README.md) | A statement of work and a change-request template, and a scope-change test that caught 5 of 5 built-in unapproved changes in a mock work log |
| [Document review](docs/program-management/document-review/README.md) | A ten-line checklist for a set of documents, with a script that caught 6 of 6 built-in mismatches in figures, references and revisions |
| [Feedback synthesis](docs/program-management/feedback-synthesis/README.md) | Forty mock tickets and reviews grouped by an AI draft: 3 of 5 themes wrong on the check, and 36 of 40 items in the right one |

</details>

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
  D -.->|"when releasing"| H["Release gate (go / no-go)"]
```

[![The test reports page: one row per suite with its CI result and a link to the HTML report](docs/assets/reports-index.png)](docs/assets/reports-index.png)

*Snapshot of 2026-10-20. The live [test reports](https://rizvihiqrar.github.io/qa-automation-platform/reports/) page has one report per suite from the latest full run.*

[![The traceability matrix: 18 of 18 requirements passing, 119 of 119 cases passed, each requirement listed with its test cases](docs/assets/traceability-matrix.png)](docs/assets/traceability-matrix.png)

*Snapshot of 2026-10-20. The live [traceability matrix](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/) has each API requirement, its test cases and today’s results.*

[![The LLM judge traces page: 900 AI tests, 900 with a trace, 0 problems](docs/assets/langfuse-traces.png)](docs/assets/langfuse-traces.png)

*Snapshot of 2026-10-20. The live page links [every AI test](https://rizvihiqrar.github.io/qa-automation-platform/reports/langfuse-traces/) to what the AI was asked and answered, from a self-hosted Langfuse.*

Flaky-test issues are opened and closed automatically: see [the `flaky-test` label](https://github.com/rizvihiqrar/qa-automation-platform/issues?q=label%3Aflaky-test).

## Results

Each number links to where it comes from. The CI figures are as of 2026-12-23; the live dashboard always has today's.

| Result | Number | Source |
|---|---|---|
| CI jobs passing on main | 61 of 61 (every package has at least one job; the rest are lint, type-check, test shards, the ZAP scan and similar) | [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) |
| CI runs fully green on main | 94.7%: 18 of the 19 runs in the dashboard's window | [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) |
| Flaky job results | 0 job results in 76 runs on all branches; the last flakiness had one cause, an unpinned dependency, [fixed in PR #244](https://github.com/rizvihiqrar/qa-automation-platform/pull/244) | [CI dashboard](https://rizvihiqrar.github.io/qa-automation-platform/) |
| Mutation score, shopping cart module | 89.2% (198 of 222 changes caught) | [mutation-testing-demo](packages/mutation-testing-demo/README.md) |
| Mutation score, AI-written discount code | 93.9% of 412 changes caught by designed cases and properties together | [scoreboard](docs/ai-written-code/scoreboard.md#and-mutation-testing) |
| Flaky-test tracking | Last 14 runs on main; catches a test failing 1 run in 5 about 96% of the time, 1 in 100 only 13% | [flaky-test-analyzer](packages/flaky-test-analyzer#how-sure-are-we-run-to-run-variance) |
| Money, race, ledger-check and UI mistakes put back on purpose and caught, banking API | 197 of 197 | [banking-api](packages/banking-api/TECHNICAL.md#deliberate-breaks) |
| Built-in visual bugs in the banking UI and caught by the screenshot comparison (a button a few shades off, a 4 px shift, a missing button, a clipped amount, unreadable dark mode, a wrapped column) | 6 of 6 | [visual-regression-demo](packages/visual-regression-demo/TECHNICAL.md#built-in-visual-bugs) |
| Built-in bugs in the course practical caught by the model answer, each by its own check only | 6 of 6 | [money-course](packages/money-course/TECHNICAL.md#the-model-answer-is-proven-against-each-bug) |
| Requirements traced to passing tests | 18 of 18, 119 of 119 cases | [traceability matrix](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/) |
| AI tests with a matching trace | 900 of 900 | [Langfuse traces](https://rizvihiqrar.github.io/qa-automation-platform/reports/langfuse-traces/) |
| Bugs found and fixed | Real ones, each with its fix | [full list](TECHNICAL.md#bugs-found-and-fixed-while-building-this) |

**What it has found so far:** real bugs, not just green ticks. A login that froze every other user for 70 milliseconds, an API that sold more stock than it had and let delivered orders go back to pending, an API anyone could sign admin tokens for with a secret printed in this repository, a webhook processed twice, a tool that rejected every rule on Windows, and test reports that would have published live access tokens. Five have full [root-cause write-ups](docs/rca/README.md).

**Two results in numbers**

- **A performance bug found by load testing** ([k6-performance](packages/k6-performance)): browsing slowed to 67–84 ms (p95) whenever users logged in, because password hashing blocked Node's main thread. Moving the hashing to a thread pool brought p95 down to 1 ms and logins from 72 to 40 ms. The first threshold (250 ms) had passed the bug, so the limits are now set from measurements.
- **AI-written tests, reviewed before they count** ([ai-test-generator](packages/ai-test-generator)): 10 of 10 generated specs passed the automated review and 42 of 43 tests passed on their first run. The review caught a test with no assertion that Playwright reported as passing. The 43 tests now run as a regression suite split across 3 CI runners, with a check that no test was lost or run twice.

## Words used on this page

<details>
<summary><b>Glossary</b></summary>

| Term | Meaning |
|---|---|
| CI (continuous integration) | A service (here, GitHub Actions) that runs every test automatically whenever the code changes |
| Pull request | A proposed change, checked and reviewed before it becomes part of the main version |
| Smoke test | A short check of the most important paths, run first because it's fast |
| Regression test | A test that makes sure something that used to work still works |
| Flaky test | A test that sometimes passes and sometimes fails without any code change; it erodes trust in the whole suite |
| Shard | One slice of a test suite; slices run on separate machines at the same time |
| API | The way programs talk to each other, without a screen |

</details>

## Roadmap

See [ROADMAP.md](ROADMAP.md): one module a day for 30 days, each through its own pull request. The plan is complete and released as [v1.0.0](https://github.com/rizvihiqrar/qa-automation-platform/releases/tag/v1.0.0); [RETROSPECTIVE.md](RETROSPECTIVE.md) covers what worked, what didn't, and what v1.0 doesn't prove. Phase 2 (Days 31–60) is planned in the same file.

No employer code or data is included. Everything here targets public demo apps or local mock services. See the [technical guide](TECHNICAL.md#notes) for the notes on live services.
