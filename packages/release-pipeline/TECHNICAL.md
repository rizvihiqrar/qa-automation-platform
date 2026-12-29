[← Back to overview](README.md)

# release-pipeline: Technical Guide

How the five stages work, what the Release Gate decides, what a deploy guarantees, what each rule means, and how the workflow uses it all.

- [How it runs](#how-it-runs)
- [The stages](#the-stages)
- [The Release Gate step](#the-release-gate-step)
- [The deploy](#the-deploy)
- [The rules](#the-rules)
- [The workflow](#the-workflow)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

Every stage takes a context: the service folder (`app.mjs`, `VERSION`, `test/`) and a work folder where the pipeline writes `dist/` (the build) and `results/` (`tests.json`, `scan.json`, `gate.json`, `gate.md`). `run` calls the stages in order in one process. The workflow calls them one by one in separate jobs, passing `dist/` and `results/` between jobs as artifacts, so each command works from files alone.

## The stages

| Stage | What it does |
|---|---|
| build | copies `app.mjs` and `VERSION` into `dist/` (no tests), checks the version looks like `1.4.0`, writes `manifest.json` with the SHA-256 of each file and one checksum over all of them |
| test | runs `test/*.test.mjs` with the Node test runner in a child process and writes `tests.json` in the shape of a Playwright JSON report: passed, failed, skipped, and files that did not load |
| scan | runs the five scan rules over `dist/` and writes `scan.json` as `{ passed, summary }` |
| gate | feeds both results to the Release Gate and writes the verdict |
| deploy | releases into the target folder if the verdict is a `go` for this build |

A failing build stops everything after it. A failing test or scan does not stop the next stage: they only record what they found, so one run shows every problem, and the gate turns them into a decision.

## The Release Gate step

`src/gate.ts` imports `adapters.js` and `gate.js` from the neighbouring `release-gate` package. The test results go through `fromPlaywright("service-tests", …)` and the scan through `fromCheck("scan", …)`, and `gate.policy.json` says what is required: both checks, no failed tests, no flaky tests. The verdict file holds the decision, the reasons, the version and the build's checksum.

The checksum is what ties the verdict to a build. A verdict that says `go` for one build is no use for another.

## The deploy

`deploy` refuses unless all of these hold:

1. `results/gate.json` exists and says `go`.
2. Its checksum and version equal the manifest's, and the files in `dist/` still hash to that checksum.
3. `releases/<version>` does not exist: a released version is never overwritten, so a new release needs a new `VERSION`.

Then it copies `dist/` to a temporary name, renames it to `releases/<version>`, and switches `current.json` (`{ version, previous }`) by writing a temporary file and renaming it, so a reader never sees half a file. Next the smoke test starts the deployed service, asks `/health` for a 200 and `/version` for the released version. Only when that passes does `current.json` switch to the new release, so a broken release is never current, even for a moment. If it fails the new folder is deleted and the earlier release stays live (or nothing is live, on a first deploy). After a good deploy only the newest 3 releases stay, plus the current and previous ones. `rollback` points `current.json` back at the previous release and keeps the rolled-back release on disk.

Each stage deletes its own old result first, and `build` clears `results/` completely, so a result from an earlier run can never stand in for one that did not happen.

What it does not protect against: someone with write access to the work folder can edit `gate.json`. In the workflow the verdict comes from the gate job's artifact, not from a place a person types into.

## The rules

| Id | Exact rule |
|---|---|
| SC-1 | no file in `dist/` matches an AWS access key id (`AKIA` and 16 capitals or digits), a `-----BEGIN … PRIVATE KEY-----` line, a GitHub token (`ghp_`, `gho_`, `ghu_`, `ghs_` or `ghr_` and 36 or more characters), or `password`, `secret`, `apikey` or `token` set to a quoted value of 6 or more characters |
| SC-2 | no file named `.env` or `.env.*`, `id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`, or ending `.pem`, `.key`, `.p12` or `.pfx` |
| SC-3 | no file ending `.test.*`, `.spec.*` or `.map`, and nothing under a `test/` folder |
| SC-4 | every file except `manifest.json` is listed in the manifest with the same hash, every listed file exists, and the manifest checksum matches its own list |
| SC-5 | every `import`, dynamic `import()` and `require` in a `.js` or `.mjs` file names a `node:` module or a relative file |
| WF-1 | a top-level `permissions` block with `contents: read` (or `read-all`) and no `write` scope |
| WF-2 | every step `uses:` has a version after `@` that looks like a version (`v4`, `4.2.1`) or a full 40-character commit hash; a local `./` action is fine |
| WF-3 | `gate` is among the jobs that `deploy` needs, directly or through other jobs; `deploy` has no `if` using `always()`, `failure()` or `cancelled()`; no job before deploy has `continue-on-error: true` |
| WF-4 | `build`, `test` and `scan` are all among the jobs that `gate` needs, directly or through other jobs |
| WF-5 | the `deploy` job has an `environment`, a `concurrency` group, and no `cancel-in-progress: true` |
| WF-6 | the `on:` block does not contain `pull_request_target` |
| WF-7 | every job has `timeout-minutes`, and no line puts `${{ secrets.… }}` after `echo`, `printf` or `cat` |

The workflow checker reads the file as text by indentation. It is built for the layout GitHub's own examples use (jobs two spaces in, fields four) and does not understand every YAML form.

## The workflow

`workflow/release.yml` is a template to copy to `.github/workflows/`. It runs on a push to main or by hand, with read-only permissions. The jobs are `build`, `test` and `scan` (the last two need `build`), then `gate` (needs all three), then `deploy` (needs `gate`, runs only on main, uses the `staging` environment, one at a time). The gate job runs `gate`, which exits 1 on a no-go, so a no-go fails that job and the deploy job never starts; its markdown summary goes to the job page. "Staging" is a folder uploaded as an artifact. It stands in for a server or a cloud service, which this package does not need. Because the folder starts empty on each run, the "already deployed", keep-3 and rollback behaviour shows in local runs and in the tests; a real target would keep its releases between runs.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | released, or the step finished (`test` and `scan` exit 0 even when they record a failure), or every workflow rule passed |
| 1 | the gate said no-go, a deploy was refused or rolled back, or a workflow rule failed |
| 2 | bad input: an unknown command or option, a missing value, a service folder with no `app.mjs`, a bad version, a workflow file that cannot be read |

## Files

| File | What it holds |
|---|---|
| `service/` | Label Service: `app.mjs`, `VERSION`, and its 11 tests |
| `gate.policy.json` | the Release Gate policy |
| `workflow/release.yml` | the GitHub Actions workflow template |
| `examples/release.seeded.yml` | a workflow that breaks six rules |
| `src/build.ts`, `src/runTests.ts`, `src/collect.ts`, `src/scan.ts`, `src/gate.ts`, `src/deploy.ts` | the stages |
| `src/pipeline.ts` | runs the stages in order and formats the result |
| `src/workflow.ts` | the workflow parser and the seven rules |
| `src/cli.ts` | the command line |
| `src/fixture.ts` | copies the service into a temporary folder with one fault if asked |
| `src/demo.ts`, `src/render-docs.ts` | the demo text and the pictures |
| `test/*.test.ts` | the tests for each file above, `docs.test.ts` for the docs |

## Tests

```bash
npm test            # 135 tests
```

The pipeline tests build, test, scan and deploy real copies of the service in temporary folders, with a fault added where a test needs one. The service's tests run in a child process because the Node test runner will not start a run inside another test.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. To use the pipeline in your own repository, copy `workflow/release.yml` to `.github/workflows/release.yml`, copy `src/` and `gate.policy.json` with the `release-gate` package, and change the paths. To check any workflow:

```yaml
- run: node packages/release-pipeline/src/cli.ts check-workflow --workflow .github/workflows/release.yml
```

## FAQ

### Why do test and scan exit 0 when they fail?

So every problem shows in one run, and so the Release Gate is the one place that decides. A job that stops on the first failure hides the others.

### Why must a version be raised for every release?

A release folder that can be overwritten cannot be rolled back to. A new `VERSION` means the old release is still there.

### Why is the smoke test run in the same process?

It starts the deployed `app.mjs` on a random port, asks two questions and stops it, so it needs no free port and leaves nothing running. A real deploy would ask the live server instead.

### Where is the cloud deploy?

There is none, on purpose: no account and no keys are needed. The deploy step is a function, so a real one would replace it and keep the rest.

## Troubleshooting

- **`deploy refused: 1.4.0 is already deployed`.** Raise `service/VERSION`, or delete the target folder to start again.
- **`gate: cannot read …tests.json`.** Run `test` and `scan` before `gate`.
- **The gate cannot be found.** `src/gate.ts` loads `../release-gate/src`; keep the two packages side by side.
- **`check-workflow` fails on a file that looks right.** The checker reads indentation: jobs two spaces in, their fields four.
