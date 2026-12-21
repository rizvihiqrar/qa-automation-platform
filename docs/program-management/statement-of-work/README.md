# Statement of work and change requests: a template pair and a scope-change test

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** A script finds work done without an approved change. The contract and work log are invented. **5 of 5 planted mistakes caught.**

<details>
<summary>About this page</summary>

A one-page statement of work, a one-page change-request form, and a script that reads a work log and finds the changes nobody approved.

**Overview:** A statement of work says what will be built, for how much and by when. When someone asks for more, that is a change, and a change should say what it costs, how many days it adds and who agreed to it before anyone starts. This page has the two forms and a check that finds work done without that.

Every figure and name is invented. Claude, an AI assistant, wrote the templates, made up the log and planted five mistakes in it, and Iqrar Rizvi has reviewed them. No real contract is behind this.

</details>

## Result

<!-- gen:summary -->
|  |  |
|---|---|
| Work entries in the log | 14 |
| Change requests | 6 |
| Mistakes planted in the log and the change requests | 5 |
| Caught by the scope-change test | 5 of 5 |
| Raised that were not planted | 0 |
<!-- /gen:summary -->

## The statement of work template

<details>
<summary>Show details</summary>

One page, in this order. A section that is left empty is a decision nobody made.

| Section | What goes in it |
|---|---|
| Parties and date | Who buys, who supplies, who signs for each, and the day it starts |
| Purpose | One or two sentences on why the work exists |
| Deliverables | Each with an ID, a name, a size in days and a price. Work not listed here is not in the contract |
| Out of scope | What a reader might assume is included and is not |
| Schedule | Start, end and any dates the client must meet (for example, giving access) |
| Price and payment | Day rate or fixed price, and when invoices are due |
| Acceptance | Who accepts each deliverable and what they check |
| Change control | How a change is asked for, who may approve it, and how much each may approve |
| Assumptions | What the price and dates rely on; if one fails, the change process starts |

</details>

## The change-request template

<details>
<summary>Show details</summary>

One page for one change. It is not approved until every line has an answer.

| Line | What goes in it |
|---|---|
| ID, title and date | `CR-n`, a short name, the day it was raised |
| Raised by | A person, with the reason for the change |
| What changes | The work added, removed or altered, and which deliverable it touches |
| Cost | In the contract currency, from the day rate |
| Schedule impact | Working days added to the end date. Zero is an answer; blank is not |
| Effect on the rest | Risks, tests and handover work the change adds |
| Approval | The role, the person and the date. The approver must be allowed to approve this cost and this many days |
| Status | Pending until approved. Work starts on the day of approval or later |

</details>

## The scope-change test

Five rules, applied to every entry in the log and every change request:

1. Work must be in a deliverable or under a change request. Anything else is a scope change nobody asked for.
2. A change request that is still pending covers no work.
3. Work must not start before the change request was approved.
4. An approval must be within the approver's limit, in cost and in days.
5. A change request must show its cost and its schedule impact, and an approved one must show who approved it and when.

## The invented contract

<details>
<summary>Show details</summary>

Release 2.0 of a demo web app, from 2026-09-07 to 2026-10-09, at a day rate of CAD 800.

<!-- gen:deliverables -->
| ID | Deliverable | Days | Price |
|---|---|---|---|
| D1 | Login and account screens | 12 | CAD 9,600 |
| D2 | Report export | 8 | CAD 6,400 |
| D3 | Test report and handover | 4 | CAD 3,200 |
|  | **Contract total** | **24** | **CAD 19,200** |
<!-- /gen:deliverables -->

Who may approve a change:

<!-- gen:authority -->
| Approver | Up to (cost) | Up to (working days) |
|---|---|---|
| Project manager | CAD 1,600 | 2 |
| Program sponsor | CAD 8,000 | 10 |
<!-- /gen:authority -->

</details>

## The change requests

<details>
<summary>Show details</summary>

<!-- gen:requests -->
| ID | Change | Raised | Cost | Days | Status | Approved by | On |
|---|---|---|---|---|---|---|---|
| CR-1 | A status column in the CSV export | 2026-09-10 | CAD 800 | 1 | Approved | Project manager | 2026-09-11 |
| CR-2 | A second export format, PDF | 2026-09-14 | CAD 4,800 | 6 | Approved | Program sponsor | 2026-09-16 |
| CR-3 | Dark colours on the login screen | 2026-09-17 | CAD 1,600 | 2 | Pending | – | – |
| CR-4 | An audit log of exports | 2026-09-21 | CAD 2,400 | 3 | Approved | Program sponsor | 2026-09-28 |
| CR-5 | Single sign-on | 2026-09-23 | CAD 6,400 | 8 | Approved | Project manager | 2026-09-24 |
| CR-6 | Bulk import of accounts | 2026-09-25 | CAD 3,200 | **None shown** | Approved | Program sponsor | 2026-09-28 |
<!-- /gen:requests -->

</details>

## The work log

<details>
<summary>Show details</summary>

<!-- gen:log -->
| ID | Date | Work | In |
|---|---|---|---|
| W-01 | 2026-09-08 | Build the login screen | D1 |
| W-02 | 2026-09-09 | Build the account screen | D1 |
| W-03 | 2026-09-11 | Add the status column to the CSV | CR-1 |
| W-04 | 2026-09-15 | Build the CSV export | D2 |
| W-05 | 2026-09-16 | Build the PDF export | CR-2 |
| W-06 | 2026-09-18 | Restyle the login screen in dark colours | CR-3 |
| W-07 | 2026-09-22 | Build the export audit log screen | CR-4 |
| W-08 | 2026-09-24 | Rework the navigation menu | null |
| W-09 | 2026-09-25 | Set up single sign-on | CR-5 |
| W-10 | 2026-09-28 | Write the test report | D3 |
| W-11 | 2026-09-29 | Import accounts in bulk | CR-6 |
| W-12 | 2026-09-30 | Fix the CSV header row | D2 |
| W-13 | 2026-10-01 | Test the export end to end | D2 |
| W-14 | 2026-10-02 | Hand over the release notes | D3 |
<!-- /gen:log -->

</details>

## What the test found

<details>
<summary>Show details</summary>

<!-- gen:findings -->
| # | Finding | What the test saw |
|---|---|---|
| 1 | Under a change request that is not approved | W-06 (2026-09-18): "Restyle the login screen in dark colours" is under CR-3, which is pending, not approved |
| 2 | Started before the approval | W-07 (2026-09-22): "Build the export audit log screen" started 6 days before CR-4 was approved on 2026-09-28 |
| 3 | In no deliverable and under no change request | W-08 (2026-09-24): "Rework the navigation menu" is in no deliverable and under no change request |
| 4 | Approved above the approver’s limit | CR-5: approved by the Project manager, who may approve up to CAD 1,600 and 2 days; this is CAD 6,400 and 8 days |
| 5 | Missing a cost, a schedule impact or an approval | CR-6: shows no schedule impact |
<!-- /gen:findings -->

<!-- gen:revised -->
**Contract after the change requests that stand** (CR-1, CR-2, CR-4): CAD 27,200 and 34 days, ending 2026-10-23. That is CAD 8,000 and 10 working days on top of the original CAD 19,200, ending 2026-10-09. A change request with a finding does not count until it is put right.
<!-- /gen:revised -->

</details>

## What the test cannot see

- It trusts the log. Work that was done and never written down is invisible to it.
- It checks that an approval exists and is within the limit, not that the approver understood the change.
- A change that is approved on paper and was agreed to in a hallway first would pass; the date check only catches work logged before the approval date.
- The prices, days and limits are invented, so the figures say nothing about what changes cost in practice.

## Run it

```
node scripts/statement-of-work.mjs          # check the data and the page
node scripts/statement-of-work.mjs --write  # rewrite the generated tables
node --test scripts/statement-of-work.test.mjs
```

The facts live in [change-log.json](change-log.json). The test puts each kind of mistake into a copy of it and expects the check to name it.
