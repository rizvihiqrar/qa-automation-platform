# schema-docs: technical guide

[← Back to overview](README.md)

**Contents:** [How It Works](#how-it-works) · [What It Reads](#what-it-reads) · [The Dictionary Layout](#the-dictionary-layout) · [Descriptions And Masking](#descriptions-and-masking) · [The Docs-Up-To-Date Check](#the-docs-up-to-date-check) · [The Lint Rules](#the-lint-rules) · [The Page](#the-page) · [The Made-Up Sample](#the-made-up-sample) · [Output](#output) · [Exit Codes](#exit-codes) · [Configuration](#configuration) · [CI Integration](#ci-integration) · [Limits](#limits) · [What It Does Not Do](#what-it-does-not-do) · [Troubleshooting](#troubleshooting) · [Deliberate Breaks](#deliberate-breaks) · [Development](#development)

## How It Works

| File | Job |
|---|---|
| `src/text.ts` | Escapes text for Markdown cells and HTML, shows control characters as escapes, cuts long text by whole characters, and sorts names in binary order. |
| `src/meta.ts` | Opens the file read-only (after checking the header) and reads the catalogue with the built-in `pragma_table_list`, `pragma_table_xinfo`, `pragma_foreign_key_list`, `pragma_index_list` and `pragma_index_xinfo`. Also reads sample rows: text is cut and blobs measured inside SQLite, and masked columns are not selected at all. |
| `src/config.ts` | The settings file and the descriptions file, with strict checks and no inherited names. |
| `src/dictionary.ts` | Joins the catalogue, the descriptions, the mask list and the samples into one plain model, and counts what needs a description. |
| `src/markdown.ts` | Draws the model as one Markdown file. |
| `src/html.ts` | Draws the same model as one self-contained page. |
| `src/lint.ts` | The 7 lint rules. |
| `src/check.ts` | Compares two dictionaries and names the difference table by table. |
| `src/generate.ts`, `src/rng.ts` | The made-up sample: schema, rows from a fixed seed, descriptions, settings and the stale dictionary. |
| `src/cli.ts` | `schema-docs generate`, `check`, `lint` and `sample`. `execute(argv)` returns the exit code and text, so tests call it without a process. |
| `src/demo.ts` | `npm run demo`: build the sample, generate, check, lint, and check the stale copy. |
| `examples/sample/` | The settings, the descriptions, the dictionary, the page and the stale dictionary the sample makes for the default seed, checked in. The database itself is not checked in; a test builds it again and compares the files byte for byte. |
| `examples/seeded-problems.json` | The seeded lint problems and stale differences, and the boundary cases the rules must leave alone. A test fails if the checks find anything else. |

The order of a run: read and validate the settings and the descriptions (any problem stops the run with exit 2), open the database read-only, read the catalogue, read the sample rows (masking as it goes), build the model, then draw, compare or lint.

## What It Reads

| Kind | Read from | Notes |
|---|---|---|
| Tables and views | `pragma_table_list` for the main schema | Internal `sqlite_` tables and shadow tables are left out. Names sort in binary order, so the same database gives the same file on every machine. |
| Columns | `pragma_table_xinfo` | The declared type (blank is shown as `(none)`), NOT NULL, the default as written, the position in the primary key, and whether the column is generated. Hidden columns of virtual tables are left out. |
| Foreign keys | `pragma_foreign_key_list` | A composite key is one entry with several columns. A key with no target columns shows the primary key of the target. A key to a table that is not there is marked "table is missing". |
| Indexes | `pragma_index_list` and `pragma_index_xinfo` | Plain, unique constraint and primary key, with partial marked. An expression in an index shows as `<expression>`. |
| WITHOUT ROWID and STRICT | `pragma_table_list` | Shown in the Kind line. |

Every catalogue query binds the table name as a value. No name is ever put into SQL text, except that sample rows quote the name from the catalogue by doubling any double quote.

## The Dictionary Layout

```text
# Data Dictionary: <title>
## Overview         counts, the Needs A Description counts, one row per table
## Relationships    one bullet per foreign key, then the plain-text diagram
## Tables
### <table>         Description, Kind, Primary Key, Masked In Samples
#### Columns        Column, Type, Required, Default, Key, Description
#### Foreign Keys   Columns, References, On Update, On Delete
#### Indexes        Name, Kind, Unique, Columns, Partial
#### Sample Rows    the first rows, and a note about the cut and the mask
```

The file is LF only and has no date and no row count, so it only changes when the structure, a description or (with samples on) the first rows change. Use `--samples 0` or `"sample_rows": 0` for a structure-only dictionary that does not change when data does. Text from the database goes through one escaping function: a pipe, a newline, a backtick, a tag, an asterisk and a link bracket cannot change the layout. A value that is NULL shows as `*NULL*`; a blob shows its size; an integer keeps every digit; a real keeps its decimal point.

## Descriptions And Masking

`descriptions.json` has one entry per table or view, with an optional `description` and an optional `columns` object. A description must be one line of up to 300 characters; a blank one is refused, not treated as missing. Names are kept in a `Map`, so a table called `constructor` or `__proto__` is only a name. Table and column names are matched with the letters A to Z folded to lower case, as SQLite does, so `Customers` in the file describes `customers` in the database; a stale entry is still reported in the name as written. Two entries that differ only in case (`Orders` and `orders`) are refused with exit 2.

A mask entry is a column name (any table) or `table.column`, compared without regard to letter case. Masking happens in `readSamples`, as each row is read, so the real value is never in the model. A masked column also hides a literal default. The lint reports a column whose name has a sensitive word (`email`, `phone`, `mobile`, `telephone`, `birth`, `birthday`, `birthdate`, `dob`, `ssn`, `sin`, `passport`) as a whole word that is not on the mask list; `telephony_notes` and `basin` are not reported.

## The Docs-Up-To-Date Check

`schema-docs check --db <file> --out <folder>` regenerates the dictionary (and the page, unless `--no-html`) in memory and compares it with the files in the folder. Equality is on bytes after dropping the carriage return of each CRLF pair, so the check forgives only the line ending. Nothing else is forgiven: not a trailing space, not a missing final newline, not a byte order mark.

When the Markdown differs, the old and new text are split into blocks (one per heading, with fenced diagram text kept whole) and compared:

| Difference | Reported as |
|---|---|
| A table only in the database | `table X is in the database but not in the checked-in file` |
| A table only in the file | `table X is in the checked-in file but not in the database` |
| A column, index or foreign key only on one side | added or removed, with its name |
| One column removed and one added with every other cell equal | `column a was renamed b` |
| A row that differs | `changed`, with each cell as `Type: TEXT -> REAL` |
| A description that went missing or appeared | the hint `[description now missing]` or `[description added]` |
| Sample rows that differ | one difference per table, `Sample Rows` |
| Counts, relationships or the title | one difference each, named `Overview`, `Relationships` or `Title` |

If the bytes differ in a way the block compare does not model, the check still exits 1 and says the line of the first difference. The page is compared as bytes only, with the first different line. The sample: 5 stale differences are listed in `examples/seeded-problems.json`, each with the key the check prints.

## The Lint Rules

| Rule | Meaning |
|---|---|
| `no-primary-key` | A table (not a view) with no column in a primary key. |
| `foreign-key-without-index` | No index or primary key whose first columns are the foreign key columns, in any order. A partial index does not count. |
| `foreign-key-to-missing-table` | The target table is not in the database. SQLite allows this when foreign keys are not enforced. |
| `undocumented-table` | A table or view with no description. |
| `undocumented-column` | A column with no description. |
| `unmasked-sensitive-column` | A sensitive-looking name that is not on the mask list. |
| `stale-description` | The descriptions file names a table or column that is not in the database. |

Each finding has a `rule`, a `key` (`table`, `table.column` or `table.col1,col2`), the `table`, the `column` and a sentence.

## The Page

One file, no script, no `link`, no `img`, no web address. A content security policy of `default-src 'none'; style-src 'unsafe-inline'` backs that up. Light and dark follow `prefers-color-scheme`. Jump links are at least 44 pixels high and wide. Tables that overflow are focusable regions with a name. The Needs A Description label is words in a dashed box. Every value is escaped, and a control character shows as an escape such as `\n`.

## The Made-Up Sample

The invented Spokeline Cycle Works is a bike repair shop: 12 tables and 1 view, 55 columns, 11 foreign keys and 15 indexes, all from a fixed seed. It includes a composite primary key, a composite foreign key, a self-referencing foreign key, a WITHOUT ROWID and STRICT table, a view, a long note that is cut in the samples, and NULLs. Descriptions have 13 entries. The 11 lint problems and 5 stale differences, and 7 boundary cases, are in `examples/seeded-problems.json`. Seven boundary cases look like problems and must not be reported:

- the order line foreign key covered by the first column of its primary key;
- a two-column foreign key covered by a two-column index;
- a self-referencing key that has an index;
- a composite primary key and a WITHOUT ROWID table, neither of which lacks one;
- a view, which is not asked for a primary key;
- the email column, which is masked.

The seeded lint problems are: 1 table with no primary key (`audit_log`), 1 foreign key with no index (`repair_orders.bike_id`), 1 foreign key to a missing table (`loyalty_cards.tier_id`), 1 undocumented table, 4 undocumented columns, 2 sensitive columns the mask list forgot (`customers.phone`, `mechanics.birthday`) and 1 description of a dropped column (`bikes.colour_code`). The stale dictionary is the good one with 5 edits: a missing table, a renamed column, a changed type, a dropped index and a description that is no longer in the descriptions file. Together: 11 lint problems and 5 stale differences, and 7 boundary cases.

## Output

The four commands are `schema-docs generate`, `schema-docs check`, `schema-docs lint` and `schema-docs sample`.

| Command | Writes | Prints |
|---|---|---|
| `generate` | `data-dictionary.md` and `data-dictionary.html` in `--out` (the page is skipped with `--no-html`) | What it wrote and the counts, or the whole model with `--json` |
| `check` | Nothing | Up to date, or each difference; `--json` has `ok`, `files`, `difference_count` and `differences` |
| `lint` | Nothing | Findings by rule; `--json` has `ok`, `finding_count`, `by_rule` and `findings` |
| `sample` | The database, settings, descriptions, both dictionaries and the stale dictionary in `--out` | What it wrote |

## Exit Codes

| Code | Meaning |
|---|---|
| 0 | Nothing to report: the dictionary is up to date, or lint found nothing, or the files were written. |
| 1 | Problems found: lint findings, or the dictionary is out of date or missing. |
| 2 | Bad input: an unknown flag or command, a missing or unreadable file, a file that is not a SQLite database, a refused settings or descriptions file, or an operating system error such as a locked database or a folder that cannot be written. Nothing is printed on stdout. |

## Configuration

| Setting | Default | Meaning |
|---|---|---|
| `mask` | none | Column names to show as `***`: `email` or `customers.email`. |
| `sample_rows` | 3 | Rows per table in the samples, 0 to 50. 0 leaves the samples out. |
| `max_cell_length` | 40 | Characters kept of a text value, 5 to 500. |

An unknown setting is refused. Flags: `--db`, `--out`, `--config`, `--descriptions`, `--samples` (overrides `sample_rows`), `--title` (defaults to the file name without its extension), `--no-html`, `--json`; for `sample`, `--seed` and `--force`. An unknown flag, a flag given twice or a flag with no value at the end exits 2. A value may start with two dashes, so `--title "--draft"` works. `sample` refuses to run, and names the file, if any file it would write already exists (the database, `descriptions.json`, `schema-docs.json`, the two dictionaries or the stale one), so `--out .` cannot replace your own `descriptions.json`; `--force` replaces them.

## CI Integration

The package runs in the platform workflow with this matrix row:

```yaml
- { package: schema-docs, browsers: false, command: npm test }
```

To keep a real dictionary honest, add a step that runs `schema-docs check` against the database a build creates, using the same options that wrote the dictionary:

```bash
node src/cli.ts check --db build/app.db --descriptions docs/descriptions.json --config docs/schema-docs.json --out docs
```

Checked-in generated files are compared on bytes, and git on Windows can turn LF into CRLF. This package's `.gitattributes` marks the sample files `-text`, and the check forgives a CRLF copy anyway, so a Windows checkout does not fail on Linux.

## Limits

- SQLite only. A different database needs a different reader for `src/meta.ts`.
- The main schema only; attached databases and temporary tables are not read.
- Descriptions are matched the way SQLite matches names: the letters A to Z are not case-sensitive, so `Customers` describes `customers`. Two entries that differ only in case are refused. A renamed table needs its description renamed.
- The check cannot tell a rename from a remove plus an add, except for a column whose other cells are all equal.
- A text sample is cut by characters, not by display width.
- The sensitive-word list is short and English. It is a prompt to look, not a privacy guarantee: masking is the mask list only.

## What It Does Not Do

- It does not write to the database, run user SQL or read anything but the catalogue and the first rows.
- It does not guess descriptions.
- It does not count rows, so the dictionary does not change when data is added.
- It does not run in a browser, and the page has no search.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `is not a SQLite database file` | The path is a file that is not SQLite | Check the path. A file of zero bytes is fine: SQLite treats it as an empty database, and the dictionary says it has no tables or views. |
| `database is locked` and exit 2 | A writer holds an exclusive lock | Run it when the writer is done, or against a copy. |
| The check says the title changed | `generate` and `check` used different `--title` values | Use the same options for both. |
| Every sample row shows as changed | The data changed | Use `--samples 0` for a structure-only dictionary. |
| The check passes locally and fails in CI | Line endings | Mark the checked-in dictionary `-text` in `.gitattributes`. |
| `unknown setting` | A typo in the settings file | The message lists the known settings. |

## Deliberate Breaks

58 bugs were put in one at a time (41, then 17 more after a review round), each run against the whole suite, then put back. 55 made tests fail at once. Three survived: one was a change that did not change behaviour (a primary key test on position 1, which every composite key has), so it was replaced by two real breaks; two showed real gaps (a description matched by a lower-cased table name, and a stale-column check by exact case), so tests were added. All of those are now caught.

| Rule | Bug put in | Caught by |
|---|---|---|
| Read-only | Opened with `readOnly: false` | The write-fails tests and the byte-for-byte file test |
| Masking | Masking switched off in sample rows | The mask tests and every CLI test that looks for the raw value |
| Masking | The default of a masked column shown | The default-value mask test |
| Escaping | Pipe not escaped in a Markdown cell | The hostile-value tests |
| Escaping | Less-than not escaped in HTML | The hostile-name tests |
| Escaping | Quotes in an identifier not doubled | The quoted-name tests |
| Escaping | Diagram fence not made longer than backtick runs | The fence test |
| Truncation | Off by one at the limit | The limit tests |
| Check | A lone carriage return forgiven | The line-ending tests |
| Check | A trailing space forgiven | The line-ending tests |
| Check | Rename detection off | The rename test |
| Check | Missing-description hint off | The hint test |
| Check | Sample row changes ignored | The sample-row difference test |
| Check | The first different line misses an added line | The line-number test |
| Lint | A foreign key index may start at any column | The second-column test |
| Lint | A partial index counts as cover | The partial-index test |
| Lint | Missing-table rule inverted | The seeded-problem test |
| Lint | Mask list ignored | The mask-list test |
| Lint | Stale column description not found | The stale-description test |
| Lint | Views asked for a primary key; every table flagged | The view and WITHOUT ROWID tests |
| Lint | phone removed from the sensitive words | The sensitive-name test |
| Descriptions | Matched by lower-cased table name (survived, 2 tests added) | The exact-name tests |
| Config | An unknown setting accepted; the sample_rows limit raised; a blank description accepted | The refusal tests |
| Values | Big integers lose digits; a real loses its decimal point | The value tests |
| Order | Locale-dependent table order | The binary order test |
| Keys | An implicit foreign key target not resolved | The foreign key test |
| Command line | Check exits 0 when out of date; unknown flags ignored; operating system errors not wrapped | The exit code tests |
| Page | Status role, content security policy, 44 pixel targets and the dashed border each removed | The page tests |
| Sample | Foreign keys enforced; one stale edit skipped; sample LIMIT off by one | The sample tests |
| Markdown | Composite key position hidden; Required always No | The Markdown and check tests |
| Sample command | Checks only for the database file; ignores existing files | The tests that put your own `descriptions.json` or dictionary in the folder, including `--out .` in a real process |
| Flags | A value that starts with two dashes refused again | The `--title "--draft"` tests |
| Descriptions | Tables or columns matched by exact case; two entries differing only in case accepted; folding wider than SQLite | The letter-case tests in lint, config and the dictionary |
| Descriptions | The stale-column check by exact case (survived, 1 test added) | The Email versus email stale test |
| Empty file | A zero-byte file refused again | The empty database tests |
| Samples | Text cut in bytes instead of characters; text or blob copied whole; a masked column selected; text not cut after decoding | The wide-character, large value and statement tests |

## Development

```bash
cd packages/schema-docs
npm ci
npm test          # Total tests: 716
node ../../node_modules/typescript/bin/tsc -p .
npm run demo
```

The tests are plain `node:test` files in `test/`. `docs.test.ts` checks this guide and the README against the code, including the number above.

Total tests: 716
