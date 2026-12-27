# qa-practice-api: technical notes

How the API stores its data, how the tests prove it behaves the same on an in-memory store and on Postgres, and how it reports traces and metrics. The API itself, its routes and its test suites are described in the [README](README.md).

## Two stores, one shape

The routes import `src/db/store.ts`, which picks a store once at start-up:

| `DATABASE_URL` | Store | File |
|---|---|---|
| not set | In memory: a `Map` per table, empty after every restart | [`src/db/memory.ts`](src/db/memory.ts) |
| set | Postgres, through a `pg` connection pool | [`src/db/postgres.ts`](src/db/postgres.ts) |

Both implement the interfaces in [`src/db/types.ts`](src/db/types.ts): `insert`, `findById`, `findOne`, `findAll`, `update` and `delete` per table, plus `transaction(work)`. Every call returns a promise, because a database answers over a connection. The memory store answers at once but keeps the same shape, so the routes never know which one they have.

## Transactions and row locks

Once a read waits on the network, another request can read the same row in the gap. Three routes read, decide and write, so each runs in one transaction and locks what it reads:

| Route | Locks | Without the lock |
|---|---|---|
| `POST /orders` | each product, lowest id first, then the discount code | ten buyers all get the last item; a one-use code is used by seven |
| `PATCH /orders/:id/status` | the order, then its products | three cancels at once return the stock three times |
| `PATCH /discounts/:code` | the code | an order can take a use between the `max_uses` check and the write |

- **Lock order.** Products are locked in id order, so two orders for the same two products can't each hold one and wait for the other (a deadlock, which Postgres ends by failing one of them).
- **Reply after commit.** The reply is worked out inside the transaction and sent after `COMMIT` ([`src/middleware/handle.ts`](src/middleware/handle.ts)). Sent from inside, a client could read the old stock before the commit, or get a 201 for an order that was then rolled back.
- **Unique rules.** A repeated email or discount code is refused by the store itself (a `UNIQUE` index in Postgres, a check in memory) and answered as 409, so two sign-ups with one email at the same moment make one account.
- **In memory**, transactions queue and run one at a time. Each order also runs start to finish before the next request is read, so the order races can't happen there at all: the [concurrency tests](tests/concurrency.spec.ts) prove the locks only on Postgres.

## The Postgres schema

Built at start-up by the [migrations](#migrations), under an advisory lock so two servers starting together don't both create it.

- Money is `numeric`: exact decimals, read back as the same JavaScript number the API was sent.
- `stock`, quantities and `max_uses` are `numeric` too: the API accepts any whole number, and 1e19 or 1e21 don't fit a `bigint` (they were a 500 where the in-memory store said 201). `stock >= 0` is a `CHECK`, so even a buggy route can't store negative stock.
- An order's lines are rows in `order_items`, read back in the order they were sent.
- `expires_at` is text: the API returns it exactly as the admin sent it, time zone offset included.
- There are no foreign keys from orders to users or products: the API lets an admin delete either while old orders keep the id, as it always has.
- URL ids that don't fit the 32-bit id column are answered as not found without a query, and a page far past the end is empty without one (both were a 500).

## Migrations

`src/db/migrations/001_init.sql` is the schema the server used to create inline. A file is `NNN_name.sql` with an `-- up` part, then a `-- down` part; [`src/db/migrate.ts`](src/db/migrate.ts) has three exported functions.

| Function | Does |
|---|---|
| `loadMigrations(dir)` | Reads and checks the folder before any database is touched: names like `001_name.sql`, versions 1, 2, 3 with no gap or repeat, both parts present and not empty |
| `migrateUp(db, migrations, target)` | Takes advisory lock 49, applies every version not in `schema_migrations` up to `target`, each in a transaction with its bookkeeping row |
| `migrateDown(db, migrations, target)` | Undoes applied versions newest first until `target` is the newest left (0 removes all); a down part can destroy data |

Decisions worth knowing:

- **The transaction is what keeps the row and the change together.** A multi-statement string sent as one query is already one implicit transaction in Postgres, so a step that fails halfway rolls back even without `BEGIN`. MG-19 therefore does not need the explicit transaction. MG-25 does: its fixture writes its own version row, so the runner's insert fails after the change has succeeded, and only the explicit transaction undoes the change. Taking out `BEGIN` and `COMMIT` left MG-19 green and failed MG-25, which is why MG-25 exists.
- **`001` is `IF NOT EXISTS` throughout.** A database made by the server from before migrations has the tables and no `schema_migrations`; 001 runs as a no-op there and the version is recorded (MG-17). Later migrations are plain changes.
- **A database ahead of the server stops the start.** Version 2 recorded, only 001 known: an older build against a newer schema is refused with the version in the message (MG-22), not run on a schema it doesn't understand.
- **The advisory lock is inside the runner**, not the caller, so MG-21 can start two runners at once. The server calls `migrateUp` on a pooled connection and releases it.
- **Only 001 ships.** Orders are never filtered by status, so an index on it would be schema nobody needs. The upgrade tests use fixtures in [`tests/postgres/migrations-fixtures`](tests/postgres/migrations-fixtures): the real 001 plus a second migration that adds a column and fills it (`002_add_sku`), one whose up fails after a change (`002_failing_up`), one whose down fails (`002_failing_down`) and one that writes its own version row (`002_records_itself`).
- **Each Postgres test makes its own database** (`CREATE DATABASE`, dropped with `FORCE` afterwards), so the 15 run side by side on the Testcontainers server and never touch the API tests' data.
- **Node strips types, it does not compile them.** A constructor parameter property (`constructor(readonly version)`) is not allowed in that mode and stopped the server at start-up; `MigrationError` declares the field instead.

## Feature flags

[`src/flags.ts`](src/flags.ts) holds the defaults in code and `parseFlags(raw, warn)`, which turns `FEATURE_FLAGS` into the flag values once, when the module loads.

- **Read once.** A flag changes with a restart, not under a running server, so a request never sees two behaviours and no endpoint needs its own access-control cases. Tests start a copy of the server per setting instead of switching the shared one: Playwright runs the other tests in parallel against that server.
- **Unknown names warn, bad values stop.** A flag removed from the code can still be in a deployment's settings, so an unknown name is ignored with a warning that lists the known ones. `discount-codes:of` stops the start, because quietly leaving the flag in a state nobody asked for is worse than not starting. A name listed twice stops it too, rather than the last one winning.
- **Where the flag is checked.** [`POST /orders`](src/routes/orders.ts), after the existing validation of `discount_code`, so a blank or non-string code keeps its old 400 (FL-13). `null` or no code is untouched (FL-12), and the admin's code routes are untouched (FL-14). The check sits inside the line range Stryker mutates (`stryker.config.mjs`), which [`scripts/ai-written-code.test.mjs`](../../scripts/ai-written-code.test.mjs) caught the moment it shifted the lines.
- **`fault-injection`** (off by default, test-only). A middleware at the top of [`src/app.ts`](src/app.ts), after the body parser, passes any request with `X-Fault: error` to the error handler as a thrown error when the flag is on. The error handler answers the usual 500 `{ error }` and the tracing middleware marks the request's span failed, so a failing request makes a real error trace. It sits before the routes, so the failing trace is one span while a fine order is four (and, never reaching a route, it has no `http.route`: it is an injected fault, not a route failure). With the flag off the header does nothing (FL-17); with it on only the exact value `error` does (FL-18). `playwright.config.ts` switches it on only when `SAMPLING_OUT` is set.
- **[`tests/start-server.ts`](tests/start-server.ts)** starts a copy on a free port with settings of its own and no `DATABASE_URL`, waits for `/health` (or fails with the server's own output if it stops first), and has a second function for a server that is meant to refuse to start. The OWASP tests use it too, for a server with a known `JWT_SECRET` and for one with no admin.

## OWASP Top 10 tests

Five files in [`tests/owasp`](tests/owasp), described by item in the [README](README.md#owasp-top-10). Points that shaped them:

- **A07 needs a known secret.** The suite's server picks a random `JWT_SECRET` at every start, so forged tokens can only be tested against a copy started with a throwaway one. OW-A07-01 is the control: a token signed the right way is accepted, so every refusal after it means something.
- **The sign-in limiter is part of the test design.** Six wrong passwords for one account in a row meet the limiter's 429, so the injection test sends four and then the real one (OW-A03-02).
- **Ids that can't match by chance.** A fresh server hands out ids 1, 2, 3, so a test that sends `id: 1` can't tell "ignored" from "happened to be 1". A08 sends 987654.
- **Known gap as an expected failure.** OW-A07-15 uses `test.fail()`: the run stays green while the one-character password is accepted, and fails when a rule is added.
- **Injection needs a real database to mean anything.** In memory, nothing is parsed as SQL, so A03 passes whatever the code does. The check that matters is `npm run test:postgres`: with the filter value pasted into the SQL text, OW-A03-01 and OW-A03-02 fail (2 rows for a category with 0; a 500 on sign-in).

## Running on Postgres

```bash
npm run test:postgres                                          # whole suite, 419 tests
node scripts/with-postgres.ts npx playwright test tests/concurrency.spec.ts
```

[`scripts/with-postgres.ts`](scripts/with-postgres.ts) starts `postgres:17-alpine` and `ghcr.io/shopify/toxiproxy:2.12.0` with Testcontainers on a private Docker network, runs the command with `DATABASE_URL` pointing at Postgres, and stops both. It also makes 32 proxy lines to Postgres (`postgres-0` to `postgres-31`, one per port the container opens) and passes them in `TOXIPROXY_DATABASE_URLS`, with the control API in `TOXIPROXY_URL` ([resilience](#resilience-toxiproxy)). It needs Docker running. In CI, the `qa-practice-api-postgres` job pulls both images first through `scripts/retry.sh` (registries answer 502 now and then), and [`scripts/postgres-ci.test.mjs`](../../scripts/postgres-ci.test.mjs) checks CI pulls every tag the launcher starts.

`playwright.config.ts` runs [`tests/postgres`](tests/postgres/postgres.spec.ts) only when `DATABASE_URL` is set, and never reuses a server already on the port then, since it could be an in-memory one.

## Traces and metrics

[`src/telemetry.ts`](src/telemetry.ts) sets up OpenTelemetry only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. Without it, every tracing call does nothing, so `npm start` and the other packages that start this API (api-drift-checker, k6-performance, api-pytest, the ZAP job) run as before.

| Span | Made by | Holds |
|---|---|---|
| `POST /orders` (server) | [`src/middleware/tracing.ts`](src/middleware/tracing.ts), first middleware | method, path, route template, status code; parent from the caller's `traceparent` |
| `order.create` | [`src/routes/orders.ts`](src/routes/orders.ts) | order id, or a reject reason and an error status |
| `db.transaction` | [`src/db/traced.ts`](src/db/traced.ts), wrapping either store | `commit` or `rollback` |
| `db.lock` | the same, for every `{ lock: true }` read | table and row id (for `findOne`, the filter's column names only) |
| `BEGIN`, `SELECT`, `COMMIT`… | [`src/db/postgres.ts`](src/db/postgres.ts) | the SQL with `$1` placeholders, never the values |

| Metric | Kind | Attributes |
|---|---|---|
| `http.server.request.duration` | histogram, seconds | method, route template, status code |
| `orders.created` | counter | none |
| `orders.rejected` | counter | `qa.order.reject_reason`: `out_of_stock`, `product_not_found`, `discount_refused` or `invalid` |

**Why the spans are written by hand.** OpenTelemetry's auto-instrumentation patches Express and `pg` as they load. Under ES modules that needs a loader hook started before the app. The hand-written spans are the ones the tests check, and they say what this API does (an order, a lock), not only that a query ran.

**How the tests read them.** [`scripts/otlp-receiver.ts`](scripts/otlp-receiver.ts) takes OTLP/HTTP in JSON, the encoding the `exporter-*-otlp-http` packages send. It answers protobuf with a 415 instead of dropping it quietly. Playwright starts it as a second `webServer`, one per Stryker worker like the API. Spans are sent every 50 ms in the tests, and [`tests/telemetry.ts`](tests/telemetry.ts) polls for the trace until its server span has arrived. That span ends last, and spans are sent in the order they end, so everything inside it has arrived by then.

**Versions.** The 2.12 SDK line, with API 1.9 (`~1.9.1`: the 2.12 SDK refuses API 1.10). OpenTelemetry JS 3.0 came out on 2026-10-20 with renamed packages, and moving to it is a separate change.

Deliberate breaks, each put back alone:

| Break | What failed |
|---|---|
| The caller's `traceparent` ignored | OT-01, 02, 03, 05, 06: no server span under the test's trace id |
| The raw path recorded as the route | OT-03, OT-04: `/products/17` as a route, one metric series per product |
| A 4xx marks the server span failed | OT-02, OT-06 |
| The email recorded on the server span | OT-05 |
| `orders.created` not added | OT-04 |
| No `db.lock` span | OT-01 |
| Every reject reason `invalid` | OT-02, OT-04 |
| The lock span started after the locked read | PG-09, PG-10: no SELECT inside it, and it no longer covers the wait |
| The values written into the SQL text | PG-09 |
| The route not noted before an error leaves the router | OT-07: a 500 in the orders router named `GET /:id` |
| A hang-up counted as a reply | OT-08: an aborted request recorded as a 200 |

The first try at the email break changed nothing. It put the email on the span when the span starts, and that is before Express reads the body. Moved to the end of the request, it was caught.

## Logs and the Collector

**Logs.** `emitLog` in [`src/telemetry.ts`](src/telemetry.ts) writes an OpenTelemetry log record. The SDK copies the trace id and span id of whatever span is current, so a line written inside the order span carries that span's ids with no code of ours: that is the join. Two places write them: `logError` ([`src/log.ts`](src/log.ts), the same lines as the console, with the method and path but not the query string) and a refused order (`order refused`, with the reason code and number of lines, never the long message that names a product). The attributes are listed by hand at each call, so nothing arrives by accident. The log SDK's processors take an options object (`{ exporter }`), not the exporter, and read no delay from the environment, unlike the trace processor; the first version passed the exporter and silently sent nothing, which LG-01 caught.

**The tests' receiver** also takes `/v1/logs` and answers `GET /logs/:traceId`, so LG-01 and LG-02 run in the ordinary suite with no Docker.

**The Collector.** [`collector/config.yaml`](collector/config.yaml), run by [`scripts/with-collector.ts`](scripts/with-collector.ts) with Testcontainers (a private network so the Collector finds Jaeger as `jaeger`; the config is copied in; a world-writable temp folder is mounted for the log file). Images are pinned (`otel/opentelemetry-collector-contrib:0.141.0`, `jaegertracing/jaeger:2.22.0`) and CI pulls the same tags through `retry.sh` first. Every pipeline starts with `memory_limiter`. Traces and logs then pass `attributes/scrub` (deletes keys that should never be stored: authorization and cookie headers, `password`, `user.email`) and `redaction` (replaces an email address or a bearer token inside any other value, or a log body, with `****`), then `batch`. Metrics go only to the Collector's own log, and nothing reads them back (the sampling run below drops them too).

**How the tests read it.** `COLLECTOR_URL` (set by the launcher) makes `playwright.config.ts` send the API's telemetry there instead of the in-process receiver, and stops a leftover server on port 4000 from being reused. Jaeger's `/api/traces/:id` shows what was stored; the log file is read from the temp folder. The scrub test posts OTLP/JSON straight to the Collector, as a badly written service would, because the API itself sends no secrets (OT-05, LG-02).

**Burn-in.** The plain group skips `tests/collector`, like `tests/postgres`, so `scripts/burn-in.mjs` has a Collector group that runs those specs three times inside `with-collector.ts` (`scripts/burn-in.test.mjs` checks it).

| Break | What failed |
|---|---|
| The log SDK given the exporter, not `{ exporter }` | LG-01, LG-02: no log record ever arrived |
| The log written outside the request's span (root context) | LG-01; CL-03: no log for the trace |
| The `redaction` processor removed | CL-04: the email and token were stored in the span and the log |
| The `attributes/scrub` processor removed | CL-04: `password`, the authorization header and `user.email` stored |
| CI stops pulling the Jaeger image; or the logs pipeline loses its scrub steps | `scripts/collector-ci.test.mjs` |

## Sampling and cost

**The question.** Head sampling against tail sampling: what each keeps, what it loses and what it costs, measured on one load run instead of argued. One Collector ([`collector/sampling.yaml`](collector/sampling.yaml), run by [`scripts/with-sampling.ts`](scripts/with-sampling.ts), same pinned image as the other Collector job) fans the API's traces out to three pipelines, so the three policies see the same traffic: `all` keeps everything (the control), `head` is `probabilistic_sampler` at 10% (a decision from the trace id alone, which an SDK `traceidratio` sampler also makes, one step earlier), and `tail` is `tail_sampling` with a `status_code` policy for ERROR and a 10% `probabilistic` policy (policies are an OR), holding each trace for `decision_wait: 2s` with room for 20,000. Each pipeline has its own file exporter (`all.jsonl`, `head.jsonl`, `tail.jsonl`); logs and metrics go to a `nop` exporter. Jaeger is not needed, which keeps the job short.

**The load.** [`tests/sampling/load.ts`](tests/sampling/load.ts) plans 1,000 requests from a seeded generator, so the trace ids are the same every run, and sends them as `POST /orders` with its own `traceparent` (the API continues the caller's trace), 20 at a time with `Connection: close`. Every 10th carries `X-Fault: error`. The test therefore knows which traces it made and which failed, and checks each policy against that list, not against the Collector's account of itself. Each order is four spans (request, order, transaction, lock); a failed one is a single span because the fault comes before the routes.

**Reading it back.** The files are written while the test reads them, so `readPolicy` skips a last line that does not parse yet and throws on a broken line before it (SM-09); only spans of the run's own trace ids count (the readiness probe makes traces too). The test waits until the control file holds all 1,000 traces and no file has changed for 5 s, which is longer than the tail's wait. Sizes are the JSON length of each span as the Collector wrote it.

**What the checks say** (SM-01 to SM-05; SM-06 to SM-10 are the readers' own tests, with no Docker):

| Check | Rule |
|---|---|
| SM-01 control | all 1,000 traces; the failed ones are exactly the planned 100; the API answered 500 and 201 as planned |
| SM-02 head | kept within four standard deviations of 10% of 1,000; the same for the failing 100; more than half of them lost |
| SM-03 tail | all 100 failing traces; the fine ones within four standard deviations of 10% of 900 |
| SM-04 whole traces | every kept trace has as many spans as the control's |
| SM-05 cost | head under 20% of the bytes; tail more than head and under 30% of the bytes and of the spans |

**Result.** head kept 112 traces (12 of the 100 failing), 412 spans, 12.3% of the bytes; tail kept 187 traces (all 100 failing), 448 spans, 20.7% of the bytes. A failing trace weighs 2,060 bytes in one span (the exception and its stack are in it), a fine one 1,650 in four, which is why tail's size share is well above its span share. The bounds are wide on purpose: the counts do not move between runs, so the bound is for a change to the rule, not for luck.

**Burn-in.** `tests/sampling/` is ignored without `SAMPLING_OUT`, so [`scripts/burn-in.mjs`](../../scripts/burn-in.mjs) has its own group that runs a changed sampling spec three times inside `with-sampling.ts`; the reader specs (`tests/sampling-reader.spec.ts`) stay in the plain group. Each repeat uses its own seed (434 plus the repeat number), so a repeat never meets the previous one's trace ids in the Collector's files or its tail decisions: three repeats gave head 112, 103 and 122 traces (the table above is seed 434), all inside the bounds. [`scripts/sampling-ci.test.mjs`](../../scripts/sampling-ci.test.mjs) fails if the three pipelines lose their roles, either percentage changes, a file name changes, the image tags differ from with-collector.ts, or CI loses the job.

**A flake found by looping.** Two runs in about 30 failed in setup with `Unterminated string in JSON`: the first reader parsed a line the Collector was still writing. The window is small, so it passed many times in a row first. Fixed by skipping an unfinished last line; SM-09 pins it.

| Break | What failed |
|---|---|
| The tail's error policy removed | SM-03: failing traces were kept only by the 10% rule, not all 100 |
| Head at 50% | SM-02 |
| Tail's other policy at 40% | SM-03: 345 of 900 fine traces kept |
| Tail memory cut to 20 traces | SM-03: failing traces evicted before the decision |
| Tail's wait cut to 1 ms | **nothing**: all of an order's spans arrive in one batch. Not covered; see below |
| The fault flag on by default; the flag ignored; the header not compared | FL-01 and FL-17; FL-17; FL-18 |
| A reader that keeps other traces; one that fails on a half-written last line | SM-08; SM-09 |
| Tail config changed to 40%; a sampler added to the control; image tag drift; the CI row removed | `scripts/sampling-ci.test.mjs`, one test each |

**Limits.** The tests do not show a trace that outlasts `decision_wait`: its late spans would arrive after the decision and be kept or dropped on their own. One service, so no cross-service join and no case of a downstream span arriving late. Head here is the Collector's sampler, not an SDK sampler, so the cost of spans the API creates and then drops is not measured. Sizes are span JSON, not a price: a bill depends on a vendor's unit. The load is one route; error rates other than 10%, and bursts, are not tried.

## Resilience (Toxiproxy)

**The setup.** Toxiproxy is a TCP proxy with a control API. Each fault is a "toxic" added to a line: `latency` holds every reply for a while, `reset_peer` resets the connection as soon as data passes, and `timeout` with `timeout: 0` lets nothing through and never closes. Disabling a proxy hangs up every connection on it and refuses new ones until it is enabled again. [`scripts/with-postgres.ts`](scripts/with-postgres.ts) starts Toxiproxy next to Postgres on one Docker network (Postgres has the network name `postgres`) and makes 32 lines to it.

[`tests/postgres/resilience.spec.ts`](tests/postgres/resilience.spec.ts) starts a second API server per Playwright worker, on that worker's own line (`postgres-<parallelIndex>`), with short timeouts (connect 1 s, query 1.5 s, retry pause 500 ms). Setup data goes through the suite's own server, which has a direct line; the faults reach only the second server. The tests in the file run one at a time, because a toxic hits every connection on a line. After each test, the worker's toxics are removed and its line is enabled again.

**The rules, in [`src/db/postgres.ts`](src/db/postgres.ts).** Driver errors are sorted into a `DatabaseUnavailable` with one of three reasons. [`src/app.ts`](src/app.ts) answers every one with 503, `Retry-After: 2` and `{ "error": "Database unavailable" }`, unless it is `maybeSaved`: a write outside a transaction, or a COMMIT, was sent and no answer came. Then the 503 has no `Retry-After` and says the change may have been saved, because a client that resends could make a duplicate (code review).

| Reason | When | Tried again? |
|---|---|---|
| `connect` | `pool.connect()` failed or timed out (`connectionTimeoutMillis`) | yes, once: nothing was sent |
| `lost` | the connection broke during a statement (`Connection terminated`, `ECONNRESET`, SQLSTATE 08xxx or 57P0x) | only a SELECT outside a transaction, or `BEGIN` |
| `timeout` | no reply within `query_timeout`, or the server's own `statement_timeout` (57014) | never: the caller would wait twice as long |

A write already sent is never sent again: Postgres may have saved it before the line broke (RS-05 shows it did), and a second copy would be a second account or order. After `BEGIN`, a transaction is not tried again either. If its connection breaks, the connection is closed rather than sent a ROLLBACK, and Postgres rolls the transaction back itself when the connection goes. The retry adds a `db.retry` event (`qa.retry.attempt`, `qa.retry.reason`) to the span it happened in. A sign-in the database was down for gives its attempt back (`AttemptLimiter.undo`), so an outage can't lock an owner out (RS-09).

**The crash it found.** pg-pool listens for `error` only on idle connections and removes that listener when it hands one out. A connection in use whose line breaks rejects its query and also emits `error`, and with no listener Node ends the process. RS-04's first run took the server down with `Unhandled 'error' event`. Every new connection now gets its own listener (`pool.on('connect')`), which logs the error.

**Two test-design lessons.**
- `reset_peer` acts only when data passes, so an idle connection survives it. To cut a call in flight, the tests make sure a reply is pending first. They either hold a lock the API's statement waits for (checked with `pg_blocking_pids`), or delay the reply with `latency` and then disable the line.
- The first 10-times run failed 9 of 80: `--repeat-each` runs copies of the file in parallel workers, and they shared one line, so one copy's clean-up removed another's toxic. One line per worker fixed it (80 of 80 on 4 workers, and on 8).

Deliberate breaks, each put back alone:

| Break | What failed |
|---|---|
| No `error` listener on connections in use | RS-04: the server process crashed (`read ECONNRESET` in the test) |
| No `query_timeout` or `statement_timeout` | RS-03: a 200 after 5 s instead of a 503 at 1.5 s |
| No `connectionTimeoutMillis` | RS-07: `/health/ready` hung until the test timed out |
| Every failure retried, writes too | RS-05: the retried INSERT found the email taken, a 409 for the caller's own new account |
| Nothing retried | RS-04 and RS-08: 503 instead of 200 |
| Timeouts retried too | RS-03: the 503 came after two waits |
| The whole transaction retried after `BEGIN` | RS-06: the order was placed on the retry |
| `DatabaseUnavailable` answered as a 500 | RS-03 |
| Register turning the outage into its own 500 | RS-05 |
| `/health/ready` not asking the database | RS-07: 200 while the line was silent |
| A sign-in attempt not given back during an outage | RS-09: 429 once the database was back |
| `Retry-After` on a write that may have been saved | RS-05 |
| Every transaction failure marked as maybe saved | RS-06: no `Retry-After` on an order that saved nothing |

The first try at "every failure retried" passed: the cut was still on when the retry came, so the retry failed too. RS-05 and RS-06 now take the fault off as soon as Postgres shows the API's connection has gone, as a short blip would, and then the break is caught.

## Incident game day

[`scripts/game-day.ts`](scripts/game-day.ts) is a live drill, run by hand (`npm run game-day`). It starts Postgres and Toxiproxy on a private network (the same pinned images as [`with-postgres.ts`](scripts/with-postgres.ts), checked by GD-05), the API on port 4100 through one proxy line, and a loop that makes three calls at once (`GET /health/ready`, `GET /products` and `POST /orders`) and then waits a second, so a tick lasts as long as its slowest call (up to 4 s on a slow line) plus that second. What it writes under `reports/game-day` (git-ignored):

| File | Who reads it |
|---|---|
| `traffic.log` | the responder: what a dashboard would show |
| `pager.log` | the responder: `PAGE` and `RESOLVED` from [`scripts/pager.ts`](scripts/pager.ts) |
| `api.log` | the responder: the API's own output |
| `responder.log` | the responder's notes (`-- note "text"`), on the harness's clock |
| `ground-truth.log` | the commander's `cut` and `restore`; the responder reads it only for the postmortem |

**The pager** pages after 3 failed readiness checks in a row, once, and clears after 3 good ones; a good answer resets the failure count and a bad one resets the good count. It is a small class so GD-01 to GD-04 can test it without Docker.

**Making the drill fair.** The commander picks the moment and does not announce it; the responder starts from the pager. Nobody scripts the response, so the findings are real.

**What the first drill showed** ([docs/rca/06](../../docs/rca/06-game-day-database-link-cut.md)): 146.9 s from cut to first good check, 2.9 s to the page, 116.5 s of it waiting for a go, 0 orders lost or doubled (checked in the database against the log), recovery 0.8 s after the restore. The log lines had no time or request (fixed: [`src/log.ts`](src/log.ts), RS-10).

Deliberate breaks, each put back alone:

| Break | What failed |
|---|---|
| `console.error` back in place of `logError` for the unavailable line | RS-10: no timestamped line in the server log within 5 s |
| Page after 1 failed check | GD-01, GD-02 and GD-04 |
| A failed check not resetting the good count | GD-03 |
| A good check not resetting the failure count | GD-02 and GD-04 |
| A different Toxiproxy tag in `game-day.ts` | GD-05 |

**Not covered:** only a full cut was drilled; the harness does not inject slow or reset faults itself (the Day 51 tests do). The responder in the first drill was Claude, an AI assistant, so the human-factors side (alert fatigue, hand-offs between people) was not practised.

## Form-data upload

`POST /uploads` ([`src/routes/uploads.ts`](src/routes/uploads.ts)) takes `multipart/form-data`: a body cut into parts by a boundary line, each part with its own headers (`Content-Disposition` with the field name and file name, an optional `Content-Type`). It is a test target, so it validates and describes an upload and stores nothing; that keeps it identical on both stores and needs no migration.

**No package for the parser.** Node's `Response.formData()` reads a multipart body, so the route buffers the body and hands it over: `new Response(bytes, { headers: { 'content-type': ... } }).formData()`. A body it cannot parse (no boundary, cut off, another boundary than the header names) throws, and that is the `400`.

**Three limits, each tested.** The file is at most 256 KB (`413` one byte over, `201` at exactly 256 KB). The whole body is read only up to 256 KB plus 16 KB for the form's own framing; past that it is thrown away as it arrives, up to 8 MB, and then the connection is cut. And the type is read from the first bytes (PNG `89 50 4E 47`, JPEG `FF D8 FF`, PDF `%PDF-`), never from the label the sender gave it: a text file called `image/png` is a `415`, a PNG labelled `image/jpeg` is a `400` that names both.

**The filename never names a place.** Only the last path segment is kept, anything outside letters, digits, `.`, `-` and `_` becomes `_`, leading dots go, it is cut to 100 characters, and a name with nothing left is `upload`.

**Inside an image (A492).** The first bytes say the type; `src/routes/image.ts` then reads the few places a phone photo or a screenshot goes wrong, without decoding anything. A PNG must start with a 13-byte `IHDR` block, and every block after it must fit in the file up to the `IEND` block, or it is a `400 PNG file is damaged` (bytes after IEND are allowed, as some tools append them); a JPEG must end with the `FFD9` marker, with zero padding allowed after it. A HEIC photo (an `ftyp` box with a `heic`, `heix`, `heif` or similar brand; the generic `mif1` is left out because AVIF uses it too) is a `415` that tells the user to export JPEG or PNG, while another `ftyp` file such as an MP4 gets the general 415. The reply adds `hasAlpha` for a PNG (colour type 4 or 6, or a `tRNS` block before the image data) and `orientation` for a JPEG (the EXIF tag `0x0112`, 1 to 8, in either byte order, found past a JFIF block and fill bytes; null when absent, out of range or not a single SHORT), so a client knows to flatten or rotate. Checked at every length: cutting a file at any byte never makes the check throw (UP-59). The test images are built to this structure and are not drawable pictures; the size limit and the very-large-photo answer were already tested (UP-30 to UP-32, plus UP-58 with a rotation tag).

**What the tests found.**
- **A 401 sent before the body was read cut the client's connection.** UP-10 (no token) failed 4 runs in 30 with `fetch failed … write ECONNABORTED`: the route answered 401 first, and a client that had asked for `Connection: close` was still writing when Node closed the socket. The client saw a network error, not the 401. A 200 KB body made it fail on 7 of 20 runs. The route now reads the (capped) body before it answers anything (`bufferBody`), the cost being a read before the token check (see Known limits). UP-10 now sends 200 KB with no token.
- **Node's `fetch` left `ECONNRESET` lines in the server log.** The test client's pooled keep-alive sockets were cut when the Playwright worker exited. The tests send `Connection: close`, so no socket outlives its test.
- **Two details of `FormData`.** A file with no type is sent as `application/octet-stream`, which the route treats as no claim at all (otherwise every unlabelled PNG would be a `400`). And a field named `file` that holds text is not a file: `getAll('file')` returns a string, which is a `400` of its own (UP-15).

## HTTPS and certificate tests

`src/server.ts` starts on HTTPS when `HTTPS_KEY_FILE` and `HTTPS_CERT_FILE` are both set, and refuses to start when only one is (otherwise a missing variable would leave the API on plain HTTP, silently). A client that refuses the certificate hangs up during the handshake, which Node reports as `tlsClientError`; the server logs it on one line (`TLS handshake refused by the client: <code>`) and keeps serving.

**Made at test time, not stored.** [`tests/tls-fixtures.ts`](tests/tls-fixtures.ts) runs `openssl` into a temporary folder and deletes it afterwards, so no private key is in the repository (the token and secret scans stay clean) and the expired certificate is expired by the clock, not by a date written in a file. One run makes a certificate authority, three certificates signed by it and one self-signed, in about 0.3 s:

| File | Dates | Names | Signed by |
|---|---|---|---|
| valid | yesterday to tomorrow | `localhost`, `127.0.0.1` | the test authority |
| expired | three days ago to two days ago | `localhost`, `127.0.0.1` | the test authority |
| wrong host | yesterday to tomorrow | `other.example` | the test authority |
| self-signed | now to two days ahead | `localhost`, `127.0.0.1` | itself |

The expired certificate needs `openssl ca` with `-startdate` and `-enddate`: `openssl x509 -days` can only count forward from now (the `-not_before` option arrived in OpenSSL 3.4, and GitHub's Ubuntu runner has 3.0). So the fixtures write a small `ca.cnf`, an empty `index.txt` and a `serial` file. The test client is Node's `https.request` with its checks on and `agent: false`, so no pooled connection outlives its server.

**Each refusal is for its own reason.** The tests pin the error code, not just "it failed", so a refused connection for a wrong reason (the server down, a wrong port) cannot pass. TLS-20 to TLS-22 are the controls: trusting the self-signed certificate itself makes it work; with checking off, the expired certificate is served and flagged `CERT_HAS_EXPIRED`; with only the name check off, the wrong-host certificate's chain is good and the API answers.

**Deliberate breaks of the TLS tests** (each shown to fail, then removed): the server on plain HTTP (TLS-01 times out waiting for HTTPS), the both-or-neither check removed (TLS-32), the handshake line not logged (TLS-30), the client not checking certificates (TLS-10), the expired certificate not expired (TLS-10), the wrong-host certificate naming `localhost` (TLS-11).

## Exploratory charters

[tests/exploratory-charters.spec.ts](tests/exploratory-charters.spec.ts) holds 10 tests, one for each finding of three exploratory sessions on the product list (write-up and findings table: [exploratory-charters.md](../exploratory-session-tracker/docs/exploratory-charters.md)).

- **Pins** (EX-00, 04, 08, 09, 10) pass today. They record behaviour that was looked at on purpose, so changing it is a decision.
- **Expected failures** (EX-01, 02, 03, 05, 06) call `test.fail()`: each is a real bug written as the behaviour it should have. While the bug is there the test passes. The day it is fixed Playwright reports "Expected to fail, but passed", and the fix removes the `test.fail()` line. Nothing in the API was changed to make them pass.
- **Isolation:** every test makes its own categories, named with the run time, so the other specs creating products at the same time cannot change what is counted. The suite runs in parallel against one server.
- **A right answer can be `400`.** Where a bad value could be refused or fixed, the test accepts the `400` and only fails if the value is accepted and misread.

**Deliberate break:** EX-02 fixed for one run (`parseInt(v, 10)` in `src/routes/query.ts`): its test failed with "Expected to fail, but passed", then the fix was removed. The suite ran five times green first.

## The Docker image

`Dockerfile` builds the API on `node:24-slim` with production dependencies and `src` only; `.dockerignore` leaves out the tests, reports and tooling. It runs as the `node` user and has a health check on `/health`. Port, admin account and database come from the environment when the container starts:

```bash
docker build -t qa-practice-api packages/qa-practice-api
docker run --rm -p 4100:4000 -e ADMIN_EMAIL=admin@qa-practice.test -e ADMIN_PASSWORD=... qa-practice-api
```

The image is built and smoke-tested by [release-gate's build promotion](../release-gate/README.md#build-promotion-gated-on-smoke) (the `release-gate-promotion` CI job).

## Deliberate breaks

Each was put in, shown to fail, and taken out:

| Break | What failed |
|---|---|
| No `FOR UPDATE` on locked reads | 6 of 8 concurrency tests on Postgres: 10 of 10 buyers got the last item, 15 of 15 got five in stock, 7 used a one-use code |
| No `UNIQUE` on `users.email` (Postgres) or the unique check (memory) | eight sign-ups with one email made eight accounts |
| No `BEGIN` in `transaction` | PG-05: the rolled-back product was still there |
| No id range check | PG-08: a 500 instead of a 404 |
| No page guard | PG-08: `?page=1000000000000000000` was a 500 instead of an empty page |
| `bigint` stock | PG-07: a product with stock 1e19 could not be created (500) |
| Migration runner: no `BEGIN` and `COMMIT` | MG-25 only; MG-19 stays green because Postgres runs one multi-statement string as a single transaction |
| Migration runner: version row never written | 11 of the first 14 migration tests |
| `001` down forgets `discounts` | MG-15: a table left behind |
| Migration runner: no advisory lock, or no check for a newer database | MG-21 and MG-22 |
| Migration runner: a failing `ROLLBACK` or unlock not swallowed | MG-26 to MG-28: the connection error replaced the step's own |
| Flag check removed, or applied to every order, or on and off swapped | FL-11, FL-12 and eight more tests across the six breaks tried; each break failed at least one |
| Body over 100 kb handled as before | OW-A05-06: a 500 |
| HS512 accepted, role taken from the token, role copied from a sign-up or update body | OW-A07-04, OW-A07-07, OW-A08-01 to 03 |
| Password hash in a response, fixed salt, any password verifies | OW-A02-01, OW-A02-04, OW-A02-05 and four more |
| X-Powered-By on, CORS open, unknown email answered differently | OW-A05-01, OW-A05-02, OW-A07-11 |
| Filter value pasted into the SQL text (Postgres) | OW-A03-01 and OW-A03-02: 2 rows for 0, and a 500 |
| Products with no category left out of `/products/facets` | the filter-count gap test: expected at least 1 under the empty name, got 0 (the other four pass) |
| A plain `{}` as the facets counter | the property-name test (`constructor` reads as an inherited function) |
| The PNG block-fits check removed | UP-52 and UP-62: a cut-short PNG, or one with a damaged block length, was created |
| Zero padding after a JPEG not allowed | UP-60: a real file with padding was refused |
| The orientation entry type and count not checked | UP-63: a text entry was read as a number |
| EXIF read in the wrong byte order | UP-55 and UP-56: every rotation tag but a few read wrong |
| The HEIC check removed | UP-50: the general 415 instead of the advice |
| Upload type taken from the label, the filename kept as sent, no size limit on the file, several files accepted, the declared type not compared, extra fields allowed | UP-20 to UP-22 (and UP-02), five UP-06 cases and UP-07, UP-31, UP-13, UP-21, UP-14 |
| The 401 sent before the upload body is read (the bug above) | UP-10: 7 of 20 runs failed with `write ECONNABORTED` |
| Six of the certificate checks, listed under [HTTPS and certificate tests](#https-and-certificate-tests) | TLS-01, TLS-10, TLS-11, TLS-30 and TLS-32 |

## OWASP API Security Top 10 tests

[`tests/owasp-api/api-top10.spec.ts`](tests/owasp-api/api-top10.spec.ts): 21 tests for API1, API2, API4, API5 and API8, described by risk in the [README](README.md#owasp-api-security-top-10). Points that shaped it:

- **Only the gaps.** The web Top 10 sets and the access-control matrix already test the web-shaped risks, so these tests are the API-shaped ones they leave open: id probing (the same answer for an object that exists and one that does not), identity taken from somewhere other than the token, size and depth of what a client may send, and the guard on every admin-only route under every spelling of its path.
- **Two known gaps as expected failures.** OW-API2-01 (one client, many emails, never limited) and OW-API4-02 (no cap on order lines) use `test.fail()` with the reason in the call. The run stays green while the gap is open and fails on the day it is fixed, which is the signal to remove the mark. A third probe, 4,000 lines, is refused by the app-wide 100 kb limit and has its own passing test (OW-API4-02b), so the limit that does hold is pinned too.
- **A test that cannot fail proves nothing.** The page-size test first passed with the cap removed, because the catalogue held fewer than 50 products. It now creates 55 first and expects exactly 50 back. `limit=1e9` is read as 1 by `parseInt`, which is smaller than asked and therefore safe, and the test says so.
- **A public read is not a guarded call.** `GET /products/./1` is a valid public read (200); the guarded call on that path is the delete, so the spelling test sends the delete there.
- **No server of its own.** The tests use the suite's server and the seeded admin; every account and order is created fresh with an email nobody else uses.

## Error budget check

[`scripts/slo.ts`](scripts/slo.ts) reads the game day's traffic log (three answers a line) and slides a window of 1,000 requests along it. A request is bad on a 5xx or no answer at all (status 0, a timeout). The budget is `floor(window * (1 - target))` with a small allowance for floating point (`0.995 * 1000` is `4.999…` in floating point and must still give 5). With fewer requests than the window the whole log is the window and the budget shrinks with it, so a short log cannot hide a failure. Spent means more bad requests than the budget, not equal to it (SLO-04 pins 5 of 1,000 as fine and 6 as spent). The burn rate is the worst window's share of bad requests divided by the share the target allows; 1 means spending exactly the budget.

[`tests/slo.spec.ts`](tests/slo.spec.ts) needs no server (17 tests). SLO-17 reads `scripts/game-day.ts` and builds a sample from the line it logs, so a change to the traffic line there fails this test, not the next game day. The worked example is the real log of 2026-12-26 in [`tests/slo`](tests/slo/game-day-traffic.txt), saved as `.txt` because the repository ignores `*.log`.

## Deliberate breaks, OWASP API and error budget

Each was put in, shown to fail, and taken out.

| Break | What failed |
|---|---|
| `visibleOrder` returns any order to any customer | OW-API1-01 and OW-API1-04 |
| `GET /users/:id` looks the user up before the 403 | OW-API1-03 (an account that exists answered differently) |
| `requireAuth` also reads `?token=` | OW-API2-02 |
| `requireAuth` takes the user from an `X-User-Id` header | OW-API2-03 |
| Page size cap raised from 50 to 5,000,000 | OW-API4-01, but only after the test created 55 products (it passed before) |
| Discount routes open to any signed-in customer | OW-API5-01 and OW-API5-02 |
| `express.urlencoded` added to the app | OW-API8-01 (a form body made an account) |
| A 4xx counted as a bad request | SLO-01, SLO-05, SLO-10 |
| Spent at the budget, not over it | SLO-04, SLO-06, SLO-07, SLO-10 |
| The window never drops the oldest request | SLO-06, SLO-10, SLO-11, SLO-13 |
| Budget rounded up, not down | SLO-02, SLO-09, SLO-10 |

## Known limits

- `POST /uploads` keeps a file of up to 256 KB in memory while it checks it, and a refused body of up to 8 MB is read and thrown away. Fine here; a real upload service streams to disk or a bucket and scans the file.
- The upload route reads a body before checking the token (so the client sees the 401). The read is capped, which bounds the memory, but not the time: a slow anonymous sender holds a connection until the server's request timeout. `express.json` does not do this (it reads only JSON bodies); a gateway would normally refuse such a request earlier. A body over 8 MB is cut off, so that client sees a reset, not a `413`.
- `/uploads` is not in [the OpenAPI spec](../api-drift-checker/spec/qa-practice-api.openapi.json), so the drift checker and the ZAP scan (which requests what the spec lists) do not cover it. Adding a multipart operation would put it in front of ZAP, and any finding there has to be triaged first.
- The certificate tests need the `openssl` program. On a machine without it they fail with the program's error, not a skip: a skipped security test is easy to miss.
- The tests check that a client refuses each certificate. They do not test revocation (CRL or OCSP), certificate pinning or a client certificate (mutual TLS).
- `GET /discounts` counts each code's uses with its own query: fine at this size, a grouped count if codes ever number in the thousands.
- An order for two products on Postgres runs 15 SQL statements (the trace shows them): each insert and update reads its row back. Fine at this size; `RETURNING *` would halve it.
- The counter tests check "at least": every test shares one API, so other tests' orders count too. An exact count would need a server of its own.
- POST /orders refused before its transaction (an empty `items`) is not in `orders.rejected`: the counter counts orders that reached the stock and code checks.
- The sign-in limiter and the JWT secret stay per process. With Postgres, accounts outlive a restart; set `JWT_SECRET` if their tokens should too.
- The admin account is created once. Restarting with a different `ADMIN_PASSWORD` keeps the old one on Postgres.
- [Burn-in](../../scripts/burn-in.mjs) runs a changed spec in `tests/postgres`, `tests/concurrency.spec.ts` or `tests/telemetry.spec.ts` three times on a Testcontainers Postgres; the race and trace tests also run three times in memory.
- A sign-up or order cut after Postgres saved it answers 503, though it was saved (RS-05). The caller can't tell, and trying again finds the email taken. An idempotency key (as in banking-api) would let a retry return the first result instead.
- RS-04 and RS-08 depend on timing: the fault comes off 300 ms or 250 ms into the request, well before the 500 ms retry. RS-08 first asks `/health/ready` until its first failure is a connect, so the pool holds no dead connection (a guessed 300 ms pause did that at first; code review). The file passed 90 of 90 times on 4 workers and on 8.
- Applied versions are not checked against the files beyond "every recorded version has a file": a migration rewritten after it ran, or a version applied out of order from another branch, goes unnoticed. Migration files are append-only by convention here; a checksum column would catch it.
- Migrations run forward in one process at start-up. There is no command to run `migrateDown` against the server's own database, and a down part that drops a table drops its rows: the tests use throwaway databases.
- The OWASP sets try the attacks a script can try. They are not a penetration test, and the ZAP scan stays passive (see the README).
- There is no password rule at sign-up (OW-A07-15, expected to fail). Registering with a taken email says so (409), so sign-up shows which emails have accounts; sign-in does not.
- Ids in URLs are read up to the first non-digit (`/products/5abc` is product 5). Nothing after the number is run (OW-A03-05), but a stricter parser would answer 404.
- The resilience tests cover reads by id, sign-up, orders and the readiness check. The other routes share the same store code, but no test cuts them.

## Full description (moved from the platform guide)

The platform's [technical guide](../../TECHNICAL.md#package-reference) now carries one sentence per package. This is the longer description that used to sit in that table row.

A small REST API built to be tested, with its own API test suite and 119 cases designed from a written [test strategy](../../docs/test-strategy/README.md) (equivalence classes, boundaries, decision tables, state transitions, an access-control matrix), plus a passive [OWASP ZAP scan](../../packages/qa-practice-api/README.md#security-scan) of every operation in CI. Its discount codes were written by an AI from a reviewed spec, then reviewed and tested like code from an unknown author: 126 designed cases found 4 defects that passed every check the AI was given, and property-based tests found 2 more nobody had picked a value for; mutation testing then showed which checks the tests didn't really make, and a [scoreboard](../../docs/ai-written-code/scoreboard.md) shows which technique caught each mistake ([validating AI-written code](../../docs/ai-written-code/README.md)). It keeps data in memory or, with `DATABASE_URL`, in Postgres; CI runs the suite on both, the Postgres one in a Testcontainers container, with 8 concurrency tests that fail on Postgres once the row locks are removed ([store design](../../packages/qa-practice-api/TECHNICAL.md)). Day 52 added OpenTelemetry: hand-written spans for the request, the order, the transaction, each row lock and (on Postgres) each SQL statement, plus request-time and order counters, sent over OTLP to a receiver the tests start; 10 trace tests check the tree, the error status of a refused order, route templates (also on a 500), a client hang-up, the counters, that no password, token or email reaches a span, and a real 400 ms lock wait on Postgres, and 11 put-back bugs were each caught ([traces and metrics](../../packages/qa-practice-api/TECHNICAL.md#traces-and-metrics)). Log lines carry the trace and span id of the request that wrote them (2 tests, in the ordinary suite), and 4 more tests send everything through a real OpenTelemetry Collector and Jaeger in Docker: a trace arrives whole, a log's span id is a span in Jaeger, and a made-up service's password, token and email are removed before they are stored ([logs and the Collector](../../packages/qa-practice-api/TECHNICAL.md#logs-and-the-collector)). A [sampling comparison](../../packages/qa-practice-api/TECHNICAL.md#sampling-and-cost) sends 1,000 orders, every 10th made to fail, through head and tail sampling in one Collector: head kept 112 traces and lost 88 of the 100 failures, tail kept all 100 failures plus about 10% of the rest, and a failing trace weighs more than a fine one, so tail's size share (20.7%) is well above its span share (12.1%). Day 51 put Toxiproxy between a second test server and Postgres: 9 resilience tests add latency, cut connections mid-read, mid-write and mid-lock-wait, and silence the line, and check connect and query timeouts, a 503 with `Retry-After` (none when a write may have been saved), one retry only where nothing could have been saved, sign-in attempts not used up by an outage, and recovery; the first run found that a connection breaking mid-query crashed the whole process ([resilience](../../packages/qa-practice-api/TECHNICAL.md#resilience-toxiproxy)). The Postgres schema is versioned SQL migrations (up and down, run at start-up under a lock): 29 tests cover the file checks, a connection that breaks and a real database, including an upgrade that keeps rows, a step that fails halfway and two servers starting together ([migrations](../../packages/qa-practice-api/TECHNICAL.md#migrations)). A feature flag read from `FEATURE_FLAGS` is tested on a copy of the server per setting, so the shared server is never switched ([flags](../../packages/qa-practice-api/TECHNICAL.md#feature-flags)). 46 tests try five items of the OWASP Top 10 (cryptographic failures, injection, misconfiguration, authentication, integrity): a body over 100 kb was a 500 and is now a 413, a one-character password is a known gap kept as an expected failure, and a SQL injection hole put back on purpose is caught on Postgres ([OWASP tests](../../packages/qa-practice-api/README.md#owasp-top-10)). Checks: 490 + 4 on the Collector + 5 on sampling + 17 properties + ZAP scan.
