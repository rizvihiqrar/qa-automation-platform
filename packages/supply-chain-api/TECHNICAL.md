[← Back to overview](README.md)

# supply-chain-api: Technical Guide

- [How the Code Is Laid Out](#how-the-code-is-laid-out)
- [The API](#the-api)
- [The Rules and Their Planted Bugs](#the-rules-and-their-planted-bugs)
- [The JMeter Plan](#the-jmeter-plan)
- [Limits](#limits)
- [CI Integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)
- [Development](#development)

## How the Code Is Laid Out

| File | What it holds |
|---|---|
| [src/stock.js](src/stock.js) | The warehouse rules, with no HTTP: purchase orders, receipts, stock, sales orders, shipments, and the four planted bugs |
| [src/server.js](src/server.js) | A JSON API over the rules, using Node's own `http` module |
| [src/seed.js](src/seed.js) | The invented starting data: five items, three example suppliers |
| [src/examples.js](src/examples.js) | The four worked examples as stories run over HTTP, shared by the tests and the walkthrough |
| [src/walkthrough.js](src/walkthrough.js) | `npm run examples`: prints each step as a sentence |
| [jmeter/supply-chain.jmx](jmeter/supply-chain.jmx) | The JMeter plan, with [orders.csv](jmeter/orders.csv) and [limits.json](jmeter/limits.json) beside it |
| [src/run-jmeter.js](src/run-jmeter.js) | `npm run perf:jmeter`: starts the API, runs JMeter without the GUI, applies the limits |
| [src/jtl.js](src/jtl.js) | Reads JMeter's results file and decides pass or fail |
| [scripts/install-jmeter.sh](scripts/install-jmeter.sh) | Installs the pinned JMeter in CI and checks its checksum |

Inventory has three numbers: **on hand** (on the shelf), **reserved** (promised to open orders) and **available** (on hand minus reserved). Only available can be sold. A receipt adds to on hand. A sales order adds to reserved. A shipment takes from both.

## The API

| Method and path | Body | Answers |
|---|---|---|
| `GET /health` | | `200 { ok: true }` |
| `POST /reset` | | `200`, back to the seed data |
| `GET /items`, `GET /items/:sku` | | `{ sku, name, onHand, reserved, available }` |
| `POST /purchase-orders` | `{ supplier, lines: [{ sku, qty }] }` | `201` with `PO-…` id, each line `{ sku, ordered, received }` |
| `GET /purchase-orders/:id` | | status `open`, `partially_received` or `received` |
| `POST /purchase-orders/:id/receipts` | `{ notice, lines: [{ sku, qty }] }` | `201` new, `200` repeated notice, `409 over_receipt`, `409 notice_conflict`, `422 not_on_order` |
| `POST /sales-orders` | `{ sku, qty }` | `201` with `SO-…` id, or `409 out_of_stock` |
| `GET /sales-orders/:id` | | `{ ordered, shipped, remaining, status }` |
| `POST /sales-orders/:id/shipments` | `{ qty }` | `201 { shipment, order }`, or `409 over_shipment` |

Errors are `{ error, message, ...details }`: 400 bad input (including a body that is not a JSON object, an item listed twice, or a broken `%` escape in the path), 404 unknown id or item, 405 wrong method, 409 a rule said no, 413 a body over 100 kb, 422 an item not on the order. Routes match the raw path and only the ids are decoded, so an encoded slash cannot reach another route.

## The Rules and Their Planted Bugs

Each rule can be switched off with `createStore({ bugs: ['name'] })`, `SUPPLY_BUGS=name` for the server and the JMeter run, or `--bug name` for the walkthrough. An unknown name is refused, so a typo cannot quietly test the correct API.

### Over-receipt (`over-receipt`)

The limit per line is `ordered + floor(ordered × 10 / 100)`, in whole numbers (`100 × 1.15` is 114.99999999999999 in floating point). Every line is checked before any is applied, so a refused two-line receipt changes nothing, and an item may appear on only one line, so two lines cannot slip past the limit together. The bug skips the check.

### Duplicate shipping notice (`duplicate-notice`)

The notice number is the idempotency key. The same number, purchase order and lines return the first receipt with `200` and `duplicate: true` (the purchase order in the reply is as it is now). Lines listed in another order are still the same notice. The same number with anything different is `409 notice_conflict`, because that's a different shipment wearing the same label and a person should look at it. A refused receipt doesn't use up its number. The bug skips the lookup.

### Two orders for the last unit (`last-unit`)

An order checks what is available, waits for a credit check (20 ms), and reserves. The correct order reserves before the wait. The bug reserves after it, so every order that arrives during the wait sees the same 1 available. In a database the same rule is one statement: `UPDATE items SET reserved = reserved + $1 WHERE sku = $2 AND on_hand - reserved >= $1`, then check that it changed one row.

### Partial shipment (`partial-shipment`)

Shipping 6 of 10 leaves `partially_shipped`, 4 remaining, 4 still reserved. Shipping more than remains is `409 over_shipment`. The bug closes the order on any shipment and releases the units still owed.

### How the tests use them

| Test file | What it proves |
|---|---|
| [test/examples.test.js](test/examples.test.js) | The four examples pass against the correct API, and there is one example per bug |
| [test/breaks.test.js](test/breaks.test.js) | With each bug, its own example fails and the other three pass |
| [test/stock.test.js](test/stock.test.js) | The edges: exactly at the tolerance, rounding down, a refused two-line receipt, a notice reused on another order, bad input |
| [test/api.test.js](test/api.test.js) | Routes, status codes and error bodies |
| [test/plan.test.js](test/plan.test.js) | Guards on the JMeter plan (below) |
| [test/jtl.test.js](test/jtl.test.js) | The pass or fail limits, on results files recorded from real runs: the correct API and each of the four planted bugs |

## The JMeter Plan

```text
Supply chain flow
├── Settings            host, port, users (5), loops (4), buyers (20): each one can be changed with -J
├── HTTP Request Defaults, JSON header
├── setUp: Start from the seed data          POST /reset
├── Buy, receive and ship (5 users × 4 loops)
│   ├── CSV: orders.csv → sku, orderQty, shipQty
│   ├── Counter → noticeNo
│   └── requests 1 to 7, each with assertions; ids saved by JSON Extractors
├── Buyers for the last unit (20 users)
│   └── 8 Order the last unit, held by a Synchronizing Timer until all 20 are ready
└── tearDown: Check the last unit was sold once
    └── 9 Read the last unit's stock: reserved 1, available 0
```

- **Correlation:** step 1 answers with a purchase order id and a JSON Extractor saves it as `poId`. Steps 2 to 4 use `${poId}` in their path. Steps 5 and 6 save `orderId` and `remaining` in the same way.
- **CSV parameterization:** each loop takes the next row of `orders.csv`, shared across threads, and starts again at the top when the rows run out.
- **Assertions:** a Response Assertion on the status code and a JSON Assertion on a field. For a `409` that is the right answer, "Ignore Status" is ticked, because JMeter otherwise counts any 4xx as a failure.
- **The rush:** a Synchronizing Timer with group size 0 (all threads in the group) holds the 20 buyers and releases them together. One request alone cannot show the race; the tearDown check after the rush shows it.

[JMETER-LESSON.md](JMETER-LESSON.md) builds a smaller version of this plan in the GUI, step by step.

### Guards on the plan

[test/plan.test.js](test/plan.test.js) fails when: a request is added, removed or renamed; anything is disabled (`enabled="false"`); a request has no assertion; a `${variable}` is used that no setting, CSV column, counter or extractor defines; or `orders.csv` would ship 0 in "Ship the rest". Each was broken once on purpose to see it fail.

## Limits

[jmeter/limits.json](jmeter/limits.json):

| Limit | Value | Why |
|---|---|---|
| `maxErrorPct` | 0 | Every sample is a functional check; one wrong answer is a bug |
| `p95Ms` | 1000 | Loose on purpose: local p95 is about 30 ms, so runner noise cannot make it flaky, but a request that hangs fails |
| `minSamples` | 100 | An empty or cut-short run must not pass |
| every request in the plan | present | A request that never ran, because a loop moved on after an error, is named |

`npm run perf:jmeter` writes `reports/jmeter/results.jtl`, JMeter's HTML dashboard in `reports/jmeter/report/`, and `reports/jmeter/jmeter.log`. It also prints a table per request and adds it to the CI job summary.

## CI Integration

One job in [ci.yml](../../.github/workflows/ci.yml):

```yaml
- { package: supply-chain-api, browsers: false, jmeter: true, command: npm test && npm run examples && npm run perf:jmeter }
```

with these steps for `matrix.jmeter`:

```yaml
- name: Install Java for JMeter
  if: matrix.jmeter
  uses: actions/setup-java@v4
  with:
    distribution: temurin
    java-version: '17'

- name: Install JMeter
  if: matrix.jmeter
  run: bash "$GITHUB_WORKSPACE/packages/supply-chain-api/scripts/install-jmeter.sh"
```

The install script downloads JMeter 5.6.3 from the Apache archive through `scripts/retry.sh`, checks its SHA-512, and sets `JMETER_HOME`. The `reports/` folder is uploaded as the job's artifact.

## FAQ

### Why JMeter when the repo already has k6?

They suit different teams. k6 tests are JavaScript in the codebase. JMeter plans are built in a GUI and are common where testers who aren't developers own performance. Both read the same kind of result: requests, assertions and percentiles.

### Why is the race visible in a single Node process?

Node runs one piece of code at a time, but every `await` lets other requests run. The credit check is an `await`, and that is the gap. A database has the same gap between a `SELECT` and an `UPDATE`.

### Why does a repeated notice answer 200 and not 409?

The sender is retrying, not making a mistake. Telling it "done, here is what you got the first time" stops the retries. A `409` would make it keep trying, or page someone.

### Why not count failed assertions per request in the limit?

A wrong answer anywhere is a bug, so the limit is 0 over the whole run. The table per request shows where.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `JMeter was not found` | JMeter not on the PATH and no `JMETER_HOME` | Set `JMETER_HOME` to the unzipped folder |
| `no results for "7 Ship the rest"` | An earlier step in the loop failed, and the thread group moves to the next loop | Read the first failure in the table |
| Every request fails with a connection error | The port in `-Jport` is not the API's | Use `npm run perf:jmeter`, which passes the right port |
| `the results file has no label column` | The results were saved as XML | Keep `-Jjmeter.save.saveservice.output_format=csv` |
| `unknown bug` | A typo in `SUPPLY_BUGS` or `--bug` | One of `over-receipt`, `duplicate-notice`, `last-unit`, `partial-shipment` |

## Development

```bash
npm ci
npm test                                   # 52 tests
npm start                                  # the API on port 3300
SUPPLY_BUGS=last-unit npm run perf:jmeter  # must fail
node ../../scripts/typecheck.mjs           # from the package, or npm run typecheck at the root
```

## Full description (moved from the platform guide)

The platform's [technical guide](../../TECHNICAL.md#package-reference) now carries one sentence per package. This is the longer description that used to sit in that table row.

Purchasing, inventory and shipping on invented data. Four worked examples run over HTTP: over-receipt (10% tolerance, then refused), a duplicate shipping notice (the notice number is the idempotency key), two orders for the last unit (20 at once, exactly one wins) and a partial shipment (stays open with the rest reserved). Each rule can be switched off, and CI checks that each planted bug fails its own example and no other. A JMeter 5.6.3 plan (CSV data, correlation, assertions, 20 buyers released together) drives the same flow with limits on errors, p95, sample count and missing requests; each planted bug turns it red. Checks: 52 + JMeter run.
