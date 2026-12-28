# import-checks: technical guide

[← Back to overview](README.md)

**Contents:** [How the checker works](#how-the-checker-works) · [Spec reference](#spec-reference) · [How each rule decides](#how-each-rule-decides) · [Reading the file](#reading-the-file) · [Report format](#report-format) · [Exit codes](#exit-codes) · [Docs from specs](#docs-from-specs) · [Runbooks](#runbooks) · [Configuration](#configuration) · [CI integration](#ci-integration) · [Limits](#limits) · [What it does not do](#what-it-does-not-do) · [Troubleshooting](#troubleshooting) · [Development](#development)

## How The Checker Works

| File | Job |
|---|---|
| `src/spec.ts` | Loads a YAML or JSON spec into one shape and refuses anything it does not understand. |
| `src/delimited.ts` | Reads tab- or comma-delimited text into records with their line numbers. Never throws. |
| `src/validate.ts` | Applies the rules to each row and returns every problem in file order. |
| `src/messages.ts` | Every sentence the checker can print. The docs generator uses the same functions. |
| `src/report.ts` | The Row, Data and Problem table and the JSON report. |
| `src/cli.ts` | `import-check`: arguments, exit codes, `--scan-only`. |
| `src/docs.ts`, `src/docs-cli.ts` | `import-docs`: the pages and the docs check. |

The check reads the whole file as text, splits it into records, compares the header with the spec, then walks the rows once. A row with the wrong number of columns is reported and not checked cell by cell. Every other row gets every rule on every column, so one pass lists all the problems, not just the first.

## Spec Reference

```yaml
name: Parts Charged To A Work Order     # required
description: One line for each part.    # optional, shown on the generated page
delimiter: tab                          # optional: tab (default) or comma. Used for the sample line, and for an import file whose extension is not .tsv, .txt or .csv
columns:                                # required, 1 to 100 columns, in file order
  - name: order number                  # required, must match the header line, no repeats
    label: J or W                       # optional, shown beside the name on the page
    description: Plain words.           # optional, shown on the page
    required: true                      # default false
    maxLength: 12                       # whole number, 1 or more
    type: integer                       # text (default), number, integer or date
    min: 1                              # number and integer only
    max: 999999                         # number and integer only; min may not exceed max
    notZero: true                       # number and integer only
    dateFormat: YYYYMMDD                # date only; default YYYY-MM-DD
    oneOf: [J, W]                       # non-empty list, matched as text
    lookup: { file: ../lookups/codes.csv, column: code }   # path relative to the spec file
    unique: true                        # no repeats in the file
    example: "100261"                   # used for the sample line on the generated page
```

A spec is refused, with every problem listed, for: a missing name or no columns; a column with no name; two columns with the same name; an unknown key (a typo such as `maxLenght` is an error, not a silent no-op); an unknown type; `min` greater than `max`; `min`, `max` or `notZero` on a text or date column; a `dateFormat` that is not the three tokens `YYYY`, `MM` and `DD` once each (with an optional `-`, `/` or `.` between them); `dateFormat` on a column that is not a date; an empty `oneOf`; a `lookup` without both a file and a column; more than 100 columns. A header line that differs from the column names, in names or order, stops the check too.

In YAML, `Y`, `N`, `yes` and `no` are text, not true and false (YAML 1.2 rules), so `oneOf: [Y, N]` works as written. JSON specs are read as they are.

## How Each Rule Decides

Values are trimmed of spaces at both ends before any rule runs. A value that is empty after trimming is "empty".

| Rule | Decision | Problem sentence |
|---|---|---|
| required | Empty fails. | `Column "x" is required but is empty.` |
| maxLength | Length of the trimmed value greater than the limit fails. Equal passes. | `Column "x" is longer than N characters.` |
| number | Matches an optional sign, digits, an optional point and digits (or a leading point and digits), and is finite. | `Column "x" must be a number.` |
| integer | Optional sign and digits only. `7.0` fails. | `Column "x" must be a whole number.` |
| min, max | Compared as numbers, inclusive. Skipped when the value is not a number. | `Column "x" must be at least N.` and `... at most N.` |
| date | Matches the layout exactly, then the month is 1 to 12 and the day fits the month, with the Gregorian leap year rule. | `Column "x" must be a real date written as YYYYMMDD.` |
| oneOf | Exact, case-sensitive match with a listed value. | `Column "x" must be one of: J, W.` |
| lookup | Exact, case-sensitive match with a value in the named column of the lookup file. | `Column "x" is not in the lookup file codes.csv (column code).` |
| notZero | Numeric value equal to zero (`0`, `0.0`, `-0`) fails. | `Column "x" must not be zero.` |
| unique | A value seen on an earlier row fails, and the sentence points at the first row. Empty values never count. | `Column "x" repeats the value on row N.` |
| row width | The record has a different number of columns from the spec. | `The row has N columns but the spec has M.` |
| quote | A quoted value is never closed. | `A quoted value is never closed, so the rest of the file was read as part of it.` |

An empty optional value is skipped by every rule except `required`. One value can break more than one rule, for example `0` in a column with `min: 10` and `notZero`; both are listed, in the order of the table above.

## Reading The File

- The delimiter is chosen in this order: `--delimiter tab|comma|<one character>`; then the extension (`.tsv` and `.txt` are tabs, `.csv` is commas); then the spec's `delimiter` (default tab). A known extension wins over the spec.
- A lookup file must end in `.csv`, `.tsv` or `.txt`; any other extension is a spec problem (exit 2) naming the column and the file.
- A byte order mark at the start is dropped. CRLF, LF and a lone CR all end a line.
- A quote starts a quoted value only at the start of a value. Inside quotes, `""` is one quote, and the delimiter and line breaks are part of the value. A quote in the middle of a value is an ordinary character.
- A line with nothing on it, or only spaces, is skipped. It still counts in the line numbers, so the Row column always matches a text editor.
- A record that starts on line N reports row N, even if a quoted value runs onto later lines.

## Report Format

The console table has three columns:

| Column | Holds |
|---|---|
| Row | The line number in the file, header = line 1. |
| Data | The offending value, with control characters shown as spaces, cut to 30 characters ending in `…`, or `(empty)` when blank. For a row-width problem, the whole row. |
| Problem | One plain sentence naming the column and the rule. |

The table is followed by `Checked N rows against "name": M problems.`, one line for each rule that fired, and, when `--max-errors` hid some, `Showing the first 200 of 350 problems; 150 hidden. Use --max-errors to see more.`

`--json <file>` writes the full report; `--max-errors` only shortens the console table.

```json
{
  "file": "examples/data/parts-charged.problems.tsv",
  "spec": "Parts Charged To A Work Order",
  "rows": 25,
  "errors": [
    { "row": 4, "column": "part", "value": "", "rule": "required", "problem": "Column \"part\" is required but is empty." }
  ],
  "summary": { "rows": 25, "errors": 10, "byRule": { "required": 1, "maxLength": 1 } }
}
```

`column` is an empty string for row-width and quote problems. `byRule` lists only the rules that fired, in a fixed order.

## Exit Codes

| Code | Meaning |
|---|---|
| 0 | The file was checked and has no problems. |
| 1 | The file was checked and has problems. |
| 2 | The check could not run: bad options, unreadable file, bad spec, missing lookup file, header that does not match the spec, more than 50,000 rows, empty file, `--json` that cannot be written, `--json` pointing at the import file, the spec file or a lookup file (it would overwrite it; nothing is written), or `--scan-only` together with `--json`. |

`import-docs` uses the same three: 0 written or up to date, 1 `--check` found differences, 2 could not run.

## Docs From Specs

`import-docs <spec-file-or-folder> --out <folder>` writes one page for each spec, named after the spec file (`parts-charged.yaml` gives `parts-charged.md`). A folder holds every `.yaml`, `.yml` and `.json` file in it, sorted by name. Each page has:

1. The title, the description and a line saying the page is generated.
2. A column table: Column, Required, Type, Limits and rules.
3. A sample line, built from each column's `example`, in the spec's delimiter.
4. A Common Errors table: for each column, the exact sentences `columnMessages` returns, which call the same functions the checker uses. The one place the page differs from a live run is `N` for the row number in the repeat sentence and for the width in the row-width sentence.

The output has no dates, a fixed order and LF line ends, so two runs give the same bytes. Before a page is written, its sample row is run through the same validator (values holding the delimiter, a quote or a line break are quoted, as a file would hold them). If an example fails its own column's rules, is not in its lookup file, or a required column has no example, `import-docs` stops with exit 2 and names the file, the column and the sentence, and writes nothing.

`--check` writes nothing. It compares each generated page with the file in `--out` (ignoring CRLF, which a Windows checkout can add) and reports each page that is missing, out of date (naming the first differing line, with what was expected and what was found) or has no spec. A `.md` file in the folder that no spec explains counts as extra; other file types are ignored. `npm run docs:check` runs it on `examples/specs` and `docs/columns`, and CI runs that after the tests.

## Runbooks

`docs/runbook-template.md` is the template: Purpose And When To Use It, The Layout, Safe First Run, Error Table, Rollback, Who To Call and a Sign-Off Checklist. The two worked examples follow the same headings in the same order. They name roles, never people, and link the generated column pages.

Tests tie the runbooks to the checker: each example links an existing generated page, shows a `--scan-only` command for its own sample file and spec, and has an Error Table of six rows whose quoted sentences are a fixed list in `test/examples.test.ts`. Each sentence must be one the checker prints on the example's problem file, so an error message that changes breaks the runbook test until the runbook is updated.

## Configuration

| Command or option | What it does |
|---|---|
| `import-check <file> --spec <spec>` | Check a file. |
| `--json <file>` | Also write the JSON report. Not with `--scan-only`. |
| `--scan-only` | Print the table and the summary, write nothing. |
| `--max-errors N` | Show at most N problems in the console table. Default 200. |
| `--delimiter tab\|comma\|C` | Override the delimiter. |
| `import-docs <specs> --out <folder>` | Write the column pages. |
| `import-docs ... --check` | Write nothing; exit 1 when the pages differ. |
| `npm run check -- ...` | `import-check` without installing the bin. |
| `npm run demo` | The scan-only check of the parts problem file (exits 1 on purpose). |
| `npm run docs`, `npm run docs:check` | Write, or check, `docs/columns`. |

## CI Integration

The package has a row in the test matrix of [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml):

```yaml
- { package: import-checks, browsers: false, command: npm test && npm run docs:check }
```

A generated page that is out of date with its spec fails the job. The package is also listed in `scripts/typecheck.mjs`, so strict type-checking covers `src` and `test`.

## Limits

| Limit | Value |
|---|---|
| Rows in an import file | 50,000 (more is a file error, exit 2) |
| Columns in a spec | 100 |
| Rows shown in the console | 200 by default, `--max-errors` to change |
| Text encoding | UTF-8 only |

The whole file is read into memory, which is fine at the row limit.

## What It Does Not Do

- It does not load, change or fix any file or system. It reads, and `--json` writes one report file you name.
- No rules across columns (a ship date after an order date) and no rules across rows other than repeats. A check like that is a new rule in `src/validate.ts`.
- No spreadsheet files (`.xlsx`), only delimited text. Save as CSV or tab-delimited first.
- Dates are checked for being real calendar dates in the layout, not for being in a sensible range.
- Numbers use a point for decimals. Thousands separators and currency signs are refused on purpose.
- Lookups are exact, case-sensitive matches against a file; there is no live system lookup.
- All data in the examples is invented, for a made-up business.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| Exit 2, "header line does not match" | The file's header differs from the spec's column names or order. | Fix the header, or the spec, so both list the same columns in the same order. |
| Every row has the wrong number of columns on a `.dat` file | An unknown extension uses the spec's `delimiter` (default tab). | Set `delimiter: comma` in the spec, or pass `--delimiter`. |
| Exit 2, "cannot read the lookup file" | The lookup path is relative to the spec file, not to where you run the command. | Fix the path in the spec. |
| Every row says the row has the wrong number of columns | Wrong delimiter, for example a CSV saved with semicolons. | Pass `--delimiter ;` or save the file again. |
| Dates fail after the file passed through a spreadsheet | The program turned `20260115` into a date value. | Format the column as text before saving, or write the file without the spreadsheet. |
| `docs:check` fails after a spec change | The pages were not regenerated. | Run `npm run docs` and commit the pages. |

## Development

```bash
cd packages/import-checks
npm ci
npm test                  # 261 tests, about 30 seconds (the CLI tests start real processes)
npm run docs:check
node ../../node_modules/typescript/bin/tsc -p tsconfig.json   # or: node scripts/typecheck.mjs at the repo root
```

Dependencies are pinned to exact versions (`yaml`, `@types/node`).
