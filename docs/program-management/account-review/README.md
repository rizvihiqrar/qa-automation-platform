# Strategic account review: invented customers

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** A monthly review of three numbers gives notice of some escalations, not all. Accounts and figures are invented. **3 of 5 escalations had an earlier warning.**

<details>
<summary>About this page</summary>

A written review for one customer account, filled in each month: how usage is moving, which escalations are open, what could go wrong and who acts. Three warning rules then run over six months of history to show how many escalations a review would have seen coming.

**Overview:** An escalation is a customer saying something is wrong loudly enough that managers get involved. This page asks whether a monthly look at three numbers would have given notice, and shows where it would not.

Every account and number is invented. Claude, an AI assistant, wrote the histories, the rules and the page, and Iqrar Rizvi has reviewed them. No real customer or account review is behind it.

</details>

## The template

1. **Usage trend:** weekly users, tickets and the oldest open high-priority ticket, review by review.
2. **Open escalations:** what each is and how long it has been open.
3. **What changed since the last review.**
4. **Risks:** each with one owner, one action and a date.

## Warning rules

<!-- gen:rules -->
| Warning | Raised when |
|---|---|
| usage fell | Weekly users are down 20% or more since the review before |
| tickets jumped | 6 or more tickets in the cycle, and at least 2 times the cycle before |
| old high-priority ticket | A high-priority ticket has been open more than 14 days |
<!-- /gen:rules -->

## A filled review: ACC-C, 1 November 2026

<details>
<summary>Show details</summary>

### Usage trend

<!-- gen:trend -->
| Review | Weekly users | Tickets | Oldest high-priority ticket (days) | Warnings |
|---|---|---|---|---|
| 2026-06-01 | 210 | 8 | 0 | None |
| 2026-07-01 | 214 | 7 | 6 | None |
| 2026-08-01 | 209 | 9 | 0 | None |
| 2026-09-01 | 212 | 8 | 12 | None |
| 2026-10-01 | 205 | 7 | 21 | old high-priority ticket |
| 2026-11-01 | 188 | 9 | 39 | old high-priority ticket |
<!-- /gen:trend -->

### Open escalations

<!-- gen:open -->
| Raised | Escalation | Days open |
|---|---|---|
| 2026-10-12 | A sign-in defect blocks their month-end work | 20 |
<!-- /gen:open -->

### What changed

<!-- gen:changed -->
The sign-in defect is still open 20 days after the escalation, and weekly users fell from 205 to 188.
<!-- /gen:changed -->

### Risks and actions

<!-- gen:risks -->
| Risk | Owner | Action | Due |
|---|---|---|---|
| The defect is still open at the next month end | Accounts team lead | Send a fix date, or a written workaround | 2026-11-06 |
| Users move their month-end work elsewhere and do not come back | Account owner | Ask their manager which tasks have moved | 2026-11-13 |
| The next update is promised and not sent | Support lead | Write to them every Friday while the escalation is open | 2026-11-06 |
<!-- /gen:risks -->

</details>

## Would the reviews have seen it coming?

<!-- gen:window -->
An escalation counts as seen coming when a review dated before it, by 60 days at most, raised a warning.
<!-- /gen:window -->

<!-- gen:history -->
| Account | Escalation | What happened | Seen coming | First warning |
|---|---|---|---|---|
| ACC-A | 2026-08-20 | Half of the branch staff stopped using the new page | Yes | 2026-08-01, 19 days before |
| ACC-B | 2026-09-25 | Repeated upload failures raised by their manager | Yes | 2026-09-01, 24 days before |
| ACC-C | 2026-10-12 | A sign-in defect blocks their month-end work | Yes | 2026-10-01, 11 days before |
| ACC-D | 2026-09-15 | A price change nobody had told them about | No | None |
| ACC-F | 2026-11-05 | They say they are comparing other products | No | None |
<!-- /gen:history -->

<!-- gen:result -->
**Result:** 3 of 5 escalations had a warning at an earlier review, and 2 had none. Of 6 reviews with a warning, 3 were followed by an escalation, 1 was not, and 2 are too recent to judge.
<!-- /gen:result -->

- **Missed, no signal:** ACC-D's complaint about a price change shows in none of the three numbers. Only talking to the customer would find it.
- **Missed, too slow:** ACC-F lost 40% of its users across the six reviews, about a tenth at a time. A rule that compares one review with the one before never fires. Comparing with three reviews back would be the next rule to try.
- **False alarm:** ACC-E's usage dipped in July and came back, the way a holiday month would look.

## What this does not show

- **Not a measure of the rules in use.** The same author wrote the histories and the rules, including the two misses and the false alarm. The counts show that the script scores them correctly, not how well the rules would do on real customers.
- **Too few accounts** for any rate to mean something.
- **A warning is not a save.** Nothing here shows that acting on a warning would have stopped an escalation.

## Keeping it honest

[`accounts.json`](accounts.json) is the source, with an answer key. [`scripts/account-review.mjs`](../../../scripts/account-review.mjs) writes the tables, and [its test](../../../scripts/account-review.test.mjs) runs with the root tests and fails if the rules stop matching the answer key, a risk lacks an owner, action or later date, or a table differs from the data.
