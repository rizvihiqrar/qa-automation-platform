[![schema-docs: a data dictionary written from the database, and a check that it is still up to date](docs/banner.svg)](docs/banner.svg)

# schema-docs

Reads a database without changing it and writes a data dictionary: every table and column with its type, keys, indexes and relationships, a few sample rows with private columns masked, and a one-line description for each table and column. A second command compares the checked-in dictionary with the database and says which table, column or index is out of date. A third lints the schema and its documentation. It is for whoever answers "what is in this table and what does that column mean?": support, training, finance operations and new developers.

**Overview:** a data dictionary is only useful while it is true. Most go stale the week after someone adds a column. This tool writes the dictionary from the database itself, so the structure is never typed by hand, and it fails a check when the checked-in copy no longer matches. People write only the part a database cannot know: what each table and column is for. Anything without a description is listed as Needs A Description and counted, so the gaps are visible.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the demo: the dictionary summary, the lint findings by rule, and the stale dictionary check](docs/console.svg)](docs/console.svg)

*The demo on a mock bike repair shop, Spokeline Cycle Works: 12 tables and 1 view, 55 columns, 11 foreign keys. The problems are built in on purpose and listed in `examples/seeded-problems.json`; the lint and the check find all of them.*

## Installation

```bash
cd packages/schema-docs && npm ci
```

Node 24 or later. The database is SQLite through `node:sqlite`, which is built into Node, so there is no native add-on to compile and no library to run it. Only `@types/node` is installed, for type checking.

## Quick Start

Build the mock database, write its dictionary, lint it, then check the stale copy.

```bash
npm run demo          # all of it; exits 1 on purpose because it finds the built-in problems
# or one at a time:
node src/cli.ts sample --out output/sample
node src/cli.ts generate --db output/sample/spokeline.db --config output/sample/schema-docs.json --descriptions output/sample/descriptions.json --title "Spokeline Cycle Works" --out output/docs
node src/cli.ts lint --db output/sample/spokeline.db --config output/sample/schema-docs.json --descriptions output/sample/descriptions.json --title "Spokeline Cycle Works"
node src/cli.ts check --db output/sample/spokeline.db --config output/sample/schema-docs.json --descriptions output/sample/descriptions.json --title "Spokeline Cycle Works" --out output/sample/stale --no-html
```

Open `output/docs/data-dictionary.html` in a browser for the page, or `data-dictionary.md` for the Markdown.

## At A Glance

- 4 commands: `generate`, `check`, `lint` and `sample`.
- Reads tables, views, columns, types, defaults, primary keys, foreign keys (also composite and self-referencing), indexes and unique constraints.
- Writes one Markdown file and one self-contained page, both with the same layout every time: no dates, no row counts, nothing that changes when the data changes.
- A plain-text diagram of the relationships, such as `orders -> customers`.
- Sample rows per table, 3 by default, with columns you name replaced by `***` before they are ever held in a report. Long text is cut at 40 characters and says so.
- Descriptions come from one small JSON file. Anything missing shows as Needs A Description and is counted.
- The docs-up-to-date check regenerates in memory and compares byte for byte. The only thing it forgives is the line ending.
- A difference is named: a renamed column, an added table, a removed index, a changed type, a description that is now missing.
- 7 lint rules: no primary key, foreign key without an index, foreign key to a missing table, undocumented table, undocumented column, a sensitive-looking column that is not masked, and a description of something that no longer exists.
- Opens the database read-only. A test shows `INSERT`, `UPDATE`, `DELETE`, `DROP`, `CREATE`, `ALTER`, `PRAGMA` and `VACUUM` all fail on that handle, and the file is byte for byte the same afterwards. It never runs SQL that a user wrote.
- Exit code 0 when clean, 1 when problems or stale docs are found, 2 when the input is bad. Every command can print `--json`.
- The page has light and dark themes, large targets, no script and no web address in it.
- Total tests: 716, including one per lint rule, one per metadata kind and one per built-in problem.

## Features

### The Dictionary

For each table or view: what it is for, its kind (table, view, without rowid, strict), its primary key, a column table (type, required, default, key, description), its foreign keys with their delete and update actions, its indexes (plain, unique, primary key, partial) and its sample rows. Names with spaces, quotes, pipes and accented letters are escaped, so one odd name cannot break a table or a heading.

### Descriptions And Masking

```json
{ "customers": { "description": "A person or household who uses the shop.", "columns": { "email": "The address used for repair-ready messages." } } }
```

```json
{ "mask": ["email", "customers.postal_code"], "sample_rows": 3, "max_cell_length": 40 }
```

A mask entry is a column name for every table, or `table.column` for one. A masked column shows `***` in the sample rows, in the page, in the JSON and in the default value column. Even a NULL shows `***`, so the dictionary does not hint at which people have no email.

### The Docs-Up-To-Date Check

```text
The dictionary in stale is out of date: 5 differences.
  table loyalty_cards is in the database but not in the checked-in file
  parts / Columns: column unit_cost changed (Type: TEXT -> REAL)
  repair_orders / Columns: column odometer was renamed odometer_km
```

Run `schema-docs check` in CI against the checked-in dictionary. If someone adds a column and forgets the dictionary, the build fails and says which column.

### The Lint

| Rule | Finds | Built into the demo |
|---|---|---|
| `no-primary-key` | A table whose rows cannot be told apart | 1 |
| `foreign-key-without-index` | A foreign key with no index that starts with its columns | 1 |
| `foreign-key-to-missing-table` | A foreign key to a table that is not there | 1 |
| `undocumented-table` | A table or view with no description | 1 |
| `undocumented-column` | A column with no description | 4 |
| `unmasked-sensitive-column` | A column named like an email, phone, birth date or similar that is not on the mask list | 2 |
| `stale-description` | A description of a table or column that no longer exists | 1 |

### The Page

One HTML file: a summary with `role="status"`, a linked table of contents, one section per table, and tables that scroll on a narrow screen. A missing description is a boxed label with words, not a colour. Everything from the database is escaped, and a content security policy blocks any script or web request.

### Stay Safe

| Default | Why |
|---|---|
| The database is opened with `readOnly: true` | A bug cannot write to it, whatever the code does. |
| Only the built-in catalogue tables are queried, with the table name as a bound value | No user SQL ever runs, and a table named `"; DROP TABLE x` is only a name. |
| Masked values are replaced as each row is read | They are never held in a report, so they cannot reach a file, a JSON report or an error. |
| Operating system errors are wrapped | A full disk or a locked file exits 2 with a sentence, never a stack trace. |
| The check compares bytes | A table the tool does not understand cannot hide a change. |

## Results

| Proof | Number |
|---|---|
| Tests | 716, run three times in a row with no failure |
| Built-in problems found | 11 schema and documentation problems and 5 stale differences are built in; all 16 found, 0 extra |
| The built-in demo | 12 tables and 1 view, 55 columns, 11 foreign keys; 4 columns and 1 table need a description |
| Lint findings in the demo | 11 lint findings in 7 of 7 rules |
| Stale check in the demo | 5 differences |
| Deliberate breaks | 58 bugs put in one at a time; 55 made tests fail at once, 3 needed a better test or a different bug (see the technical guide) |

## License

MIT
