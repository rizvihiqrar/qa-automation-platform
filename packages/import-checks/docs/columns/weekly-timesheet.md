# Weekly Timesheet Upload

One line for each block of hours worked. The file is comma-delimited with a header line.

This page is generated from `weekly-timesheet.yaml`. Do not edit it by hand: change the spec and run `npm run docs`.

## Columns

The file has 5 columns, in this order, with a header line first. Columns are separated by a comma.

| Column | Required | Type | Limits and rules |
|---|---|---|---|
| employee | Yes | Text | Up to 8 characters |
| date | Yes | Date | Written as YYYY-MM-DD |
| hours | Yes | Number | At least 0.25; At most 24 |
| pay code | Yes | Text | Must be listed in pay-codes.csv (column code) |
| job | Yes | Text | Up to 8 characters |

### Notes On Columns

- **hours**: Hours worked, in quarters of an hour if you like. Between 0.25 and 24.
- **pay code**: Must be one of the codes in the pay code list.

## Sample Line

The header line, then one row that passes every rule:

```text
employee,date,hours,pay code,job
E1001,2026-03-02,7.5,REG,J-310
```

## Common Errors

These are the exact sentences the checker prints for each column.

| Column | What the checker says |
|---|---|
| employee | Column "employee" is required but is empty. |
| employee | Column "employee" is longer than 8 characters. |
| date | Column "date" is required but is empty. |
| date | Column "date" must be a real date written as YYYY-MM-DD. |
| hours | Column "hours" is required but is empty. |
| hours | Column "hours" must be a number. |
| hours | Column "hours" must be at least 0.25. |
| hours | Column "hours" must be at most 24. |
| pay code | Column "pay code" is required but is empty. |
| pay code | Column "pay code" is not in the lookup file pay-codes.csv (column code). |
| job | Column "job" is required but is empty. |
| job | Column "job" is longer than 8 characters. |
| Any row | The row has N columns but the spec has 5. |

In the row-width sentence, N is how many columns the row had.
