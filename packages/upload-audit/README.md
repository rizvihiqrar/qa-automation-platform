[![upload-audit: read-only SQL checks for uploaded work, and a dashboard of how it is used](docs/banner.svg)](docs/banner.svg)

# upload-audit

A pack of 8 read-only SQL queries that audit the work lines a service company uploads each day, plus a runner that prints a table and writes one CSV per query, and a one-file dashboard made from those CSVs. It finds the days nothing arrived, lines typed in far too late, lines sent twice, parts whose cost has crept up, and charges added to orders that were already closed. It is for whoever has to trust a nightly upload: support, finance operations and anyone who answers "did the numbers get in, and are they right?".

**Overview:** an upload is a file of work lines that someone sends to the books every evening. When one goes missing or comes twice, nobody sees it until the invoices are wrong. These queries look at the database after the fact and say "Thursday 22 January has no upload" or "these two lines are the same line". They only read. The runner opens the database in read-only mode and refuses any query file that could change data.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the demo: the Late Entries table with 5 rows, the Upload Gaps table with 3 days, then the summary of 20 problems in 6 checks](docs/console.svg)](docs/console.svg)

*The demo on a mock company, Tasklane Field Services: 305 work orders and 584 uploaded lines over 68 working days. The 20 problems are built in on purpose and listed in `examples/seeded-problems.json`; the 6 checks find all of them.*

## Installation

```bash
cd packages/upload-audit && npm ci
```

Node 24 or later. The database is SQLite through `node:sqlite`, which is built into Node, so there is no native add-on to compile and no library to run it. Only `@types/node` is installed, for type checking.

## Quick Start

Build the mock database, run the pack, then make the dashboard.

```bash
npm run demo          # all three steps; exits 1 on purpose because it finds the built-in problems
# or one at a time:
node src/cli.ts generate --db output/tasklane.db
node src/cli.ts run --db output/tasklane.db --out output
node src/cli.ts dashboard --in output     # then open output/dashboard.html
```

## At A Glance

- 6 problem checks and 2 usage summaries, each one a `.sql` file with a header that says what it finds and why.
- Upload Gaps, Late Entries, Duplicate Lines, Cost Drift, Closed Order Charges and Row Count Mismatch.
- Opens the database read-only. A test shows `INSERT`, `UPDATE`, `DELETE`, `DROP`, `CREATE`, `ALTER` and `PRAGMA` all fail on that handle, and the file is byte for byte the same afterwards.
- Refuses to run a folder if any query file holds a write word, a second statement, or a missing header. Nothing runs and nothing is written.
- Prints one table per problem check and writes one CSV per query, with spreadsheet formulas defused.
- Exit code 0 when nothing is found, 1 when problems are found, 2 when the input is bad.
- The dashboard is one HTML file with no network, no library and no web address in it: light and dark themes, large targets, reduced motion respected, an SVG bar chart with text labels, and a table of every flagged row.
- The data comes from a fixed seed, so every run builds the same database. Turn the problems off and the same generator builds a clean one, where every check finds nothing.
- 507 tests, including one per query that checks it finds exactly the built-in problems and nothing on the clean database.

## Features

### The Checks

| Check | Finds | Built into the demo |
|---|---|---|
| Upload Gaps | A working day with no upload | 3 days |
| Late Entries | A line entered more than 5 days after the work date | 5 lines |
| Duplicate Lines | The same line twice (same order, part, quantity, amounts and time) | 4 pairs |
| Cost Drift | A part whose monthly average cost is over 10 percent above its baseline | 2 parts in March |
| Closed Order Charges | A line entered after its order was closed | 4 lines |
| Row Count Mismatch | An upload whose recorded row count is not what arrived | 2 uploads |

Each file in `sql/` starts with a header (`Title`, `Kind`, `Finds`, `Why`, `Limits`), so the reason for a check lives next to the query.

### Stay Safe

| Default | Why |
|---|---|
| The database is opened with `readOnly: true` | A query that slipped past the other checks still cannot write. |
| Only one `SELECT` or `WITH` statement per file | A second statement is how a harmless query hides a harmful one. |
| Write words are refused anywhere outside a comment or a string | `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `CREATE`, `ATTACH`, `PRAGMA` and 10 more. |
| One bad file stops the whole folder | A half-run pack would look like a clean one. |
| The output folder is the only place anything is written | The database is never touched. |

### The Dashboard

Counts per problem type, a per-day bars chart (solid bars for lines uploaded, hatched bars for a working day with no upload), the list of days with no upload in words, and a table of every flagged row with buttons to show one type at a time. It is made from the CSV files only, so it can be made anywhere the files are.

## Results

| Proof | Number |
|---|---|
| Tests | 507, run three times in a row with no failure |
| Built-in problems found | 20 of 20, and 0 extra, by the 6 problem checks |
| Findings on the clean database | 0 |
| Deliberate breaks | 45 bugs put in one at a time; 43 made tests fail at once, 2 needed a better test or a simpler query (see the technical guide) |

## License

MIT
