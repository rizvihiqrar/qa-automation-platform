# qa-practice-api

A purpose-built REST API for QA automation practice. Unlike third-party public APIs, this one is fully under your control — you can read the source, add edge cases, break things intentionally, and write tests against known behaviour.

**In plain English:** A small online-shop backend (users, products, orders) built for practising testing. Other packages in this repo test it, and they have found and fixed real bugs in it.

Built with Node.js and Express, in strict TypeScript that Node 24 runs directly (no build step). Keeps its data in memory by default, so it needs nothing else and starts in seconds; set `DATABASE_URL` and it uses Postgres instead. The same tests run on both ([how the store works](TECHNICAL.md)). It also reports what it does with OpenTelemetry, and the tests check those reports too ([traces and metrics](#traces-and-metrics)). On Postgres, Toxiproxy slows down, cuts and silences the line to the database, and the tests check what the API does then ([when the database misbehaves](#when-the-database-misbehaves)).

## Stack

- **Runtime:** Node.js 24 + Express, TypeScript run by Node's type stripping
- **Data:** an in-memory store (`src/db/memory.ts`), reset on every restart, or Postgres (`src/db/postgres.ts`) when `DATABASE_URL` is set; Testcontainers starts a throwaway Postgres in Docker for the tests
- **Auth:** JWT (`jsonwebtoken`, HS256, checked against the account on every request) + scrypt password hashing (Node's built-in `crypto.scrypt`, which runs off the event loop; see [k6-performance](../k6-performance) for why it replaced bcryptjs)
- **Observability:** OpenTelemetry traces, metrics and logs, sent over OTLP to a small receiver in the tests, to a local Jaeger, or through a real OpenTelemetry Collector in Docker
- **Resilience:** Toxiproxy (in Docker, started by Testcontainers) between a test server and Postgres; connect and query timeouts, one safe retry, and a 503 when the database is down
- **Tests:** Playwright API mode (no browser)
- **CI:** GitHub Actions, as one job in the monorepo pipeline

## Quick Start

```bash
npm install
npm start              # http://localhost:4000
npm run dev            # with --watch restart
```

## Running Tests

```bash
npm test               # full suite (starts server automatically)
npm run test:smoke     # @smoke tagged tests only
npm run test:properties  # 17 fast-check properties, about 10 seconds
npm run test:postgres  # the suite on a fresh Postgres in Docker (needs Docker running)
npm run test:collector # 4 tests through a real OpenTelemetry Collector and Jaeger in Docker
npm run test:sampling  # head and tail sampling compared on one load run, in a Collector in Docker
npm run scoreboard     # put each of the AI's mistakes back, record what catches it
npm run test:mutation  # Stryker; MUTATION_TESTS=designed or properties (see stryker.config.mjs)
npm run jaeger         # a local Jaeger in Docker; then npm run start:jaeger and open http://localhost:16686
```

`npm test` uses the in-memory store, so each run starts empty and no state leaks between runs. `npm run test:postgres` starts a fresh Postgres 17 container and a Toxiproxy container with Testcontainers, runs the same suite against it plus 35 Postgres-only checks, and removes the containers; CI runs both (`qa-practice-api` and `qa-practice-api-postgres`). The test server is seeded with an admin (`ADMIN_EMAIL` and `ADMIN_PASSWORD`, which `playwright.config.ts` passes from `tests/admin.ts`), and `tests/global-setup.ts` signs it in once for every test that needs it.

528 tests: 38 written first, one or a few per route; 119 in `tests/design` that come from a written [test strategy and test plan](../../docs/test-strategy/README.md); 126 in `tests/discounts` for the AI-written discount codes; 4 header checks, 5 unit tests of the sign-in limiter, 1 keep-alive check, 8 [concurrency tests](tests/concurrency.spec.ts) (many orders, sign-ups or cancels at the same moment) 10 trace and log tests ([telemetry.spec.ts](tests/telemetry.spec.ts), [tracing.spec.ts](tests/tracing.spec.ts)), 14 checks of the migration runner and its files, 18 of the feature flags, 5 for the [sampling readers](#sampling-and-cost) (no Docker), 46 for the [OWASP Top 10](#owasp-top-10), 21 for the [OWASP API Top 10](#owasp-api-security-top-10), 15 for the [error budget check](#error-budget-and-slo), 62 for the [form-data upload](#uploads) 14 [certificate tests](#https-and-certificates), 5 for the [filter counts](#filter-counts), 10 for the [exploratory charters](#exploratory-charters) and 5 for the [game day's pager](#incident-game-day). On Postgres, 35 more in [tests/postgres](tests/postgres) (525 in all, 4 more through the [Collector](#traces-logs-and-the-collector) and 5 through the [sampling run](#sampling-and-cost)), 15 of them [migration tests](#migrations): the data is really in the tables, the schema refuses negative stock and repeated emails by itself, a second server sees the same data, a failed transaction leaves nothing, a locked row makes the next transaction wait, money comes back exact, an id too big for the column is a 404, the traces show each SQL statement and how long an order waited for a locked row, and 9 [resilience tests](tests/postgres/resilience.spec.ts) put faults on the line to the database ([below](#when-the-database-misbehaves)). With the row locks removed, 6 of the 8 concurrency tests fail on Postgres (ten buyers all got the last item). The 119 were designed with named techniques: equivalence partitioning (20), boundary value analysis (25), decision tables (23), state transitions (29) and an access-control matrix (22). Each test's title starts with its case ID from the plan. The first 85 found 9 defects the first 38 had missed; the access-control and sign-in cases found 8 security defects ([below](#security)). All are fixed.

The 126 discount cases each name the spec rule they check (`DC-BVA-14 [DC-R04] …`): boundary values (43), decision tables (21), equivalence partitioning (36), access control (14), state transitions of a code's uses (6) and the spec's worked examples (6). Run on the AI's code before any fix, 12 failed; the [code review](../../docs/ai-written-code/code-review.md) lists what each one found.

`tests/properties` holds 17 [property-based tests](../../docs/ai-written-code/properties-and-mutation.md) (fast-check, run by `node --test`, not Playwright). They import the app and serve it on a free port in their own process, so they make hundreds of requests a second and mutation testing can reach the route code through them. Expected amounts come from BigInt cents read from the amount's text, never from the code's own arithmetic. One found that an order had no upper limit and lost cents past 2^53 (orders above 999,999,999.99 are now refused); [`scoreboard/`](scoreboard) puts each mistake the AI made back and records which tests catch it.

`tests/rate-limit.spec.ts` tests the sign-in limiter's window with a fake clock, which the API tests can't wait 15 minutes for. `tests/password.spec.ts` holds two unit tests for password hashing. One checks that hashing eight passwords keeps the event loop free (0–11% busy measured, against 100% for hashing on the main thread), which guards the bug [k6 found](../../docs/rca/01-login-hashing-blocked-the-api.md) in about a second instead of a minute of load.

`tests/keep-alive.spec.ts` holds a raw connection idle for 7 seconds and checks that the server still answers on it. Playwright keeps every connection in one pool per worker and never closes an idle one itself. Node's default closed them after 6 seconds, so DC-ST-06, which signs up ten customers at once, sometimes reused a connection just as the server closed it and failed with "socket hang up" (Linux only). The server now keeps idle connections for 65 seconds (`src/server.ts`).

## Migrations

The Postgres schema is a folder of numbered SQL files, [src/db/migrations](src/db/migrations), each with an `-- up` part and a `-- down` part. At start-up the server applies the ones it has not run yet, in order, and records each in a `schema_migrations` table. Before this the schema was one block of `CREATE TABLE IF NOT EXISTS`, which can create a table but can't change one that holds rows.

The runner ([src/db/migrate.ts](src/db/migrate.ts)) is tested on its own: 10 checks of the files, 4 on a stand-in connection that breaks (a failed rollback or unlock must not hide why the step failed), and 15 on a real database, each in a database of its own so they run side by side:

- An empty database gets every version, in order, and the schema matches what the API was written against, column by column.
- Running again does nothing. A database made by the server from before migrations existed keeps its rows and only gets version 1 recorded.
- Going down removes what going up made; up, down, up gives the same schema.
- An upgrade that changes a table holding rows keeps the rows and fills the new column; going back removes the column, not the rows.
- A step that fails halfway is undone whole, up or down, and so is a step whose version row can't be written.
- Two servers starting at the same moment both come up, and each version is applied once.
- A server older than its database refuses to start, rather than guess.

Each of these was put back as a bug once and failed: no transaction, a version never recorded, a down part that forgets a table, no lock, and the old-server check removed. [TECHNICAL.md](TECHNICAL.md#migrations) has the rest.

## Feature flags

A flag turns a behaviour on or off without a code change. [src/flags.ts](src/flags.ts) reads `FEATURE_FLAGS` once at start-up, so a running server never changes behaviour under the requests it is serving. Two flags: `fault-injection` is for the [sampling tests](#sampling-and-cost) and is off unless they switch it on (a request with the header `X-Fault: error` then fails with a 500, so there are real error traces to keep). `discount-codes` is on by default; off, an order that names a code is refused with a 400 and nothing is taken from stock, while orders without a code, and the admin's code routes, work as before.

The parsing has 8 unit tests (and 2 more cases start a copy with `fault-injection` on and off): defaults, on and off, spaces, an unknown name (ignored with a warning that names it), a bad value or entry (stops the start), a name listed twice, and case. 8 more start a copy of the API with the flag set, on its own port, so the other 300-odd tests, which run in parallel against one server, are never switched. Each of the six bugs tried (check removed, check on every order, a loosened value check, no warning, duplicates allowed, on and off swapped) failed at least one.

## Traces and metrics

The API reports each request as a **trace**: a tree of timed steps called spans. Placing an order makes a span for the request, one for the order, one for its database transaction and one for each product row it locks. On Postgres each SQL statement is a span too. It also keeps **metrics**: orders placed, orders refused by reason, and how long each route takes to answer, and writes **log lines** (an error, a refused order) that carry the id of the trace and of the step that wrote them.

![A Jaeger view of one order on Postgres: POST /orders, then order.create, db.transaction, BEGIN, a db.lock with its SELECT ... FOR UPDATE for each product, the inserts and updates, and COMMIT](../../docs/assets/qa-practice-api-jaeger-trace.png)

*One order on Postgres in Jaeger (`npm run jaeger`, then `npm run start:jaeger`): 20 spans, 15 of them SQL statements (one, the sign-in check, before the transaction).*

The tests read the same data. `playwright.config.ts` starts a small [OTLP receiver](scripts/otlp-receiver.ts) next to the API and points the API at it. Each test sends its own trace id in a `traceparent` header and asks the receiver for that trace, so tests running at the same time never read each other's spans. They check:

- **The shape of an order's trace** (OT-01): every parent and child link, a commit, and the locks taken lowest id first.
- **A refused order** (OT-02): marked as failed on the order span with its reason (`out_of_stock`), while the request span stays unset, because a 4xx is the caller's mistake.
- **Route templates** (OT-03, OT-04): spans and timings use `/products/:id`, never `/products/17`, so a metric can't grow one series per product.
- **The counters** (OT-04): they go up by at least the test's own orders.
- **No secrets** (OT-05): no password, token or email in any span.
- **A crash and a hang-up** (OT-07, OT-08): a 500 thrown inside a router keeps its route, and a client that hangs up before the reply counts as aborted, not as a 200.
- **A real lock wait on Postgres** (PG-10): the test holds a product row itself and waits until Postgres reports the order is blocked. Once it lets go 400 ms later, the order's `db.lock` span must last at least 400 ms.

- **Logs joined to traces** (LG-01, LG-02): a refused order writes one `order refused` line with the reason code; its trace id is the request's and its span id is the `order.create` span's. The line holds no password, token, email or product detail.

Eleven bugs were put back one at a time, and each was caught. Ignoring the caller's `traceparent` failed 5 of the 6 trace tests. The full list is in [TECHNICAL.md](TECHNICAL.md#logs-and-the-collector).

### Traces, logs and the Collector

The receiver in the tests is a stand-in. `npm run test:collector` runs the real thing: Testcontainers starts [Jaeger](https://www.jaegertracing.io/) and an [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/) (the `contrib` build, configured in [collector/config.yaml](collector/config.yaml)), points the API at the Collector, and 4 tests read what came out the other end.

```
API --OTLP--> Collector: limit memory, scrub secrets, batch --+--> traces --> Jaeger
                                                              +--> logs   --> a JSON file
                                                              +--> metrics -> the Collector's own log
```

- **It works end to end** (CL-01, CL-02): the Collector is healthy, and an order made through the API is one trace in Jaeger with its request, order, transaction and lock spans.
- **Logs join traces for real** (CL-03): the log line the Collector wrote has a span id that is a span of the same trace in Jaeger.
- **The Collector is the second lock** (CL-04): a made-up service posts a span and a log with a password, a bearer token and an email in them. The keys that hold secrets are deleted, any email or token left in another value becomes `****`, and the harmless attributes stay.

Three bugs were put back and each failed a test: the value masking removed, the key scrub removed, and the log line written outside the request's span. A fourth guard is not a test of the API: `scripts/collector-ci.test.mjs` fails if CI stops pulling the pinned images or if the traces or logs pipeline loses its scrub step.

### Sampling and cost

Keeping every trace gets expensive, so a real system keeps some. Which ones? `npm run test:sampling` runs the same load through three policies at once, in one Collector in Docker ([collector/sampling.yaml](collector/sampling.yaml)), and counts what each one kept against the list of traces the test sent: 1,000 orders, every 10th made to fail with a 500 (the `fault-injection` flag, [above](#feature-flags)).

```
API --1,000 orders--> Collector --+--> all:  keep everything
                                  +--> head: keep 10% of traces, chosen from the trace id
                                  +--> tail: keep every trace with an error, plus 10% of the rest
```

| Policy | Traces kept | Failing traces kept | Spans kept | Size kept |
|---|---:|---:|---:|---:|
| all (the control) | 1,000 | 100 of 100 | 3,700 | 100% |
| head, 10% | 112 | **12 of 100** | 412 (11.1%) | 12.3% |
| tail, errors plus 10% | 187 | **100 of 100** | 448 (12.1%) | 20.7% |

- **Head sampling is cheap and blind.** It decides from the trace id before anything is known about the request, so a failing request is kept at the same 10% rate as any other: 88 of the 100 failures left no trace. That is the price of the lowest cost.
- **Tail sampling waits and then looks.** It holds every span of a trace until the trace is over, then keeps it if it has an error. All 100 failures were kept, plus 87 of 900 fine traces (about 10%). The price is a little more stored data, and the Collector's memory while it waits.
- **Why tail costs more than its span count says.** A failing trace is one span but it weighs 2,060 bytes, because it carries the exception; a fine trace is four spans and weighs 1,650. Errors are what tail keeps, so its size share (20.7%) is well above its span share (12.1%).
- **A kept trace is a whole trace** under both policies: every one of its spans, never half.

The ids are chosen by the test, so the counts were the same every time they were printed, in about 30 runs. The "about 10%" checks allow four standard deviations of a fair 10% draw, and the head check also says most failures were lost. 5 tests read the Collector's files, and 5 more check the readers on their own with no Docker. Thirteen bugs were put back and each failed a test: the tail's error policy removed, head at 50%, tail at 40%, the Collector's memory cut to 20 traces, the fault flag on by default or ignoring its header, a reader that counted other tests' traces, a reader that crashed on a half-written line, and four edits to the config or CI row that `scripts/sampling-ci.test.mjs` catches. The half-written line was a real flake, found by looping the run (2 runs in about 30) and now test SM-09. One break was **not** caught: cutting the tail's wait to 1 ms changed nothing, because all of an order's spans arrive in one batch. A trace that outlasts the wait would be decided too early, and these tests would not show it. The run has one service, so there is no cross-service join either.

## When the database misbehaves

A database usually sits across a network, and networks have bad moments: replies arrive late, a connection drops in the middle of a call, or the line goes quiet with no reply and no hang-up. [Toxiproxy](https://github.com/Shopify/toxiproxy) is a small proxy that does these things on purpose. The tests put it between a second API server and Postgres, then tell it what to break. The suite's own server keeps a direct line, so no other test sees a fault.

What the API does now:

- **Waits a set time, then answers 503.** 3 seconds to get a connection, 5 for a reply (settings `DB_CONNECT_TIMEOUT_MS` and `DB_QUERY_TIMEOUT_MS`). Postgres also stops the statement itself after 5 seconds, so a request the API gave up on can't keep a row locked. The 503 says `{ "error": "Database unavailable" }` with `Retry-After: 2`, never the driver's message. When a write was cut after it was sent, the API can't know whether it was saved, so that 503 has no `Retry-After` and says the change may have been saved: check before sending it again.
- **Tries again once, only when that is safe.** A failed connect, or a read whose connection dropped, is tried again after 200 ms. A write that was already sent is never sent again, because the database may have saved it before the line broke. A timeout isn't retried either, because the caller would wait twice as long.
- **Says when it can't serve.** `GET /health/ready` asks the database, and answers 503 while it is down. `GET /health` still answers 200 as long as the process runs.

| Test | Fault | What the test checks |
|---|---|---|
| RS-01 | none | the proxied server answers like the direct one |
| RS-02 | replies 400 ms late | slow but fine: 200, at least 400 ms |
| RS-03 | replies 5 s late | 503 at the 1.5 s query timeout, not after 5 s; not retried; the SQL span says `Query read timeout` |
| RS-04 | connection cut mid-read | tried once more, 200; the trace shows a `db.retry` event and two SELECT spans |
| RS-05 | connection cut after a sign-up's INSERT ran | exactly one account, and a 503 that says it may have been saved (no `Retry-After`). A retry would have answered "Email already in use" for the caller's own new account |
| RS-06 | connection cut while an order waits for a row lock | 503, no order, stock unchanged, transaction rolled back, no retry |
| RS-07 | line goes silent | 503s within the timeouts, `/health/ready` 503, then 200 again once the line is back |
| RS-08 | line down, back 250 ms into a request | the failed connect is tried again after the pause and succeeds |
| RS-09 | line down during six sign-ins | six 503s, and the owner can sign in once it is back: an outage doesn't use up the 5 attempts |
| RS-10 | line down, one request | the log line has the time, the method and the path |

The tests use shorter timeouts (1 s, 1.5 s and 500 ms) so they finish quickly. The first run found a real crash: when a connection broke in the middle of a query, the whole API process stopped. Now it answers 503 and keeps running ([details](TECHNICAL.md#resilience-toxiproxy)).

## Incident game day

A drill, not a test: `npm run game-day` starts Postgres, Toxiproxy, the API and steady traffic (a readiness check, a read and an order every second) and keeps a timeline in `reports/game-day`. One person is the incident commander and cuts the line to the database (`npm run game-day -- cut`) without saying when; the other is the responder and has only what an on-call person has: a pager (three failed readiness checks in a row), the traffic log, the API's own log and Toxiproxy. `restore` puts the line back, `note "text"` writes the responder's notes on the same clock, and `stop` removes the containers.

The first drill, on 2026-11-09, cut the line for 147 seconds. The API answered 503s, did not crash, lost or doubled no order, and recovered 0.8 seconds after the line returned, with no restart. The write-up is [docs/rca/06](../../docs/rca/06-game-day-database-link-cut.md): it found an API log that could not be read as a timeline (now fixed, RS-10), and showed that 116 of the 147 seconds went on waiting for permission (now a runbook with a pre-approved first move).

### Error budget and SLO

`node scripts/slo.ts <traffic log>` checks the API against a promise: at least 99.5% of the last 1,000 requests succeed (a 5xx or no answer is a failure, a 4xx is the client's mistake). The error budget is what is left over, 5 bad requests per window. The check slides that window along the log the [game day](#incident-game-day) writes, then reports the worst window, how fast the budget was spent, when it first ran out and for how long, and exits 1 if it ever ran out (`--final-only` judges only the end of the log; `--target` and `--window` change the promise).

On the real game day of 2026-12-26 (the database cut for 47 seconds, kept in [tests/slo](tests/slo/game-day-traffic.txt)) it prints:

```text
SLO: 99.5% of the last 1000 requests succeed (a 5xx is a failure). Budget: 5 bad requests per window.
Log: 7014 requests, 115 bad.
Worst window: 114 bad, ending 14:30:45.252, 109 over budget; spending the budget 22.8 times as fast as allowed.
Budget spent from 14:30:00.554 to 14:31:12.128 (187 windows over).
ERROR BUDGET SPENT
```

The 6th bad request came 2.1 seconds after the line was cut. A 99.9% target is spent by the first failed check, a 90% target by this outage too, and an 85% target never. With 400 more healthy lines after it the budget comes back (`--final-only` then passes). 15 tests cover the parser, the budget arithmetic at its edges, the real log, the command and a check that the parser still reads the line the game day harness writes.

**Limits.** The log is the harness's steady traffic (one check, one read and one order a second), not real users. The window counts requests, not minutes, and there is no alert on how fast the budget burns, only the report. Nothing runs it in CI, because CI has no game day log: run it on the one you keep.

## HTTPS and certificates

A browser or an API client checks a server's certificate before it trusts the connection: is it signed by an authority the client knows, is it still in date, and is it made for the name the client typed? The API starts on plain HTTP. Name a key and a certificate file and it starts on HTTPS instead:

```bash
HTTPS_KEY_FILE=server.key HTTPS_CERT_FILE=server.crt npm start
```

[tests/tls.spec.ts](tests/tls.spec.ts) starts the API with a certificate that is wrong in one way at a time and checks that a client refuses it, for that reason and no other:

| Certificate | The client says |
|---|---|
| Signed by a trusted authority, in date, for `localhost` | Accepted, and the API answers (TLS 1.3 or 1.2) |
| Ended two days ago | `CERT_HAS_EXPIRED` |
| Made for `other.example` | `ERR_TLS_CERT_ALTNAME_INVALID` |
| Signed by itself | `DEPTH_ZERO_SELF_SIGNED_CERT` |
| Signed by an authority the client has not been told to trust | `UNABLE_TO_VERIFY_LEAF_SIGNATURE` |

Three more checks stop the tests passing for the wrong reason. Trusting the self-signed certificate itself makes it work, so trust is the client's choice. With checking switched off the expired certificate is served and flagged, so the server was up when the client refused it. And the right authority cannot vouch for the wrong name. TLS 1.1 is refused, plain HTTP on the HTTPS port is not answered, and the server refuses to start with a key and no certificate.

The certificates are made when the tests start, in a temporary folder with `openssl`, and deleted afterwards. No key is stored in the repository, and the expired certificate is expired by the clock whenever the tests run. They need the `openssl` program: GitHub's Ubuntu runners and Git for Windows have it (set `OPENSSL` to its path if it isn't on your `PATH`). How they are made, and what went wrong on the way, is in [TECHNICAL.md](TECHNICAL.md#https-and-certificate-tests).

## API Reference

### Health
| Method | Route | Auth | Notes |
|---|---|---|---|
| GET | `/health` | No | Returns `{ status: "ok", timestamp }` while the process runs |
| GET | `/health/ready` | No | Returns `{ status: "ready" }` when the database answers, otherwise 503 |

### Auth
| Method | Route | Auth | Notes |
|---|---|---|---|
| POST | `/auth/register` | No | Returns `{ user, token }` |
| POST | `/auth/login` | No | Returns `{ user, token }`. 5 attempts per email and client in 15 minutes without a success, then `429` with `Retry-After`. An attempt the database was down for doesn't count |
| GET | `/auth/me` | Yes | Returns current user |

### Users
| Method | Route | Auth | Notes |
|---|---|---|---|
| GET | `/users` | Admin | Paginated. `?page=&limit=` |
| GET | `/users/:id` | Yes | Own account only (or admin) |
| PUT | `/users/:id` | Yes | Own account only (or admin) |
| DELETE | `/users/:id` | Yes | Own account only (or admin) |

### Products
| Method | Route | Auth | Notes |
|---|---|---|---|
| GET | `/products` | No | Paginated. `?category=&page=&limit=` |
| GET | `/products/facets` | No | Chip counts: `{ all, categories }`, with a product that has no category counted as `uncategorized`. See [filter counts](#filter-counts) |
| GET | `/products/:id` | No | |
| POST | `/products` | Admin | |
| PUT | `/products/:id` | Admin | |
| DELETE | `/products/:id` | Admin | |

### Filter counts

Chips on a shop page show how many products each category has, plus an All total. `GET /products/facets` returns those numbers, and the rule is that they add up: the category counts sum to All, and each equals the `total` that `?category=` returns. A product whose category was cleared (PUT accepts `""`) is counted under the empty name `""`, exactly what `?category=` returns for it, instead of being left out, so there is never a gap to explain; category names like `constructor` and `__proto__` count like any other. The 5 tests are in [tests/products-facets.spec.ts](tests/products-facets.spec.ts). With the empty-name bucket removed, the gap test fails (expected at least 1, got 0); with a plain object as the counter, the property-name test fails.

### Exploratory charters

Three exploratory sessions on the product list (the category filter, paging, the chip counts) found 5 bugs, 1 risk and 6 questions for the team. The sessions are real, written up in [exploratory-session-tracker](../exploratory-session-tracker/docs/exploratory-charters.md). Each finding has an id, EX-00 to EX-10, and a test in [tests/exploratory-charters.spec.ts](tests/exploratory-charters.spec.ts): 5 pins that pass (behaviour judged worth keeping) and 5 expected failures, one per bug, that pass while the bug is there and fail the day it is fixed ("expected to fail but passed"). Nothing in the API was fixed. Examples: `page=0x10` is read as page 16, and `POST /products` accepts `category: 5`, which no filter can reach.

### Orders
| Method | Route | Auth | Notes |
|---|---|---|---|
| GET | `/orders` | Yes | Current user's orders (admin: all) |
| GET | `/orders/:id` | Yes | Own order only (admin: any); another customer's is `404` |
| POST | `/orders` | Yes | `{ items: [{ product_id, quantity }] }` |
| PATCH | `/orders/:id/status` | Yes | `{ status: "pending\|processing\|shipped\|delivered\|cancelled" }`. Allowed moves: pending → processing or cancelled, processing → shipped or cancelled, shipped → delivered. A customer may only cancel their own order; every other move is the admin's |

`POST /orders` also takes an optional `discount_code`, and orders carry `subtotal`, `discount_code` and `discount` beside `total` (the amount to pay).

### Discount codes
| Method | Route | Auth | Notes |
|---|---|---|---|
| GET | `/discounts` | Admin | Every code |
| GET | `/discounts/:code` | Admin | Code ignores case |
| POST | `/discounts` | Admin | `{ code, type: "percent\|fixed", value, expires_at?, max_uses?, min_subtotal?, active? }` |
| PATCH | `/discounts/:code` | Admin | Only `active`, `expires_at`, `max_uses` |

Discount codes were written by an AI from a [reviewed spec](../../docs/ai-written-code/spec.md) and committed unedited, as a case study in [validating AI-written code](../../docs/ai-written-code/README.md). The [code review](../../docs/ai-written-code/code-review.md) and the 126 cases in `tests/discounts` found four defects in it, all now fixed. Property-based tests then found two more problems (a missing order limit, and valid amounts the AI's decimal check refused), and mutation testing showed where the tests checked a status but not the message; the [scoreboard](../../docs/ai-written-code/scoreboard.md) shows which technique caught what.

### Uploads

A route that takes `multipart/form-data`, the format of an HTML file-upload form. It checks the upload and describes it; nothing is stored, so the in-memory and Postgres stores behave the same.

| Method | Route | Auth | Notes |
|---|---|---|---|
| POST | `/uploads` | Any user | Form fields: `file` (one PNG, JPEG or PDF, up to 256 KB) and an optional `description` (up to 200 characters). `201 { filename, detectedType, size, sha256, description }` |

| Sent | Answer |
|---|---|
| No token | `401` (also for a large body: it is read first, so the client sees the 401) |
| A valid JSON body | `415`. (A broken or over-100 KB JSON body is answered first by the app-wide JSON parser: `400` or `413`.) |
| A multipart body with no boundary, cut off, or using another boundary | `400` |
| No file, two files, an extra field, a text field named `file`, a file named `description`, an empty file, a description over 200 characters | `400` |
| Bytes that are not a PNG, JPEG or PDF (text, a Windows program, an HTML page), whatever the label | `415` |
| A PNG labelled `image/jpeg` | `400` naming both types |
| A file of 256 KB + 1 byte, or a body of up to 8 MB | `413` (past 8 MB the server cuts the connection instead) |

The type comes from the file's first bytes, not from its label. The filename in the reply is only letters, digits, dots, dashes and underscores, from the last path segment (`../../etc/passwd.png` becomes `passwd.png`). Inside a PNG or JPEG it also checks the file is whole (a PNG has its header block and every block fits, ending with IEND; a JPEG ends with its end marker; a cut-short file is a 400, while bytes added after the end are tolerated), a HEIC photo is a 415 that says to export JPEG or PNG, and the reply carries `hasAlpha` for a PNG and the EXIF rotation `orientation` (1 to 8, or null) for a JPEG. The 62 tests are in [tests/uploads.spec.ts](tests/uploads.spec.ts); how the endpoint reads the body is in [TECHNICAL.md](TECHNICAL.md#form-data-upload).

## Documented Edge Cases

These are intentional behaviours worth writing tests for:

| Scenario | Expected |
|---|---|
| `GET /users/999999` | `404 { error: "User 999999 not found" }` |
| `POST /auth/login` wrong password | `401` — does not distinguish wrong email vs wrong password (security best practice) |
| `POST /auth/register` duplicate email | `409 { error: "Email already in use" }` |
| `POST /products` with `price: -5` | `400 { error: "price must be a non-negative number" }` |
| `POST /products` with `price: "abc"` | `400`, same message. Found by [api-drift-checker](../api-drift-checker): this used to return `201` with `price: null`. |
| `POST /products` with `stock: -3` | `400 { error: "stock must be a non-negative whole number" }`. Also found by the drift checker; it used to return `201`. |
| `POST /orders` with quantity > stock | `400 { error: "Insufficient stock for product X (available: Y)" }` |
| `POST /orders` with two lines for the same product | Stock is checked against the combined quantity. It used to be checked line by line, so two lines of 6 against a stock of 10 were accepted and left stock at -2. |
| `PUT /products/:id` with `price: "abc"` or `stock: -7` | `400`, with the same messages as `POST`. Update used to skip these checks and store `price: null` and negative stock. |
| `POST /products` with `price: ""`, `true` or `"12.5"` | `400`. Prices, stock and quantities must be JSON numbers. `""` used to be stored as 0 and `true` as 1. |
| `POST /products` or `PUT /products/:id` with `price: 19.999` | `400 { error: "price must be in whole cents (at most two decimals)" }`. Orders add prices up in whole cents; three at 0.333 used to come to 0.99. |
| `POST /orders` with a subtotal above 999,999,999.99 | `400 { error: "Order subtotal must be at most 999999999.99" }`. There was no limit, and past 2^53 cents the subtotal lost cents (141,669,743,892,942.18 came back as …942.2). Found by a property-based test. |
| `POST /orders` with an unknown product and `discount_code: 5` | `404`, as without a code: item and stock errors come before discount code errors. |
| `POST /orders` with `quantity: 1.5` or `"2"` | `400`. A fraction used to be accepted (leaving stock at 8.5), and text quantities were joined, so `"2"` + `"3"` was checked as 23. |
| `POST /orders` with `items: [null]` | `400`. It used to crash the route with a 500 HTML page. |
| Any request with a malformed JSON body | `400 { error: "Request body is not valid JSON" }`. It used to be an HTML error page. |
| `PATCH /orders/:id/status` unknown value | `400 { error: "status must be one of: pending, processing, ..." }` |
| `PATCH /orders/:id/status` with a move the lifecycle doesn't allow | `409 { error: "Cannot change order status from delivered to pending" }`. Any move used to be accepted. |
| `PATCH /orders/:id/status` to `cancelled` | The order's stock goes back to its products. It used to stay taken. |
| `PUT /users/:id` with another account's email | `409 { error: "Email already in use" }`. It used to be accepted, leaving two accounts with one email. |
| `PUT /users/:id` for another user | `403 { error: "Cannot modify another user's account" }` |
| JWT after user deletion | `401 { error: "Account no longer exists" }` on every route. Every request now looks the account up, so a deleted account's token stops working at once. It used to keep working for the rest of its hour. |
| `GET /products?page=0` | Page clamped to `1` — no error, consistent behaviour |
| `GET /products?limit=0` | Limit clamped to `1`, like `limit=-1`. It used to fall back to 10. |
| A customer on an admin route | `403 { error: "Admin role required" }`. Product changes and the user list used to be open to any signed-in customer. |
| `role: "admin"` sent at sign-up or on `PUT /users/:id` | Ignored; the account stays a customer. No route makes an admin: start the server with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. |

## Environment Variables

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `4000` | Server port |
| `HTTPS_KEY_FILE`, `HTTPS_CERT_FILE` | none: plain HTTP | Paths to a private key and a certificate (PEM). Both set: the server uses HTTPS. Only one: it refuses to start (see [HTTPS and certificates](#https-and-certificates)) |
| `DATABASE_URL` | none: data in memory | A Postgres connection string. The server applies any [migrations](#migrations) it has not run yet, so a restart keeps the data; `npm run test:postgres` sets it for the tests |
| `DB_CONNECT_TIMEOUT_MS`, `DB_QUERY_TIMEOUT_MS`, `DB_RETRY_DELAY_MS` | 3000, 5000, 200 | Postgres only: how long to wait for a connection and for a reply before a 503, and the pause before the one retry. `0` turns a timeout off; anything but a whole number stops the server at start-up |
| `FEATURE_FLAGS` | none: every flag has its default | Comma-separated `name:on` or `name:off`, read once at start-up. Two flags: `discount-codes` (on) and `fault-injection` (off, test-only). An unknown name is ignored with a warning; anything but `on` or `off` stops the start ([below](#feature-flags)) |
| `JWT_SECRET` | random, per start | Set it to keep tokens valid across restarts (worth it only with `DATABASE_URL`, where accounts survive one). It used to default to a fixed string written in this file, so anyone could sign a token |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none | Both set: the server creates this admin at start-up. Neither set: there is no admin |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | none: no traces or metrics are sent | Where to send them over OTLP/HTTP (JSON). The tests set their receiver; `jaeger.env` sets a local Jaeger |
| `OTEL_SERVICE_NAME`, `OTEL_BSP_SCHEDULE_DELAY`, `OTEL_BLRP_SCHEDULE_DELAY`, `OTEL_METRIC_EXPORT_INTERVAL`, `OTEL_METRICS_EXPORTER`, `OTEL_LOGS_EXPORTER` | `qa-practice-api`, 5000 ms, 1000 ms, 60000 ms, on, on | The standard OpenTelemetry settings. The tests send every 50 ms (spans and logs) and 200 ms (metrics); `none` turns metrics or logs off (Jaeger takes traces only) |

The tests read two more, both with throwaway test-only defaults in `tests/admin.ts` (see `.env.example`): `QA_PRACTICE_ADMIN_PASSWORD`, the admin password the test server is seeded with, and `QA_PRACTICE_PASSWORD`, for the customer accounts the tests register.

## Security

Who may call what is tested case by case in [tests/design/access-control.spec.ts](tests/design/access-control.spec.ts): every protected action against no token, a customer on their own data, a customer on someone else's, the admin, and a deleted account's token. The matrix and the reasons are in the [test plan](../../docs/test-strategy/test-plan.md#access-control). Writing it found 8 defects, listed with the cases that catch them in the [strategy's results](../../docs/test-strategy/README.md#day-36-security); each fix was checked by putting the bug back.

### OWASP Top 10

The [OWASP Top 10](https://owasp.org/Top10/) (2021) lists the web risks most worth testing. Five get a test set of their own in [tests/owasp](tests/owasp); the others are covered elsewhere or don't apply. Each set tries the attack and checks the safe outcome, then was checked by putting the bug back.

| Item | Tests | What is tried |
|---|---|---|
| A01 Broken access control | [access-control matrix](tests/design/access-control.spec.ts) | Every protected action against no token, own data, another's data, admin and a deleted account |
| A02 Cryptographic failures | 9, [a02](tests/owasp/a02-cryptography.spec.ts) | No password or hash in any response; scrypt with a fresh salt; a tampered or odd stored hash fails; tokens hold an id and a role for one hour; a token from one server is refused by another |
| A03 Injection | 7, [a03](tests/owasp/a03-injection.spec.ts) | SQL text in filters, sign-in, names and ids; objects where text is expected; `__proto__` in a body |
| A04 Insecure design | [sign-in limiter](tests/rate-limit.spec.ts) | Five attempts per client and email in 15 minutes |
| A05 Security misconfiguration | 8, [a05](tests/owasp/a05-misconfiguration.spec.ts) | No server or framework header; no CORS for other sites; no debug, docs or dotfile routes; error bodies without stacks or paths; a body over 100 kb |
| A06 Vulnerable components | the audit gate in CI | `npm audit` fails the job on a new high advisory ([Dependabot](../../.github/dependabot.yml) opens the bump) |
| A07 Authentication failures | 15, [a07](tests/owasp/a07-authentication.spec.ts) | Expired, unsigned, other-algorithm, wrong-secret and edited tokens; a token saying admin; odd headers; the same answer for an unknown email and a wrong password; no default admin |
| A08 Integrity failures | 7, [a08](tests/owasp/a08-integrity.spec.ts) | A role, id, password, total, status, owner or price named in a body is ignored or refused |
| A09 Logging and monitoring | [traces and metrics](#traces-and-metrics) | The API logs errors and sends traces; there is no alerting to test |
| A10 Server-side request forgery | not applicable | The API makes no outbound requests |

**What it found.** A body over 100 kb was a 500 `Internal server error`, as if the server had failed; it is now a 413. A one-character password is accepted at sign-up. That one is not fixed: a password rule changes the API's contract and the OpenAPI spec, so it is a known gap, with a test marked expected-to-fail (OW-A07-15) that fails the run on the day a rule is added, as the signal to remove the mark. Run on Postgres, the injection tests also catch a real hole: with a filter value pasted into the SQL text, the category filter returned every product and sign-in became a 500.

### OWASP API Security Top 10

The [OWASP API Security Top 10](https://owasp.org/API-Security/editions/2023/en/0x00-header/) (2023) names the risks that are specific to APIs. The web Top 10 sets above and the [access-control matrix](tests/design/access-control.spec.ts) already cover several, so [`tests/owasp-api`](tests/owasp-api/api-top10.spec.ts) has 21 tests for the five this API can honestly be tested on and leaves the other five with a reason. Each test tries the attack and checks the safe outcome, and each risk was checked by putting its bug back.

| Risk | Tests | What is tried |
|---|---:|---|
| API1 Broken object-level authorization | 4 | Another customer's order and an order that does not exist get the same answer; a customer named in the order list's query string changes nothing; an account that exists and one that does not get the same 403 for read, change and delete; ten odd spellings of an id never reach someone else's object |
| API2 Broken authentication | 4 | A token is read from the Authorization header and nowhere else (not a query string, cookie or other header); headers naming a user or a role do not replace the token; tokens last one hour and there is no refresh route; sign-in guesses from one client against many emails (a known gap, below) |
| API4 Unrestricted resource consumption | 5 | A page size of a million or 1e9 is cut to 50, and a page past the end is empty; a body nested 10,000 levels deep and a 90 kb password do not crash or stall the server; 4,000 order lines are refused with 413; 3,000 lines are accepted (a known gap, below) |
| API5 Broken function-level authorization | 4 | Every admin-only route says 401 with no token and 403 to a customer; the same routes with other case, a trailing slash, a double slash or a dot segment; a method override header or `_method`; HEAD and OPTIONS |
| API8 Security misconfiguration | 4 | A form or plain-text body does not place an order or make an account; TRACE and odd verbs echo nothing; `/health` shows no build details; every error answer is JSON, including for a path made to look like markup |

The other five: **API3** (object property level) is the A08 set in [tests/owasp](tests/owasp/a08-integrity.spec.ts). **API9** (inventory) is the [API drift checker](../api-drift-checker) comparing the OpenAPI spec with the running API. **API6** (sensitive business flows, such as many orders or code attempts) is not tested here. **API7** (server-side request forgery) and **API10** (unsafe use of other APIs) do not apply, because the API makes no outbound requests.

**What it found.** Two gaps, both left unfixed because a fix changes the API's contract and its OpenAPI spec, so each has a `test.fail()` that fails the run on the day it is fixed. **OW-API2-01:** the sign-in limiter counts attempts per client and per email, so one client can try a different email each time and is never slowed (25 guesses, all 401). **OW-API4-02:** an order has no cap on its lines, so a body just under the 100 kb limit (about 3,000 lines) is accepted; it took 17 ms, so the impact is low. The tests also found two mistakes of their own: the page-size test passed with the cap removed until it created 55 products (the catalogue was smaller than the cap, so a missing cap changed nothing), and a path written `//users` was read as a host name.

### Security scan

The `zap-baseline` job in CI scans this API with [OWASP ZAP](https://www.zaproxy.org/) 2.17.0, running passive rules only. ZAP's plain baseline scan crawls links from the home page, and a JSON API has none, so the job runs ZAP's API scan on the [OpenAPI spec](../api-drift-checker/spec/qa-practice-api.openapi.json) with `-S` (safe mode: the passive baseline rules, no active attacks). Every documented operation is requested once, signed in as the seeded admin, and ZAP's rules check each response. The report is published with the [other test reports](https://rizvihiqrar.github.io/qa-automation-platform/reports/).

How a finding is triaged, in [zap/rules.tsv](zap/rules.tsv):

- **Fixed:** set to `FAIL`, so the job fails if it ever comes back.
- **Accepted** or **False positive:** set to `IGNORE`, with the reason below.
- **Not triaged:** anything new stays a `WARN`, which also fails the job. Someone has to decide what it is before the change can merge.

| Rule | Alert | Risk | Where | Decision | Reason |
|---|---|---|---|---|---|
| 10021 | X-Content-Type-Options Header Missing | Low | 5 responses, all those that came back 200 | Fixed | Without `nosniff`, a browser may read a JSON body as HTML or script if a value in it looks like markup. Every response now sends it, including errors from the JSON error handler ([headers.spec.ts](tests/headers.spec.ts)) |
| 90004 | Insufficient Site Isolation Against Spectre Vulnerability | Low | the same 5 responses | Fixed | No `Cross-Origin-Resource-Policy`, so another site could load these responses into its own page. Now `same-origin`: the API is only called from code, never embedded |
| 10116 | ZAP is Out of Date | Low | the scanner | Accepted | The first run pinned 2.16.1, and ZAP said 2.17.0 was out. Updated. The version stays pinned, so a ZAP release can't change the results without a commit; the rule is ignored so a new release doesn't fail unrelated changes. Updating is a deliberate change |
| 10049 | Non-Storable Content | Informational | signed-in responses | False positive | ZAP points out that responses can't be cached. That is the right behaviour for per-user data such as orders and accounts |
| 100000 | A Client Error response code was returned by the server | Informational | 8 operations, first run | False positive | On the first run these were the API correctly refusing ZAP's requests (empty bodies, `{id}` left in the URL; see below). With request examples in the spec it no longer fires, but a refused request is still the expected answer, not a defect |
| 10111 | Authentication Request Identified | Informational | `POST /auth/login` | False positive | ZAP recognising the sign-in request. Nothing to fix |
| 10112 | Session Management Response Identified | Informational | sign-up and sign-in | False positive | ZAP recognising the token in the response. Nothing to fix |

**What the first scan showed about the scan.** ZAP reached only 5 of the 13 operations with a real request. The spec described responses but not request bodies or path parameters, so ZAP sent empty bodies and requested `/products/{id}` with the braces in the URL; those 8 operations only ever answered 400 or 404, and the scan was quietly checking error pages. The spec now has request bodies and parameters with examples, and on the second run the client-error alert was gone: all 13 operations were answered normally.

**What the scan doesn't cover.** It requests each operation once, with one set of example values, and judges the responses: headers, cookies, leaked data. It doesn't attack anything. ZAP's log lists active rules such as SQL Injection as `PASS` even in safe mode, but they never ran (the whole scan takes about 3 seconds). It also can't see authorization: a customer reading another customer's order looks like any other 404 to it. That is what the access-control cases are for.
