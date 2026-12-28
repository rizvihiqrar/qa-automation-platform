# ap-controls: technical guide

[← Back to overview](README.md)

**Contents:** [How It Works](#how-it-works) · [Input Files](#input-files) · [The Three-Way Match Rules](#the-three-way-match-rules) · [The Vendor Gate Rules](#the-vendor-gate-rules) · [The Combined Check](#the-combined-check) · [The Made-Up Sample](#the-made-up-sample) · [Output](#output) · [Exit Codes](#exit-codes) · [Configuration](#configuration) · [CI Integration](#ci-integration) · [Limits](#limits) · [What It Does Not Do](#what-it-does-not-do) · [Troubleshooting](#troubleshooting) · [Deliberate Breaks](#deliberate-breaks) · [Development](#development)

## How It Works

| File | Job |
|---|---|
| `src/csv.ts` | Reads CSV (byte order mark, CRLF or LF, quotes, blank lines) and writes it with spreadsheet formulas defused. |
| `src/money.ts` | Turns `12.50` into 1250 cents and a quantity into a whole number; refuses anything else. |
| `src/dates.ts` | Real `YYYY-MM-DD` dates only, and whole days between two of them, in UTC. |
| `src/config.ts` | The settings file: two tolerances and the warning window. |
| `src/inputs.ts` | Turns each CSV into typed rows and refuses a bad file with the file, row and column. |
| `src/match.ts` | The three-way match. |
| `src/vendors.ts` | The vendor compliance gate. |
| `src/check.ts` | Both together: invoice lines whose vendor is held. |
| `src/report.ts` | Console tables, the JSON report and the CSV files. The only module that writes, apart from the CLI creating folders for `generate`. |
| `src/generate.ts`, `src/rng.ts` | The made-up sample files, from a fixed seed. |
| `src/cli.ts` | `ap-controls match`, `vendors`, `check` and `generate`. `execute(argv)` returns the exit code and text, so tests call it without a process. |
| `src/demo.ts` | `npm run demo`: generate into `output/sample`, then run `check` and write `output/report`. |
| `examples/sample/` | The sample files the generator makes for the default seed, checked in. |
| `examples/seeded-problems.json` | The 16 seeded problems and 4 boundary cases. A test fails if the generator and this file disagree, or if the checks find anything else. |

The order of a run: read and validate every file (any problem stops the run with exit 2 and nothing is printed or written), run the checks, print, then write the files if `--out` was given.

## Input Files

Column names are matched without regard to case or surrounding spaces, in any order. Extra columns are ignored. A repeated column name, a missing column or an empty file is refused. A header with no rows is a valid empty list.

| File | Columns | Notes |
|---|---|---|
| Purchase orders | `po_number`, `line`, `vendor_id`, `part_code`, `unit`, `qty_ordered`, `unit_price`, `status` | `status` is `open` or `closed`. The same PO and line twice is refused. |
| Receipts | `receipt_id`, `po_number`, `line`, `qty_received` | Several receipts for one line are added up. The same `receipt_id` twice is refused, because it would count twice. |
| Invoices | `invoice_number`, `vendor_id`, `po_number`, `line`, `qty_invoiced`, `unit`, `unit_price` | A blank `po_number` or `line` is allowed and reported as an invoice with no PO line. |
| Vendors | `vendor_id`, `name`, `insurance_expiry`, `waiver_status`, `on_hold` | A blank or impossible date is a finding, not a refused file. `on_hold` is yes or no (also y, n, true, false, 1, 0). The same `vendor_id` twice is refused. |

| Value | Accepted | Refused |
|---|---|---|
| Money | `12`, `12.5`, `12.50`, up to `999999.99` | a sign, `$`, a comma, a third decimal, `1e3`, `NaN`, a blank |
| Quantity and line | whole numbers 0 to 9,999,999 (`01` is line 1) | a decimal, a sign, text, a blank (a blank line on an invoice is allowed) |
| Codes (PO, vendor, unit) | any text, compared in upper case | blank (except an invoice's PO number, line and unit) |
| Invoice number | any text, compared without regard to case for duplicates | blank |
| Dates | real `YYYY-MM-DD` | `2026-02-30`, `2026-3-1`, `31/03/2026`, a time on the date |

Money and quantities are held as whole numbers, so an amount is quantity times cents and no sum ever goes through a decimal. The ceilings keep the largest amount at about 1e15 cents, under the 2 to the 53rd limit of a JavaScript number.

## The Three-Way Match Rules

Each invoice line is judged in file order against its PO line (same PO number and line) and the receipts for that line. Every reason that applies is listed; the result is EXCEPTION if any reason is an exception, else PARTIAL if any is partial, else MATCHED.

| Order | Rule | Result |
|---|---|---|
| 1 | The same vendor, invoice number (any case), PO and line was already listed | EXCEPTION, duplicate invoice. Nothing else is checked, and the repeat is not added to the invoiced total. |
| 2 | The PO number or line is blank, or not in the purchase orders | EXCEPTION, invoice has no PO line. Nothing else can be checked. |
| 3 | The PO line is closed | EXCEPTION |
| 4 | The invoice vendor is not the PO vendor | EXCEPTION |
| 5 | The invoice unit is not the PO unit (blank counts as different) | EXCEPTION, unit mismatch |
| 6 | The price differs from the PO price by more than the price tolerance, over or under | EXCEPTION. Inside the tolerance and not equal: MATCHED with a note. |
| 7 | Total invoiced for the line so far (this line included) is over ordered plus the quantity tolerance | EXCEPTION, quantity over ordered |
| 8 | Total received is over ordered plus the quantity tolerance | EXCEPTION, received more than ordered |
| 9 | Total invoiced is over received plus the quantity tolerance | EXCEPTION. Nothing received: invoiced but not received. Otherwise: invoiced more than received. |
| 10 | With no exception: received plus the tolerance is under ordered, or invoiced plus the tolerance is under ordered, or invoiced plus the tolerance is under received | PARTIAL |
| - | None of the above | MATCHED |

Two more rows come from the PO side, after the invoice lines:

| Row | Result |
|---|---|
| An open PO line with receipts and no invoice line at all | PARTIAL, received but not invoiced yet. EXCEPTION instead if received is over ordered plus the tolerance. Its amount is the received quantity at the PO price. |
| A receipt whose PO number and line are not in the purchase orders | EXCEPTION, receipt has no PO line |

A PO line with nothing received and nothing invoiced is not reported. A closed line with receipts and no invoice is not reported either.

**Tolerances.** Both are whole numbers and both default to 0. The quantity tolerance is units, applied to every comparison above. The price tolerance is cents per unit, so 50 units 2 cents over is still inside a 2 cent tolerance. "Equal to the tolerance" is inside it (`difference > tolerance` is the test) and one past it is outside.

**Several invoices for one line.** Totals are running, in file order. Two invoices of 4 and 6 against an order of 10 give a PARTIAL for the first and a MATCHED for the second. If they go over, the line that crosses the limit is the exception.

**Amounts per row.** `invoice_amount_cents` is invoiced quantity times invoice price. `expected_amount_cents` is invoiced quantity times PO price. `difference_cents` is the gap between them, so a price problem shows its cost.

## The Vendor Gate Rules

The as-of date is required and must be a real date. A vendor is held when any of these gives a reason:

| Rule | Reason |
|---|---|
| `on_hold` is yes | already flagged on hold in the vendor list |
| Insurance expiry is before the as-of date | expired, with the days before the as-of date |
| Insurance expiry is on the as-of date or up to N days after it (N is the warning window, 30 by default) | expires today or in so many days |
| Insurance expiry is blank | blank |
| Insurance expiry is not a real date | the value, quoted |
| The waiver status is not none, pending, approved, expired or blank | unknown status (always, even with good insurance) |

If the insurance has a problem (expired, expiring, blank or not a date), the waiver decides, except that a blank or unreadable date holds the vendor whatever the waiver says (missing data cannot be waived; an approved waiver adds the reason "an approved waiver cannot cover missing or unreadable insurance data"). For an expired or expiring real date, `approved` clears it, with a note saying so; `pending`, `expired`, `none`, blank and unknown each add a second reason ("the waiver is still pending", "the waiver has expired", "there is no waiver"). A waiver is not looked at when the insurance is good. The day of the expiry date counts as inside the window (insurance valid through that date, but the vendor is warned), and one day past the window is clear. The days are counted in UTC from the two dates, so a daylight saving change never moves them.

## The Combined Check

`check` runs both and adds `held payments`: for every invoice line (matched, partial or exception) whose vendor is held, one entry with the vendor, invoice, PO line, the match result, the amount in cents and the reason `pay would go to a held vendor: ...`. An invoice whose vendor is not on the vendor list at all is flagged too (`pay would go to a vendor that is not on the vendor list`). PO lines received but not invoiced are not payments and are not flagged. The vendor is the invoice's own `vendor_id`.

## The Made-Up Sample

Harbourline Supply Co. is invented, like every vendor, part and amount. `generate` builds 12 vendors, 27 PO lines, 26 receipts and 28 invoice lines (the seeded repeat is one of them) from a fixed seed (2026 by default). The base lines come from the random stream; the seeded cases are fixed in shape, so every seed finds the same keys. The sample uses a quantity tolerance of 1, a price tolerance of 2 cents and a 30 day window, with the as-of date 2026-03-31.

| Seeded problem | Key | Result |
|---|---|---|
| Invoiced, nothing received | `INV-20017 PO-5101-1` | EXCEPTION |
| Price one cent past the 2 cent tolerance | `INV-20018 PO-5102-1` | EXCEPTION |
| Invoiced 2 over ordered, 1 past the tolerance | `INV-20019 PO-5103-1` | EXCEPTION |
| The same invoice listed twice | `INV-20020 PO-5104-1` | EXCEPTION |
| Invoice for a PO line that does not exist | `INV-20021 PO-9999-1` | EXCEPTION |
| Invoiced in each, ordered in boxes | `INV-20022 PO-5106-1` | EXCEPTION |
| Invoice against a closed PO line | `INV-20023 PO-5107-1` | EXCEPTION |
| 25 of 40 received, invoice covers 25 | `INV-20024 PO-5108-1` | PARTIAL |
| Fully received, never invoiced | `PO-5109-1` | PARTIAL |
| Insurance expired 12 days ago, no waiver | `V106` | HELD |
| Insurance expires on the as-of date | `V107` | HELD |
| Insurance date blank | `V108` | HELD |
| Insurance expired, waiver pending | `V109` | HELD |
| Already flagged on hold | `V110` | HELD |
| Insurance expires in exactly 30 days | `V111` | HELD |
| A clean match to the held vendor `V106` | `INV-20027 PO-5110-1` | HELD-PAYMENT |

Four boundary cases are listed too (`kind: boundary`) and must not be reported: price exactly at the tolerance (`INV-20025 PO-5111-1`), invoiced exactly one over ordered (`INV-20026 PO-5112-1`), insurance expiring in 31 days (`V104`) and expired insurance covered by an approved waiver (`V105`).

## Output

Without `--out`, nothing is written. With `--out <folder>` (created if needed):

| File | Holds |
|---|---|
| `match-exceptions.csv`, `match-partial.csv`, `match-matched.csv` | One row per line: status, invoice, vendor, PO, line, quantities, prices, amounts in cents, the reason and any note. A header row even when empty. CRLF line ends. |
| `vendor-holds.csv` | One row per held vendor with the reasons. |
| `held-payments.csv` | One row per payment to a held vendor. |
| `report.json` | The same as `--json` prints. |

`match` writes the first three and `report.json`; `vendors` writes `vendor-holds.csv` and `report.json`; `check` writes all six. With `--json`, the console shows the JSON and nothing else; the JSON holds `match` (tolerances, summary and the three lists), `vendors` (as-of date, window, `held`, `clear`) and `held_payments` (count, amount in cents, items). Reasons are an array of sentences. Unknown quantities and prices are `null`, never 0.

## Exit Codes

| Code | Meaning |
|---|---|
| 0 | Nothing to report: no exceptions, no holds, no payment to a held vendor. Partial lines alone do not change the code. |
| 1 | At least one exception, hold or held payment. |
| 2 | Bad options, a missing file or folder, a missing column, an empty file, a bad number or date, a bad setting, or `generate` over existing files without `--force`. Nothing is printed to the screen or written. |

## Configuration

| Option | What it does |
|---|---|
| `match --po <file> --receipts <file> --invoices <file>` | The three files. All required. |
| `vendors --vendors <file> --as-of <date>` | The vendor list and the date. Both required. |
| `check` | All of the above. |
| `--config <file>` | JSON with `quantity_tolerance`, `price_tolerance_cents` and `expiry_warning_days`. Unknown settings are refused. |
| `--qty-tolerance <n>`, `--price-tolerance-cents <n>`, `--warn-days <n>` | The same settings on the command line; they win over the file. |
| `--json` | Print the JSON report instead of tables. |
| `--out <folder>` | Also write the CSV files and `report.json`. |
| `generate --out <folder>` | Write the sample files and `seeded-problems.json`. Refuses existing files unless `--force`. |
| `--seed <n>` | Another seed, 0 to 999999999. Default 2026. |
| `npm run demo` | Generate into `output/sample`, check and write `output/report` (git-ignored). Exits 1 on purpose. |
| `npm run check` | The check on the checked-in sample. Exits 1 on purpose. |

| Setting | Default | Unit |
|---|---|---|
| `quantity_tolerance` | 0 | whole units |
| `price_tolerance_cents` | 0 | cents per unit |
| `expiry_warning_days` | 30 | days |

## CI Integration

```yaml
- { package: ap-controls, browsers: false, command: npm test }
```

The row is in the test matrix of [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml). The demo is not in CI because it exits 1 by design; the tests that check what it finds are. The package is also in `scripts/typecheck.mjs` and has a kind in `packages/ci-and-flaky-tooling/data/job-tags.json`.

## Limits

- Only whole-unit quantities. A part sold by the metre in tenths would need a different quantity type.
- The price tolerance is an amount in cents, not a percent.
- One currency, no tax, freight or discount lines, and no credit notes (a negative price is refused).
- Invoices are judged in file order. The same lines in another order can change which of several invoices is the PARTIAL and which crosses a limit.
- A duplicate is the same vendor, invoice number, PO and line. The same invoice number sent again with a new PO line is not caught.
- The gate reads the insurance date as given and cannot tell whether a certificate is genuine.
- The vendor on an invoice is compared with the PO vendor and the vendor list by id only, not by name.
- It reads whole files into memory, which is fine for a nightly extract and not for millions of lines.

## What It Does Not Do

- It does not pay, hold or release anything. It reports.
- It does not copy any real system's tables, field names, reports or messages. The file layouts are invented for this package.
- It does not email or alert. Run it from a schedule and read the exit code.
- All data is invented.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `... missing column "unit_price"` | The header lacks a required column. | Add the column, or rename it to the name in [Input Files](#input-files). |
| `... the file has no header row` | The file is empty or only blank lines. | Check the export. |
| `... is not an amount like 12.50` | A sign, a currency symbol, a comma or three decimals. | Export plain numbers. |
| `... is listed twice` | A repeated PO line, receipt id or vendor id. | Remove the repeat, or give receipts distinct ids. |
| `--as-of "..." is not a real YYYY-MM-DD date` | A wrong date format. | Write `2026-03-31`. |
| `Give the as-of date with --as-of` | The date is required on purpose. | Add `--as-of`. |
| `... already exists. Use --force` | `generate` will not replace files by accident. | Add `--force` or pick another folder. |
| Everything is an exception with `no PO line` | The PO and invoice files use different PO number formats. | Make them agree; codes are compared in upper case but not otherwise changed. |
| Lines come out PARTIAL when a receipt is late | Received less than ordered. | Expected: PARTIAL is a wait, not an error. |

## Deliberate Breaks

Each bug below was put into the code on its own, the whole suite was run, and the code was put back. All 50 failed at least one test straight away. The first pass found 3 that did not (the case-insensitive duplicate check, the running invoiced total over three invoices, and an invoice short of the order inside a tolerance), and the review round found the table-width test too small to catch the old spread; a test was added or enlarged for each and they now fail as well. The "Tests that failed" counts include tests that run the whole check on the sample, so one broken rule can fail many.

| Break | Tests that failed |
|---|---|
| `match.ts`: Price tolerance: exactly at the tolerance counts as over (> to >=) | 65 |
| `match.ts`: Price rule only looks at prices over the PO price | 3 |
| `match.ts`: Quantity over ordered: exactly at the tolerance counts as over | 45 |
| `match.ts`: Invoiced more than received: exactly at the tolerance counts as over | 55 |
| `match.ts`: Received more than ordered: exactly at the tolerance counts as over | 36 |
| `match.ts`: Partial: received short by exactly the tolerance counts as partial | 21 |
| `match.ts`: Partial: invoice short of ordered is never partial | 1 |
| `match.ts`: Duplicate: invoice number compared with case | 1 |
| `match.ts`: Duplicate: vendor left out of the key | 1 |
| `match.ts`: Duplicate: PO line left out of the key | 4 |
| `match.ts`: Unit mismatch not checked | 14 |
| `match.ts`: Closed PO line not checked | 13 |
| `match.ts`: Vendor mismatch not checked | 1 |
| `match.ts`: Receipts for a missing PO line not reported | 1 |
| `match.ts`: Received but never invoiced lines not reported | 14 |
| `match.ts`: Running invoiced total not kept (each line judged alone) | 2 |
| `match.ts`: Receipts not added up (last one wins) | 2 |
| `match.ts`: Amount is computed with the PO price instead of the invoice price | 4 |
| `vendors.ts`: Insurance expiring on the as-of date counts as expired only after (< to <=) | 1 |
| `vendors.ts`: Warning window: exactly N days away is not held (<= to <) | 15 |
| `vendors.ts`: Blank date not held | 2 |
| `vendors.ts`: Invalid date not held | 8 |
| `vendors.ts`: Approved waiver does not excuse weak insurance | 19 |
| `vendors.ts`: Pending waiver treated like no waiver in the reason | 2 |
| `vendors.ts`: On-hold flag ignored | 14 |
| `vendors.ts`: Unknown waiver status not reported | 2 |
| `money.ts`: A third decimal accepted in money | 2 |
| `money.ts`: Quantity may have a sign | 3 |
| `dates.ts`: Impossible dates such as 2026-02-30 accepted | 8 |
| `csv.ts`: Byte order mark kept | 2 |
| `csv.ts`: Blank lines not skipped | 3 |
| `csv.ts`: Formulas not defused | 7 |
| `check.ts`: Vendor missing from the list not flagged | 1 |
| `check.ts`: Held vendor looked up by the wrong key | 22 |
| `cli.ts`: Match never exits 1 | 4 |
| `cli.ts`: As-of date not validated | 2 |
| `cli.ts`: A flag no longer beats the config file | 2 |
| `report.ts`: Partial lines count as problems for the exit code | 2 |
| `config.ts`: Unknown settings accepted | 9 |
| `inputs.ts`: A repeated receipt id accepted | 1 |
| `inputs.ts`: A repeated PO line accepted | 1 |
| `generate.ts`: Seeded price case moved one cent inside the tolerance | 7 |
| `config.ts`: Inherited names (constructor, toString) accepted as settings | 5 |
| `vendors.ts`: An approved waiver clears a blank or unreadable date again | 1 |
| `vendors.ts`: An approved waiver clears an unreadable (not blank) date again | 2 |
| `cli.ts`: Operating system errors escape the guard as raw errors | 11 |
| `cli.ts`: Write errors for --out are not guarded | 6 |
| `cli.ts`: Write errors for generate are not guarded | 7 |
| `report.ts`: Table widths computed with a spread again | 2 |
| `README.md`: The stated total number of tests is wrong | 1 |

## Development

```bash
cd packages/ap-controls
npm ci
npm test                          # Total tests: 577, about 5 seconds
node ../../scripts/typecheck.mjs  # from the repo root: type-checks every package
npm run demo
```
