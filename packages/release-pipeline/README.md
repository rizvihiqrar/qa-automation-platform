[![release-pipeline: build, test, scan, gate, deploy. Nothing ships on a no-go.](docs/banner.svg)](docs/banner.svg)

# release-pipeline

A release pipeline for a mock service, Label Service: build it, run its tests, scan the build for secrets, ask the Release Gate for a go or no-go, and only on a go deploy it, check it came up, and keep the old release ready for a rollback. A GitHub Actions workflow runs the same five steps, and a checker reads that workflow and prints a `PASS` or `FAIL` line for each of seven safety rules. It is for support and operations people who release software and want to know what a safe pipeline looks like.

**In plain English:** a release pipeline is the checklist a team runs before new software reaches customers, done by a machine so nobody can skip a step on a busy day. This one has a rule at the centre: the Release Gate has the last word, and the deploy step refuses to run unless the gate said go for exactly the build in front of it.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the pipeline: a good service is released, the same version is refused, a bug and a leaked key stop at the gate, and the workflow passes 7 of 7 rules where a built-in one passes 1](docs/console.svg)](docs/console.svg)

*The pipeline on a good service, on the same version again, on a service with a bug and on one with a key left in the code, then the workflow checker on the real workflow and on a built-in one. Each run happens in a temporary folder.*

## Installation

```bash
cd packages/release-pipeline && npm ci
```

Node 24 or later. The service and the pipeline use no libraries. The Release Gate comes from the neighbouring `release-gate` package, so keep the two folders side by side.

## Quick Start

```bash
node src/cli.ts run                    # build, test, scan, gate, deploy into ./staging
node src/cli.ts run                    # again: the same version is refused
node src/cli.ts rollback               # point staging back at the earlier release
node src/cli.ts check-workflow         # the 7 rules on workflow/release.yml
npm run demo                           # the picture above
```

To see a stop, raise the quantity limit by one in `service/app.mjs` (`qty > QTY_MAX + 1`) and run again: two tests fail, the gate says no-go and nothing is deployed.

## At A Glance

- Five stages: build, test, scan, gate, deploy. Build, test and scan always run, so a failing test never hides a leaked key.
- The Release Gate is the real one from `release-gate`, reading the test results and the scan result under a policy file.
- Deploy needs a `go` for exactly this build: the verdict carries the build's checksum, and a build changed after the verdict is refused.
- A deploy copies the build to `releases/<version>`, switches `current.json`, then smoke-tests the new release; a failed smoke test puts the old release back.
- A released version is never overwritten, and the newest 3 releases are kept for rollback.
- The scan has 5 rules: secrets, key files, test files, a changed manifest, and library imports.
- A workflow template in `workflow/release.yml` runs the same stages as five jobs, and `check-workflow` holds it to 7 safety rules.
- Exit code 0 released or passed, 1 stopped by the gate or a rule, 2 bad input.
- 135 tests.

## Features

### The Commands

| Command | What it does |
|---|---|
| `run` | all five stages in order, in one process |
| `build` | copy the service into `dist/` with a manifest of file hashes |
| `test` | run the service's own tests and record the results (exit 0: the gate decides) |
| `scan` | run the 5 scan rules and record the result (exit 0: the gate decides) |
| `gate` | ask the Release Gate; exit 1 on a no-go |
| `deploy` | release into the target folder; refused without a matching `go` |
| `rollback` | make the previous release current again |
| `check-workflow` | the 7 workflow rules on a workflow file |

### The Scan Rules

| Id | Fails when the build contains |
|---|---|
| SC-1 | an AWS key id, a private key block, a GitHub token or a hard-coded password |
| SC-2 | an environment file or a key file |
| SC-3 | a test file or a source map |
| SC-4 | a file that is not in the manifest, differs from it or is missing |
| SC-5 | an import of anything that is not a built-in module or a relative file |

### The Workflow Rules

| Id | Fails when |
|---|---|
| WF-1 | the workflow has no top-level read-only permissions, or asks for write access there |
| WF-2 | an action is not pinned to a version number or a commit hash |
| WF-3 | the deploy job can start without the gate job having passed, or a job before it may fail without stopping it |
| WF-4 | the gate job does not wait for build, test and scan |
| WF-5 | deploy has no environment, no one-at-a-time group, or a group that cancels a running deploy |
| WF-6 | the workflow can start on `pull_request_target` |
| WF-7 | a job has no time limit, or a step prints a secret |

```text
FAIL gate   NO-GO for 1.4.0: service-tests: 2 failed test(s), limit is 0
SKIP deploy the gate said no-go
FAIL WF-3  Deploy can only start after the Release Gate job: deploy does not need gate
```

## Results

- 135 tests: the service (11), build, test, scan, gate, deploy and rollback each on both sides of their rules, the whole pipeline on nine kinds of service, the workflow rules on the real and a built-in file, the command line, and the docs.
- The built-in workflow fails exactly WF-1, 2, 3, 5, 6 and 7 and keeps WF-4.
- Four faults are shown stopping a release: a failing test, a leaked key, a library import, and a bad version. None reaches the target folder.

## Development

```bash
npm ci
npm test            # 135 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
