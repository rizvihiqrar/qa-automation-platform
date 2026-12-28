# Import Runbook: Weekly Timesheet Upload

A worked example of the [runbook template](runbook-template.md). The business, the codes and the data are all made up.

## Purpose And When To Use It

- The upload loads the hours each employee worked in the week, one line per block of hours, so pay can be worked out.
- The payroll clerk runs it every Monday morning for the week that just ended.
- Do not use it for hours from an earlier pay period. Ask the payroll owner (see Who To Call).

## The Layout

The file has 5 columns separated by a comma, with a header line first. The full list, the limits and a sample line that passes are on the generated page: [weekly timesheet columns](columns/weekly-timesheet.md).

- The header line must match the page exactly.
- The date is written year, dash, month, dash, day, for example `2026-03-02`.
- Hours are between 0.25 and 24 on each line.

## Safe First Run

A scan-only run reads the file and writes nothing. Do it before every upload.

1. Put the file in the working folder. If the file came from a spreadsheet program, save it as a comma-separated file, not as a workbook.
2. Run the scan on the sample file to see what a problem looks like:

```bash
npm run check -- examples/data/weekly-timesheet.problems.csv --spec examples/specs/weekly-timesheet.yaml --scan-only
```

3. Run it on your own file the same way, with your file name first.
4. Every table line is one problem. Fix it in the file and scan again until the last line says `0 problems`.
5. A clean run ends with exit code 0. Problems give 1. A missing file or a header that does not match gives 2.

## Error Table

| What the checker says | Likely cause | How to fix it |
|---|---|---|
| `Column "hours" must be at most 24.` | Hours typed for a whole week on one line, or a missing decimal point. | Split the hours by day, or correct the typo. |
| `Column "hours" must be at least 0.25.` | A negative number or zero entered to cancel a line. | Delete the line instead. Corrections go through the payroll owner. |
| `Column "date" must be a real date written as YYYY-MM-DD.` | A date that does not exist, such as 30 February, or the wrong layout. | Correct the date and use the year-month-day layout. |
| `Column "pay code" is not in the lookup file pay-codes.csv (column code).` | A mistyped pay code, or a code the business does not use. | Check the pay code list and fix the spelling. |
| `Column "job" is required but is empty.` | The job was left blank. | Fill in the job from the work schedule. |
| `The row has 3 columns but the spec has 5.` | A comma inside a value, or a line cut short. | Put quote marks around any value that holds a comma, or fill in the missing columns. |

## Rollback

If bad hours were uploaded anyway:

1. Stop. Do not upload the file a second time: hours would count twice.
2. Write down the time of the upload and the name of the file.
3. Ask the system owner to reverse that upload by its time, before the pay run starts.
4. Fix the file, scan it again with `--scan-only`, and upload it once.

## Who To Call

| Situation | Role |
|---|---|
| The checker will not run (exit code 2) | The tool owner on the operations team |
| Hours for an earlier pay period | The payroll owner |
| Bad hours were uploaded | The system owner |

## Sign-Off Checklist

- [ ] The scan-only run said `0 problems` for the exact file that was uploaded.
- [ ] The row count in the scan matches the number of lines on the source timesheets.
- [ ] The upload finished with no errors from the system.
- [ ] Three employees' hours for the week were checked against their timesheets.
- [ ] The file and the scan output are saved together.
