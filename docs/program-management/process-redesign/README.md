# Process redesign: refunds by email

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** Waiting, not slow agents, makes refunds late. Tickets and roles are invented. **The modelled median falls from 143.6 to 24.6 hours.**

<details>
<summary>About this page</summary>

A before-and-after write-up for one support process: what slows it, which suspected causes the data supports, what changes, who owns the result and when the process should be retired.

**Overview:** A customer emails to ask for money back and waits days. This page checks where the waiting happens before changing anything.

The process, its tickets and its roles are invented. Claude, an AI assistant, wrote the tickets, the causes and the page, and Iqrar Rizvi has reviewed them. Nothing here has been tried: every "after" figure is worked out from the same invented tickets, not measured.

</details>

## The process today

1. The customer emails a refund request.
2. If the order number is missing, an agent asks for it and waits.
3. An agent checks the order.
4. A supervisor approves it.
5. Finance pays approved refunds.

## Root causes

<details>
<summary>Show details</summary>

<!-- gen:rule -->
A cause is confirmed when its hours are at least 10% of all the hours in the sample of 20 tickets.
<!-- /gen:rule -->

<!-- gen:causes -->
| Cause | Claim | Tickets touched | Hours | Share of all hours | Verdict |
|---|---|---|---|---|---|
| C1 | Requests arrive without an order number, so the agent writes back and waits | 8 of 20 | 352 | 12.7% | confirmed |
| C2 | Every refund waits for a supervisor, whatever its size | 20 of 20 | 487 | 17.6% | confirmed |
| C3 | Finance pays once a week | 20 of 20 | 1920 | 69.3% | confirmed |
| C4 | Agents take too long to work a request | 20 of 20 | 11.8 | 0.4% | rejected |
<!-- /gen:causes -->

C4 is an easy guess to make, and the tickets do not support it: the work itself is a very small part of the time. Nothing in the redesign asks agents to go faster.

</details>

## The redesign

<details>
<summary>Show details</summary>

<!-- gen:changes -->
| Change | Answers | What changes | Owner | What to watch |
|---|---|---|---|---|
| N1 | C1 | A request form that cannot be sent without an order number | Support lead | Requests sent back for details |
| N2 | C2 | The agent approves a refund under the small refund limit | Support lead | A weekly sample of agent approvals, checked by a supervisor; monthly once two reviews in a row find no wrong approval |
| N3 | C3 | Finance pays approved refunds every working day | Finance lead | Approved refunds unpaid after one day |
<!-- /gen:changes -->

<!-- gen:limits -->
The small refund limit is 100: a refund of exactly 100 still goes to a supervisor. A daily payment run is modelled as at most 24 hours of waiting.
<!-- /gen:limits -->

N2 removes a second pair of eyes from small refunds. The weekly sample is what replaces it, and it should be running before the change starts.

</details>

## Before and after

<!-- gen:model -->
| Version | Median hours from request to payment |
|---|---|
| Today | 143.6 |
| Only N1 | 115.1 |
| Only N2 | 128.4 |
| Only N3 | 58.9 |
| All changes | 24.6 |
<!-- /gen:model -->

<!-- gen:result -->
**Modelled result:** the median falls from 143.6 to 24.6 hours on the same tickets. The target of 72 hours is met in the model.
<!-- /gen:result -->

## Owner and measure

<!-- gen:measure -->
| Outcome measure | Owner | Target | First review |
|---|---|---|---|
| Median hours from request to payment | Support lead | 72 hours or less | 2027-01-29 |
<!-- /gen:measure -->

## When to retire it

<!-- gen:retire -->
- The order system offers a refund button to the customer, so the form is no longer used.
- Fewer than five refunds a month for three months: fold refunds back into the general queue.
<!-- /gen:retire -->

## What this does not show

- **A model, not a result.** The after figures assume each change removes its wait completely and changes nothing else. A real form would still be filled in wrongly sometimes, and daily payment might find new queues.
- **Causes and limit chosen with the data.** The same author wrote the tickets and the claims, and set the limit after seeing the shares: at 20% only the weekly payment would pass. The page shows how a claim is tested, not what slows real refunds.
- **A share of hours is one test.** A small share can still matter, for example if it were the part customers complain about.

## Keeping it honest

[`refunds.json`](refunds.json) is the source. [`scripts/process-redesign.mjs`](../../../scripts/process-redesign.mjs) writes the tables, and [its test](../../../scripts/process-redesign.test.mjs) runs with the root tests and fails if a cause's verdict changes, a change rests on a rejected cause, a confirmed cause has no change, or a table differs from the data.
