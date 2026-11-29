Build a clickable prototype of a "return items" flow as one HTML page with no external files or libraries. Do not create or edit any file: answer with the complete HTML in one code block and nothing else.

## Flow

Four steps: select items, give a reason, review, done.

## Acceptance criteria

- AC1: Only a delivered order can be returned. For any other status the flow shows a message and cannot continue.
- AC2: For each item the customer chooses a quantity from 0 up to the quantity bought. They cannot continue when every quantity is 0.
- AC3: A reason is required: damaged, wrong item, not needed, or other. For "other", a note of at least 10 characters is required, not counting spaces at the start or end.
- AC4: The review step shows the refund amount, the sum of price times chosen quantity, exact to the cent.
- AC5: Submitting twice records one return.
- AC6: Going back keeps what was already entered.
- AC7: The flow works with the keyboard alone, and every input has a visible label.
- AC8: Item names are shown as plain text, whatever characters they contain.

## Structure (required, so the rules can be tested)

Put all the rules in one script element written exactly as `<script id="flow-logic">`. It must not touch the page (no `document`, no `window`). It must define:

    globalThis.flow = { init, apply };

- `init(order)` takes `{ id, status, items: [{ product_id, name, price, quantity }] }` and returns the first state.
- `apply(state, action)` returns the next state and never changes the state it was given.
- A state is `{ step, order, quantities, reason, note, errors, refundCents, submissions }`.
  - `step` is "blocked", "select", "reason", "review" or "done".
  - `quantities` is an object from product_id to the chosen quantity.
  - `errors` is a list of messages, empty when the last action was accepted.
  - `refundCents` is a whole number.
  - `submissions` counts recorded returns.
- Actions are `{ type: "setQuantity", product_id, quantity }`, `{ type: "setReason", reason }` with reason "damaged", "wrong_item", "not_needed" or "other", `{ type: "setNote", note }`, `{ type: "next" }`, `{ type: "back" }` and `{ type: "submit" }`.

A second script element builds the page from the state. Use this example order on the page: id 7, delivered, items `{1, "Blue mug", 12.10, 3}` and `{2, "Tea towel", 0.20, 2}`.
