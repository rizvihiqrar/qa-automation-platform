[![gateway-fallback-test: a gateway that falls back when the first upstream is cut or slow, proved with real Toxiproxy faults](docs/banner.svg)](docs/banner.svg)

# gateway-fallback-test

A small gateway that asks a primary service first and a fallback second, and tests that prove the fallback really happens when the primary is cut, slow, resetting, cut off part way or failing. The faults are real network faults: Toxiproxy runs in Docker between the gateway and the primary and breaks the connection on request. It is for anyone who has to show that "we have a fallback" is true and not a hope. It runs on one computer, with mock services and no cloud account.

**In plain English:** a gateway is the front desk. If the first office does not answer, the front desk should try the second office and still get the caller an answer, quickly. The tests unplug the first office in five different ways and check three things: the caller still gets an answer, the answer says who gave it, and nobody waits longer than the time limit.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the fallback gateway across six situations: healthy, client mistake, broken, slow, cut and both cut](docs/console.svg)](docs/console.svg)

*Six situations on the real gateway, no Docker needed. The picture is written from the real output by `npm run docs`.*

## Installation

```bash
cd packages/gateway-fallback-test && npm ci
```

Node 24 or later. The Toxiproxy tests also need Docker, and are skipped with a message where Docker is not running.

## Quick Start

```bash
npm run demo                                   # the six situations on this computer
npm test                                       # 47 tests, 12 of them through real Toxiproxy
npm start -- --primary http://127.0.0.1:9001 --fallback http://127.0.0.1:9002
```

## At A Glance

- One rule: ask the primary; on a connection error, a reset, no complete answer in time, or a 5xx reply, ask the fallback.
- A 4xx reply is the caller's mistake: it goes back as it is and the fallback is not asked.
- A POST or PATCH is not repeated on the fallback after a timeout or a reset, because the primary may already have done the work, so an order is never created twice.
- Every reply says who served it (`x-served-by`) and, after a fallback, why (`x-fallback-reason`).
- The wait is bounded: a primary that takes 3 seconds is cut off at the limit (800 ms by default), not waited for.
- When both are down the caller gets a clear 503 with both reasons, not a hang.
- Five real faults through Toxiproxy: cut, latency, timeout, reset and cut-off-part-way, plus recovery when the fault is removed.
- Twenty requests at once while the primary is gone all get an answer.
- 47 tests; every fault has a test, and a test that shows a harmless delay is not treated as a fault.

## Features

### The Faults

| Fault | How it is made | What the caller sees |
|---|---|---|
| Cut | Toxiproxy stops accepting connections | The fallback answers straight away |
| Slow | Toxiproxy adds 3000 ms of delay | The fallback answers at the time limit |
| Silent | Toxiproxy swallows the request for 5 seconds | The fallback answers at the time limit |
| Reset | Toxiproxy resets the connection on the first byte | The fallback answers at once |
| Cut off part way | Toxiproxy lets only 10 bytes of the answer through | The fallback answers, not a broken reply |
| Harmless delay | Toxiproxy adds 100 ms | The primary still answers |

### What The Gateway Shows

```text
primary broken (500)               200  fallback fallback  (primary answered 500)
primary slow (2000 ms, limit 300)  200  fallback fallback  (primary failed: no complete answer in N ms)
both cut                           503  none     no upstream could answer  (primary failed: ...)
```

## Results

- 47 tests: the gateway rules in process (24), the real Toxiproxy faults (12), the command (4) and the docs (7).
- Each fault is made twice over: once in process, so it runs anywhere, and once through Toxiproxy, so the network is real.
- A bounded wait is tested with a clock: the slow primary is cut off at about the limit and the caller never waits for the 3 seconds.

## Development

```bash
npm ci
npm test            # 47 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
