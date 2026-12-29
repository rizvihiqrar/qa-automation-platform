[![python-ops-toolkit: read the log, check the data, build the report](docs/banner.svg)](docs/banner.svg)

# python-ops-toolkit

Three small command-line tools for the daily work of an operations or support team, written in plain Python with no libraries to install: `logparse` reads a web access log and flags routes that fail or run slow, `datacheck` checks a CSV file against a small JSON spec and lists every problem with its line number, and `report` joins the two into one Markdown page and one HTML page. Each tool exits 0 when clean, 1 when it found something, and 2 when its input is bad, so any of them can be a step in a script or a CI job. It is for support engineers, operations analysts and anyone who is asked "is the data right, and is the service healthy?" before the first meeting.

**In plain English:** most daily checks are the same three jobs: look through a long log for what went wrong, check that a spreadsheet export is sane, and write up what you found. These tools do the first two the same way every time and write the third for you, so the report is never forgotten and never differs between two people.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the three tools on the built-in example files: 3 findings in the access log, 8 in the orders file, and the report written](docs/console.svg)](docs/console.svg)

*The three tools on the built-in example files. The problems are built in on purpose; the tests check that exactly these are found.*

## Installation

```bash
cd packages/python-ops-toolkit
python --version      # 3.12 or later; nothing else to install
```

## Quick Start

```bash
python -m ops logparse examples/access.log
python -m ops datacheck examples/orders.csv --spec examples/orders.spec.json
python -m ops report --logs examples/access.log --data examples/orders.csv --spec examples/orders.spec.json --out report
```

## At A Glance

- 3 tools, 1 command: `python -m ops logparse | datacheck | report`.
- Standard library only: nothing to install, nothing to keep patched (a test checks every import).
- Exit code 0 clean, 1 findings, 2 bad input, so a script can tell "found a problem" from "could not run".
- `logparse` groups `/orders/1042` and `/orders/7` into one route, and reports each route's 5xx count and p95 time.
- `logparse` skips blank lines, counts the lines that are not requests, and gives the first one's line number.
- A route is judged only after 10 requests, so one failed request on a quiet route is not an alarm.
- `datacheck` finds 9 kinds of problem: missing column, unexpected column, ragged row, empty required value, wrong type, out of range, not in the list, pattern mismatch, duplicate.
- Every data finding names its line in the file, even after a field with a line break inside it.
- The report has no dates in it, so the same input always gives the same bytes.
- The HTML report is a real page: language set, one `main`, table captions, status in words, text escaped.
- 186 tests, including one that checks the built-in example files are exactly what the generator writes.

## Features

### logparse

Reads lines like `2026-12-28T09:15:02Z GET /orders/1042 200 87ms 512B`.

| Finding | When |
|---|---|
| `malformed-lines` | any line is not a request (blank lines are skipped) |
| `high-error-route` | 5% or more of a route's requests are 5xx, with at least 10 requests |
| `slow-route` | a route's p95 time is over 1000 ms, with at least 10 requests |

```text
FINDING high-error-route  POST /payments: 6 of 30 requests failed with 5xx (20%, limit 5%)
FINDING slow-route  GET /search: p95 is 1721 ms (limit 1000 ms)
```

### datacheck

A spec lists the columns and what each may hold:

```json
{
  "name": "orders",
  "columns": {
    "order_id": { "type": "int", "unique": true, "min": 1000 },
    "status": { "type": "enum", "values": ["open", "shipped", "delivered"] },
    "amount": { "type": "float", "min": 0 }
  }
}
```

### report

`report.md` for a pull request or a ticket, `report.html` to open in a browser or attach to an email. Both start with one status line in words: ALL CLEAR or NEEDS ATTENTION.

## Results

- 186 tests across the three tools, the command line, the example files and the docs.
- The built-in access log gives exactly 3 findings: unreadable lines starting at line 38, `/payments` failing, `/search` slow.
- The mock orders file gives exactly 8 findings, one on each of lines 8 to 15, and its first 7 rows are clean.

## Development

```bash
python -m unittest discover -s tests -t .     # 186 tests
python make_examples.py                       # rewrites examples/ (a test checks they match)
python -m ops.render_docs                     # rewrites docs/console.svg and docs/banner.svg
```

## License

MIT
