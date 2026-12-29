# validation-pack: technical guide

[← Back to overview](README.md)

- [The parts](#the-parts)
- [Requirements and risk](#requirements-and-risk)
- [Qualification scripts](#qualification-scripts)
- [The traceability matrix and the gaps](#the-traceability-matrix-and-the-gaps)
- [The approvals gateway](#the-approvals-gateway)
- [The audit trail](#the-audit-trail)
- [The summary report](#the-summary-report)
- [Built-in faults](#built-in-faults)
- [Command line](#command-line)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)
- [Tests](#tests)

## The parts

| File | What it does |
|---|---|
| `examples/requirements.json` | The system, its version and 11 numbered requirements with a risk level |
| `src/scripts.ts` | The 12 qualification scripts, each with numbered steps |
| `src/trace.ts` | Reads requirements, builds the matrix, finds gaps and failures, decides Qualified or not |
| `src/gateway.ts` | The approvals gateway: password check, meaning, reason, the change, one audit line |
| `src/audit.ts` | The hash-chained audit trail: add a line, check the chain, read and write lines |
| `src/runner.ts` | Starts the practice API on a free port, starts the gateway, runs the scripts, writes the evidence |
| `src/summary.ts` | Writes `summary.md` and `summary.html` |
| `src/cli.ts`, `src/demo.ts` | The commands and the demo |

## Requirements and risk

A requirement is `{ "id": "URS-07", "text": "...", "risk": "high" }`. The id must look like `URS-` and digits. The file is read strictly: a missing system or version, an empty list, a bad id, empty text, an unknown risk and a repeated id all stop with exit 2.

Risk decides how hard a requirement is tested. A high-risk requirement must have at least two steps across its scripts, and at least one of them a refusal check (a step marked `negative`: it shows that something wrong is refused or caught). A requirement that has only ever been shown working once on the happy path has not been challenged.

## Qualification scripts

| Phase | Meaning | Scripts |
|---|---|---|
| IQ, installation | The system is the one named and is running | IQ-01 health of the API and the gateway; IQ-02 the accounts used for qualification work |
| OQ, operation | Each requirement works, including what it refuses | OQ-01 to OQ-09, one per requirement from URS-01 to URS-09 |
| PQ, performance | One real job from start to finish | PQ-01 an order from placement to delivery with three signed approvals |

Each step is `{ text, expected, negative?, run }`. `run` returns `{ ok, actual }`; the actual result is recorded next to what was expected. A step that throws is a failed step with the error as its actual result, and the remaining steps still run. Steps share a small `memo` object so a later step can use an order made by an earlier one.

## The traceability matrix and the gaps

The matrix has one row per requirement: its scripts, its step count, its refusal-check count and its result.

| Result | Meaning |
|---|---|
| pass | every script that covers it ran and passed |
| fail | a script that covers it failed |
| not run | a script covers it but did not run |
| not tested | no script covers it |

Gaps found before anything runs:

| Finding | Meaning |
|---|---|
| `no-script` | a requirement no script proves |
| `unknown-requirement` | a script cites a requirement that is not in the file |
| `duplicate-script` | a script id used twice |
| `high-risk-thin` | a high-risk requirement with fewer than two steps or no refusal check |

Findings after the run: `failed` (names the script, the step, what was expected and what happened) and `not-run`. The result is **Qualified** only when there are no findings of any kind. A removed script therefore makes the run Not qualified even though every step that did run passed.

## The approvals gateway

`POST /approvals` with `order_id`, `status`, `email`, `password`, `reason` and `meaning` (one of `reviewed`, `approved`, `released`). In order:

1. A missing field is refused with 400.
2. A meaning not on the list is refused with 400. A missing reason is refused with 400.
3. The gateway signs in to the practice API as the signer with their own password. A wrong password is refused with 401. The password is never written to the trail.
4. The signer must be shop staff. A customer, even with the right password, is refused with 403.
5. The order is read and then changed with the signer's own token, so the API's own rules still apply. A refusal from the API (for example 409 for a step that is not allowed) is relayed with its status.
6. One audit line is written, for done and for refused alike, and the reply carries the signature: printed name, time and meaning. The time on the signature is the time on its audit line.

`GET /audit` returns every line and the head hash. `GET /health` says the gateway is up. Writes are serialised, so two approvals at the same moment never share a line number.

## The audit trail

One JSON line per event: `seq`, `at`, `user`, `action`, `record`, `from`, `to`, `reason`, `meaning`, `outcome` (done or refused), `detail` (the refusal code), `prev` and `hash`. The hash is SHA-256 of every field except itself in a fixed order, and `prev` is the hash of the line before (zeros for the first).

| Finding | Found when |
|---|---|
| `edited` | a line's hash does not match its fields |
| `link-broken` | a line does not follow the one before it: a removal, a swap, or a line from another trail. This also catches an edit whose own hash was recalculated, because the next line no longer follows it |
| `sequence` | line numbers are not 1, 2, 3 and so on |
| `time-backwards` | a line is dated before the one above it |
| `shape` | a line is missing a field |
| `head` | only when the head hash was passed in: the last line is not the one that was written down |

A copy cut short at the end shows no finding on its own, because every remaining line is still good. It is found only against a head hash kept somewhere else (`verify-trail --head`, or the `head` in `GET /audit`). The scripts and tests show both cases.

## The summary report

`summary.md` and `summary.html` hold the conclusion, what was tested (system, version, interface, run time, Node version, built-in fault), the traceability table, every script with every step's expected and actual result, the deviations, and a sign-off block for a person. The HTML says the verdict in words and with a mark as well as colour, in a status region, and escapes everything. It is marked AI-drafted. The run time comes from a counter that starts at 2026-12-28 09:00:00 and moves one second per reading, so the same run writes the same files.

Files written to `--out`: `execution.json`, `trace.json`, `summary.md`, `summary.html` and `audit-trail.jsonl`.

## Built-in faults

`--defect <name>` switches on one fault in the gateway, to show the scripts catch it.

| Fault | What is wrong | Failed scripts |
|---|---|---|
| `skip-audit-on-cancel` | a cancellation is done but leaves no audit line | OQ-06 |
| `weak-signature` | any password and no meaning are accepted | OQ-08, OQ-09 |
| `no-reason` | an approval with no reason is accepted | OQ-08 |
| `weak-chain` | lines are written but do not chain to the one before | OQ-06, OQ-07, PQ-01 |

## Command line

```bash
node src/cli.ts qualify --start-api --out <folder> [--requirements <file>] [--defect <name>]
node src/cli.ts qualify --api <url> --admin-email <email> --admin-password <password> --out <folder>
node src/cli.ts trace [--requirements <file>]
node src/cli.ts verify-trail --file <audit-trail.jsonl> [--head <hash>]
```

| Exit code | Meaning |
|---|---|
| 0 | qualified, or no gaps, or the trail verifies |
| 1 | not qualified, or gaps, or findings in the trail |
| 2 | bad input: a missing or unknown option, an unreadable or invalid file, an API that cannot be reached |

With `--api`, the account must already be an administrator on that API. With `--start-api` the package starts `../qa-practice-api` with a mock administrator, a mock secret and a free port, and stops it afterwards.

## CI integration

In this repository the package's job installs the practice API first, then runs the tests, which start it:

```yaml
- { package: validation-pack, browsers: false, command: npm ci --prefix ../qa-practice-api && npm test }
```

See [ci.yml](../../.github/workflows/ci.yml). To gate a release on a qualification, run `node src/cli.ts qualify ...` and let exit code 1 fail the job; upload `--out` as an artifact.

## FAQ

**Is this a compliant system?** No. It shows how the pieces fit together on a mock system. Compliance needs real procedures, a quality reviewer and signatures from people.

**Why is the audit trail in a gateway and not in the API?** The practice API has none, and changing it would change what other packages test. The gateway puts the trail and the signature in front of it, and the API's own rules still apply through the signer's token.

**Why must a customer's signature be refused?** The requirement is that only shop staff approve a status change. The password check proves who signed; the role check proves they may.

**Can I qualify another system?** Replace `requirements.json` and `src/scripts.ts`. The matrix, the gaps, the summary and the audit trail do not depend on the order desk.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| "The practice API stopped before it was ready" | `qa-practice-api` has no dependencies installed | `npm ci --prefix ../qa-practice-api` |
| "The practice API is not at ..." | run outside the platform repository | use `--api` with an API you started |
| Exit 2 "needs a "system" and a "version"" | the requirements file is not in the expected shape | compare with `examples/requirements.json` |
| A step fails with "too many sign-in attempts" | more than 5 wrong sign-ins from one address in 15 minutes against a long-running API | start a fresh API, or wait |
| `verify-trail` is clean on a short copy | cut at the end | pass `--head` with the hash that was written down |

## Tests

66 tests. They cover the audit chain (every kind of change, including an edit with a recalculated hash), the gateway against a small fake API (each refusal, the relays, simultaneous approvals, each built-in fault), the matrix and every kind of gap, the summary in Markdown and HTML (escaping, verdict wording), strict reading of every input and the command line exit codes. Nine real runs start the practice API at the same time: seven through the code (one clean, one repeat to check the evidence is identical, one with a script removed, four with a built-in fault) and two through the command line. Each rule was also broken once on purpose and a named test failed; the list is in the pull request.
