# rollout-gate: technical guide

[← Back to overview](README.md)

**Contents:** [How It Works](#how-it-works) · [How A Stage Is Decided](#how-a-stage-is-decided) · [Config File Reference](#config-file-reference) · [Observations](#observations) · [Rollback Rules](#rollback-rules) · [The Simulator](#the-simulator) · [Seeded Scenarios](#built-in-scenarios) · [Report Format](#report-format) · [Exit Codes](#exit-codes) · [CI Integration](#ci-integration) · [Limits](#limits) · [What It Does Not Do](#what-it-does-not-do) · [Troubleshooting](#troubleshooting) · [Development](#development)

## How It Works

| File | Job |
|---|---|
| `src/types.ts` | The shapes: config, stage, gates, observation, decision, rollback record, result. `InputError` lists every problem at once. |
| `src/config.ts` | Reads and checks the rollout config. Merges `defaults` into each stage. |
| `src/observations.ts` | Reads and checks the numbers seen per stage, from JSON or CSV. |
| `src/engine.ts` | `evaluateStage` (a pure function), `RolloutState` (stage order and the final rollback) and `runRollout`. |
| `src/simulate.ts`, `src/rng.ts` | The built-in simulator and its random numbers (mulberry32). |
| `src/scenarios.ts` | Reads the scenarios file and checks the engine against what each scenario expects. |
| `src/report.ts` | The console table and the JSON report. |
| `src/cli.ts` | `rollout-gate`: arguments, exit codes. |
| `src/demo.ts` | `rollout-demo`: runs the 6 built-in scenarios. |

The engine does no network and no file access. It takes a config and a list of observations and returns a result, so the same inputs always give the same answer.

## How A Stage Is Decided

An observation is the numbers seen at one stage: `requests`, `errors`, `slow`, and optionally `p95Ms` and named extras.

| Step | Rule |
|---|---|
| No observation | HOLD: "no observations for the stage yet". |
| Too few requests | `requests` below `minRequests` (zero included) gives HOLD. No gate is looked at, so a spike on a thin sample is not trusted either way. |
| Each gate | `maxErrorRate` compares `errors / requests`, `maxSlowShare` compares `slow / requests`, `maxP95Ms` compares `p95Ms`, and each `custom` gate compares one named extra. The value is a breach when it is above the limit. |
| Equal to the limit | Not a breach. Rates are rounded to 12 significant digits before comparing, so 7 of 100 meets a limit of 0.07. |
| Any breach | ROLLBACK, with the first breach as the reason and a count of the others. A breach beats a missing number and a borderline value. |
| A number not reported | A `maxP95Ms` gate with no `p95Ms`, or a `custom` gate whose metric is absent, gives HOLD. |
| Borderline | With `holdMargin` above 0, a value that is over `limit * (1 - margin)` but not over the limit gives HOLD. A margin of 0 turns this off. |
| Otherwise | CONTINUE. |

## Config File Reference

JSON only. Unknown keys and bad values are refused, all at once (exit 2).

| Key | Value | Meaning |
|---|---|---|
| `service`, `release` | text | Names shown in the report. |
| `defaults` | gates | Gates used by every stage unless the stage changes them. |
| `stages` | list | At least one. Each has `percent` (above 0, at most 100, higher than the stage before) and optional `name` (default `"<percent>%"`, must be unique) and `gates`. The last stage must be 100. |

Gates, in `defaults` or in a stage's `gates`:

| Gate | Value | Meaning |
|---|---|---|
| `maxErrorRate` | 0 to 1, or `null` | Largest share of failed requests (0.02 is 2%). |
| `maxSlowShare` | 0 to 1, or `null` | Largest share of requests counted as slow. |
| `maxP95Ms` | 0 or more, or `null` | Largest p95 time in milliseconds. |
| `minRequests` | whole number, 1 or more | Requests needed before a decision. Required, in defaults or in each stage. |
| `holdMargin` | 0 up to but not including 1 | Borderline band below each limit. Default 0. |
| `custom` | list of `{ "metric", "max" }` | A named number from the observation's extras. A stage's list replaces the default list. |

Every stage needs at least one gate. A stage value overrides the default, and `null` switches a default gate off.

## Observations

A JSON list (or an object with an `observations` list), or a CSV file with a header row. The CSV needs `stage`, `requests`, `errors`, `slow`; `p95Ms` is optional and any other column is read as an extra.

```csv
stage,requests,errors,slow,p95Ms,timeouts
5%,200,2,3,397,2
25%,1000,60,16,395,2
```

| Check | Rule |
|---|---|
| Counts | `requests`, `errors` and `slow` are whole numbers, 0 or more. NaN, negative and fractional values are refused. |
| Consistency | `errors` and `slow` cannot be more than `requests`. |
| Stage | A stage name such as `"25%"`, or a number such as 25 (or `"25"`). A number is matched against the stage names first, then against the stages' percent, so it also finds a stage named `canary` with percent 5. It must be a stage of the config and appear once. |
| Order | Rows may come in any order. The engine takes the stages in config order. |
| CSV | No quoting. A row with the wrong number of cells is refused with its row number. A blank extra cell is left out. |

## Rollback Rules

- Stages go in order: `RolloutState.submit` refuses a stage that is not next.
- A HOLD can be answered with more data for the same stage. The next stage is still refused.
- A ROLLBACK is final. `submit` throws `RolloutClosedError` for any stage after it, even the same one.
- After 100% the rollout is complete and nothing more is accepted.
- `runRollout` stops at the first HOLD or ROLLBACK. Later stages are `NOT REACHED`, and observations given for them are counted in `ignoredObservations`.
- The rollback record holds `stage`, `percent`, `gate`, `observed`, `limit`, `reason`, every breached gate in `breaches`, and `trafficNewVersion: 0` with `trafficPreviousVersion: 100`.
- The tool decides and records. It does not call a deployment system: wiring the record to a real rollback is your pipeline's job.

## The Simulator

For practice and demos. A profile gives `baseRequests` (the requests a stage would see at 100%) and, for all stages and then for named ones, `errorRate`, `slowRate`, `p95Ms`, `volumeFactor` and `extras`. Requests at a stage are `baseRequests * percent / 100 * volumeFactor`. Each request fails and is slow by chance, using `mulberry32` seeded with the scenario's `seed`, so the same seed always gives the same numbers. p95 varies by up to 5% either way.

## Built-in Scenarios

`examples/seeded-scenarios.json` holds one config and 6 scenarios. Each has either `observations` (exact numbers) or `simulate` (a profile and a `seed`), an optional `defaults` that overrides those gates in every stage for that scenario (it wins even where a stage sets the same gate itself), and `expected`: the outcome, the rollback stage and gate, and a decision for every stage. A test runs the engine on each scenario and fails when they disagree.

## Report Format

The console table has the columns Stage, Requests, Errors, Slow, p95, Decision and Why, then a summary line, the rollback lines when there is one, and the count of ignored observations. `--json` prints the result object:

| Field | Meaning |
|---|---|
| `outcome` | `completed`, `held` or `rolled-back` |
| `exitCode` | 0 or 1 |
| `trafficNewVersion` | Share of traffic on the new version at the end: 100, 0, or the stage that is on hold |
| `stages` | One entry per stage: `name`, `percent`, `decision`, `reason`, `checks`, `observation` |
| `rollback` | The rollback record, or `null` |
| `ignoredObservations` | Rows given for stages that were not reached |

## Exit Codes

| Code | Meaning |
|---|---|
| 0 | The rollout completed |
| 1 | It was rolled back, or it is on hold |
| 2 | Bad input: a usage mistake, a missing or invalid file, a rule that fails the checks above |

## CI Integration

Run it after a stage has collected enough traffic, and let the exit code stop the pipeline. The package runs its own tests in CI with `npm test`; see the matrix in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml).

```yaml
- name: Check the 25% stage
  run: npx rollout-gate --config rollout.json --observations stage-25.csv --json > gate.json
```

## Limits

| Limit | Value |
|---|---|
| Simulated requests per stage | `baseRequests` up to 1,000,000 |
| Percent and gates | Numbers only; no expressions |
| Custom metric names | Letters, digits and underscores, starting with a letter |

## What It Does Not Do

- It does not shift traffic or roll anything back itself. It decides and writes the record.
- It does not read metrics from a monitoring system. You give it the numbers.
- It does no statistics beyond the stated rules: a breach is a number above a limit, not a significance test.
- It does not compare against the previous version.
- All data in the examples is mock.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| Exit 2, "no such stage" | A row names a stage that is not in the config. | Use the names the message lists. |
| Always HOLD at the first stage | Fewer requests than `minRequests`. | Wait for more traffic, or lower the minimum on purpose. |
| HOLD with "borderline" | A value is inside the `holdMargin` band below its limit. | Wait for more data, or set `holdMargin` to 0. |
| HOLD with "was not reported" | A p95 gate or a custom gate has no number. | Add `p95Ms` or the extra to the row, or switch the gate off with `null`. |
| Exit 2, "has no gate" | A stage has no gate left. | Set at least one gate in `defaults` or in the stage. |
| Exit 2, "last stage must be 100" | The stages stop short of the whole traffic. | End the list at 100. |

## Development

```bash
cd packages/rollout-gate
npm ci
npm test            # 494 tests, a few seconds
npm run demo        # exits 1 on purpose
node ../../node_modules/typescript/bin/tsc -p tsconfig.json   # or: node scripts/typecheck.mjs at the repo root
```
