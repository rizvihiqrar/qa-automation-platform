# Data Dictionary: Spokeline Cycle Works

## Overview

- Tables: 12
- Views: 1
- Columns: 55
- Foreign Keys: 11
- Indexes: 15
- Columns With A Description: 51 of 55
- Needs A Description: 4 columns and 1 table or view
- Columns Masked In Samples: 2

| Name | Kind | Columns | Description |
| --- | --- | --- | --- |
| audit_log | Table | 4 | A running log of who changed what in the shop system. |
| bikes | Table | 5 | A bike a customer has brought to the shop. |
| customers | Table | 6 | A person or household who uses the shop. |
| loyalty_cards | Table | 3 | Needs A Description |
| mechanics | Table | 5 | A member of the repair team. |
| open_orders | View | 4 | Repair orders that are still open, with the customer and bike. |
| order_line_notes | Table | 4 | A free-text note about one line of a repair order. |
| order_lines | Table | 4 | One part used on one repair order. |
| part_suppliers | Table | 3 | Which supplier sells which part, and at what price. |
| parts | Table | 5 | A part the shop stocks. |
| repair_orders | Table | 7 | A job to repair one bike. |
| shop_settings | Table | 2 | A few shop-wide settings, one per key. |
| suppliers | Table | 3 | A company the shop buys parts from. |

## Relationships

11 foreign keys, each shown as the child columns pointing at the parent columns.

- bikes (customer_id) -> customers (id)
- loyalty_cards (customer_id) -> customers (id)
- loyalty_cards (tier_id) -> loyalty_tiers (id) (table is missing)
- mechanics (mentor_id) -> mechanics (id)
- order_line_notes (order_id, line_no) -> order_lines (order_id, line_no)
- order_lines (sku) -> parts (sku)
- order_lines (order_id) -> repair_orders (id)
- part_suppliers (sku) -> parts (sku)
- part_suppliers (supplier_id) -> suppliers (id)
- repair_orders (bike_id) -> bikes (id)
- repair_orders (mechanic_id) -> mechanics (id)

The same relationships as a plain-text diagram, child to parent:

```text
bikes -> customers
loyalty_cards -> customers
loyalty_cards -> loyalty_tiers (table is missing)
mechanics -> mechanics
order_line_notes -> order_lines
order_lines -> parts
order_lines -> repair_orders
part_suppliers -> parts
part_suppliers -> suppliers
repair_orders -> bikes
repair_orders -> mechanics
```

## Tables

### audit_log

- Description: A running log of who changed what in the shop system.
- Kind: Table
- Primary Key: (none)

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| at | TEXT | Yes |  |  | When it happened, as a local date and time. |
| actor | TEXT | Yes |  |  | The person who did it. |
| action | TEXT | Yes |  |  | What they did, in a few words. |
| note | TEXT | No |  |  | Needs A Description |

#### Sample Rows

| at | actor | action | note |
| --- | --- | --- | --- |
| 2026-12-10T09:15:00 | Uma Reyes | price change | Checked with the owner. |
| 2026-12-11T09:46:00 | Sasha Lund | close order | *NULL* |
| 2026-12-12T09:25:00 | Rowan Pike | price change | *NULL* |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### bikes

- Description: A bike a customer has brought to the shop.
- Kind: Table
- Primary Key: id

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| id | INTEGER | No |  | Primary Key | The bike number. |
| customer_id | INTEGER | Yes |  | Foreign Key | The customer who owns it. |
| make | TEXT | Yes |  |  | The maker. |
| model | TEXT | No |  |  | The model name, when known. |
| frame_size | TEXT | No |  |  | Needs A Description |

#### Foreign Keys

| Columns | References | On Update | On Delete |
| --- | --- | --- | --- |
| customer_id | customers (id) | NO ACTION | NO ACTION |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| idx_bikes_customer | index | No | customer_id | No |

#### Sample Rows

| id | customer_id | make | model | frame_size |
| --- | --- | --- | --- | --- |
| 1 | 5 | Hartley | *NULL* | L |
| 2 | 1 | Quillon | *NULL* | M |
| 3 | 17 | Quillon | Gravel One | M |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### customers

- Description: A person or household who uses the shop.
- Kind: Table
- Primary Key: id
- Masked In Samples: email, postal_code

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| id | INTEGER | No |  | Primary Key | The customer number. |
| full_name | TEXT | Yes |  |  | The name as it appears on the receipt. |
| email | TEXT | No |  |  | The address used for repair-ready messages. |
| phone | TEXT | No |  |  | The best number to call. |
| postal_code | TEXT | No |  |  | The home postal code. |
| joined_on | TEXT | Yes | '2024-01-01' |  | The date the customer first came in. |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| idx_customers_email | index | Yes | email | No |

#### Sample Rows

| id | full_name | email | phone | postal_code | joined_on |
| --- | --- | --- | --- | --- | --- |
| 1 | Kit Everly | *** | 555-0114 | *** | 2025-05-10 |
| 2 | Faye Garrow | *** | 555-0168 | *** | 2025-02-16 |
| 3 | Ivo Holloway | *** | 555-0106 | *** | 2025-02-10 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### loyalty_cards

- Description: Needs A Description
- Kind: Table
- Primary Key: card_no

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| card_no | TEXT | No |  | Primary Key | The number printed on the card. |
| customer_id | INTEGER | Yes |  | Foreign Key | The customer who holds it. |
| tier_id | INTEGER | No |  | Foreign Key | The loyalty tier, when the card has one. |

#### Foreign Keys

| Columns | References | On Update | On Delete |
| --- | --- | --- | --- |
| tier_id | loyalty_tiers (id) (table is missing) | NO ACTION | NO ACTION |
| customer_id | customers (id) | NO ACTION | NO ACTION |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| idx_loyalty_cards_tier | index | No | tier_id | No |
| idx_loyalty_cards_customer | index | No | customer_id | No |
| sqlite_autoindex_loyalty_cards_1 | primary key | Yes | card_no | No |

#### Sample Rows

| card_no | customer_id | tier_id |
| --- | --- | --- |
| LC-1001 | 1 | 1 |
| LC-1002 | 2 | *NULL* |
| LC-1003 | 3 | 2 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### mechanics

- Description: A member of the repair team.
- Kind: Table
- Primary Key: id

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| id | INTEGER | No |  | Primary Key | The mechanic number. |
| name | TEXT | Yes |  |  | The full name. |
| nickname | TEXT | No |  |  | Needs A Description |
| birthday | TEXT | No |  |  | The date of birth, used for the team calendar. |
| mentor_id | INTEGER | No |  | Foreign Key | The mechanic who trains this one, if any. |

#### Foreign Keys

| Columns | References | On Update | On Delete |
| --- | --- | --- | --- |
| mentor_id | mechanics (id) | NO ACTION | NO ACTION |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| idx_mechanics_mentor | index | No | mentor_id | No |
| sqlite_autoindex_mechanics_1 | unique constraint | Yes | name | No |

#### Sample Rows

| id | name | nickname | birthday | mentor_id |
| --- | --- | --- | --- | --- |
| 1 | Rowan Pike | *NULL* | 1985-03-12 | *NULL* |
| 2 | Sasha Lund | sasha | 1995-08-17 | 1 |
| 3 | Tomas Vale | tomas | 1999-09-14 | 1 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### open_orders

- Description: Repair orders that are still open, with the customer and bike.
- Kind: View

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| order_id | INTEGER | No |  |  | The repair order number. |
| customer | TEXT | No |  |  | The customer name. |
| bike_make | TEXT | No |  |  | The maker of the bike. |
| opened_on | TEXT | No |  |  | The date the order was opened. |

#### Sample Rows

| order_id | customer | bike_make | opened_on |
| --- | --- | --- | --- |
| 5 | Nia Holloway | Quillon | 2026-11-22 |
| 9 | Elio Fenwick | Quillon | 2026-10-12 |
| 10 | Nia Fenwick | Marlowe | 2026-11-28 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### order_line_notes

- Description: A free-text note about one line of a repair order.
- Kind: Table
- Primary Key: id

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| id | INTEGER | No |  | Primary Key | The note number. |
| order_id | INTEGER | Yes |  | Foreign Key | The repair order the line belongs to. |
| line_no | INTEGER | Yes |  | Foreign Key | The line the note is about. |
| note | TEXT | Yes |  |  | The note text. |

#### Foreign Keys

| Columns | References | On Update | On Delete |
| --- | --- | --- | --- |
| order_id, line_no | order_lines (order_id, line_no) | NO ACTION | NO ACTION |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| idx_order_line_notes_line | index | No | order_id, line_no | No |

#### Sample Rows

| id | order_id | line_no | note |
| --- | --- | --- | --- |
| 1 | 5 | 1 | Customer supplied this part. |
| 2 | 10 | 1 | Customer supplied this part. |
| 3 | 15 | 1 | Customer supplied this part. |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### order_lines

- Description: One part used on one repair order.
- Kind: Table
- Primary Key: order_id, line_no

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| order_id | INTEGER | Yes |  | Primary Key (1 of 2), Foreign Key | The repair order. |
| line_no | INTEGER | Yes |  | Primary Key (2 of 2) | The line number within the order. |
| sku | TEXT | Yes |  | Foreign Key | The part used. |
| qty | INTEGER | Yes | 1 |  | How many were used. |

#### Foreign Keys

| Columns | References | On Update | On Delete |
| --- | --- | --- | --- |
| sku | parts (sku) | NO ACTION | NO ACTION |
| order_id | repair_orders (id) | NO ACTION | NO ACTION |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| idx_order_lines_sku | index | No | sku | No |
| sqlite_autoindex_order_lines_1 | primary key | Yes | order_id, line_no | No |

#### Sample Rows

| order_id | line_no | sku | qty |
| --- | --- | --- | --- |
| 1 | 1 | P-108 | 1 |
| 1 | 2 | P-101 | 3 |
| 2 | 1 | P-111 | 3 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### part_suppliers

- Description: Which supplier sells which part, and at what price.
- Kind: Table
- Primary Key: sku, supplier_id

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| sku | TEXT | Yes |  | Primary Key (1 of 2), Foreign Key | The part. |
| supplier_id | INTEGER | Yes |  | Primary Key (2 of 2), Foreign Key | The supplier. |
| price | REAL | No |  |  | The price per unit in dollars. |

#### Foreign Keys

| Columns | References | On Update | On Delete |
| --- | --- | --- | --- |
| supplier_id | suppliers (id) | NO ACTION | NO ACTION |
| sku | parts (sku) | NO ACTION | NO ACTION |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| idx_part_suppliers_supplier | index | No | supplier_id | No |
| sqlite_autoindex_part_suppliers_1 | primary key | Yes | sku, supplier_id | No |

#### Sample Rows

| sku | supplier_id | price |
| --- | --- | --- |
| P-100 | 1 | 38.92 |
| P-100 | 2 | 34.36 |
| P-101 | 1 | 4.07 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### parts

- Description: A part the shop stocks.
- Kind: Table
- Primary Key: sku

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| sku | TEXT | No |  | Primary Key | The stock code. |
| name | TEXT | Yes |  |  | What the part is. |
| unit_cost | REAL | Yes |  |  | What the shop pays for one, in dollars. |
| bin_location | TEXT | No |  |  | Needs A Description |
| active | INTEGER | Yes | 1 |  | 1 when the part is still sold, 0 when it is retired. |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| sqlite_autoindex_parts_1 | primary key | Yes | sku | No |

#### Sample Rows

| sku | name | unit_cost | bin_location | active |
| --- | --- | --- | --- | --- |
| P-100 | Inner tube | 77.22 | *NULL* | 1 |
| P-101 | Brake pad set | 18.31 | B4 | 1 |
| P-102 | Chain | 59.59 | B1 | 1 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### repair_orders

- Description: A job to repair one bike.
- Kind: Table
- Primary Key: id

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| id | INTEGER | No |  | Primary Key | The repair order number. |
| bike_id | INTEGER | Yes |  | Foreign Key | The bike being repaired. |
| mechanic_id | INTEGER | No |  | Foreign Key | The mechanic assigned, if any. |
| opened_on | TEXT | Yes |  |  | The date the order was opened. |
| status | TEXT | Yes | 'open' |  | open, waiting or done. |
| odometer_km | INTEGER | No |  |  | The distance the bike has gone, in kilometres, when the customer knows it. |
| notes | TEXT | No |  |  | Anything the mechanic wants to remember. |

#### Foreign Keys

| Columns | References | On Update | On Delete |
| --- | --- | --- | --- |
| mechanic_id | mechanics (id) | NO ACTION | NO ACTION |
| bike_id | bikes (id) | NO ACTION | NO ACTION |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| idx_repair_orders_mechanic | index | No | mechanic_id | No |

#### Sample Rows

| id | bike_id | mechanic_id | opened_on | status | odometer_km | notes |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 26 | 1 | 2026-10-26 | done | 5025 | *NULL* |
| 2 | 4 | 3 | 2026-12-26 | done | 4462 | Rear brake rubbing; pads replaced and ca… |
| 3 | 10 | 1 | 2026-11-15 | waiting | 7994 | Customer reports a creak under load. |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### shop_settings

- Description: A few shop-wide settings, one per key.
- Kind: Table, Without Rowid, Strict
- Primary Key: key

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| key | TEXT | Yes |  | Primary Key | The name of the setting. |
| value | TEXT | Yes |  |  | Its value, as text. |

#### Indexes

| Name | Kind | Unique | Columns | Partial |
| --- | --- | --- | --- | --- |
| sqlite_autoindex_shop_settings_1 | primary key | Yes | key | No |

#### Sample Rows

| key | value |
| --- | --- |
| currency | CAD |
| opening_hours | 09:00-18:00 |
| tax_rate | 0.13 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.

### suppliers

- Description: A company the shop buys parts from.
- Kind: Table
- Primary Key: id

#### Columns

| Column | Type | Required | Default | Key | Description |
| --- | --- | --- | --- | --- | --- |
| id | INTEGER | No |  | Primary Key | The supplier number. |
| name | TEXT | Yes |  |  | The company name. |
| lead_days | INTEGER | Yes | 7 |  | The usual days from order to delivery. |

#### Sample Rows

| id | name | lead_days |
| --- | --- | --- |
| 1 | Northgate Cycle Supply | 13 |
| 2 | Riverbend Components | 13 |
| 3 | Oakhill Wholesale | 9 |

The first 3 rows. Text over 40 characters is cut and ends with an ellipsis. Masked columns show \*\*\*.
