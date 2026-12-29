[![ap-controls: match the order, the receipt and the invoice, and hold the vendor who is not covered](docs/banner.svg)](docs/banner.svg)

# ap-controls

Two read-only checks for the accounts payable desk, run on plain CSV files. The three-way match lines up purchase order lines, receipts and invoice lines by PO number and line, and sorts every invoice line into matched, partial or exception, with the reason in words and the amounts in cents. The vendor compliance gate reads the vendor list and an as-of date and says who must be held from payment and why. Run together, they also say which invoice lines would pay a held vendor. It is for finance operations, accounts payable and anyone who has to answer "is it safe to pay this?".

**Overview:** before an invoice is paid, someone should be able to say three things agree: what was ordered, what arrived and what the vendor billed. And the vendor should have valid insurance or a waiver. These checks do that by comparing files and never change them. A tolerance setting (set in a small JSON file, 0 by default) decides how much difference still counts as equal, and the answer is the same every time because money is whole cents and the as-of date is given, never guessed from the clock.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the demo: the first exceptions of the three-way match, the 6 vendors held from payment, and the one payment that would go to a held vendor](docs/console.svg)](docs/console.svg)

*The demo on a mock company, Harbourline Supply Co.: 20 matched, 2 partial and 7 exceptions in 29 lines, 6 of 12 vendors held, and 1 invoice line that would pay a held vendor. The 16 problems are built in on purpose and listed in `examples/seeded-problems.json`; the checks find all of them.*

## Installation

```bash
cd packages/ap-controls && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. Only `@types/node` is installed, for type checking.

## Quick Start

Three CSV files for the match, one for the vendors, and a date.

```bash
npm run demo          # makes the sample files, runs the combined check; exits 1 on purpose because it finds the built-in problems
# or on your own files:
node src/cli.ts check --po purchase-orders.csv --receipts receipts.csv --invoices invoices.csv --vendors vendors.csv --as-of 2026-03-31
```

```json
{ "quantity_tolerance": 1, "price_tolerance_cents": 2, "expiry_warning_days": 30 }
```

The JSON above is a settings file for `--config`. Leave it out and both tolerances are 0.

## At A Glance

- Three-way match on PO number and line: purchase order lines, receipts and invoice lines in, three lists out (matched, partial, exception).
- 11 exception reasons, each in plain words with the amounts: invoiced but not received, price over or under, quantity over ordered, invoiced more than received, received more than ordered, duplicate invoice, no PO line, unit mismatch, closed PO line, wrong vendor and a receipt with no PO line.
- Partial means the books are not wrong yet: received less than ordered with the invoice covering only what arrived, or received and not yet invoiced.
- Quantity and price tolerances. Exactly at the tolerance is a match; one cent or one unit over is an exception.
- Vendor gate: holds a vendor whose insurance has expired, ends within the warning window (30 days by default), is blank or is not a real date. An approved waiver covers an expired or expiring date, but never a blank or unreadable one. A vendor already flagged on hold stays held.
- Combined mode flags every invoice line that would pay a held vendor, or a vendor that is not on the list.
- Money is whole cents and quantities are whole units, so there is no float error. A price with a third decimal, a sign or a currency symbol is refused.
- Reads files as they come: a byte order mark, CRLF or LF, quoted commas, blank lines, columns in any order.
- Console tables, `--json` for other tools, and `--out <folder>` for CSV files and `report.json`.
- Read only: it never changes an input file and writes nothing unless `--out` is given. Spreadsheet formulas in names are defused in the CSV files it writes.
- Exit code 0 when clean, 1 when exceptions or holds are found, 2 when the input is bad. An empty file, a missing column or a bad number stops the run and never looks like a clean one.
- Everything is mock: the company, vendors, parts and amounts. A generator builds the sample files with 16 built-in problems and 4 boundary cases that must stay clean.
- Total tests: 577, including one that checks the checks find exactly the built-in problems and nothing else, for five different seeds.

## Features

### The Three-Way Match

| Result | Meaning |
|---|---|
| MATCHED | Ordered, received and invoiced agree, inside the tolerances. |
| PARTIAL | Nothing is wrong yet: received less than ordered with the invoice covering only what arrived, an invoice for less than was received, or a received line with no invoice yet. |
| EXCEPTION | Something must be looked at before paying. Every reason is listed. |

| Exception | Built into the demo |
|---|---|
| Invoiced but not received | 1 line |
| Price over the tolerance (one cent past it) | 1 line |
| Quantity over ordered | 1 line |
| Duplicate invoice number | 1 line |
| Invoice with no PO line | 1 line |
| Unit mismatch (each against boxes) | 1 line |
| Closed PO line | 1 line |

Two partial lines are built in as well: 25 of 40 received with the invoice covering those 25, and a fully received line never invoiced.

### The Vendor Compliance Gate

| Hold reason | Built into the demo |
|---|---|
| Insurance expired and no waiver | 1 vendor |
| Insurance expires exactly on the as-of date | 1 vendor |
| Insurance expiry date blank | 1 vendor |
| Insurance expired and the waiver is only pending | 1 vendor |
| Already flagged on hold | 1 vendor |
| Insurance expires in exactly 30 days (the warning window) | 1 vendor |

An approved waiver covers expired or expiring insurance. A pending, expired or missing waiver does not, and nothing covers a blank or unreadable date: missing data cannot be waived.

### Combined

`check` runs both and adds one list: invoice lines whose vendor is held. In the demo, 1 clean three-way match is for a vendor whose insurance expired 12 days before the as-of date, so the payment is flagged.

### Boundary Cases That Must Stay Clean

| Case | Result |
|---|---|
| Price exactly 2 cents over, with a 2 cent tolerance | Matched |
| Invoiced 1 more than ordered, with a tolerance of 1 | Matched |
| Insurance expires in 31 days, one day outside the window | Not held |
| Insurance expired but an approved waiver covers it | Not held |

### Stay Safe

| Default | Why |
|---|---|
| Input files are only read | A checker that edits the books cannot be trusted to audit them. |
| Nothing is written without `--out` | Running it on a shared drive leaves no trace. |
| A bad file stops the whole run with exit 2 | A half-read file would look like a clean one. |
| The as-of date is required | Today's date would make the same files give different answers on different days. |
| Formulas in written CSV files are defused | A vendor name that starts with `=` never runs when the file is opened. |

## Results

| Proof | Number |
|---|---|
| Tests | Total tests: 577, run three times in a row with no failure |
| Built-in problems found | 16 of 16, and 0 extra, for the default seed and 4 other seeds |
| Boundary cases kept clean | 4 of 4 |
| Deliberate breaks | 50 bugs put in one at a time; all 50 made tests fail at once (see the technical guide) |

## License

MIT
