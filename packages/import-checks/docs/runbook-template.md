# Import Runbook: (Name Of The Import)

Copy this file for each import, replace everything in (brackets), and delete this line. Keep the headings. Two finished examples sit beside it: [parts charged to a work order](runbook-parts-charged.md) and [the weekly timesheet upload](runbook-weekly-timesheet.md).

## Purpose And When To Use It

- What the import does, in one sentence: (for example, loads the parts used on work orders into the system).
- Who runs it, and how often: (role name, for example the stockroom lead, every Friday).
- Do not use it for: (what to do instead).

## The Layout

The column pages are written from the spec, so they are always right: (link to the generated page in `columns/`).

- The file type and the separator between columns: (tab or comma).
- The first line is a header and must match the spec exactly.
- One sample line that passes every rule is on the page above.

## Safe First Run

A scan-only run reads the file and writes nothing: no report, no changes anywhere. Always do this first.

1. Put the file in the working folder. Do not open it and save it again in a spreadsheet program: that can change dates and drop leading zeros.
2. Run the scan:

```bash
npm run check -- (your-file) --spec (the-spec) --scan-only
```

3. Read the table. Every line is one problem: the row in the file, the value, and what is wrong.
4. If the last line says `0 problems`, go to the upload step in your own system. If not, fix the file and scan again until it says `0 problems`.
5. Keep the exit code in mind if a script runs this: 0 means clean, 1 means problems were found, 2 means the check could not run at all.

## Error Table

| What the checker says | Likely cause | How to fix it |
|---|---|---|
| (sentence 1) | (cause) | (fix) |
| (sentence 2) | (cause) | (fix) |
| (sentence 3) | (cause) | (fix) |
| (sentence 4) | (cause) | (fix) |
| (sentence 5) | (cause) | (fix) |
| (sentence 6) | (cause) | (fix) |

Quote the sentences exactly as the checker prints them. Anything not in this table: stop and ask the person in Who To Call.

## Rollback

If bad rows were loaded anyway:

1. Stop. Do not load the file a second time.
2. Write down the time of the load and the name of the file.
3. (How the loaded rows are found and removed or reversed in your system.)
4. Run a scan-only check on the corrected file before loading again.

## Who To Call

| Situation | Role |
|---|---|
| The checker will not run (exit code 2) | (the person who looks after the tool) |
| A fix needs a decision about the data | (the data owner) |
| Bad rows were loaded | (the system owner) |

## Sign-Off Checklist

- [ ] The scan-only run said `0 problems` for the exact file that was loaded.
- [ ] The row count in the scan matches the row count in the source.
- [ ] The load finished with no errors from the system.
- [ ] A few rows were spot-checked in the system.
- [ ] The file and the scan output are saved together.
