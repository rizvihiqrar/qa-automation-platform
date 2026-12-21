# Business case: self-serve password reset

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** Self-serve password reset beats a better help article on the base figures. All figures are invented. **Worth CAD 19,848 over 36 months.**

<details>
<summary>About this page</summary>

Three ways to cut the agent time spent on password resets, their cost, benefit and payback, and which assumption would change the decision.

**Overview:** Is it worth building a button that resets a forgotten password, or would a better help page do? The answer depends on a few guesses, and this page shows which guesses matter.

Every figure is invented. Claude, an AI assistant, chose them and wrote the page, and Iqrar Rizvi has reviewed them. No such feature has been priced or built for this case.

</details>

## Recommendation

<!-- gen:recommendation -->
**Recommendation:** C, self-serve password reset. On the base figures it is worth CAD 19,848 over 36 months, CAD 12,168 more than the next best (B), for CAD 5,400 more at the start.
<!-- /gen:recommendation -->

## The options

<!-- gen:options -->
| Option | Cost to start | Saved each month, after running cost | Net over 36 months | Pays back in | Main risk |
|---|---|---|---|---|---|
| A Leave it as it is | CAD 0 | CAD 0 | CAD 0 | Nothing to pay back | Agent time grows with the number of users |
| B A better help article | CAD 600 | CAD 230 | CAD 7,680 | 3 months | People may not find or read it |
| C Self-serve password reset | CAD 6,000 | CAD 718 | CAD 19,848 | 9 months | A reset flow is a way into accounts, so it needs security testing before release |
<!-- /gen:options -->

The saving is agent time that is no longer spent: resets each month, times minutes for each, times the cost of an hour, times the share the option removes. Net is the monthly saving after running cost, times the months, less the cost to start.

## Assumptions

<details>
<summary>Show details</summary>

<!-- gen:assumptions -->
| Assumption | Low | Base | High |
|---|---|---|---|
| Password resets handled by an agent each month | 60 | 120 | 200 |
| Agent minutes for one reset | 6 | 12 | 18 |
| Cost of an agent hour | 30 | 40 | 55 |
| Months the change stays useful | 9 | 36 | 48 |
| Help article: cost to write | 300 | 600 | 1,500 |
| Help article: monthly upkeep | 0 | 10 | 30 |
| Help article: share of resets it removes | 10% | 25% | 40% |
| Self-serve reset: cost to build and test | 4,000 | 6,000 | 12,000 |
| Self-serve reset: monthly running cost | 20 | 50 | 150 |
| Self-serve reset: share of resets it removes | 40% | 80% | 90% |
<!-- /gen:assumptions -->

</details>

## Sensitivity: one assumption at a time

<details>
<summary>Show details</summary>

<!-- gen:count -->
**2 of 20** single moves change the decision.
<!-- /gen:count -->

<!-- gen:turning -->
| Assumption | Base | The choice changes past | To |
|---|---|---|---|
| Months the change stays useful | 36 | 11.1 | B A better help article |
| Self-serve reset: share of resets it removes | 80% | 45% | B A better help article |
<!-- /gen:turning -->

<!-- gen:grid -->
| Assumption | Moved to | Net of B | Net of C | Choice | Decision changes |
|---|---|---|---|---|---|
| Password resets handled by an agent each month | low (60) | CAD 3,360 | CAD 6,024 | C | No |
| Password resets handled by an agent each month | high (200) | CAD 13,440 | CAD 38,280 | C | No |
| Agent minutes for one reset | low (6) | CAD 3,360 | CAD 6,024 | C | No |
| Agent minutes for one reset | high (18) | CAD 12,000 | CAD 33,672 | C | No |
| Cost of an agent hour | low (30) | CAD 5,520 | CAD 12,936 | C | No |
| Cost of an agent hour | high (55) | CAD 10,920 | CAD 30,216 | C | No |
| Months the change stays useful | low (9) | CAD 1,470 | CAD 462 | B | **Yes** |
| Months the change stays useful | high (48) | CAD 10,440 | CAD 28,464 | C | No |
| Help article: cost to write | low (300) | CAD 7,980 | CAD 19,848 | C | No |
| Help article: cost to write | high (1,500) | CAD 6,780 | CAD 19,848 | C | No |
| Help article: monthly upkeep | low (0) | CAD 8,040 | CAD 19,848 | C | No |
| Help article: monthly upkeep | high (30) | CAD 6,960 | CAD 19,848 | C | No |
| Help article: share of resets it removes | low (10%) | CAD 2,496 | CAD 19,848 | C | No |
| Help article: share of resets it removes | high (40%) | CAD 12,864 | CAD 19,848 | C | No |
| Self-serve reset: cost to build and test | low (4,000) | CAD 7,680 | CAD 21,848 | C | No |
| Self-serve reset: cost to build and test | high (12,000) | CAD 7,680 | CAD 13,848 | C | No |
| Self-serve reset: monthly running cost | low (20) | CAD 7,680 | CAD 20,928 | C | No |
| Self-serve reset: monthly running cost | high (150) | CAD 7,680 | CAD 16,248 | C | No |
| Self-serve reset: share of resets it removes | low (40%) | CAD 7,680 | CAD 6,024 | B | **Yes** |
| Self-serve reset: share of resets it removes | high (90%) | CAD 7,680 | CAD 23,304 | C | No |
<!-- /gen:grid -->

</details>

## Before deciding

- **Ask how long the current sign-in will last.** If it is being replaced soon, the article wins.
- **Find the share a reset flow really removes**, for instance from a trial with one group. It is the other guess the decision rests on.
- **Put the security testing in the build cost.** A reset flow that lets the wrong person in could cost more than anything in these tables.

## What this does not show

- **One at a time.** Two guesses wrong together can do more than either alone: few resets and a low share together would make option C lose money.
- **Saved time is not saved money** unless the time is used for something else or fewer hours are paid for.
- **No discounting.** A dollar saved in the third year counts the same as one today.
- **No benefit to users** is priced, though not waiting for an agent is worth something.

## Keeping it honest

[`case.json`](case.json) is the source. [`scripts/business-case.mjs`](../../../scripts/business-case.mjs) writes the tables, and [its test](../../../scripts/business-case.test.mjs) runs with the root tests and fails if an assumption's range is out of order, the set of decision-changing assumptions differs from the one expected, a sentence written by hand stops being true, or a table differs from the data.
