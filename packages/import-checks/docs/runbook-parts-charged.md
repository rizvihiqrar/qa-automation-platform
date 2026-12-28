# Import Runbook: Parts Charged To A Work Order

A worked example of the [runbook template](runbook-template.md). The business, the codes and the data are all made up.

## Purpose And When To Use It

- The import loads the parts used on work orders, one line per part, so each order carries its true cost.
- The stockroom lead runs it every Friday afternoon, and again after any month-end correction.
- Do not use it to change an order that is already closed. Ask the finance owner (see Who To Call).

## The Layout

The file has 14 columns separated by a tab, with a header line first. The full list, the limits for each column and a sample line that passes are on the generated page: [parts charged columns](columns/parts-charged.md).

- The header line must match the page exactly, spelling and order.
- The install date is written as year, month, day with no dashes, for example `20260115`.
- Each serial number may appear once in the file.

## Safe First Run

A scan-only run reads the file and writes nothing. Do it before every load.

1. Put the file in the working folder. Do not open it in a spreadsheet program and save it again: that can turn `20260115` into a different kind of date.
2. Run the scan on the sample file to see what a problem looks like:

```bash
npm run check -- examples/data/parts-charged.problems.tsv --spec examples/specs/parts-charged.yaml --scan-only
```

3. Run it on your own file the same way, with your file name first.
4. Every table line is one problem. Fix the row in the file and scan again until the last line says `0 problems`.
5. A clean run ends with exit code 0. Problems give 1. A missing file or a spec that does not match the header gives 2.

## Error Table

| What the checker says | Likely cause | How to fix it |
|---|---|---|
| `Column "part" is required but is empty.` | The part number was left out, often on a line typed by hand. | Look the part up on the work order and fill it in. |
| `Column "description" is longer than 30 characters.` | A long description was pasted from another document. | Shorten it to 30 characters or fewer. |
| `Column "cost" must be a number.` | Words, a currency sign or a comma in the cost. | Use digits and a point only, for example `12.50`. |
| `Column "install date" must be a real date written as YYYYMMDD.` | A date that does not exist, such as 31 February, or one written with dashes. | Correct the date and write it as eight digits. |
| `Column "cost code" is not in the lookup file cost-codes.csv (column code).` | A code that is mistyped or not in use. | Check the cost code list. If the code is real, ask the finance owner to add it. |
| `Column "quantity" must not be zero.` | A line with no quantity was left in. | Delete the line, or use a negative quantity for a return. |

The generated page lists every other sentence the checker can print, including repeated serial numbers and rows with too few columns.

## Rollback

If bad rows were loaded anyway:

1. Stop. Do not load the file a second time.
2. Write down the time of the load and the name of the file.
3. Ask the system owner to reverse that load by its time. Every part charged in it is taken back off its work order.
4. Fix the file, scan it again with `--scan-only`, and load it once.

## Who To Call

| Situation | Role |
|---|---|
| The checker will not run (exit code 2) | The tool owner on the operations team |
| A cost code is missing, or an order is already closed | The finance owner |
| Bad rows were loaded | The system owner |

## Sign-Off Checklist

- [ ] The scan-only run said `0 problems` for the exact file that was loaded.
- [ ] The row count in the scan matches the number of parts on the source list.
- [ ] The load finished with no errors from the system.
- [ ] Three work orders were opened and their parts and costs look right.
- [ ] The file and the scan output are saved together.
