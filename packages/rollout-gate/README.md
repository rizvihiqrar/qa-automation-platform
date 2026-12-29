[![rollout-gate: roll out in steps, roll back by itself when a gate fails](docs/banner.svg)](docs/banner.svg)

# rollout-gate

Checks each stage of a progressive rollout (5%, 25%, 50%, 100% of the traffic) against quality gates, and says CONTINUE, HOLD or ROLLBACK in plain words. A gate can limit the error rate, the share of slow requests, the p95 time or any number you name, and a stage needs a minimum number of requests before it gets a decision. When a gate is breached the rollback is recorded (which stage, which gate, what was seen against the limit), traffic goes back to 0% on the new version, and no later stage can start. It is for release managers, support leads and anyone who signs off a release.

**In plain English:** a new version is not shown to everyone at once. It goes to 5% of the users, then 25%, then more, and at each step someone has to decide whether to go on. This tool makes that decision the same way every time: from numbers, with the reason written down. Too little data means wait, not go. One bad gate means stop and go back, and a good number afterwards does not undo that.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the demo: a list of the 6 built-in scenarios with their outcomes, then the stage table of the error spike that rolls back at 25%](docs/console.svg)](docs/console.svg)

*The demo on a mock service, Lantern Freight Tracking API, release 2.8.0. The 6 scenarios are built in on purpose in `examples/seeded-scenarios.json`; the engine gives the expected answer for every one.*

## Installation

```bash
cd packages/rollout-gate && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. There are no libraries to run it, only `@types/node` for type checking.

## Quick Start

List the stages and their gates, then give the numbers seen at each stage.

```json
{
  "service": "Lantern Freight Tracking API",
  "release": "2.8.0",
  "defaults": { "maxErrorRate": 0.02, "maxSlowShare": 0.05, "minRequests": 200 },
  "stages": [{ "percent": 5 }, { "percent": 25 }, { "percent": 50 }, { "percent": 100 }]
}
```

```bash
npm run check -- --config rollout.json --observations observations.csv
npm run check -- --scenario error-spike-at-25     # a built-in scenario (exits 1 on purpose)
npm run demo                                      # all 6 scenarios (exits 1 on purpose)
```

## At A Glance

- Four gates per stage: error rate, slow-request share, p95 time and any number you name (such as timeouts).
- Three decisions: CONTINUE, HOLD (not enough data, or a value too close to its limit) and ROLLBACK (a gate is breached).
- A value exactly at its limit is not a breach. One over is.
- Too few requests, or none, always gives HOLD. It never passes.
- A rollback records the stage, the gate, what was seen against the limit, and that traffic on the new version is back to 0%.
- A rollback is final: later stages are not reached, and clean numbers for them are ignored and counted.
- Stages must go up in order and end at 100%. A stage cannot be skipped.
- Reads the numbers from a JSON or CSV file, one row per stage, or makes them with a built-in simulator.
- Console table, or `--json` for another tool.
- Exit code 0 when the rollout completed, 1 when it was rolled back or is on hold, 2 when the input is bad.
- Works as a library too: `evaluateStage` is a pure function and `RolloutState` refuses any stage after a rollback.
- 494 tests, including a test that the engine gives the expected answer for each of the 6 built-in scenarios.

## Features

### Decide A Stage

| Decision | When | Example from the demo |
|---|---|---|
| `CONTINUE` | Enough requests, every gate inside its limit | 5%: 200 requests, 1% errors against a 2% limit |
| `HOLD` | Fewer requests than the minimum, a gate with no number, or a value within the margin of its limit | 80 requests at 5%, 150 needed |
| `ROLLBACK` | Any gate over its limit | 6% errors at 25%, limit 2% |

The checks run in that order: too little data holds first, then any breach rolls back, then a borderline value holds. A breach on too few requests is not trusted, so it holds.

### Roll Back And Stay Back

```text
Automatic rollback at 25%: gate maxErrorRate, saw 0.06, limit 0.02.
Traffic is back to 100% on the previous version and 0% on the new one. No later stage can start.
```

After a rollback the later stages are not reached. If their numbers look clean, that does not reopen the rollout: they are ignored and counted, so nobody is told a rolled-back release is fine.

### Gates

```json
{
  "defaults": {
    "maxErrorRate": 0.02,
    "maxSlowShare": 0.05,
    "maxP95Ms": 800,
    "holdMargin": 0.1,
    "custom": [{ "metric": "timeouts", "max": 10 }]
  }
}
```

Each stage can change any of them under `gates`, and `null` switches a default off for that stage. The full list is in the [technical guide](TECHNICAL.md#config-file-reference).

### Practise With Built-in Scenarios

| Scenario | What it shows | Result |
|---|---|---|
| `clean-rollout` | Every stage well inside its gates | Completed at 100% |
| `error-spike-at-25` | Errors jump to about 6% | Rolled back at 25% |
| `slow-requests-at-50` | 9 slow requests in 100, limit 5 | Rolled back at 50% |
| `too-little-traffic-at-5` | 80 requests, 150 needed | Held at 5% |
| `exactly-at-limit-then-one-over` | At the limit is not a breach, one over is | Rolled back at 50% |
| `recovery-does-not-undo-rollback` | Clean numbers after a rollback | Still rolled back at 25% |

## Results

| Proof | Number |
|---|---|
| Tests | 494, run three times in a row with no failure |
| Built-in scenarios | 6, each checked against the engine by a test |
| Boundary tests | 70, one at the limit and one over for 35 combinations of requests and limit |
| Deliberate breaks | 21 fixed bugs put back, each failing 1 to 59 tests |

## License

MIT
