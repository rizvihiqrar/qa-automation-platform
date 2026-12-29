[![import-checks: check an upload file row by row, before it is loaded](docs/banner.svg)](docs/banner.svg)

# import-checks

Checks a bulk-upload file (tab-delimited or CSV) against a column spec and lists every bad row in a plain table: the row, the value and what is wrong. The same spec writes the column pages for the people who prepare the files, and a docs check fails CI when those pages fall behind the spec. A runbook template with two worked examples tells a first-time owner how to do a safe first run, what each error means and who to call.

**In plain English:** an upload file that goes into a business system with one bad row can load half a batch or charge the wrong order. This tool reads the file first, writes nothing, and says "row 12: the cost code is not on the list". The spec is one small file that says what each column may hold, and the tool uses it to check the data and to write the instructions, so the two never disagree.

**[Technical guide →](TECHNICAL.md)**

[![Console output of a scan-only check: a table of Row, Data and Problem with 10 problems, then a summary by rule](docs/console.svg)](docs/console.svg)

*A scan-only check of a mock parts file: 25 rows, 10 problems, nothing written. Row numbers are line numbers in the file, with the header as line 1.*

## Installation

```bash
cd packages/import-checks && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. The only library is `yaml`, for reading specs.

## Quick start

Describe each column once, in YAML or JSON, then check a file against it.

```yaml
# examples/specs/weekly-timesheet.yaml (abridged)
name: Weekly Timesheet Upload
columns:
  - name: hours
    required: true
    type: number
    min: 0.25
    max: 24
  - name: pay code
    required: true
    lookup: { file: ../lookups/pay-codes.csv, column: code }
```

```bash
npm run check -- examples/data/weekly-timesheet.problems.csv --spec examples/specs/weekly-timesheet.yaml --scan-only
```

## At A Glance

- Reads tab-delimited (`.tsv`, `.txt`) and comma-delimited (`.csv`) files, or any single character with `--delimiter`. A file with another extension uses the spec's `delimiter`.
- Copes with a byte order mark, CRLF, quoted values that hold tabs, commas or line breaks, and blank lines.
- Nine rules for each column: required, maximum length, number, minimum and maximum, real calendar date, one of a list, found in a lookup file, not zero, no repeats.
- A short or long row is a problem on that row, never a crash.
- A table of Row, Data and Problem on the console, and a JSON report with `--json`.
- Exit code 0 when clean, 1 when problems were found, 2 when the check could not run.
- `--scan-only` never writes anything: the documented safe first run. `--json` refuses to overwrite the import file, the spec or a lookup file.
- `--max-errors` keeps a very bad file readable and says how many lines it hid.
- A bad spec is refused with every problem listed, before any row is read.
- `import-docs` writes one Markdown page per spec, with the exact error sentences the checker prints.
- `npm run docs:check` fails CI when a generated page is missing, extra or different from its spec.
- A runbook template and two worked examples, with the error sentences in them tested against the checker.
- 261 tests, including a test that the checker reports exactly the 10 and 5 built-in problems in the two example files.

## Features

### Check a file

| Rule | Spec key | What it checks |
|---|---|---|
| Required | `required: true` | The value is not empty. Spaces only count as empty. |
| Maximum length | `maxLength: 12` | At most that many characters. |
| Number | `type: number` or `integer` | Digits with an optional sign and decimal point. No commas, no `1e3`. |
| Minimum and maximum | `min`, `max` | Inclusive limits for a number. |
| Date | `type: date`, `dateFormat: YYYYMMDD` | A real date in that layout. 29 February needs a leap year. |
| One of a list | `oneOf: [J, W]` | Exactly one of the listed values, case-sensitive. |
| Lookup | `lookup: { file, column }` | The value is in a column of another file, found relative to the spec. |
| Not zero | `notZero: true` | A number that is not zero. |
| No repeats | `unique: true` | Later rows point back at the first row with the value. |

An empty optional value is skipped by every rule except the ones that say it is required.

### Write the docs from the spec

```bash
npm run docs        # writes docs/columns/*.md
npm run docs:check  # exit 1 when a page is missing, extra or out of date
```

Each page has the title, a column table, a sample line and a Common Errors table. The sentences come from the same functions the checker uses, so a page can't describe an error the checker doesn't print. The sample line is run through the checker too, so a page is never written with an example that fails its own spec. See [parts charged](docs/columns/parts-charged.md) and [weekly timesheet](docs/columns/weekly-timesheet.md).

### Runbooks

| Page | What it is |
|---|---|
| [Runbook template](docs/runbook-template.md) | Purpose, layout, safe first run, error table, rollback, who to call, sign-off checklist. |
| [Parts charged to a work order](docs/runbook-parts-charged.md) | A filled-in example for a 14-column file. |
| [Weekly timesheet upload](docs/runbook-weekly-timesheet.md) | A filled-in example for a 5-column file. |

## Results

| Proof | Number |
|---|---|
| Tests | 261, run three times in a row with no failure |
| Problems built into the example files | 10 in the parts file, 5 in the timesheet file, reported exactly and no others |
| Generated pages checked in CI | 2, by `npm run docs:check` |

## License

MIT
