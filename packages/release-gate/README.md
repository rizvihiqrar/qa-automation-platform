# release-gate

Decides whether a release can go out: it reads the results of earlier checks (smoke tests, the API contract check, the k6 performance run), applies a policy, and returns **GO** or **NO-GO** with the reasons. The [Release workflow](../../.github/workflows/release.yml) only runs its deploy job on GO.

**233 tests · 23 plan faults found · 16 note faults found · 20-run drift baseline**

[Gate](#the-gate) · [Memo and ITIL](#memo-and-itil-change-types) · [Readiness and Plan](#readiness-and-plan) · [Notes](#release-notes-for-users) · [Drift](#the-release-drift-check) · [Promotion](#build-promotion-gated-on-smoke) · [Tests](#tests)

Committed examples: release 1.4.0, **NO-GO** ([memo](examples/memos/1.4.0.md), [page](examples/pages/1.4.0.html)) and release 1.4.1, **GO** ([memo](examples/memos/1.4.1.md), [page](examples/pages/1.4.1.html)).

**[Technical guide →](TECHNICAL.md)**

**Overview:** a release gate is the automated "are we sure?" before shipping. Instead of someone reading several test reports, the gate reads them, applies agreed rules, and blocks the release with a clear reason when a rule is broken.

---

## The Gate

The policy, the inputs and the workflow that runs the decision.

### Example

```
## Release gate for 1.4.0: ⛔ NO-GO

| Check | Result | Detail |
|---|---|---|
| smoke-tests | pass | 10/10 passed, 0 failed, 0 flaky |
| api-contract | fail | 18/20 responses match the spec |
| performance | pass | 6/6 thresholds met |

**Blocking:**
- api-contract: 18/20 responses match the spec
```

In GitHub Actions the same table goes into the job summary.

### Policy

`gate.policy.json`:

```json
{
  "requiredChecks": ["smoke-tests", "api-contract", "performance"],
  "maxFailedTests": 0,
  "maxFlakyTests": 1
}
```

| Rule | Blocks when |
|---|---|
| Required checks | A listed check has no result (it didn't run, or its file is missing) |
| `maxFailedTests` | More tests failed than allowed |
| `maxFlakyTests` | More tests passed only on retry than allowed |
| No tests | A test suite ran zero tests, or a test file failed to load |
| Performance | Any k6 threshold was missed (the report names it) |
| Other checks | The check reported `passed: false` |

Test results are judged against the limits, not "any failure", so a team that allows one known failure can say so in the policy.

### Inputs

| Flag | Reads |
|---|---|
| `--playwright name=file` | Playwright JSON reporter output |
| `--k6 name=file` | k6 summary JSON (from `handleSummary`) |
| `--check name=file` | Any `{ "passed": true/false, "summary": "..." }`, e.g. `api-drift-checker --json` |

```bash
node src/cli.js --policy gate.policy.json --version 1.4.0 \
  --playwright smoke-tests=smoke.json \
  --check api-contract=contract.json \
  --k6 performance=performance.json
```

**Exit codes**

| Code | Meaning |
|---|---|
| 0 | GO |
| 1 | NO-GO |
| 2 | Bad arguments |

### The Release Workflow

`Release` (run it from the Actions tab with a version number):

1. **Verify and gate:** runs the qa-practice-api smoke tests, the API contract check and a k6 smoke test, then the gate. The checks are allowed to fail so the gate always gets to decide.
2. **Deploy to staging:** runs only if the gate said GO. The deployment is **simulated**: this portfolio has no real environment, so the step only records the deployment.

---

## Memo and ITIL Change Types

The one-page sign-off memo, and the change type that adds its own rules.

### The Go / No-Go Memo

The gate answers for the pipeline. The memo answers for the person who signs off. It is one page: the decision, what changed, what was tested in plain words, why it is not ready (when it is not), the known risks and a sign-off table.

Two examples are committed, a release that was held back and the release that fixed it:

| Memo | Decision | Why |
|---|---|---|
| [1.4.0](examples/memos/1.4.0.md) | NO-GO | 18 of 20 responses matched the API description, and what had to happen first is listed |
| [1.4.1](examples/memos/1.4.1.md) | GO | The same release after the two mismatches were fixed, with a "What made it ready" section |

The decision, the checks and the reasons always come from the gate, never from the hand-written release file: a release file that tries to set a decision is refused.

<details><summary>Command line</summary>

```bash
node src/cli.js --policy gate.policy.json --version 1.4.0 \
  --playwright smoke-tests=smoke.json --check api-contract=contract.json --k6 performance=performance.json \
  --release examples/release-1.4.0.json --memo memo.md
```

</details>

### ITIL Change Types

ITIL sorts changes by how much care they need. The gate now knows three:

| Type | Approval | Wait before release | Owed afterwards |
|---|---|---|---|
| Standard | none (pre-approved, low risk) | none | nothing |
| Normal | an approver is named | 24 hours after the request | nothing |
| Emergency | an approver is named, and the reason it cannot wait | none | a review within 5 days |

**An emergency change skips the wait, never the tests.** Every check still has to pass: a failed contract check is NO-GO whatever the change type. The change type only adds its own rules, and a broken one (no approver, a wait that is too short, no reason) blocks the release like a failed check, under the name `change-control`.

Add a `change` block to the release file:

```json
"change": {
  "type": "emergency",
  "requestedAt": "2026-11-22T08:00Z",
  "plannedFor": "2026-11-22T10:00Z",
  "approvedBy": "Release manager",
  "reason": "The partner integration goes live today, so the release cannot wait the usual day."
}
```

The memo gets a "Change type" section in plain words, with who approved and what is owed. The waits and the review period are policy settings (`changeTypes` in `gate.policy.json`); without them the table above applies. A release file with no `change` block works exactly as before, unless the policy sets `"requireChange": true`: then a release with no change type is blocked. A `change` block that cannot be read (an unknown type, a date that does not exist) is a failed `change-control` check in the table, with the reason.

---

## Readiness and Plan

One page that shows the whole release, and a check that finds the holes in the plan.

### The Release Readiness Page

One generated page per release, built from files the repo already has, so it is a view and not another manual report. It shows the decision and the reasons, each check, every requirement with its tests, open defects by severity, quarantined tests, the dependency audit and ZAP results, and the change type with any review that is owed.

The page cannot disagree with the gate. Three readiness checks go through the same gate as the smoke tests:

| Check | Blocks when |
|---|---|
| `requirements` | A requirement has a failing test, or no passing test (a quarantined test is not evidence) |
| `open-defects` | More open defects than the limit for a severity (default: no open critical or high; `maxOpenDefects` in the policy changes it) |
| `security` | The dependency audit or the ZAP baseline failed or was not reported |

A readiness file that is missing or has a wrong field fails the gate with its own `readiness` check, so nothing is quietly skipped.

| Page | Decision | Why |
|---|---|---|
| [1.4.0](examples/pages/1.4.0.html) | NO-GO | the contract check, a failing requirement and one open high defect |
| [1.4.1](examples/pages/1.4.1.html) | GO | the same release after the fixes, as an emergency change with a review owed |

<details><summary>Command line</summary>

```bash
node src/cli.js --policy examples/policy-readiness.json --version 1.4.1 \
  --playwright smoke-tests=smoke.json --check api-contract=contract.json --k6 performance=performance.json \
  --release examples/release-1.4.1.json --memo memo.md \
  --readiness examples/readiness-1.4.1.json --page readiness.html
```

</details>

The page is one file with no scripts or outside links, readable on a phone, and every word from the input files is escaped. `--today 2026-11-22` makes it flag an owed review that is late; without it the page gives no verdict on that.

### The Release Plan Check

A release needs a plan, and a plan can have holes that nobody sees until release day. One file per release holds the whole plan: the tasks and what each depends on (the dependency map), a RACI letter per role for each task, a risk register, the decision points with a success measure, and a change log that says which tests each change touches. The check reads it and names what is missing. It is one more check in the gate, called `release-plan`, so a plan with a hole blocks the release.

| What it finds | Example |
|---|---|
| A dependency that is missing, unknown or circular | A task nothing waits for; two tasks that wait for each other (the path is shown) |
| A task due before the task it needs | T2 due 19 November, but it needs T1 which is due 20 November |
| No one accountable, or two (RACI) | Exactly one A per task, at least one R, and every role is one of the plan's roles |
| An open risk with no owner, or a high risk with no mitigation | A risk that links to a test or defect that does not exist is found when the readiness file is given |
| A decision with nobody to decide it, no success measure, or a date after the release | |
| A change that names no tests | So nothing says what to rerun for it |
| A task that is not done before the decision, or is late | Late needs today's date (`--today`) |

A **built-in set** measures it: 23 faults are put into a good plan one at a time (a missing dependency, a circle, two accountable roles, an unowned risk and so on) and the check found all 23, with no problem reported on the good plan itself.

The status report is for a reader who has not seen the plan: what is late and what waits for it, the open risks worst first, the problems, the tests to rerun, and the dependency map as a diagram that GitHub draws. [The example](examples/plans/status-1.4.1.md) is the plan for release 1.4.1.

<details><summary>Command line</summary>

```bash
node src/cli.js --policy examples/policy-readiness.json --version 1.4.1 \
  --check api-contract=contract.json --plan examples/plan-1.4.1.json --status status.md \
  --readiness examples/readiness-1.4.1.json --today 2026-11-22
```

</details>

---

## Release Notes for Users

Release notes that promise something the product does not do are worse than none. Each note here is one sentence a customer reads, and it names the acceptance criteria it relies on. The check reads the notes beside the criteria (the rules in a spec file) and the latest test results, and finds a note that promises more than a test backs. It is one more check in the gate, called `release-notes`, so a note that lies blocks the release. When the whole gate says go, the customer notes are written; when it does not (a note that is not backed, or any other failed check), no file is written and an old copy is removed, so nothing unchecked is published.

| What it finds | Example |
|---|---|
| A note that names no criterion | So nothing says it was tested |
| A criterion that is not in the spec | A mistyped or removed rule id |
| A criterion whose latest result is not a pass | Failed, skipped, passed only on a retry, or no result at all |
| A figure the criteria never state | A note says 30,000 a day; the rule says 25,000 (25,000, 25000 and 25,000.00 are the same figure) |
| Wording a customer would not read | A rule id, an HTTP status such as 422, code in backticks, or a word such as JSON or API |
| Notes for another release | The notes say 1.4.0 and the gate was given `--version 1.4.1` |
| A note too long to read to the end | More than 280 characters |

A **built-in set** measures it: 16 faults are put into good notes one at a time (no criterion, a wrong id, a failing test, a missing result, a bigger limit than the rule, a status code, notes for another release, and so on) and the check found all 16, with no problem reported on the good notes. The test results come from the tests' own output: a `node --test` run in TAP form (`--tap`) and a Mocha JSON report such as the one Cypress writes (`--mocha`), matched on the criterion id each test title starts with. When one criterion has several tests, the worst result stands.

[The example](examples/notes-1.4.1.json) is four notes for the banking API at release 1.4.1; its [criteria](examples/criteria-banking.md) are word for word from the banking API's rules.

<details><summary>Command line</summary>

```bash
node src/cli.js --policy examples/policy-notes.json --version 1.4.1 \
  --notes examples/notes-1.4.1.json --criteria examples/criteria-banking.md \
  --tap examples/results-api.tap --mocha examples/results-ui.json \
  --published whats-new.md --notes-report notes-check.md
```

</details>

---

## The Release Drift Check

A release can pass every rule and still be slower or shakier than the last ones. The drift check compares one run with the history of past runs and flags a metric that moved more than normal run-to-run noise. The limit is not a number picked by hand: it is the median of the past runs plus six typical spreads, and a metric that never moved gets a 15 percent floor.

| Watched | Judged how |
|---|---|
| Time for the whole run, the slowest test, the median test (and k6 p95 and average) | Alert when above the noise limit; faster is never drift |
| Tests run | Alert on any difference from the usual number |
| Failed and flaky tests, k6 failed request rate | Alert on anything above the most seen before |

Proof on real data: [drift/history.json](drift/history.json) holds 20 real smoke runs of qa-practice-api (11 tests each). Each run, checked against the other 19, raises no alert. A built-in slowdown (every time 5 times longer), a built-in failure, a lost test and a new flaky test raise an alert on all 20. The machine is noisy (a whole run took 5 to 16 seconds), so a slowdown of 2 times is caught in about a third of the runs and 3 times in about half: the check is for big moves and any change in counts, not small ones.

<details><summary>Command line</summary>

```bash
node src/drift-cli.js --history drift/history.json --playwright smoke.json --label 1.5.0 --json drift-result.json
# then give the gate: --check drift=drift-result.json
```

</details>

---

## Build Promotion Gated on Smoke

A release should be the exact thing that was tested, not a rebuild of it. The image is built once and pushed with a `staging` tag. Smoke runs against that image, started by its digest from the registry. Only when smoke passes does the `release` tag move to the same digest. A red smoke run leaves `release` where it was.

| Step | What is checked |
|---|---|
| Build and push | One build; the registry gives back the image digest |
| Smoke | The container is started from `repo@digest`, never from a tag, and the container's own image name is compared with that digest |
| Re-tag | The registry copies the manifest, byte for byte, so the digest cannot change |
| After | The `release` digest must equal the tested digest, or the run stops with an error |

The real proof is `npm run test:promotion`, which runs in CI as the `release-gate-promotion` job: a registry in Docker, the real qa-practice-api image and its real smoke tests. In the green run the `release` tag ends on the tested digest. In the red run the API container starts with a wrong admin password, the smoke run fails, and the `release` tag stays on the older image.

<details><summary>Command line</summary>

```bash
node src/promote-cli.js --registry localhost:5000 --repo qa-practice-api \
  --context ../qa-practice-api --smoke "npx playwright test --grep @smoke" --smoke-cwd ../qa-practice-api \
  --container-env ADMIN_EMAIL=admin@qa-practice.test --container-env ADMIN_PASSWORD=...
```

</details>

Exit 0 when promoted, 1 when smoke failed, 2 on bad arguments. The registry in CI is a throwaway container, so nothing is published; to use GitHub's container registry, point `--registry` at `ghcr.io/<owner>` and sign in first.

---

## Tests

```bash
npm test                  # 233 tests, no Docker needed
npm run test:promotion    # 2 tests with a real registry, image and smoke run (Docker must be running)
```

A shared contract (`test/contract/gate-cases.json`, 18 cases) is run here and by the [Workbench Release Gate app](https://github.com/iqrar-rizvi/workbench), so the app's "same rules as this package" is checked: a rule changed on one side fails a test on the other (the app's CI compares its copy of the file with this one). Each side had a rule put back once to show the contract fails.

The adapter tests use a real Playwright smoke report and a real k6 summary. Each policy rule is tested in both directions, including a policy that allows a failure. The memo and drift tests each had a deliberate break put back once to show a test fails; the change type, readiness page and plan code had 65, and the release notes check had 31 (for example a wait that is one hour short, an emergency that overrides a failed check, a page that ignores the gate, an unescaped title), and each failed a test.
