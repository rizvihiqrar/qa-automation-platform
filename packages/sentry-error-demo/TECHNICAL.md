[← Back to overview](README.md)

# sentry-error-demo: technical guide

1. [How an event travels](#how-an-event-travels)
2. [Configuration](#configuration)
3. [Scrubbing](#scrubbing)
4. [Tests](#tests)
5. [CI integration](#ci-integration)
6. [FAQ](#faq)
7. [Troubleshooting](#troubleshooting)
8. [Development](#development)

## How an event travels

| Step | What happens | Code |
|---|---|---|
| 1 | `init_sentry` reads `SENTRY_DSN`. Empty or missing: returns `False`, Sentry stays off | [`demo/sentry_setup.py`](demo/sentry_setup.py) |
| 2 | `sentry_sdk.init` is given the release, the environment, the `before_send` hook and a transport (the real one unless a test passes its own) | `init_sentry` |
| 3 | The app raises `ZeroDivisionError` from `split_bill`. The handled path catches it and calls `capture_exception`; the unhandled path lets it reach `sys.excepthook` | [`demo/app.py`](demo/app.py) |
| 4 | `before_send` cleans every string in the event drops `server_name` and the full file path of each stack frame | `before_send` |
| 5 | The transport receives the envelope. In tests it is [`FakeTransport`](tests/conftest.py), which keeps the events in a list | `FakeTransport.capture_envelope` |

## Configuration

| Setting | Value | Where it comes from |
|---|---|---|
| DSN | the project's address | the `SENTRY_DSN` environment variable only. No parameter, no file |
| Release | `test-app@0.1.0` | `RELEASE` in `sentry_setup.py` |
| Environment | `local-test` | `ENVIRONMENT` in `sentry_setup.py` |
| `send_default_pii` | off (the SDK default) | not set, so no IP or user data is added by the SDK |

Pinned: `sentry-sdk==2.78.0`. The 3.x line is only days old and its custom-transport behaviour is less documented; the pin, and every library it pulls in, is checked by `scripts/check-pins.py` and audited by `scripts/pip-audit.sh` in CI.

## Scrubbing

`scrub` walks the whole event (dictionaries and their keys, lists, tuples, strings at any depth) and passes each string through `scrub_text`:

| Pattern | Example | Becomes |
|---|---|---|
| An email address | `ada@example.com` | `[email removed]` |
| A name ending in `token`, `password`, `secret` or `api_key`, then `=` or `:` and a value (plain or quoted) | `token=s3cr3t`, `access_token=ghp_abc`, `{"password": "hunter2"}` | the name and separator, then `[removed]` |
| `Bearer` or `Basic` and a credential | `Bearer abc123`, `Basic dXNlcjpwYXNz` | the word, then `[removed]` |

Plain prose such as `invalid token provided` has no `=` or `:` after the word, so it is left alone. `hide_paths` removes `abs_path` from each frame (it holds the home folder, such as `C:\Users\<name>\...`); the project-relative `filename` stays. The email pattern needs the part after the last dot to start with a letter, so `test-app@0.1.0` (the release) is not treated as an email. The app attaches `ada@example.com` and a `Bearer` token on purpose, so the tests can see them go.

## Tests

29 tests, about one second.

| File | Covers |
|---|---|
| [`tests/test_events.py`](tests/test_events.py) | Handled error reported and the program carries on; unhandled error has `handled: false`; release and environment; the stack ends in `split_bill` |
| [`tests/test_setup.py`](tests/test_setup.py) | No DSN (missing, empty, spaces): Sentry stays off and nothing is captured |
| [`tests/test_scrub.py`](tests/test_scrub.py) | Each secret kind is removed; ordinary text and the release name are left alone; nested values, tuples and keys; `server_name` and frame paths dropped; a sent event has no email or token; no real-looking DSN in any package file or in `ci.yml`, and the scan itself can see one |

The address used by the tests, `https://public@sentry.example.invalid/1`, ends in `.invalid`, which can never be a real server. The scan allows only that shape. The sample "real-looking" address in the scan's own test is built from pieces at run time, so no file holds it.

### Deliberate breaks

Each was put in once and the suite run. All nine failed at least one test (see the table in the [README](README.md#results)), and every one was put back.

## CI integration

The `sentry-error-demo` job in [`ci.yml`](../../.github/workflows/ci.yml): install, pin check, dependency audit, `pytest`, then the JUnit report is uploaded. It has no secret and no `SENTRY_DSN`; `python -m demo` is not run there, because it ends with the unhandled error on purpose.

```yaml
- run: pip install -r requirements.txt
- run: python ../../scripts/check-pins.py requirements.txt
- run: bash ../../scripts/pip-audit.sh requirements.txt
- run: pytest
```

## FAQ

### Why a fake transport and not `before_send` alone?
The transport is the last step, so it sees what would really be sent, after every hook. `before_send` is tested too, but as a function and through the transport. Trying `before_send` as a second, separate method is kept for a later step.

### Why does the DSN have no parameter?
So there is one place it can come from. A parameter would invite a test or a script to pass a real one.

### Can I see the errors in Sentry?
Yes: set `SENTRY_DSN` to a project's address and run `python -m demo`. Nothing in the repository does this.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `python -m demo` prints a traceback | The last step is the unhandled error, on purpose | Nothing; exit code 1 is expected |
| Nothing shows in Sentry | `SENTRY_DSN` is not set in that shell, or the process ended before the send | Set it; the demo calls `flush` after the handled error |
| `test_no_real_looking_dsn_in_any_file` fails | A file holds an address shaped like a real DSN | Remove it and rotate that DSN in Sentry: treat it as leaked |

## Development

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/pytest
.venv/bin/python ../../scripts/check-pins.py requirements.txt
```

## Full description (moved from the platform guide)

The platform's [technical guide](../../TECHNICAL.md#package-reference) now carries one sentence per package. This is the longer description that used to sit in that table row.

A small Python app that reports one handled and one unhandled ZeroDivisionError to Sentry (release `test-app@0.1.0`, environment `local-test`). A fake transport catches the events, so CI needs no DSN; the DSN is read only from `SENTRY_DSN`. Emails and tokens are removed before an event leaves, and a test fails if any file holds a real-looking DSN
