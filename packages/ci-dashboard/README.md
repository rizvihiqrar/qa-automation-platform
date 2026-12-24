# ci-dashboard

A dashboard of this repository's CI health: how often each package passes, how long its job takes, and which jobs are flaky. It's built from the GitHub Actions API after every CI run on `main` and published to GitHub Pages.

**Live:** https://rizvihiqrar.github.io/qa-automation-platform/

**In plain English:** a test suite is only useful if people trust it. This page shows at a glance whether the tests are reliable (do they pass consistently, or flip between pass and fail?) and whether they're getting slower.

---

## What It Shows

| Section | Shows |
|---|---|
| Top bar | A bar that stays at the top while you scroll: where you are (Iqrar Rizvi / the repository / CI Dashboard), links to the test reports and the Langfuse traces (only when those pages were published) and to GitHub Actions, and the light and dark button. On a phone it is two short lines. Once the summary tiles have scrolled out of sight, a thin strip slides in under it with the health word, runs, share green, median time, failing and flaky, so the state is always in view without freezing the charts |
| Status banner | One line under the title: Healthy, Watch or Needs attention, with how many main runs passed (for example "every package passed its latest run; 16/17 main runs passed (#781 schedule failed, since recovered); 0 flaky") and the date it was built. The colour always comes with the word |
| Headline | The number of CI jobs and, separately, the number of packages they belong to (for example "47 CI jobs from 35 packages"): qa-practice-api also runs on Postgres and through the Collector, banking-api also runs its UI tests, and typecheck and lint belong to no package |
| Summary tiles | Five tiles, each with a green, amber or red edge and a badge in words: runs analyzed, share of runs fully green, median run time (amber when a run took more than twice the median), failing now, flaky job results |
| Run duration | Wall-clock minutes per run, with a dashed line at the median. A run over twice the median is ringed in amber with its own numbers (never a guessed cause). A failed run gets a red mark with its run number |
| Job pass rate | The latest run's share of package jobs that passed, a dot for every run (red where a run failed, with a key under the dots), and the latest run in a sentence. It replaces a chart that was a flat line at 100% |
| Needs attention | A strip under the tiles with four counts: failing now, flaky, recovered, and packages with a wide p90 (the slowest 1 run in 10 takes more than twice the median). Click one to filter the Packages table below; click it again to clear. It says "Nothing needs attention" when all four are zero |
| Median job time by package | One full-width column of bars with the exact time and a muted p90 beside each. A toolbar has a search box, filter pills with counts (All, Slowest > 1m, Fastest < 30s, Recovered, Wide p90), a Sort by menu and a Show all button; the top 8 of whatever matches show first. The sort menu re-ranks and re-scales the bars: slowest median, highest p90, highest p90 spread (p90 minus median) or most variable (p90 divided by median) |
| Packages table | Pass rate, result count, median and p90 time, status, last failure, 12 rows at a time with a Show all button. A one-line caption sits above it, and small (i) marks explain p90, Flaky, Recovered, Failing and Wide p90 on hover or focus. On a phone every table becomes labelled cards, so nothing scrolls sideways |
| Find and sort | Search box and status pills (All, Slowest, Failing, Flaky, Recovered, Wide p90) with counts; click any column heading to sort, or use the sort menu on a phone. Hovering or arrowing along the Run duration chart or the pass-rate dots shows a tooltip (run, trigger, pass rate, time, date); clicking either opens that run in the run-by-run table |
| Shareable view | The address holds the view, so a link shows what you were looking at: `?status=recovered&q=api&sort=-p90&bars=var&barf=slow&barq=api&failures=1&pkg=api` (status pill, search, table sort with a leading `-` for descending, bar sort, bar filter and search, Failures only, open package). Anything it does not recognize is ignored and the address is rewritten to what is on screen; other parameters on the link (such as a utm tag) are kept. The page replaces the address rather than adding history entries, so Back leaves the dashboard |
| Package details | A bar, a table row or a package name opens a panel on the right (full width on a phone) with its status, pass rate, results, median, p90 and last failure, a sparkline of its last 20 job times (a red dot for a failed run), a link to the last failed run, a Show in the table button, and a note for wide p90, recovered, flaky or failing. It is a native dialog: Escape or Close shuts it and focus goes back to the name |
| Run results in colour | In the run-by-run table the Result column is a badge: green with a tick for success, red with a cross for failure, yellow with a mark for a run that passed with some jobs failing or ended another way (cancelled, timed out). The words stay, so colour is never the only signal; sorting and Failures only still use the plain word |
| Shared page shell | The Test reports page, the traceability matrix and the LLM judge traces page (built in llm-judge-check, with a copy kept in step by `scripts/shell-parity.test.mjs`) use the same top bar (where you are, a way back to the dashboard, the other pages, GitHub Actions, the light and dark button), colours, Roboto and 1440 px width as the dashboard |
| Top button | A round "↑ Top" button appears at the bottom right once you have scrolled about a screen down, on all four pages; one click scrolls up (instantly if you prefer reduced motion) and moves focus to the page heading |
| Quiet table links, dates in UTC | Links inside tables use the muted link colour with a faint underline that turns solid on hover or keyboard focus (colour is never the only cue). Every Updated and Generated date says UTC, because the workflows run in UTC and it can already be tomorrow in North America. |
| Test reports page controls | A summary strip (suites passed, reports published, suites without an HTML report), two link cards to the traceability matrix and the LLM judge traces, and filter pills All, With a report and No report; rows without a page are dimmed. Without scripts every row shows. |
| Traceability matrix controls | A search box for requirements (matches the requirement ID, its words, risk IDs and case IDs), pills All, Passing and Not passing with counts, a case count under each requirement ID, and "+N more" on requirements with more than 12 cases (a search that matches a hidden case shows it). A second search box covers the all-cases table. Without scripts every row and chip shows. |
| Run-by-run data | The same numbers as a table, behind "Show run-by-run data" with the run count beside it, and a Failures only toggle |
| Light and dark | A button at the end of the top bar; it remembers the choice and starts from the system setting. The dark colours are the portfolio's. Links use a muted slate (light) or cyan (dark), never the browser blue |
| Font | Roboto, the same font as the portfolio site, shipped as one 43 KB file next to the pages (`fonts/roboto.woff2`, with its SIL Open Font License), so there is no request to a font service. The report page finds it one folder up, and the traceability page carries its own copy, so it also works when built on its own |

**Flaky** counts two patterns:
1. A job that failed and then passed when the same run was **re-run**.
2. A job that failed in one run and passed in another run of the **same commit**, so nothing in the code changed.

A job whose only failed step is the **Dependency audit** is not counted as flaky. A new advisory can fail the audit on a commit that passed the day before, with nothing unstable about the job (contract-testing-demo and postman-api-collection read flaky for days after the nightly run of 2026-10-31). The failure still counts in the pass rate and shows as the last failure. A job that failed the audit and something else, or that failed a test, still counts. The match is on the step name (any step called "Dependency audit", such as "Dependency audit (root)"), and a test checks that every audit step in `ci.yml` keeps that name. The trade-off: a registry outage during the audit also fails that step, and is treated the same way instead of as a flake.

Only a job's last attempt counts toward its pass rate, and cancelled or skipped jobs are left out. Pass rates, times, last failures and the trend count runs on `main` only: a failure on a feature branch is usually a change still in progress, and counting those made healthy packages read "Has failures" for days after the work merged green. Flaky detection still reads every branch, since a job that fails and then passes on the same commit is flaky wherever it ran. The default window is the last 80 runs, about half of them on `main`. The status column says how a package is now, while the pass rate and last failure keep the history: **Failing** if its latest run on `main` failed, **Flaky** if it failed and passed on the same commit or a re-run, **Recovered** if it failed earlier in the window and has passed since, otherwise **Stable**. A "Failing now" tile counts the first kind. The page is rebuilt after every CI run on `main` (including the nightly one), and the daily CI health check opens an issue if it hasn't been rebuilt for 18 hours.

---

## Design

- One self-contained HTML file: no external scripts or styles, and no font service (the one font file ships beside the page).
- Light and dark themes, following the system setting.
- Every package is listed in a table rather than given its own colour, since 23 colours can't be told apart.
- Hover and keyboard focus show values; the arrow keys step through runs on the line charts. Everything a tooltip shows is also in a table.
- Names from the API are escaped, and the embedded chart data can't close its script tag (both tested).

The first render used SVG for the bar chart, which scaled its labels up on desktop and down on phones. The bars are now HTML, so text stays at the page's normal size at any width.

---

## Usage

```bash
npm run build                      # writes site/index.html and site/metrics.json
node src/build.js --out site --repo owner/name --limit 80
```

The token comes from `GITHUB_TOKEN` or the signed-in GitHub CLI.

The `Dashboard` workflow (`.github/workflows/dashboard.yml`) runs after each CI run on `main` and deploys to Pages.

---

## Published Test Reports

**Live:** https://rizvihiqrar.github.io/qa-automation-platform/reports/

After each CI run on main, the Dashboard workflow downloads that run's `report-*` artifacts and publishes them under `/reports/`, with an index showing each suite's CI result. Nine reports today: the merged Sauce Demo regression report, the Playwright reports of five suites, the Cucumber report, the Postman (Newman) report, the Stryker mutation report, and the accessibility audit (Markdown).

```bash
node src/build.js --out site --reports <folder of report-* artifacts> --reports-run <CI run id>
```

A report on Pages is public, so `src/reports.js` checks everything before copying it:

| Content | Check |
|---|---|
| Text files (HTML, JSON, Markdown, ...) | JWTs, bearer tokens, GitHub tokens, Anthropic keys and Windows user paths are replaced with `[redacted ...]` |
| Zipped data (Playwright reports embed their results as a zip; traces are zips) | Unzipped and scanned. A report with a token in it is **withheld**, and the index says why |
| An archive that can't be read | Withheld: what can't be checked isn't published |

This caught a real leak before the first publish: the Postman report shows the demo API's login responses, which contain live (short-lived) access and refresh tokens. The first published run redacted 19 of them. Sauce Demo's password `secret_sauce` stays visible: it's printed on the site's login page and is in the public test code.

The scan doesn't look for employer or personal names; that check runs before every push instead, so the list of names never has to be written into public code.

## Traceability Matrix

**Live:** https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/

For each of qa-practice-api's 18 requirements: the risks it addresses, the designed test cases that check it, and each case's result in the CI run the reports came from. `src/traceability.js` joins two things that already exist:

- the [test plan](../../docs/test-strategy/test-plan.md), where every case row names its requirement and every requirement names its risks;
- the JSON report qa-practice-api writes on every run (`reports/results.json`), matched on the case ID each designed test's title starts with.

A requirement passes only when **every** one of its cases passed: one failed case makes it failing, and a case with no result (renamed, skipped, or the suite didn't run) makes it incomplete, so a high pass count can't hide a missing test. The page also flags tests naming a case the plan doesn't have, case IDs used twice, and cases citing an unknown requirement. `matrix.json` next to the page has the same data.

```bash
npm test --prefix ../qa-practice-api   # writes reports/results.json
node src/traceability.js --plan ../../docs/test-strategy/test-plan.md --results ../qa-practice-api/reports/results.json --out site/traceability
```

Checked by putting two fixed bugs back into qa-practice-api (shipped orders could be cancelled; `limit=0` fell back to 10): the matrix went from 12/12 to 9/12 requirements, naming REQ-06, REQ-07 and REQ-08 and the exact cases (TC-ST-15, TC-ST-28, TC-BVA-14). The 38 older route tests passed throughout. `scripts/test-plan.test.mjs` reads the plan with the same parser, so the plan check and the matrix can't disagree about what the plan says.

---

## Tests

```bash
npm test   # 135 tests
```

The Traceability matrix controls are covered by seven tests (pill counts, searchable text and groups, an attribute-injection check, the chip limit, the script rules, flaky grouping, search text and message), each put back once to show it fails: the chip limit off by one, the script never collapsing, search not expanding a collapsed row, a mangled search, a case-sensitive search, risks not searchable, a wrong singular, a flaky requirement grouped as not passing.

The Test reports page controls are covered by three tests (the summary numbers, the strip, cards and pills, and the filter script). Each was put back once to show it fails: a withheld report counted as published, the passed tile always green, the filter inverted, no empty-result message, no dimming, a wrong passed count.

They cover pass rates by last attempt, both kinds of flaky detection, medians and p90s, API paging and errors with a fake `fetch`, escaping of a hostile job name, and the page being self-contained. For the reports: each secret pattern, text that must not be redacted, stored and deflated zips (built by a small zip writer in the test), picking the page to link, mapping reports to CI jobs by last attempt, publishing vs withholding (including a token inside a trace and a corrupt archive), and escaping on the index page. Four deliberate breaks to the publish guard each made a test fail. For the traceability matrix (13 tests): parsing the real plan (18 requirements, 119 cases), Playwright statuses through nested suites, the worst result winning for a duplicated ID, the requirement status rules, unplanned and orphan cases, a missing or corrupt results file, and escaping plan text. The job and package counts (5 tests): a job counts toward the longest package folder it equals or starts with plus a dash; taking the dash rule out failed the test. Six deliberate breaks (ignoring missing results, best result winning, skipping nested suites, matching an ID anywhere in a title, unknown statuses passing, unescaped text) each made a test fail. For the page controls (9 tests): the top 8 bars and their sort menu, the numbers behind each sort, the Needs attention strip and its filters, what counts as a wide p90 (over 2x the median, so 1.5x and exactly 2x are not), the 12-row Packages pages, and Failures only. Four deliberate breaks (no fold on the bars, no 12-row limit, a p90 over 1x counted as wide, Failures only not switching off when a run is opened from the chart) each made a test fail. For the shareable view and the panel (4 tests): every address key is written and read back, each sort key names the column of its header, a made-up address (`bars=constructor`, an unknown package, a 200-character search) is ignored, and the panel is a modal dialog that hands focus back. Six deliberate breaks (two sort keys swapped, a bar sort taken from the address unchecked, writing the address while the page is still being set up, a non-modal dialog, no focus handed back, a long search not cut) each made a test fail. For the top bar, strip and font (9 tests): the bar is sticky and sits above the page column, the strip appears only when the tiles are above the screen (not below it) and is collapsed without the script, the font is declared and copied with its licence, the report pages use their own font path, links are not browser blue, and the phone bar is compact. Plus tests that the breadcrumb names the repository owner by default and follows the real bar height, and that the traceability page carries its own font copy. Ten deliberate breaks (a wrong font folder, a bar that is not sticky, the strip showing when the tiles are below, the licence not copied, the report pages using the dashboard path, a phone bar left wide, browser-blue links, plus the owner name hard-coded, a fixed bar offset and no font copy beside the traceability page) each made a test fail. The controls were also driven by hand in a browser against the live data (61 jobs): no errors and nothing scrolling sideways at 390 and 1440 px.

## Full description (moved from the platform guide)

The platform's [technical guide](../../TECHNICAL.md#package-reference) now carries one sentence per package. This is the longer description that used to sit in that table row.

A live web page of this repo's CI health: pass rate, run time and flaky jobs per package ([open it](https://rizvihiqrar.github.io/qa-automation-platform/)), plus the latest test reports ([open them](https://rizvihiqrar.github.io/qa-automation-platform/reports/)), checked for leaked tokens before publishing, and a traceability matrix ([open it](https://rizvihiqrar.github.io/qa-automation-platform/reports/traceability/)) showing each API requirement, the test cases that check it, and their latest results, plus an uptime section (status, 30-day uptime, median and latest load time, a 24-hour sparkline) for the four sites [synthetic-monitor](../../packages/synthetic-monitor) watches
