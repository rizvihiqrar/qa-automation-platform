# Specification: Cancel a single item from an order (partial cancellation)

## Summary

A customer (or admin) can cancel some or all of the quantity of one item on an order without cancelling the rest of the order. Cancelling items returns the cancelled units to stock and recalculates the order's subtotal, discount and total. When the last remaining item is cancelled the order becomes `cancelled`, exactly as a whole-order cancellation does today. No payments, refunds or email are involved.

## Definitions

- **Active quantity** — the quantity of an item that has not been cancelled (`quantity − cancelled_quantity`).
- **Remaining cancellable quantity** — same as active quantity for the requested item.
- **Item cancellation** — a request to cancel `n` units of one item on one order.
- **Whole-order cancellation** — the existing behaviour that cancels the order and returns all stock.

---

## A. Access and permissions

**R1 — Ownership.** A customer may cancel items only on their own order. A request against another customer's order is answered `404`, identical to a nonexistent order, and changes nothing.

- **AC1** Customer A cancels an item on customer B's order → `404`, and B's order, stock and totals are unchanged.
- **AC2** Customer A cancels an item on a nonexistent order id → `404` with the same body shape as AC1.
- **AC3** Unauthenticated request → `401`.

**R2 — Admin.** An admin may cancel items on any order, subject to the same status and quantity rules as a customer.

- **AC1** Admin cancels 1 unit on customer A's `pending` order → `200`, stock restored, totals recalculated.
- **AC2** Admin request on a `shipped` order → rejected per R5, nothing changed.

## B. When item cancellation is allowed

**R3 — Allowed statuses.** Item cancellation is allowed only while the order is `pending` or `processing`. The order keeps that status unless R6 applies.

- **AC1** `pending` order, cancel 1 of 2 units → `200`; order status remains `pending`.
- **AC2** `processing` order, cancel all units of one line → `200`; order status remains `processing` if other lines remain.

**R4 — Rejected statuses.** On a `shipped`, `delivered` or `cancelled` order, every item cancellation is rejected with `409`; no stock, totals, discount usage or item data change.

- **AC1** `shipped` order → `409`; product stock unchanged.
- **AC2** Already-`cancelled` order → `409`; stock is **not** restored a second time.
- **AC3** `delivered` order → `409`.

**R5 — No status regression.** Item cancellation never moves an order to `processing`, `shipped` or `delivered`, and never reopens a final order.

- **AC1** Cancelling items on a `pending` order never produces `processing`.
- **AC2** No request can turn a `cancelled` or `delivered` order into a non-final status.

**R6 — Last item cancelled.** When the active quantity of every line reaches zero, the order status becomes `cancelled` in the same transaction, and the existing whole-order cancellation effects apply once (R10, R19).

- **AC1** Order with one line of 2 units; cancel 1, then 1 → first `200` (status `pending`), second `200` (status `cancelled`).
- **AC2** Order with two lines; cancel all of line 1, then all of line 2 → status `cancelled` only after the second request.
- **AC3** After R6 fires, stock returned for the order equals the original ordered quantity, no more.

## C. Request and quantity rules

**R7 — Quantity input.** A request states an order, an item and a quantity that is an integer `≥ 1`.

- **AC1** Quantity `0`, negative, fractional or non-numeric → `422`, nothing changed.
- **AC2** Item that does not belong to the order → `404` (or `422`; see Q9), nothing changed.

**R8 — Over-cancellation.** Requesting more than the remaining cancellable quantity is rejected with `422`; the request is all-or-nothing.

- **AC1** Line of 5, already 2 cancelled, request 4 → `422`; `cancelled_quantity` stays 2 and stock is unchanged.
- **AC2** Same line, request 3 → `200`; `cancelled_quantity` becomes 5, active quantity 0.
- **AC3** Line of 1, request 2 → `422`, no partial effect.

**R9 — Partial keeps the line.** A partial cancellation reduces the active quantity and leaves the line visible with its original `price` and `name`.

- **AC1** Cancel 2 of 5 → line still present, `quantity` 5, `cancelled_quantity` 2, active 3.
- **AC2** The price charged for remaining units is the price stored on the order, not the current catalogue price.

**R10 — Repeat requests.** Each accepted request cancels the stated quantity again, up to the remaining amount; it is not automatically idempotent.

- **AC1** Cancel 1 of 3 twice → both `200`, `cancelled_quantity` 2, stock +2.
- **AC2** Cancel 1 of 3 three times → `200`, `200`, `200` (third empties the line / cancels order per R6).
- **AC3** A fourth request → `409` (order now `cancelled`) or `422`; no further stock movement.

## D. Stock

**R11 — Return cancelled units.** Each accepted item cancellation adds exactly the cancelled quantity back to that product's stock, in the same transaction as the order change.

- **AC1** Product stock 10, cancel 2 units → stock 12.
- **AC2** If the transaction fails, stock is unchanged and the request returns an error.

**R12 — Never double-restore.** Over the life of an order, total stock returned equals total units cancelled; the R6 transition adds nothing extra.

- **AC1** Order of 4 units, cancelled 1 + 1 + 2 → stock returned 4 in total.
- **AC2** Then a whole-order cancellation attempt on the now-`cancelled` order → rejected, stock unchanged.

## E. Money

**R13 — Subtotal.** After an accepted cancellation, `subtotal` = sum over lines of `price × active quantity`, in whole cents.

- **AC1** 3 × $10.00 and 2 × $25.00 (subtotal $80.00); cancel 2 of the first → subtotal $60.00.
- **AC2** Cancel the whole second line → subtotal $10.00.
- **AC3** Subtotal is always a whole number of cents.

**R14 — Discount.** The discount is recalculated from the same code definition against the new subtotal, using the same formula and rounding as order creation.

- **AC1** 10% code, subtotal drops $80.00 → $60.00, discount $8.00 → $6.00.
- **AC2** Fixed $15 code, subtotal drops to $10.00 → discount does not exceed the subtotal (see Q4).
- **AC3** A percentage result with a fractional cent is rounded the same way as at creation.

**R15 — Minimum subtotal.** If the code had a minimum subtotal and the new subtotal falls below it, the discount is removed (see Q3).

- **AC1** Code requires $50.00, new subtotal $40.00 → `discount` 0.
- **AC2** Removing the discount does not restore or re-consume a code use.

**R16 — Total.** `total = subtotal − discount`, never below zero.

- **AC1** Subtotal $60.00, discount $6.00 → total $54.00.
- **AC2** Discount equal to or greater than subtotal → total 0, not negative.

**R17 — No money movement.** Item cancellation produces no payment, refund, credit, invoice or email. Money already collected is handled outside this system (see Q2).

- **AC1** Cancelling items triggers no outbound email and creates no refund record.
- **AC2** The order's payment-related fields, if any exist, are unchanged.

**R18 — Audit trail.** Each cancellation records item, quantity, timestamp and actor (customer or admin) and is retrievable with the order.

- **AC1** After two cancellations the order shows two entries with correct quantities and actors.
- **AC2** The original ordered quantity is still visible after full cancellation.

## F. Discount code usage

**R19 — Uses while not cancelled.** A partially cancelled order still counts as a use of its discount code, because uses are counted from orders that are not cancelled.

- **AC1** Code with usage limit 1; order partially cancelled → code still counts as used; a second order with it is refused.
- **AC2** When R6 makes the order `cancelled`, the use is released exactly as whole-order cancellation does today.

## G. Consistency and responses

**R20 — Atomicity and concurrency.** Stock, item quantities, subtotal, discount, total, status and code usage change together or not at all. Concurrent requests on the same order cannot cancel more than the remaining quantity or restore stock twice.

- **AC1** Two simultaneous requests for the full remaining quantity → one `200`, one `422`/`409`; stock returned once.
- **AC2** Forced failure mid-transaction → no partial state persisted.

**R21 — Response and errors.** A successful request returns the updated order: each line's `quantity` and `cancelled_quantity`, `subtotal`, `discount`, `total`, and `status`. Errors: `401` unauthenticated, `404` wrong owner / unknown order / item not on order, `409` wrong status, `422` invalid or excessive quantity, `400` malformed body.

- **AC1** `200` body contains every field in the first sentence with recalculated values.
- **AC2** Each error case above returns the stated code and leaves the order unchanged.

## Worked example

Order: 3 × $10.00 (A), 2 × $25.00 (B), subtotal $80.00, code 10% off = $8.00, total $72.00.
Cancel 2 of A → subtotal $60.00, discount $6.00, total $54.00, stock A +2, order still `pending`.

---

## Open questions (product owner)

1. **Which statuses may lose items?** Recommendation: `pending` and `processing` only; `shipped`/`delivered` refused. Is cancelling a single item on a `shipped` order ever allowed?
2. **Money already paid.** With no refunds in the system, what should the customer be owed after a partial cancellation, and how is that settled outside the system?
3. **Discount on partial cancellation.** Recalculate the discount on the new subtotal, or keep the original discount amount? Recommendation: recalculate, and drop it if the minimum subtotal is no longer met.
4. **Fixed discount larger than the new subtotal.** Cap the discount at the subtotal (total 0), or keep the excess as credit? Recommendation: cap.
5. **Percentage rounding.** What is the exact rounding rule (e.g. half-up to the cent), and is it applied per line or on the subtotal? It must match order creation.
6. **Code usage on partial cancellation.** Confirm a partially cancelled order still consumes a use, and only a fully cancelled order releases it (R19).
7. **Undo.** Should a partial cancellation be reversible (re-add units, re-take stock) within some window, or is it final?
8. **Repeat/retry safety.** Should the API accept a client-supplied idempotency key so a retried request cannot cancel twice?
9. **Wrong item id.** Should an item that is not on the order return `404` or `422`?
10. **Missing product.** If the product or its stock record no longer exists, should cancellation still succeed (skipping the stock return) or be blocked?
11. **Whole-order endpoint.** Does the existing whole-order cancel stay, and is it the only way to cancel everything, or may clients loop item cancellations?
12. **Visibility.** Should customers see cancelled lines in order history, or only the remaining items and totals?