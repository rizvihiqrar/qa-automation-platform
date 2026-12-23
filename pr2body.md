## What
Dashboard PR 2 of 2: find things fast on a page with 61 packages.

- Search box and status pills (All, Slowest, Failing, Flaky, Recovered) with counts, above Packages. "Slowest" is the five longest medians.
- Every column in Packages and Run-by-run sorts on click (ascending, descending, with an arrow and `aria-sort`); a sort menu does the same on phones.
- Cross-highlight: clicking a bar in "Median job time" jumps to its package row; clicking a point on Run duration (or pressing Enter after arrow keys) opens run-by-run and highlights that run.
- The toolbar is hidden until the script runs, so the page still reads without JavaScript. Run-by-run stays collapsed.

## Checks
- 84 ci-dashboard tests pass (5 new). Deliberate break: removing the `[hidden]` rule fails the review-fixes test.
- Real page from live metrics.json, in a browser at 1366px and 390px: search, each pill, sorting both ways, both highlights, no sideways scroll, no page errors; with JavaScript off the toolbar stays hidden.

## Code review (medium, one round)
Real, fixed: Trigger and Result headers threw on click (no sort value in the cells); the toolbar's `hidden` was overridden by `display:flex`; on phones the card layout (`display:grid`) kept filtered rows visible.
Nits, fixed: focusable tip inside the sort button (p90 hint now the button title); Last failure sorted as text (now numeric); loose regex in a new test; the sort menu now stays in step with header clicks and Default restores the original order.
Wrong: none.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
