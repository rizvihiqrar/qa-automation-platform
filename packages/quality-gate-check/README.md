[![quality-gate-check: a quality gate for new code and a runner that judges a saved scanner report](docs/banner.svg)](docs/banner.svg)

# quality-gate-check

A quality gate for new code, written as nine conditions (coverage, duplication, issue limits, no critical issues, ratings), and a runner that reads a saved SonarCloud-style scanner report and says which conditions it breaks. A second set of nine checks guards the gate itself, so nobody can make the numbers pass by quietly lowering the bar. A workflow file is ready in `.github/workflows/sonarcloud.yml` and stays switched off, with a green run, until SonarCloud is connected. It is for anyone who has to show that a change was held to a standard, not just merged.

**In plain English:** a quality gate is a checklist at the door. New code gets in only if enough of it is tested, little of it is copied, it has no serious problems, and a reviewer has looked at anything risky. The usual way gates fail is not a bad number but a quiet edit: someone drops the bar from 80 to 50 so the build turns green. This package checks the numbers and also checks the bar.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the quality gate: the real gate and report pass 18 of 18 checks, a flawed report fails 9, and a loosened gate fails 7 policy checks](docs/console.svg)](docs/console.svg)

*The runner on the real gate and report, then on a flawed report, then on a loosened gate (passing lines left out of the last two). The picture is written from the real output by `npm run docs`.*

## Installation

```bash
cd packages/quality-gate-check && npm ci
```

Node 24 or later. No SonarCloud account is needed to run the checks.

## Quick Start

```bash
npm run check                                                          # 18 of 18 checks passed
npm run check -- --report examples/scanner-report.flawed.json          # 9 conditions fail
npm run check -- --gate examples/quality-gate.loosened.json            # 7 policy checks fail
npm run check -- --report my-report.json --advisory                    # print failures, exit 0
```

The default gate and report are found inside this package, wherever the command runs from. A file named with `--gate` or `--report` is read from the current folder.

## At A Glance

- Nine conditions on new code, QG-1 to QG-9, using SonarCloud's own metric names.
- Nine policy checks, GP-1 to GP-9, that fail when the gate is looser than the proposal: a lower bar, a removed condition, a condition on the whole project instead of new code, or an operator turned around.
- A metric the report does not hold is a failure, never a pass, so a missing coverage upload cannot go green.
- Reads the shape SonarCloud answers with (`api/measures/component`) and a plain map of numbers.
- `--advisory` prints every failure but exits 0, for the first weeks before the gate is enforced.
- The workflow judges pull requests only: main is the reference for new code, so a scan of it has no new-code numbers to judge.
- The workflow skips cleanly without a token: one green step with a notice, every other step skipped, nothing scanned.
- The token is only ever read as a secret in the job environment; no script pastes a branch name or title into the shell.
- 62 tests, including the workflow's own check script run with six combinations of token and variables.

## Features

### The Nine Conditions

| Id | Condition | The gate fails when |
|---|---|---|
| QG-1 | `new_coverage` | coverage on new code is below 80 |
| QG-2 | `new_duplicated_lines_density` | duplicated lines on new code are above 3 |
| QG-3 | `new_blocker_violations` | there is a new blocker issue: above 0 |
| QG-4 | `new_critical_violations` | there is a new critical issue: above 0 |
| QG-5 | `new_violations` | more than 3 new issues in total: above 3 |
| QG-6 | `new_security_hotspots_reviewed` | fewer than all new security hotspots are reviewed: below 100 |
| QG-7 | `new_reliability_rating` | the rating on new code is worse than A: above 1 |
| QG-8 | `new_security_rating` | the rating on new code is worse than A: above 1 |
| QG-9 | `new_maintainability_rating` | the rating on new code is worse than A: above 1 |

### What A Loosened Gate Looks Like

```text
FAIL GP-1 The gate holds: Coverage on new code is at least 80 percent: new_coverage fails the gate below 50, but the limit is 80
FAIL GP-4 The gate holds: No new critical issues: no condition on new_critical_violations
```

### Connect SonarCloud: Click By Click

The workflow does nothing until you finish these steps. Only you can do them, because they change account and repository settings. The button names are as SonarCloud and GitHub show them at the time of writing; they may move.

1. Open [sonarcloud.io](https://sonarcloud.io), choose **Log in**, then **GitHub**, and allow it. A free account is enough for a public repository.
2. Choose **+**, then **Analyze new project**, then import your GitHub account as an organization. When it offers to install the **SonarCloud GitHub App**, choose **Only select repositories** and pick `qa-automation-platform`.
3. Pick the repository and choose **Set Up**. When it asks how to analyze, choose **With GitHub Actions** (the workflow is already written; do not paste the one it offers). Under **Administration**, **Analysis Method**, make sure **Automatic Analysis** is off, because both cannot run.
4. For the new code definition, choose **Reference branch** and `main`.
5. Write down two things from SonarCloud: the organization key (organization page, **Information**) and the project key (project page, **Information**).
6. Make a token: your avatar, **My Account**, **Security**, **Generate Tokens**. Name it `qa-automation-platform`, copy it once.
7. In GitHub, open the repository, then **Settings**, **Secrets and variables**, **Actions**. On **Secrets**, choose **New repository secret**: name `SONAR_TOKEN`, value the token.
8. On **Variables**, choose **New repository variable** twice: `SONAR_ORGANIZATION` (the organization key) and `SONAR_PROJECT_KEY` (the project key). If your SonarQube Cloud address bar says `sonarqube.us` (the US region), add a third variable, `SONAR_HOST_URL`, with the value `https://sonarqube.us`; the default is the EU address.
9. In SonarCloud, open your organization, **Quality Gates**, **Create**, name it `Portfolio gate`, and add the nine conditions of the table above, each on **New Code**. Make it the default. If your plan does not let you edit gates, skip this step: the runner in this package judges the same numbers on its own.
10. In GitHub, open **Actions**, choose **SonarCloud quality gate**, then **Run workflow**. The first run scans the whole repository and takes a few minutes. In the log, look for the line `18 of 18 checks passed` or the failures that name each condition.
11. Leave it advisory for about two weeks. SonarCloud leaves out the new-code coverage figure until coverage files are imported, and this gate counts a missing figure as a failure, so enforcing it before coverage exists would block every pull request. Then add the repository variable `QUALITY_GATE_ENFORCE` with the value `true`, and in **Settings**, **Rules** (or **Branches**), add the check named `sonarcloud` as required on `main`.

Coverage will read as missing, and fail QG-1, until packages write coverage files (`packages/*/coverage/lcov.info` for JavaScript, `packages/*/coverage.xml` for Python; set in [`sonar-project.properties`](sonar-project.properties)). That is why the first weeks are advisory.

## Results

- 62 tests: the conditions and the policy on both sides (25), the command line (10), the workflow (15), the real and flawed files (5) and the docs (7).
- The flawed report fails exactly QG-1 to QG-9, each for its own number. The loosened gate fails seven of the nine policy checks and keeps the two it still honours.
- A loosened gate lets a bad report through, and a test shows it: that is why the policy checks exist.
- The check script that decides whether the workflow runs is executed for real in the tests, with six combinations of token and variables.

## Development

```bash
npm ci
npm test            # 62 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
