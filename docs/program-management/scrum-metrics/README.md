# Sprint metrics: two invented sprints

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** Two sprints give a forecast range, not a trend. Backlog, dates and points are invented. **3 to 4 more sprints for the 50 points left.**

<details>
<summary>About this page</summary>

Velocity, predictability and cycle time for two two-week sprints on a small backlog, and what they can and cannot say about the next one.

**Overview:** A sprint is a short, fixed stretch of work. These numbers describe how much a team finished, how much of its plan that was, and how long each piece took.

The backlog, dates and points are invented: no team ran these sprints. Claude, an AI assistant, wrote the page and its data, and Iqrar Rizvi has reviewed them. No certification or practice test score is recorded here, no Scrum or SAFe experience is claimed, and SAFe (a framework for many teams together) is not covered.

</details>

## Definitions

| Measure | How it is worked out here |
|---|---|
| Velocity | Points of all work finished inside the sprint, planned or added |
| Predictability | Points of planned work finished, as a share of the points planned |
| Cycle time | Calendar days from the day work started to the day it finished, counted in the sprint that finished it |

The [Scrum Guide](https://scrumguides.org/scrum-guide.html) does not define velocity or predictability: they are habits many teams have added.

## Result

<!-- gen:summary -->
| Sprint | Planned points | Planned and done | Added and done | Velocity | Predictability | Median cycle time (days) | Not finished |
|---|---|---|---|---|---|---|---|
| Sprint 1 (2026-10-05 to 2026-10-16) | 21 | 13 | 1 | 14 | 62% | 2 | SM-04 |
| Sprint 2 (2026-10-19 to 2026-10-30) | 18 | 18 | 0 | 18 | 100% | 5 | SM-10 |
<!-- /gen:summary -->

<!-- gen:outlook -->
**Forecast:** 50 points remain. At the velocities seen, that is 3 to 4 more sprints.
<!-- /gen:outlook -->

## Reading the numbers

- **Sprint 1 missed its plan because of one item.** SM-04 was 8 of the 21 planned points and started a week in. Smaller pieces, or starting it first, would be the thing to try.
- **Sprint 2 looks better than it was.** SM-04 arrived part done, so some of its 8 points were work from Sprint 1. The rise from 14 to 18 is not a faster team.
- **One item was added to each sprint.** Sprint 1 finished it, so it counts in velocity and not in predictability. Sprint 2 did not.
- **Two sprints are not a trend.** The forecast is a range, and a third sprint could fall outside it.

## The items

<details>
<summary>Show details</summary>

<!-- gen:items -->
| Item | Work | Points | Sprints | Started | Done | Cycle time (days) |
|---|---|---|---|---|---|---|
| SM-01 | Show why an upload was refused | 3 | Sprint 1 | 2026-10-05 | 2026-10-07 | 2 |
| SM-02 | Lock an account after repeated wrong passwords | 5 | Sprint 1 | 2026-10-06 | 2026-10-12 | 6 |
| SM-03 | Fix the cart count after sign-out | 2 | Sprint 1 | 2026-10-08 | 2026-10-09 | 1 |
| SM-04 | Keep a cart between visits | 8 | Sprint 1, Sprint 2 | 2026-10-12 | 2026-10-22 | 10 |
| SM-05 | Label every form field | 3 | Sprint 1 | 2026-10-13 | 2026-10-16 | 3 |
| SM-06 | Correct a spelling on the sign-in page | 1 | Sprint 1 (added) | 2026-10-14 | 2026-10-15 | 1 |
| SM-07 | Time out an idle session | 3 | Sprint 2 | 2026-10-19 | 2026-10-21 | 2 |
| SM-08 | Search orders by date | 5 | Sprint 2 | 2026-10-21 | 2026-10-29 | 8 |
| SM-09 | Send a receipt for an order | 2 | Sprint 2 | 2026-10-26 | 2026-10-28 | 2 |
| SM-10 | Retry a receipt that failed to send | 2 | Sprint 2 (added) | 2026-10-27 | Not yet |  |
<!-- /gen:items -->

</details>

## Keeping it honest

[`sprints.json`](sprints.json) is the source. [`scripts/scrum-metrics.mjs`](../../../scripts/scrum-metrics.mjs) writes the tables, and [its test](../../../scripts/scrum-metrics.test.mjs) runs with the root tests and fails if the numbers differ from the ones worked by hand, unfinished work disappears between sprints, or a table differs from the data. The sentences under "Reading the numbers" are written by hand and only the tables are generated.
