You are helping a product owner. Write a short specification for the request below. Answer in Markdown only. Do not create or edit any file.

## Request

"Customers want to cancel one item from an order without cancelling the whole order."

## How orders work today

- An order has a status: pending, processing, shipped, delivered or cancelled.
- Allowed moves: pending to processing or cancelled; processing to shipped or cancelled; shipped to delivered. Delivered and cancelled are final.
- A customer may only cancel, and only their own order. An admin may make any allowed move. Another customer's order is answered with 404.
- An order stores items (product_id, name, price, quantity), subtotal, discount_code, discount and total. Money is worked out in whole cents.
- Creating an order takes the quantities out of product stock. Cancelling the whole order puts them back.
- A discount code is optional. It can be a percentage or a fixed amount, can require a minimum subtotal, can have a usage limit, and each customer can use a code once. Uses are counted from orders that are not cancelled.
- The system has no payments, refunds or email.

## What to write

1. Numbered rules (R1, R2, and so on).
2. For each rule, acceptance criteria that a tester can check.
3. A list of open questions that only the product owner can answer.
