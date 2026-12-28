# Parts Charged To A Work Order

One line for each part used on a work order. The file is tab-delimited with a header line.

This page is generated from `parts-charged.yaml`. Do not edit it by hand: change the spec and run `npm run docs`.

## Columns

The file has 14 columns, in this order, with a header line first. Columns are separated by a tab.

| Column | Required | Type | Limits and rules |
|---|---|---|---|
| location | Yes | Text | Up to 4 characters |
| type (J or W) | Yes | Text | One of J, W |
| order number | Yes | Whole number | At least 1; At most 999999 |
| part | Yes | Text | Up to 12 characters |
| description | No | Text | Up to 30 characters |
| cost | Yes | Number | At least 0; At most 99999.99 |
| cost code | Yes | Text | Must be listed in cost-codes.csv (column code) |
| cost type | No | Text | One of L, M, O |
| quantity | Yes | Number | At least -999; At most 999; Not zero |
| serial | No | Text | Up to 15 characters; No repeats in the file |
| comment | No | Text | Up to 40 characters |
| install date | No | Date | Written as YYYYMMDD |
| non-sale (Y or N) | Yes | Text | One of Y, N |
| reference | No | Text | Up to 12 characters |

### Notes On Columns

- **location**: Four-character code of the stockroom the part came from.
- **type**: J for a job charge, W for a warranty charge.
- **cost**: Unit cost in dollars, no currency sign.
- **cost code**: Must be one of the codes in the cost code list.
- **cost type**: L for labour, M for material, O for other.
- **quantity**: Negative for a return. Never zero.
- **serial**: Each serial may appear once in the file.

## Sample Line

The header line, then one row that passes every rule:

```text
location	type	order number	part	description	cost	cost code	cost type	quantity	serial	comment	install date	non-sale	reference
A100	J	100245	P-1001	Door hinge, left	12.5	C10	M	2	SN-000101	Replaced on site	20260115	N	REF-2201
```

## Common Errors

These are the exact sentences the checker prints for each column.

| Column | What the checker says |
|---|---|
| location | Column "location" is required but is empty. |
| location | Column "location" is longer than 4 characters. |
| type | Column "type" is required but is empty. |
| type | Column "type" must be one of: J, W. |
| order number | Column "order number" is required but is empty. |
| order number | Column "order number" must be a whole number. |
| order number | Column "order number" must be at least 1. |
| order number | Column "order number" must be at most 999999. |
| part | Column "part" is required but is empty. |
| part | Column "part" is longer than 12 characters. |
| description | Column "description" is longer than 30 characters. |
| cost | Column "cost" is required but is empty. |
| cost | Column "cost" must be a number. |
| cost | Column "cost" must be at least 0. |
| cost | Column "cost" must be at most 99999.99. |
| cost code | Column "cost code" is required but is empty. |
| cost code | Column "cost code" is not in the lookup file cost-codes.csv (column code). |
| cost type | Column "cost type" must be one of: L, M, O. |
| quantity | Column "quantity" is required but is empty. |
| quantity | Column "quantity" must be a number. |
| quantity | Column "quantity" must be at least -999. |
| quantity | Column "quantity" must be at most 999. |
| quantity | Column "quantity" must not be zero. |
| serial | Column "serial" is longer than 15 characters. |
| serial | Column "serial" repeats the value on row N. |
| comment | Column "comment" is longer than 40 characters. |
| install date | Column "install date" must be a real date written as YYYYMMDD. |
| non-sale | Column "non-sale" is required but is empty. |
| non-sale | Column "non-sale" must be one of: Y, N. |
| reference | Column "reference" is longer than 12 characters. |
| Any row | The row has N columns but the spec has 14. |

In the row-width sentence, N is how many columns the row had. In the repeat sentence, N is the row where the value first appeared.
