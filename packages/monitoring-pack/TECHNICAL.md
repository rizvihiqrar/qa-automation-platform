[← Back to overview](README.md)

# monitoring-pack: Technical Guide

How the service reports its numbers, what each rule means exactly, how the tests run the real stack, and how it runs in CI.

- [How it runs](#how-it-runs)
- [The rules](#the-rules)
- [The stack](#the-stack)
- [The live tests](#the-live-tests)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

The checker (`src/monitor.ts`) reads three files: the alert rules, the Prometheus scrape file and the Grafana dashboard JSON. It starts the service from `app/server.mjs` on a free port, makes one request and reads `/metrics`, so it knows which metric names really exist. Then it runs seven pure functions and prints one line each. The stack tests (`test/stack.test.ts`) are the other half: they start Compose and check what Prometheus and Grafana really do.

## The rules

| Id | Exact rule |
|---|---|
| MP-1 | Every alert has a `for` of at least 10 seconds (`MIN_FOR_SECONDS`). A missing `for` counts as zero. Units s, m, h are read. |
| MP-2 | Every alert has a `severity` label of `page` or `ticket`. |
| MP-3 | Every alert has a non-empty `summary` and `runbook` annotation. |
| MP-4 | Every metric name found in an alert expression is one the live service exports. A trailing `_bucket`, `_sum` or `_count` is allowed for a histogram, and a range offset such as `offset 5m` is not read as a metric. |
| MP-5 | Every dashboard panel has a title, a unit, and at least one query; every metric in a query is exported. |
| MP-6 | The `job` an alert uses is a scrape job, one scrape target is `desk-queue:8080`, and the job scrapes the path the service answers on (`/metrics`). |
| MP-7 | Alert names are unique and CamelCase. |

## The stack

| Part | Version | What it is |
|---|---|---|
| Desk Queue | node:24-alpine | The service from docker-packaging, plus `/metrics` and `POST /faults`. It runs as the `node` user. |
| Prometheus | 3.5.0 | Scrapes every 5 seconds, loads `prometheus/alerts.yml`. |
| Grafana | 12.1.0 | The data source and the dashboard are provisioned from files, so there is nothing to click. |

The service exports `deskqueue_http_requests_total`, a request-time histogram `deskqueue_http_request_duration_seconds`, `deskqueue_tickets_open` and `deskqueue_uptime_seconds`. Scrapes of `/metrics` itself are not counted. `POST /faults` takes `errors` (true or false) and `slowMs` (capped at 5000); `/health` is never affected, so the container stays healthy while the alerts fire.

The alerts are `DeskQueueDown` (`up == 0`), `DeskQueueHighErrorRate` (errors over total above 0.05) and `DeskQueueSlowResponses` (the 95th percentile above 0.5 seconds). Each waits 15 seconds. The built-in files in `examples/` are what an alert set written in a hurry looks like.

## The live tests

| Test | What it proves |
|---|---|
| promtool | `promtool check rules`, `check config` and `test rules` pass in the Prometheus image, and the unit tests in `prometheus/alerts.test.yml` run. |
| Target | Prometheus sees the service as up. |
| Counter | A request made by the test shows in the request counter. |
| Rules loaded | All three alert rules are loaded with no error. |
| Dashboard queries | Every panel query is accepted by Prometheus and returns data. |
| Grafana | It is healthy, the data source and the dashboard are provisioned, and a query through Grafana returns data. |
| Faults | Switching faults on makes the error and slow alerts fire, and switching them off clears them. |
| Down | Stopping the service fires `DeskQueueDown`. |

Each run uses its own Compose project name and free ports, and takes the stack down at the end.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every rule passed. |
| 1 | At least one rule failed. |
| 2 | A file cannot be read or parsed, or an option is unknown or has no file. |

## Files

```text
app/              the service, with /metrics and /faults
prometheus/       scrape file, alert rules and their promtool unit tests
grafana/          dashboard JSON and provisioning
examples/         the built-in set that breaks every rule
src/monitor.ts    the seven rules
src/cli.ts        monitor-check
src/docker.ts     helpers that run Docker
src/demo.ts       the console text used for the picture
test/             rule, file, service, command line, docs, promtool and stack tests
```

## Tests

```bash
npm test            # 72 tests
```

The rule tests change a copy of the real files one field at a time. Only `promtool.test.ts` and `stack.test.ts` need Docker. In CI (`CI` is set) a missing Docker fails the run instead, because a skipped test counts as a pass.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`; the runner already has Docker. To check alert changes on every pull request:

```yaml
- run: node packages/monitoring-pack/src/cli.ts
```

## FAQ

### Why check against the live service and not a list of names?

A list drifts. Starting the service takes a fraction of a second and cannot be out of date, so renaming a metric in the code breaks MP-4 and MP-5 the same day.

### Why must an alert wait?

One missed scrape would page someone at night. Waiting for a few scrapes is the cheapest fix, and the stack tests show an alert needs about 20 seconds to fire.

### Why is the dashboard checked for units?

A panel with no unit makes a reader guess if 0.5 is seconds, a fraction or a count.

## Troubleshooting

- **The stack tests are skipped:** install Docker with Compose and start it.
- **A port is in use:** set `DESK_PORT`, `PROM_PORT` or `GRAFANA_PORT` before `docker compose up`.
- **Grafana asks for a password:** the user is `admin` and the password is `deskmon-local` unless `GRAFANA_PASSWORD` is set.
- **An alert never fires in the stack:** open `127.0.0.1:9090/targets` and check the service is up, then `/alerts`.
