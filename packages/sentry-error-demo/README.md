[![sentry-error-demo: two errors reported with the right release and environment, and no secrets](docs/banner.svg)](docs/banner.svg)

# sentry-error-demo

A small Python app that reports one handled and one unhandled `ZeroDivisionError` to [Sentry](https://sentry.io), tagged with the release `test-app@0.1.0` and the environment `local-test`. A fake transport catches the events in the tests, so CI never sends anything and never needs an address (DSN). 29 checks prove what an event carries, and that emails and tokens are removed before it leaves.

**Overview:** when an app breaks for a customer, Sentry is where the team finds out. This package checks that the report is right: it names the error, says whether the app caught it, says which version broke, and carries no one's email or password. The real DSN is read only from `SENTRY_DSN` and is never in a file.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/sentry-error-demo
python -m venv .venv
.venv/bin/pip install -r requirements.txt      # Windows: .venv\Scripts\pip
```

Python 3.12.

## Quick start

```bash
.venv/bin/pytest                               # 29 checks, nothing is sent
.venv/bin/python -m demo                       # no SENTRY_DSN: runs, sends nothing
SENTRY_DSN=<your address> .venv/bin/python -m demo   # sends both errors to your Sentry
```

The demo ends with a traceback and exit code 1 on purpose: the second error is the unhandled one.

## At a glance

- One handled error (caught, reported, the program carries on) and one unhandled error (nothing catches it, Sentry sees it on the way out)
- Every event carries release `test-app@0.1.0` and environment `local-test`
- The tests tell the two errors apart by the event's `handled` flag
- The tests use a fake transport, so no network, no account and no DSN in CI
- With no `SENTRY_DSN`, Sentry is never started and nothing can be sent
- Before an event leaves, emails, tokens, passwords and API keys become `[removed]`, and the computer's name and file paths are dropped
- A test fails if any file in the package holds an address that looks like a real DSN
- 29 tests; 9 deliberate breaks (below) each make at least one fail

## Results

| Put back in the code, once, by hand | Tests that failed |
|---|---|
| Scrubbing step not connected | 1 test |
| Wrong release name | 1 test |
| Sentry starts without a DSN | 3 tests |
| Handled error not reported | 4 tests |
| Email pattern too wide (it removed the release name) | 2 tests |
| Computer name kept | 2 tests |
| File paths kept | 1 test |
| Tuples not scrubbed | 1 test |
| Plain words like "token" scrubbed in prose | 3 tests |

The "too wide" row was a real bug found while building: `test-app@0.1.0` looks like an email, and the first version of the scrubber removed it from the release field.

## Scope

Errors only. Tracing and a release marker, and a second test method with the `before_send` hook on its own, are kept as a later step.

## Development

```bash
.venv/bin/pytest                               # reports/junit.xml is written too
.venv/bin/python ../../scripts/check-pins.py requirements.txt
```

## License

MIT, as the rest of the repository.
