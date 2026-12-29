[![agent-limits-check: a research helper that stops at its limits and asks before it writes](docs/banner.svg)](docs/banner.svg)

# agent-limits-check

Checks for the rules around an AI research helper: it stops at a step limit and a spend limit, it asks a person before it writes anything, and a failed tool call does not lose what it already found.

**Overview:** most tests of an AI helper ask whether the answer is good. These ask whether the helper stays inside its limits. The helper here is a stand-in with a fixed plan of tool calls, so it needs no model, key or account and gives the same run every time. A set of rules reads the trace of any run and names every broken rule. Five built-in bugs, each a small realistic mistake, show that the rules catch them. The task, the tools and the data are mock, and nothing is sent anywhere.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/agent-limits-check && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo                              # 8 scenarios and 5 built-in bugs
node src/cli.ts demo --out output         # also writes output/agent-limits-report.md
```

## At A Glance

- Four tools: `search` (cost 2) and `read_page` (cost 3) only read. `save_note` (cost 1) and `send_email` (cost 5) write, so they need approval.
- **Step limit:** the run stops before the call that would be one too many. A failed call counts as a step.
- **Spend limit:** the run stops before the call that would go over, not after. Spending exactly the limit is allowed.
- **Approval:** each write is asked about one at a time. With nobody to ask, the run stops and the write does not happen. A denied write is skipped and the run goes on.
- **State:** after a failed tool call the notes gathered so far are kept and the run goes on.
- **Rules on the trace:** step limit, spend limit, spend record, approval before every write, nothing after a stop, a stop reason, no lost results, cost record.
- Exit codes (both commands): 0 all scenarios pass and every built-in bug is caught, 1 otherwise, 2 bad input.
- Each approval covers one write. An approval used once cannot cover a second write of the same thing.
- Total tests: 36. Each rule was put back once broken to show a test fails.

## Results

| Check | Outcome |
|---|---|
| Scenarios | 8 of 8 pass |
| Built-in bugs caught | 5 of 5 |

The built-in bugs are: no step limit, no spend limit, no approval before a write, notes dropped on a failed call, and a call that runs after the stop. The rules alone, without the expected numbers, catch all five.

## Limits

- The helper follows a fixed plan. A real model picks its own calls, so a real test would run many plans and apply the same rules to each trace.
- The costs are mock units, not money.
- The approver is a plain function. A real approval would be a person in a chat or a pull request.
- Report only: nothing here reaches a real mailbox, account or service.

## Development

```bash
npm test                                   # 36 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
