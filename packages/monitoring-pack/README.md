[![monitoring-pack: Prometheus and Grafana for the Desk Queue service, and seven rules that read the alerts and the dashboard](docs/banner.svg)](docs/banner.svg)

# monitoring-pack

Prometheus and Grafana for the Desk Queue practice service: three alert rules, one dashboard with six panels, and a Compose file that starts all three. Seven rules read the alert, scrape and dashboard files against the metrics the service really exports, and print one `PASS` or `FAIL` line each. Tests start the real stack, push faults into the service and watch the alerts fire. It is for support and operations people who are asked to "add monitoring" and want to see what a reviewed alert looks like.

**In plain English:** the service reports numbers about itself on a web page called `/metrics`. Prometheus reads that page every five seconds and keeps the numbers. Grafana draws them. An alert is a question Prometheus asks again and again, such as "are more than 5 in 100 requests failing?". The usual mistake is an alert or a chart that names a number the service never reports, so it stays quiet forever. This package checks for that mistake, and for six more, before anyone relies on the alert.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the monitoring checker: the real files pass 7 of 7 and a built-in set fails all 7](docs/console.svg)](docs/console.svg)

*The checker on the real files and on a built-in set (every rule broken on purpose). The picture is written by `npm run docs`.*

## Installation

```bash
cd packages/monitoring-pack && npm ci
```

Node 24 or later for the checker and the rule tests. The 12 stack and promtool tests also need [Docker](https://docs.docker.com/get-docker/) with Compose; without Docker they are skipped and say so.

## Quick Start

Check the files in this package, no Docker needed:

```bash
npm run check                                                  # 7 of 7 rules passed
npm run check -- --alerts examples/alerts.seeded.yml --prometheus examples/prometheus.seeded.yml --dashboard examples/dashboard.seeded.json   # 0 of 7
```

Start the real stack and break it on purpose:

```bash
docker compose up -d --build        # Desk Queue on 127.0.0.1:8080, Prometheus on 127.0.0.1:9090, Grafana on 127.0.0.1:3000
curl -X POST localhost:8080/faults -d '{"errors":true,"slowMs":700}'
```

Open Prometheus at `127.0.0.1:9090/alerts`: after about 20 seconds the error and slow-response alerts turn red. Stop the service with `docker compose stop desk-queue` and `DeskQueueDown` fires. Grafana is at `127.0.0.1:3000` (user `admin`, password `deskmon-local` unless you set `GRAFANA_PASSWORD`), with the dashboard and the data source already in place.

## At A Glance

- Seven rules, each with an id (MP-1 to MP-7), so a failure can be discussed by number.
- Three alerts: the service is down, more than 5% of requests fail, the slowest 5% take over half a second.
- The checker starts the service and reads its real `/metrics`, so a renamed metric breaks a rule at once.
- Prometheus's own `promtool` runs unit tests on the alert rules inside its image.
- Faults are real: one call makes the service answer with errors and delays, and the tests wait for Prometheus to fire.
- Everything is bound to `127.0.0.1`, pinned to a version, and runs as a normal user.
- Exit code 0 all pass, 1 a rule failed, 2 a file is bad.
- 72 tests; the 12 that need Docker are skipped with a message on a laptop, and one test fails the run in CI if Docker is missing.

## Features

### The Seven Rules

| Id | Rule | Fails when |
|---|---|---|
| MP-1 | Wait before firing | an alert fires on one bad scrape (does not wait at least 10 seconds) |
| MP-2 | Severity | an alert has no severity, or one other than page or ticket |
| MP-3 | Words for the person on call | an alert has no summary or no runbook |
| MP-4 | Metrics exist | an alert uses a metric the service does not export |
| MP-5 | Dashboard panels | a panel has no title, no unit, or a query on a metric the service does not export |
| MP-6 | Scrape matches | an alert names a job that is not scraped, or the scrape has the wrong target or path |
| MP-7 | Names | two alerts share a name, or a name is not CamelCase |

### Reading A Failure

```text
FAIL MP-4  Every metric an alert uses is one the service exports: DeskQueueErrors uses deskqueue_requests_total, which the service does not export, so it can never fire
```

## Results

- 72 tests: the rules on both sides (25), the service (11), the files (11), the command line (6), the docs (6), 3 on promtool, 9 on the real stack, and 1 that fails the run in CI if Docker is missing.
- The built-in set fails exactly the seven rules, so fixing one rule at a time shows up.
- Wrong metric names, a dashboard without units and a scrape on the wrong port are each shown failing in the tests.

## Development

```bash
npm ci
npm test            # 72 tests
npm run demo        # prints the checker output used in the picture
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
