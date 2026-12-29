[← Back to overview](README.md)

# python-ops-toolkit: Technical Guide

How each tool reads its input, what it reports, the spec format, and how it runs in CI.

- [How it runs](#how-it-runs)
- [logparse](#logparse)
- [datacheck](#datacheck)
- [report](#report)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`python -m ops <tool>` calls `ops/cli.py`, which parses the options with `argparse`, reads the files, calls one of the three modules and prints the result. The modules hold no file or screen code: `logparse.analyse` takes a list of lines, `datacheck.check` takes the file text and a spec, and `reportbuild` takes the two results, so each can be tested and reused on its own. There are no third-party imports, and a test reads every import in the package to make sure.

## logparse

A request line is `<time> <method> <path> <status> <ms>ms <bytes>B`, for example `2026-12-28T09:15:02Z GET /orders/1042 200 87ms 512B`. The time is `YYYY-MM-DDTHH:MM:SSZ`, the method is one of GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS, and the status is 100 to 599.

A route is the method plus the path with its query string removed and every all-digit segment replaced by `{id}`. The p95 time is the nearest-rank percentile: the smallest value that at least 95% of the values are at or under.

| Constant | Value | Meaning |
|---|---|---|
| `ERROR_RATE_LIMIT` | 0.05 | a route fails at this share of 5xx or more |
| `SLOW_P95_MS` | 1000 | a route is slow when its p95 is over this |
| `MIN_REQUESTS` | 10 | a route needs this many requests before it is judged |

## datacheck

The spec is a JSON object with a `columns` object. Each column has a `type` and these options:

| Option | Applies to | Meaning |
|---|---|---|
| `type` | all | `str`, `int`, `float`, `date` (YYYY-MM-DD) or `enum` |
| `required` | all | default true; an empty value is a finding when true |
| `unique` | all | a value that appears twice is a finding, naming the first line |
| `min`, `max` | int, float, date | inclusive limits (dates written YYYY-MM-DD) |
| `values` | enum | the allowed values, matched exactly |
| `pattern` | all | a regular expression the whole value must match |

Findings, in file order: `missing-column`, `unexpected-column`, `ragged-row`, `empty-required`, `bad-type`, `out-of-range`, `bad-enum`, `pattern-mismatch`, `duplicate`. A row with the wrong number of fields is reported once and not read further. A spec that cannot be used (no columns, an unknown type, an enum with no text values, a `min` that is not a number or a YYYY-MM-DD date, a `min` above its `max`, a `required` that is not true or false, a pattern that does not compile) is an input error, not a finding. So is a CSV file whose first line is blank, and a log with no requests in it: an empty log is not a clean one.

## report

`reportbuild.build_markdown` and `build_html` take the dictionaries that `logparse.to_dict` and the datacheck summary produce. Nothing in the output depends on the clock, the computer or the order of a dictionary, so two runs on the same input write the same bytes.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Nothing found |
| 1 | At least one finding |
| 2 | Bad input: a file that cannot be read, an empty log, a spec that is not usable, an option that is wrong, a report folder that cannot be written |

## Files

| File | What it holds |
|---|---|
| `ops/logparse.py` | parse, group, percentile, findings |
| `ops/datacheck.py` | spec check and the CSV findings |
| `ops/reportbuild.py` | the Markdown and HTML report |
| `ops/cli.py` | options, reading files, exit codes |
| `ops/demo.py` | the demo text used by the docs |
| `ops/render_docs.py` | writes `docs/console.svg` and `docs/banner.svg` |
| `ops/__main__.py` | lets `python -m ops` run the command line |
| `ops/__init__.py` | marks the package |
| `make_examples.py` | writes the built-in files in `examples/` |
| `tests/test_logparse.py` | parsing, grouping, percentiles, every limit on both sides |
| `tests/test_datacheck.py` | each finding, the spec errors, line numbers |
| `tests/test_reportbuild.py` | the Markdown and HTML pages |
| `tests/test_cli.py` | options, exit codes, real processes, files written |
| `tests/test_examples.py` | the built-in files and what they must give |
| `tests/test_docs.py` | the docs match the code |

## Tests

```bash
python -m unittest discover -s tests -t .     # 186 tests
```

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): Python 3.12, then the command above. There is nothing to install.

```yaml
- uses: actions/setup-python@v5
  with:
    python-version: '3.12'
- run: python -m unittest discover -s tests -t .
  working-directory: packages/python-ops-toolkit
```

## FAQ

### Why no pandas or pytest?

Small tools on a locked-down machine should run with only Python. The standard `csv`, `re` and `unittest` are enough, and there is nothing to patch.

### Can I use my own log format?

Change the one regular expression at the top of `ops/logparse.py`. Everything after it works on the parsed fields.

### Why are the reports free of dates?

A date inside the file makes every run different, which hides real changes in a diff. Put the date in the file name or the title.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `ops: cannot read ...` | a wrong path, or a file that is not UTF-8 | check the path; save the file as UTF-8 |
| every log line is unreadable | the line format differs | change the pattern at the top of `ops/logparse.py` |
| `column "x" needs a "type"` | the spec is missing a type | add one of str, int, float, date, enum |
| `bad-type` on every date | the dates are not YYYY-MM-DD | export them in that form |
