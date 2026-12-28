# upload-audit: technical guide

[← Back to overview](README.md)

**Contents:** [How It Works](#how-it-works) · [The Made-Up Database](#the-made-up-database) · [How Each Check Decides](#how-each-check-decides) · [Safety Defaults](#safety-defaults) · [Query File Format](#query-file-format) · [Output Files](#output-files) · [The Dashboard](#the-dashboard) · [Exit Codes](#exit-codes) · [Configuration](#configuration) · [CI Integration](#ci-integration) · [Limits](#limits) · [What It Does Not Do](#what-it-does-not-do) · [Troubleshooting](#troubleshooting) · [Deliberate Breaks](#deliberate-breaks) · [Development](#development)

## How It Works

| File | Job |
|---|---|
| `sql/*.sql` | The 8 queries: 6 problem checks and 2 usage summaries. |
| `src/sqlfiles.ts` | Reads the header of each file and refuses anything that is not one reading statement. |
| `src/runner.ts` | Opens the database read-only, runs each query, writes the CSV files and `index.json`. |
| `src/csv.ts` | Writes CSV (and reads it back for the dashboard). |
| `src/report.ts` | The console table. |
| `src/dashboard.ts` | Builds the HTML page from the CSV files. |
| `src/generate.ts`, `src/schema.ts`, `src/rng.ts`, `src/dates.ts` | The made-up database, built from a fixed seed. |
| `src/cli.ts` | `upload-audit generate`, `run` and `dashboard`. `execute(argv)` returns the exit code and text, so tests call it without a process. |
| `src/demo.ts` | `npm run demo`: the three commands in order, into `output/`. |
| `examples/seeded-problems.json` | The 20 seeded problems of the default seed. A test fails if the generator and this file disagree. |

The order of a run: load and check every query file, open the database read-only, run each query, then write the files. The files are written only after every query has run, so a failed query leaves no half-written output.

## The Made-Up Database

Tasklane Field Services is invented, like every name, part and amount here. It is a small field-service company: it sends crews to customers and uploads what they did each evening. Money is whole cents. Times are local text, `YYYY-MM-DD HH:MM:SS`.

| Table | Holds |
|---|---|
| `customers` | 24 invented businesses in 4 invented towns. |
| `catalogue` | 10 parts with a baseline cost in cents (`part_code`, `baseline_cost_cents`). |
| `work_orders` | `work_date`, `status` (`open` or `closed`) and `closed_at`. A check constraint makes `closed_at` present exactly when the order is closed. |
| `uploads` | One file per working day: `file_name`, `uploaded_at`, the `rows` it says it holds, `uploaded_by`. |
| `upload_lines` | One line per part used: order, part, quantity, `amount_cents` (charged), `cost_cents`, `entered_at`. |
| `non_working_days` | Stat holidays inside the period (2026-02-16 and 2026-04-03). |
| `meta` | Company name, period and seed, so the dashboard can show them. |

The default seed (2026) builds 305 work orders, 65 uploads and 584 lines over the 68 working days from 2026-01-05 to 2026-04-10. The base data is made first with one random stream and the faults are applied afterwards with a second stream, so a clean database has the same orders as one with problems.

### The Seeded Problems

| Problem | How it is seeded | Count |
|---|---|---|
| Upload gap | The upload and its lines are removed for 2026-01-22, 2026-02-26 and 2026-03-19. The orders of those days stay. | 3 |
| Late entry | A line for a long-running open order is added 8 to 20 days after its work date, moved on to the next upload day (the demo ones are 9, 9, 19, 19 and 20 days late). | 5 |
| Duplicate line | A line is copied: 2 copies go into the next day's upload, 2 stay in the same upload. | 4 |
| Cost drift | `CAP-45` and `REF-R4` cost 25 percent more for every line in March. | 2 |
| Closed order charge | A part is added to a closed order on the first upload day after it closed (2 to 5 calendar days after the work date, so it is never also a late entry). | 4 |
| Row count mismatch | One upload says 2 rows more than it holds and one says 1 row fewer. | 2 |

`seeded-problems.json` names each one with the key the matching query puts in its first column. Every problem check returns that key as `ref`, which is how a test compares a query with the list.

## How Each Check Decides

| Check | Rule |
|---|---|
| `upload-gaps` | Builds every calendar day from the first to the last upload (a recursive query), drops Saturdays, Sundays and `non_working_days`, and returns the days that have no upload. The `ref` is the day. |
| `late-entries` | A line is late when the date it was entered is more than 5 calendar days after its order's `work_date`. The time of day is ignored, so exactly 5 days is on time. |
| `duplicate-lines` | Groups lines by order, part, quantity, `amount_cents`, `cost_cents` and `entered_at` to the second, and returns groups of 2 or more. The `ref` lists the line ids in order, such as `184,186`; the order comes from a window function, so it does not depend on how SQLite scans the table. A difference in any one field means it is not a duplicate. |
| `cost-drift` | For each part and month, the average unit cost (`cost_cents` divided by `qty`) is compared with the baseline. A month is flagged when the average is over 110 percent of the baseline (strictly over: exactly 10 percent is fine) and the part has at least 5 lines that month. The test is written as `avg * 100 > baseline * 110` so it does not depend on a decimal such as 1.1. |
| `closed-order-charges` | A line is flagged when `entered_at` is later than the order's `closed_at`, to the second. An open order has no `closed_at`, so it can never match. |
| `row-count-mismatch` | Counts the lines that arrived per upload and compares with `uploads.rows`. A difference either way is flagged, including an upload with no lines that says it has some. |
| `usage-by-day` (summary) | One row per working day: files, lines, amount and cost. A day with nothing is a row of zeros. The dashboard draws its bars from this. |
| `usage-by-uploader` (summary) | Files, lines and last upload per upload account. |

Thresholds (5 days, 10 percent, 5 lines) are written in the SQL, next to a `Limits` line in the header. Change them there.

## Safety Defaults

Four layers, so no one of them is the only guard:

1. **The text check.** Before anything runs, each file has its comments, strings and quoted names removed (so the word `DROP` inside a string or a comment is harmless, and a column called `"update"` is allowed). What is left must be exactly one statement that starts with `SELECT` or `WITH`, and must hold none of these words, in any case: `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `CREATE`, `ATTACH`, `DETACH`, `PRAGMA`, `VACUUM`, `REINDEX`, `ANALYZE`, `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`, `LOAD_EXTENSION`, and `REPLACE` unless it is followed by a bracket (the `replace()` function is fine). All of `PRAGMA` is refused, which is stricter than refusing only the ones that write. An unclosed comment or quote is refused too.
2. **All or nothing.** Every file in the folder is checked first and every problem is listed with its file name. One bad file means nothing runs and no output folder is created.
3. **The same check again at run time**, inside `runQuery`, so a caller that builds a query by hand does not skip it.
4. **A read-only connection**: `new DatabaseSync(path, { readOnly: true })`. Tests try 8 writes on that handle (insert, update, delete, drop table, create table, alter table, create index, pragma) and each fails; the file's SHA-256 is the same after, and running the whole pack leaves the folder holding only the database.

Also: a missing path is an error and is never created; a file that does not start with the SQLite header is refused; the CSV writer prefixes text that starts with `=`, `+`, `-`, `@` or a tab with an apostrophe so a spreadsheet never runs it (a number written as text, such as `-5`, is left alone, and the dashboard removes that apostrophe again when it reads the CSV back, only where the writer would have added it); query file names are limited to lower case letters, digits and single dashes, so they cannot point outside the folder.

## Query File Format

```sql
-- Title: Upload Gaps
-- Kind: problem
-- Finds: Working days between the first and the last upload that have no upload at all.
-- Why: A missing day means that day's work lines never reached the books.
-- Limits: Weekends and the days listed in non_working_days are skipped.
WITH RECURSIVE ...
SELECT day AS ref, day, ... ;
```

| Key | Needed | Meaning |
|---|---|---|
| `Title` | yes | Shown in the console and on the dashboard. Title Case. |
| `Kind` | yes | `problem` (rows are findings) or `summary` (rows are information). |
| `Finds` | yes | What the query finds. |
| `Why` | yes | Why it matters. |
| `Limits` | no | What it cannot see. |

A `problem` query must return `ref` as its first column, the key of what it found. Unknown header keys, a repeated key and a header line that is not `-- Key: value` are refused.

## Output Files

`upload-audit run --out <folder>` writes:

| File | Holds |
|---|---|
| `<query>.csv` | The columns and rows of one query. CRLF line ends, quotes doubled, a header row even when there are no findings. |
| `index.json` | Company, period and, for each query, its title, kind, text, columns and row count. The dashboard reads this. |

The dashboard checks every entry of the index (name, title, kind, columns) and that each CSV has the columns the index names, so a damaged or stale folder is reported with exit code 2 instead of crashing or being drawn.

## The Dashboard

`upload-audit dashboard --in <folder>` writes `dashboard.html` (about 28 KB for the demo) next to the CSV files, or where `--out` says.

| Part | Detail |
|---|---|
| Status line | `role="status"`: the number of queries, problems and checks with findings. The filter buttons update it, so a screen reader hears what is shown. |
| Problems By Type | One card per problem check, with the count and the words `Flagged` or `None found` (never colour alone). |
| Uploads Per Day | Inline SVG: one bar per working day, with a text tooltip. A day with no upload is a hatched, outlined stub. The months are labelled in text, a legend in words explains the two kinds of bar, the days with no upload are listed in a sentence under it, and the numbers are in a table inside a `details` element. |
| Flagged Rows | One section and table per check that found something. Buttons (made by the script, so the page still works without it) show one type at a time, with a check mark as well as a fill when pressed. |
| Usage By Uploader | The second summary as a table. |

The page has no web address in it, no `link`, `img`, `iframe` or `script src`, and the script makes no network call. Every value is escaped (`&`, `<`, `>`, `"`, `'`). Light and dark themes follow the system; text and background pairs are tested for a contrast of at least 4.5 in both. Buttons and the details summary are at least 44 pixels high; focus has a 3 pixel outline; `prefers-reduced-motion` switches off transitions. The font stack is `Roboto, "Segoe UI", system-ui, ...` with no web font to load.

The tests check this in the HTML text and run the filter script against a small fake page. They do not render it in a browser; a visual and axe pass in a real browser is not part of this package.

## Exit Codes

| Code | Meaning |
|---|---|
| 0 | `generate` and `dashboard` succeeded, or `run` found nothing. |
| 1 | `run` found at least one problem. |
| 2 | Bad options, a missing or unreadable database, a refused query file, an unknown `--only` name, `generate` over an existing file without `--force`, or a dashboard folder that has not been run. |

## Configuration

| Command or option | What it does |
|---|---|
| `generate --db <file>` | Builds the made-up database. Refuses an existing file unless `--force`. |
| `--seed <n>` | Another seed, 0 to 999999999. Default 2026. |
| `--clean` | No seeded problems. The seeded list is written as `[]`. |
| `--seeded <file>` | Where to write the seeded list. Default `seeded-problems.json` beside the database. |
| `run --db <file>` | Runs the pack. Required. |
| `--sql <folder>` | Another folder of queries. Default `sql/` in the package. |
| `--out <folder>` | Write the CSV files and `index.json` there. Without it nothing is written. |
| `--only a,b` | Run only these queries by name. An unknown name is an error. |
| `dashboard --in <folder>` | The folder `run --out` wrote. Required. |
| `--out <file>` | Where to write the page. Default `<folder>/dashboard.html`. |
| `npm run demo` | generate, run and dashboard into `output/` (git-ignored). Exits 1 on purpose. |

## CI Integration

```yaml
- { package: upload-audit, browsers: false, command: npm test }
```

The row is in the test matrix of [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml). The demo is not in CI because it exits 1 by design; the tests that check what it finds are. The package is also in `scripts/typecheck.mjs` and has a kind in `packages/ci-and-flaky-tooling/data/job-tags.json`.

## Limits

- `upload-gaps` cannot see a gap before the first upload or after the last one.
- `late-entries` counts calendar days, not working days.
- `duplicate-lines` flags two real lines that match to the second, and misses a copy that changed any field.
- `cost-drift` compares with the catalogue baseline, not with last month, and ignores a part with fewer than 5 lines in a month.
- `closed-order-charges` does not know about an order that was closed and then reopened.
- The seeded data has one upload per working day and orders that are all worked on one date. A real system with several uploads a day or multi-day jobs would need these checks adjusted.
- A query that returns many thousands of rows is all held in memory and written as one CSV.
- It audits one database file. It does not connect to a server.

## What It Does Not Do

- It does not fix anything. It reports.
- It does not copy any real system's tables, field names or messages. The schema is invented for this package.
- It does not email or alert. Run it from a schedule and read the exit code.
- All data is invented.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `Refused to run, nothing was executed` and a file name | A query file holds a write word, a second statement, or a bad header. | Fix the file named. The message says which rule it broke. |
| `... already exists. Use --force` | `generate` will not replace a file by accident. | Add `--force`, or pick another path. |
| `The database ... does not exist` | A wrong path. The runner never creates a database. | Build one with `generate`, or fix the path. |
| `... is not a SQLite database file` | The file is not SQLite. | Check what the file is. |
| `Run the queries first` | The dashboard folder has no `index.json`. | Run `upload-audit run --out <folder>` first. |
| `does not match index.json (different columns)` | The CSV files and the index are from different runs. | Run the queries again. |
| A column named `update` or `delete` is refused | Write words are refused anywhere outside quotes. | Quote the name: `"update"`. |
| A cell in a CSV starts with an apostrophe | A text value started with `=`, `+`, `-` or `@`. | Expected: it keeps a spreadsheet from running it as a formula. |

## Deliberate Breaks

Each bug below was put into the code on its own, the whole suite was run, and the code was put back. 43 of 45 failed at least one test straight away; the other 2 are explained under the table.

| Break | Tests that failed |
|---|---|
| Upload Gaps: holidays not skipped | 15 |
| Upload Gaps: Saturdays counted | 15 |
| Late Entries: limit moved by one day | 2 |
| Duplicate Lines: time entered left out of the match | 1 |
| Cost Drift: minimum of 5 lines dropped | 1 |
| Cost Drift: limit 10 percent became 5 | 3 |
| Cost Drift: quantity ignored | 11 |
| Closed Order Charges: same second counted | 1 |
| Row Count Mismatch: only extra rows found | 8 |
| Usage By Day: holidays included | 6 |
| Usage By Uploader: files counted as lines | 1 |
| Safety: `DELETE` removed from the write words | 5 |
| Safety: a second statement allowed | 1 |
| Safety: the start-word rule removed | 2 |
| Safety: strings no longer removed before the check | 6 |
| Safety: an unclosed comment allowed | 1 |
| Safety: one bad file no longer stops the folder | 6 |
| Safety: database opened with `readOnly: false` | 17 |
| Safety: no second check at run time | 1 |
| Safety: any file accepted as a database | 2 |
| Runner: a problem query need not start with `ref` | 1 |
| CSV: quotes not escaped | 1 |
| CSV: formulas starting with `@` not defused | 1 |
| Dashboard: `<` not escaped | 6 |
| Dashboard: `"` not escaped | 2 |
| Dashboard: empty days drawn like normal bars | 2 |
| Dashboard: `role="status"` removed | 2 |
| Dashboard: 44 pixel targets shrunk to 30 | 1 |
| CLI: `generate` overwrites without `--force` | 1 |
| CLI: exit 0 even with problems | 3 |
| Dashboard: formula apostrophe shown in tables | 4 |
| CSV: the guard reversal strips any apostrophe | 4 |
| Dashboard: index kind, columns or name not checked, or a null index | 1, 2, 3 and 1 |
| Dashboard: chart ticks repeat | 2 |
| Safety: `REPLACE` no longer refused | 3 |
| Safety: the `replace()` function refused | 2 |
| Duplicate Lines: ids listed in the wrong order | 5 |
| Duplicate Lines: each group repeated once per copy | 9 |
| Generator: gap days not made | 18 |
| Generator: drift too small to see | 9 |

The 2 that first passed: removing `PRAGMA` from the write words failed nothing, because the start-word rule also refuses it (a test now fixes the whole list, so the removal fails 1 test). Dropping the `status = 'closed'` test from Closed Order Charges changed nothing, because an open order has no `closed_at` and the comparison is then never true; that test was redundant, so it was removed from the query instead.

## Development

```bash
cd packages/upload-audit
npm ci
npm test            # 507 tests, about 5 seconds
npm run demo        # exits 1 on purpose
node ../../node_modules/typescript/bin/tsc -p tsconfig.json   # or: node scripts/typecheck.mjs at the repo root
```
