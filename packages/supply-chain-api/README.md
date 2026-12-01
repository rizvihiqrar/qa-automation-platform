[![supply-chain-api: buy, receive, reserve, ship](docs/banner.svg)](docs/banner.svg)

# supply-chain-api

A small purchasing, inventory and shipping API on invented data, built to test the four places where stock most often goes wrong: more arriving than was ordered, the same shipping notice counted twice, two buyers getting the last unit, and a part shipment that closes the order. Each rule can be switched off on purpose, and a test shows the bug being caught. A JMeter plan drives the same flow with many users at once and fails the build when an answer is wrong or responses get slow.

**Overview:** in a warehouse system, a wrong number on the shelf turns into a wrong promise to a customer. These four bugs are the classic ones. They are easy to miss with one user clicking through screens, and easy to catch with a test that asks the right question. Each example is short enough to explain aloud in a minute.

**[Technical guide →](TECHNICAL.md)** · **[Build the JMeter plan yourself →](JMETER-LESSON.md)**

## Installation

```bash
cd packages/supply-chain-api && npm ci
```

Node 20 or later, with no dependencies. JMeter 5.6.3 and Java 8 or later are needed only for the load run.

## Quick Start

```bash
npm run examples                         # the four worked examples, step by step, as sentences
npm run examples -- --bug last-unit      # the same with one rule switched off: the bug is caught
npm test                                 # 49 tests
npm run perf:jmeter                      # the JMeter plan against the API, with pass or fail limits
```

## The Four Worked Examples

| Example | What goes wrong without the rule | The rule | Caught by |
|---|---|---|---|
| Over-receipt | 26 boxes arrive against 20 ordered and are all counted and paid for | Up to 10% over is accepted (suppliers round up to full cases); past it, the whole receipt is refused | `409 over_receipt`, and the shelf still shows 61 |
| Duplicate shipping notice | A supplier system retries and the same notice adds 12 pairs twice | The notice number is the idempotency key: a repeat gets the first receipt back with `200` and adds nothing | Shelf shows 72, not 84. The over-receipt rule doesn't catch this, because 24 is still under the 30 ordered |
| Two orders for the last unit | 20 buyers order the last unit at the same moment and all 20 are told yes | Check and reserve in one step, with no wait between them | Exactly 1 accepted, 19 told `out_of_stock`, and available never below 0 |
| Partial shipment | 6 of 10 ship and the order closes, so the other 4 are never sent | The order stays `partially_shipped` with 4 remaining, and those 4 stay reserved | The status, the remaining count and the reserved count after each shipment |

What `npm run examples` prints for the last-unit example:

```text
Two orders for the last unit
  Risk: Two buyers order the last unit at the same moment. If both are told yes, one of them gets a cancellation later.
  - STAND-1 has exactly 1 unit available.
  - 20 buyers order it at the same moment: 1 order accepted, 19 refused with out_of_stock.
  - Afterwards: 1 reserved, 0 available. Never below zero.
  PASS
```

And with the rule switched off (`--bug last-unit`):

```text
  FAIL: expected 1 accepted and 19 refused, got 20 accepted and 0 refused
```

## At a Glance

- Four worked examples, each a short story run against the real API over HTTP
- Each example has a planted bug. CI checks that each bug fails its own example and no other
- One JMeter plan covers the same flow: purchase order, receipt, repeated notice, over-receipt, sales order, two shipments, and 20 buyers released at once for the last unit
- The JMeter run fails the build on any failed assertion, a p95 over 1 second, too few samples, or a missing request
- Each planted bug also turns the JMeter run red, with the failing request named
- Guard tests on the plan itself: nothing switched off, every request has an assertion, every variable is defined
- JMeter's version and SHA-512 checksum are pinned in CI
- Invented data only: five items, three example suppliers

## The JMeter Run

| Request | Samples | What it checks |
|---|---:|---|
| 1 Create purchase order | 20 | `201`, and saves the id for the next steps (correlation) |
| 2 Receive against the shipping notice | 20 | `201`, `duplicate` is false |
| 3 Same notice again (duplicate) | 20 | `200`, `duplicate` is true |
| 4 Over-receipt is refused | 20 | `409` counts as a pass, and `error` is `over_receipt` |
| 5 Place sales order | 20 | `201`, and saves the order id |
| 6 Ship part of the order | 20 | `partially_shipped`, and saves what remains |
| 7 Ship the rest | 20 | `shipped` |
| 8 Order the last unit | 20 | `201` or `409`, all 20 released together |
| 9 Read the last unit's stock | 1 | reserved 1, available 0 |

A local run on the correct API: 162 samples, 0 failed, p95 30 ms. With each planted bug, the run fails:

| Planted bug | JMeter result |
|---|---|
| over-receipt | 20 of 102 samples failed: "4 Over-receipt is refused" got 201 |
| duplicate-notice | 20 of 82 failed: "3 Same notice again" got 409 instead of 200 |
| last-unit | 1 of 162 failed: reserved expected 1, found 20 |
| partial-shipment | 20 of 142 failed: status expected partially_shipped, found shipped |

More on the rules, the plan, the limits and CI is in the [technical guide](TECHNICAL.md).

## License

MIT
