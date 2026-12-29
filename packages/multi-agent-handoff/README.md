[![multi-agent-handoff: four roles share one context and every hand-off is checked](docs/banner.svg)](docs/banner.svg)

# multi-agent-handoff

A request is split between four assistant roles (research, analysis, planning and execution) that share one context and hand back one combined result, with tests for every hand-off and a trace page that shows who did what.

**Overview:** when several assistants work on one request, the risky part is not any one of them. It is the hand-offs: a role that starts before its input exists, a role that quietly changes something it was not given, a failure that is swallowed so the next role works on nothing. This package builds a small four-role example and checks those hand-offs. Each role declares what it needs and the one thing it writes. The coordinator works out the order, refuses a circle, stops at the first failure and builds the final answer only from what was really written, naming the role behind each line. The roles are plain stand-ins on made-up shop data, so no model, key or account is needed, and the purchase orders are drafts that are never sent.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/multi-agent-handoff && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo                          # 8 scenarios, then 4 seeded mistakes
node src/cli.ts demo --out output     # also writes one trace page per scenario
```

## At A Glance

- **Four roles:** the researcher reads the stock, the analyst finds what will run short in a weekend sale (1.5 times normal sales), the planner picks orders inside a $250 budget and cuts the last one to fit, and the executor groups them into draft purchase orders by supplier.
- **Hand-offs checked:** a role runs only when everything it needs is there and not empty. A role that hands over nothing (no value, an empty text, list or object) blocks the next one instead of passing it an empty input. A role is given a copy of what it reads, so it cannot change another role's work.
- **One field each:** a role may write only the field it declared. A write to anything else stops the run.
- **Stop on failure:** a failed role stops the run, keeps what was already written and starts nobody after it. No combined result is given for a stopped run.
- **Order and circles:** the coordinator orders roles from what they need and write, uses only the roles a request needs (a stock check never plans or drafts), and refuses a circle by naming it.
- **Provenance:** every line of the combined result says which role wrote it.
- **Trace page:** one self-contained page per run: each step, what it read and wrote, its status, and the combined result. Text is escaped.
- **Four seeded mistakes**, each caught: skipping the needs check, accepting an undeclared write, swallowing a failure, and dropping the role name from the result.
- Exit codes of the demo: 0 every scenario passes and every mistake is caught, 1 otherwise, 2 bad input.
- Total tests: 34. Each rule was put back once broken to show a test fails.

## Results

| Check | Outcome |
|---|---|
| Scenarios | 8 of 8 pass |
| Seeded mistakes caught | 4 of 4 |

The restock run finds 3 shortages (Cedar shelf 5, Oak stool 6, Desk lamp 2), plans 6 stools, 2 lamps and 4 shelves (the shelf order is cut from 5 to fit the budget), and drafts three purchase orders worth $246.

## Limits

- The roles are fixed rules, not models. A real model would be less predictable, which is why the checks look at the trace and not at the wording.
- Roles run one after another. Real systems may run some at the same time and need more rules for shared writes.
- There is no retry, timeout or cost limit here. See [agent-limits-check](../agent-limits-check) for those.
- The data and the shop are invented.

## Development

```bash
npm test                                   # 34 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
