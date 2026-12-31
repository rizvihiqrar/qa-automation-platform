[← Back to overview](README.md)

# gateway-fallback-test: Technical Guide

How the gateway decides, how the faults are made, and how the tests stay repeatable.

- [How it runs](#how-it-runs)
- [The decision](#the-decision)
- [The faults](#the-faults)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`src/gateway.ts` is a plain Node HTTP server with no libraries. For each request it reads the whole body, asks the primary with a time limit, and decides. Because the body was read first, a POST can be sent again to the fallback without loss. `src/upstream.ts` is a tiny upstream that answers with its own name, so a test can tell who replied. `src/toxiproxy.ts` starts Toxiproxy in Docker and talks to its control port.

```text
caller --> gateway --> Toxiproxy (Docker) --> primary upstream
              \
               +-----> fallback upstream
```

## The decision

| Primary result | The gateway does | Counted as |
|---|---|---|
| 2xx or 3xx | Returns it | primary |
| 4xx | Returns it, and does not ask the fallback | primary, and passedThrough4xx |
| 5xx | Asks the fallback, header `primary answered 500` | fallback |
| Connection refused, reset, closed part way | Asks the fallback with the error text | fallback |
| No complete answer within `timeoutMs` | Destroys the request and asks the fallback | fallback |
| Fallback fails too | 503 with `{ error, primary, fallback }` | bothDown |
| POST or PATCH, and the primary timed out, reset or dropped the connection | 502 with `x-served-by: none`, and the fallback is not asked | notRepeated |
| POST or PATCH, and the primary answered 5xx | Returns that 5xx as it is, because the primary answered | primary |
| POST or PATCH, and the connection was refused | Asks the fallback, because nothing reached the primary | fallback |

The time limit is `timeoutMs`: 800 ms by default, a whole number from 50 to 10000. It applies to the primary and again to the fallback, so the worst case for a caller is two limits. Only GET, HEAD, OPTIONS, PUT and DELETE are repeated on the fallback after a failure; a request that may already have been applied is not (the `REPLAYABLE` set). A fallback that answers 5xx is returned as it is, with `x-served-by: fallback`. The gateway has two routes of its own that never reach an upstream: `/gateway/health` and `/gateway/stats`.

Reply headers: `x-served-by` is `primary`, `fallback` or `none`; `x-fallback-reason` is set whenever the primary was not used.

## The faults

Run with Toxiproxy 2.12.0 (`ghcr.io/shopify/toxiproxy:2.12.0`, the same tag the other packages use). The primary upstream listens on all interfaces so the container can reach it through `host.docker.internal`.

| Test | Toxiproxy call | Expected |
|---|---|---|
| cut | `POST /proxies/primary` with `enabled: false` | fallback, within the limit plus 1.5 s |
| latency | `latency` toxic, 3000 ms, downstream | fallback, between the limit and the limit plus 1.5 s |
| harmless delay | `latency` toxic, 100 ms | primary |
| silent | `timeout` toxic, 5000 ms, upstream | fallback at the limit |
| reset | `reset_peer` toxic | fallback, under the limit |
| cut off part way | `limit_data` toxic, 10 bytes | fallback |
| recovery | `enabled: true`, or the toxic removed | the next request is the primary again |

A note found while building it: a `timeout` toxic with 0 closes the connection at once in this version instead of holding it open, so the silent test uses 5000 ms on the upstream stream.

## Files

```text
src/gateway.ts           the gateway and its settings
src/upstream.ts          a tiny upstream for tests and the demo
src/toxiproxy.ts         starts Toxiproxy and calls its control port
src/docker.ts            the Docker helpers (same as docker-packaging)
src/cli.ts               fallback-gateway --primary URL --fallback URL [--port N] [--timeout MS]
src/demo.ts              the six situations used for the picture
src/render-docs.ts       writes docs/banner.svg and docs/console.svg
test/                    gateway, Toxiproxy, command line and docs tests
```

## Tests

```bash
npm test            # 47 tests
```

The gateway tests run everything in process, so they run anywhere. The Toxiproxy tests are skipped, with a message, when no Docker engine answers; in CI Docker is on the runner and the job pulls the image first. The docs tests rewrite the pictures from the real output and compare, so a stale picture fails the run.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. The test pulls `ghcr.io/shopify/toxiproxy:2.12.0` itself, three tries, if the runner does not have it.

```yaml
- uses: actions/checkout@v7
- uses: actions/setup-node@v7
  with: { node-version: 24 }
- run: npm ci && npm test
  working-directory: packages/gateway-fallback-test
```

## FAQ

### Why not retry the primary instead of falling back?

A retry helps with a blip. A fallback helps when the primary is down. This package tests the second case. A retry or a circuit breaker could sit in front of this rule; the tests would not change.

### Why does a 4xx not fall back?

A 404 or a 400 means the request was wrong. Sending the same wrong request to a second service wastes its time and can hide a bug.

### Is the fallback answer as good as the primary's?

Not necessarily, which is why every reply says who served it. A real fallback is often a cached, older or simpler answer, and the caller should be able to tell.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| The Toxiproxy tests show as skipped | No Docker engine is running | Start Docker Desktop, then run `npm test` again |
| `the Toxiproxy image could not be pulled` | No network, or the registry answered with an error three times | Run `docker pull ghcr.io/shopify/toxiproxy:2.12.0` by hand |
| The primary shows `ECONNREFUSED` through the proxy on Linux | The upstream listens on 127.0.0.1 only | The test binds it to 0.0.0.0; do the same for your own upstream |
| A latency test is flaky on a slow machine | The limit is too close to the machine's own delay | Raise `LIMIT_MS` in the test, and keep the delay above it |
