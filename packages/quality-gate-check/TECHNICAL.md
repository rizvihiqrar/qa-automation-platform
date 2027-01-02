[← Back to overview](README.md)

# quality-gate-check: Technical Guide

How the gate, the policy and the runner work, what the workflow does, and what is not wired yet.

- [How it runs](#how-it-runs)
- [The files](#the-files)
- [The conditions and the policy](#the-conditions-and-the-policy)
- [The workflow](#the-workflow)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`src/gate.ts` parses the gate (a list of conditions) and a report (a map of metric to number), then runs two pure steps. `checkGate` compares the gate with the proposal in `FLOORS` and gives nine findings, `GP-1` to `GP-9`. `evaluate` judges the report against the gate's own conditions and gives one finding per condition (`QG-1` to `QG-9` for the real gate). `src/cli.ts` runs both and exits 1 if either has a failure. It never reads the clock, a network or an account.

## The files

| File | Holds |
|---|---|
| [`data/quality-gate.json`](data/quality-gate.json) | `conditions[]`: `id`, `metric` (a SonarCloud metric key), `op` (`LT` fails when the value is below `error`, `GT` when above) and `error` |
| [`data/scanner-report.json`](data/scanner-report.json) | A saved answer in the shape of `api/measures/component`: `component.measures[]`, each with `metric` and `period.value` (new code) or `value` (whole project). A plain `{ "measures": { "new_coverage": 84.6 } }` map is read too |
| [`sonar-project.properties`](sonar-project.properties) | What to scan (`packages`), what to leave out, where coverage files would be. The organization and project key are left out on purpose and come from repository variables |
| [`../../.github/workflows/sonarcloud.yml`](../../.github/workflows/sonarcloud.yml) | The workflow |
| `examples/` | A flawed report (all nine conditions break) and a loosened gate (seven policy checks fail) |

All names and numbers are mock values.

## The conditions and the policy

| Id | Metric | Limit | Fails when |
|---|---|---|---|
| QG-1 | `new_coverage` | 80 | below 80 |
| QG-2 | `new_duplicated_lines_density` | 3 | above 3 |
| QG-3 | `new_blocker_violations` | 0 | above 0 |
| QG-4 | `new_critical_violations` | 0 | above 0 |
| QG-5 | `new_violations` | 3 | above 3 |
| QG-6 | `new_security_hotspots_reviewed` | 100 | below 100 |
| QG-7 | `new_reliability_rating` | 1 (A) | above 1 |
| QG-8 | `new_security_rating` | 1 (A) | above 1 |
| QG-9 | `new_maintainability_rating` | 1 (A) | above 1 |

Ratings are numbers: 1 is A, 2 is B, and so on to 5 for E. A value exactly on the limit passes.

Policy checks `GP-1` to `GP-9` take the same nine rows as the proposal. For each metric the gate must have at least one condition, with the same operator, and the strictest of its conditions must be as strict as the limit. A stricter gate passes. A condition on a similar whole-project metric (`security_rating` instead of `new_security_rating`) does not count, because old code would then hide behind it. When a metric has two conditions, the strictest decides, so a loose one cannot be hidden behind a strict one and a strict one cannot be hidden behind a loose one.

A metric that is not in the report fails its condition with `is not in the report`.

## The workflow

[`sonarcloud.yml`](../../.github/workflows/sonarcloud.yml) has one job, `sonarcloud`.

| Step | Runs when | Does |
|---|---|---|
| Is SonarCloud connected? | always | Sets `enabled=true` only when the secret `SONAR_TOKEN` and the variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY` are all non-empty; otherwise prints a notice |
| checkout, Node | connected | Full history, so the scanner can tell which lines are new |
| Scan with SonarCloud | connected | The SonarSource scan action, waiting up to 300 seconds for the gate result |
| Save the measures | connected | Fetches the nine metrics for the pull request (or branch) into `scanner-report.json` |
| Judge the report | connected | `node packages/quality-gate-check/src/cli.ts --report scanner-report.json`, with `--advisory` unless the variable `QUALITY_GATE_ENFORCE` is `true` |

Without the token, the job is a single green step and a notice, so the check named `sonarcloud` passes on every pull request and costs a few seconds. Pull requests from forks have no secrets, so they take the same path.

Not verified live: nobody has run this against a real SonarCloud account yet, so the scan arguments, the measures request and the first real report are untested. The tests check the workflow's structure, its gating script (run for real) and that it asks for exactly the metrics the gate reads.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Everything passed, or `--advisory` was given |
| 1 | A policy check or a condition failed |
| 2 | A file could not be read, is not valid JSON, has no conditions or no measures, has a condition with no metric, operator or number, or an option is wrong |

## Files

```text
data/quality-gate.json, data/scanner-report.json     the gate and the report the checks pass on
examples/                                            a flawed report and a loosened gate
sonar-project.properties                             what SonarCloud scans
src/gate.ts                                          parsing, the proposal, the policy and the judge
src/cli.ts                                           quality-gate [--gate FILE] [--report FILE] [--advisory]
src/demo.ts, src/render-docs.ts                      the picture
test/                                                gate, command line, workflow, files and docs tests
```

## Tests

```bash
npm test            # 59 tests
```

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. The SonarCloud workflow is separate and described above.

## FAQ

### Why a runner when SonarCloud has its own gate?

SonarCloud's gate runs on its servers and its settings live in its web page, where a change is easy to miss. This runner keeps the rules in a file in the repository, checks the gate against the proposal, and can judge a saved report with no account, so the rules can be tested, reviewed in a pull request and run offline.

### Why are the limits what they are?

They follow the common starting point for new code: 80 percent coverage, 3 percent duplication, no serious issues, every hotspot reviewed, ratings of A. The limit of 3 new issues is this package's own choice: a few minor findings can wait, a pile cannot. Change a limit in `FLOORS` and the docs test tells you which table to update.

### Does this prove the code is good?

No. A gate catches known kinds of problems on changed lines. It does not replace a review, and 80 percent coverage says lines ran, not that they were checked.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| The workflow run is green but nothing was scanned | The token or a variable is missing; the first step printed a notice | Finish the click-by-click steps in the README |
| QG-1 fails with `new_coverage is not in the report` | No package wrote a coverage file the scanner could read | Expected at first; keep the gate advisory until packages write `lcov.info` or `coverage.xml` |
| The scan fails with an organization or project error | `SONAR_ORGANIZATION` or `SONAR_PROJECT_KEY` does not match what SonarCloud shows | Copy both again from the **Information** pages |
| Two analyses clash | **Automatic Analysis** is on in SonarCloud | Turn it off under **Administration**, **Analysis Method** |
| `cannot read data/scanner-report.json` | The command ran from another folder | Run it inside `packages/quality-gate-check`, or pass `--report` |
