[← Back to overview](README.md)

# enablement-trackers: Technical Guide

Three small trackers for enablement and operations on plain files: onboarding paths with a skills matrix, a month-end close with business-day maths and a critical path, and an eight-question process health check. Node 24 TypeScript with no dependencies.

## Contents

- [How It Works](#how-it-works)
- [Data Files](#data-files)
- [The Rules](#the-rules)
- [Business Days](#business-days)
- [What Blocks The Close](#what-blocks-the-close)
- [The Health Check](#the-health-check)
- [The Static Pages](#the-static-pages)
- [Command Line](#command-line)
- [The Sample And The Built-in Problems](#the-sample-and-the-built-in-problems)
- [Source Files](#source-files)
- [Tests](#tests)
- [Deliberate Breaks](#deliberate-breaks)
- [CI Integration](#ci-integration)
- [Limits](#limits)

## How It Works

Each tracker has the same three parts: a loader that turns a file into typed data and refuses anything doubtful with an `InputError`, a checker that returns a list of findings (a rule name, a key and a sentence), and a page builder. Nothing reads the clock and nothing writes unless `--out` is given. Console tables never cut a cell: columns grow to fit. The checkers never throw on bad data they were meant to find; they throw only for input that cannot be read, and that becomes exit code 2.

## Data Files

| File | Format | What is in it |
|---|---|---|
| `onboarding.json` | JSON | `company`, `skills`, `roles` (with `steps`, `checkins` and `targets`) and `people` (with step statuses and skill levels) |
| `close-tasks.csv` | CSV | `id,name,owner,due_day,depends_on,status`; dependencies are separated by semicolons |
| `close-calendar.json` | JSON | `company`, `close_start`, `holidays` (date and name) and `signoff` (the id of the final task) |
| `health-questions.json` | JSON | exactly 8 questions: `id`, `text`, `means_if_no` and `next_step` |
| `health-answers.json` | JSON | `process`, optional `answered_by` and `answers` (one of yes, no or sometimes per question) |

Unknown fields are refused, so a typo never passes silently. Dates must be real and between the years 1900 and 2200; a business day that would land after 2200 is refused. In the CSV file a quote must open a value and the closing quote must be followed by a comma or the end of the line, so `"Cut off"ledger` and `Say "hi"` are errors. Ids are letters, digits, dot, dash and underscore. Skill levels are whole numbers from 0 to 3. A task's `due_day` is a business day number from 1 to 60 and its status is `todo`, `doing` or `done`. Every key read from a JSON object is read as an own property, so a key such as `constructor` or `__proto__` is refused as unknown and never found on the prototype.

## The Rules

| Tracker | Rule | Fires when |
|---|---|---|
| Onboarding | `missing-owner` | A step's owner is blank or absent |
| Onboarding | `due-out-of-order` | A step is due on an earlier day than the step before it on the same path (the same day is fine) |
| Onboarding | `duplicate-step-id` | The same step id is used more than once, in one role or across roles |
| Onboarding | `missing-checkin` | A role path lacks a check-in on day 1, 7, 30, 60 or 90 (extra days are allowed) |
| Onboarding | `skill-gap` | A person's level is below the target for their role; a skill never rated counts as 0 and says so |
| Close | `missing-owner` | A task has no owner |
| Close | `missing-dependency` | A task waits for an id that is not in the file |
| Close | `due-before-dependency` | A task is due on an earlier business day than a task it waits for (the same day is fine) |
| Close | `circular-dependency` | Tasks wait for each other, or a task waits for itself |
| Close | `overdue` | A task that is not done has a due date earlier than the as-of date (due on the as-of date is not overdue) |
| Health | `too-many-no` | 3 or more answers are no |

Progress counts each step id once per role and counts only `done`. The percentage is rounded to the nearest whole number.

## Business Days

Business day 1 is the first day on or after `close_start` that is not a Saturday, not a Sunday and not in the holiday list. Business day n is the nth such day. A holiday on a weekend changes nothing. The as-of date does not need to be a business day: the status line says how many business days of the close have passed up to and including it.

| Calendar in the sample | Date |
|---|---|
| Close starts (a Tuesday) | 2026-12-29 |
| Holidays | 2026-12-31 and 2027-01-01 |
| Business day 2 | 2026-12-30 |
| Business day 3 (after the holidays and a weekend) | 2027-01-04 |
| Business day 7 | 2027-01-08 |
| Business day 12 | 2027-01-15 |

## What Blocks The Close

Starting at the sign-off task, the checker walks the dependencies and keeps every unfinished task it reaches. It does not walk past a task that is done, because what that task waited for no longer matters. The result has four parts.

| Part | Meaning |
|---|---|
| Blockers | Every unfinished task the sign-off waits for, directly or not, and the sign-off itself, sorted by due day and then id |
| Ready | Blockers whose dependencies are all done and in the file: they can start now |
| Chain | The longest chain of unfinished tasks ending at the sign-off; equal chains are broken by the lower id |
| Missing | Dependencies of a blocker that are not in the file |

If a blocker is part of a circular dependency the chain cannot be worked out, so it is left empty and the text says to fix the circular dependency first. If the sign-off is done, nothing blocks the close. Cycles are found with an iterative search, so a chain of thousands of tasks cannot overflow the stack.

## The Health Check

The questions file must have exactly 8 questions. The answers file must answer every one and nothing else. Yes is 2 points, sometimes is 1 and no is 0, so the top score is 16. 3 or more no answers flag the process; exactly 2 does not. Sometimes answers never count toward the flag. The page shows what each no means and one next step; a sometimes is marked as worth watching.

## The Static Pages

`--out <folder>` writes one HTML file per tracker and `report.json`; `all` also writes `index.html`. A page is one self-contained file: inline CSS, a few lines of inline script that only filter table rows, no libraries and no network.

| Rule | How it is kept |
|---|---|
| Light and dark | `prefers-color-scheme`, with colours chosen for contrast in both |
| Never colour alone | Every status has a word: Gap, Missing, Overdue, Done, Flagged |
| 44 pixel targets | Navigation links and filter buttons are at least 44 by 44 pixels |
| `role="status"` | One summary line per page, updated when a filter button is used |
| Title Case | Headings, links and buttons |
| No network | A test refuses any `http://` or `https://` address, `src`, `link` or `url(` in a page |
| Escaping | Every value goes through `esc()`; a test puts markup in every field |

## Command Line

```text
enablement-trackers onboarding --onboarding <file> [--json] [--out <folder>]
enablement-trackers close --tasks <file> --calendar <file> --as-of <YYYY-MM-DD> [--signoff <id>] [--json] [--out <folder>]
enablement-trackers health --questions <file> --answers <file> [--json] [--out <folder>]
enablement-trackers all --onboarding <file> --tasks <file> --calendar <file> --questions <file> --answers <file> --as-of <YYYY-MM-DD> [--signoff <id>] [--json] [--out <folder>]
enablement-trackers generate --out <folder> [--seed <number>] [--force]
```

| Exit code | Meaning |
|---|---|
| 0 | Nothing to report |
| 1 | At least one finding or flag |
| 2 | Bad options or bad input, including operating system errors on a file or folder |

`--as-of` is required wherever dates matter and is never taken from the clock. A file over 5,000,000 bytes is refused. `generate` refuses to replace files without `--force`.

## The Sample And The Built-in Problems

`generate` writes mock files for Tamarack Row Goods: 3 roles, 7 people, 17 steps, 20 close tasks and 8 questions, with two answer files. The 16 built-in problems and 4 boundary cases are listed in `examples/seeded-problems.json` and a test checks the checkers against that list, for five seeds. The seed changes names and the order of the task rows, never the problems.

| What is built in | Key | Result |
|---|---|---|
| A support step with no owner | `S-SUP-04` | missing-owner |
| Due on day 5 after a step due on day 30 | `S-SUP-07` | due-out-of-order |
| Due on day 5 after a step due on day 7 | `S-WH-04` | due-out-of-order |
| The same step id on two warehouse steps | `S-WH-02` | duplicate-step-id |
| The billing path has no day 60 check-in | `billing-clerk 60` | missing-checkin |
| The warehouse path has no day 90 check-in | `warehouse-associate 90` | missing-checkin |
| Level 1 against a target of 2 | `P-03 ticket-triage` | skill-gap |
| Never rated, so level 0 against a target of 2 | `P-05 refund-policy` | skill-gap |
| Waits for a task that is not in the file | `C-14 C-99` | missing-dependency |
| Two review tasks wait for each other | `C-08 C-09` | circular-dependency |
| Due on business day 9, before a task due on day 10 | `C-12 C-11` | due-before-dependency |
| Due on business day 8, before a task due on day 9 | `C-16 C-15` | due-before-dependency |
| A close task with no owner | `C-06` | missing-owner |
| Due 2027-01-05, not started on 2027-01-08 | `C-05` | overdue |
| Due 2027-01-07, in progress on 2027-01-08 | `C-07` | overdue |
| Exactly 3 no answers | `Returns Handling` | too-many-no |

Four boundary cases must stay clean: `S-SUP-03` (due the same day as the step before), `P-02 ticket-triage` (exactly at target), `C-10` (due on the as-of date) and `Dispatch Planning` (exactly 2 no answers).

Checked-in generated files are compared with the generator's output byte for byte. Git on Windows can turn LF into CRLF, which would fail on Linux CI, so the generator writes LF only and `.gitattributes` marks `examples/` as `-text`.

## Source Files

| File | What it does |
|---|---|
| `src/cli.ts` | Arguments, file reading with operating system errors wrapped, the five commands and the exit codes |
| `src/onboarding.ts` | Loads and checks the onboarding file |
| `src/close.ts` | Loads the tasks and calendar, checks the close, finds cycles and works out what blocks it |
| `src/health.ts` | Loads the questions and answers and scores them |
| `src/dates.ts` | Calendar and business-day maths on plain dates, in UTC |
| `src/pages.ts` | The four static pages |
| `src/report.ts` | The console tables and the JSON reports |
| `src/generate.ts` | The mock sample and the built-in list |
| `src/validate.ts` | Field checks, `InputError`, `esc()` and own-property reads |
| `src/csv.ts` | CSV in and out, with formulas defused in what it writes |
| `src/rng.ts` | The seeded random number generator |
| `src/demo.ts` | Builds the sample and runs `all` on it |

## Tests

Total tests: 625.

| Area | What is covered |
|---|---|
| Rules | Every rule at its boundary: same day against one day earlier, exactly at target, due on the as-of date, 2 no against 3 no |
| Business days | Weekends, holidays on weekdays and weekends, a close that starts on a Saturday, and a round trip between date and day number |
| Loaders | Every refusal: missing columns, bad numbers, unknown fields, duplicates, inherited names such as `constructor` |
| Command line | Exit codes 0, 1 and 2, the JSON shape, bad files, a file where a folder should be, and the real command line |
| Pages | Counts match the report, escaping, no addresses, labels in words, Title Case, the checked-in pages byte for byte |
| Built-in problems | The checks find exactly the built-in problems and no boundary case, for five seeds |
| Docs | Every number, link, script and table in these pages is checked against the code |

```bash
cd packages/enablement-trackers && npm ci && npm test
```

## Deliberate Breaks

42 bugs were put into the code one at a time, each by changing one line, and the suite was run each time: 34 in the first round and 8 more after a review found five problems. All 42 made tests fail on the first run; the code was put back after each. The script that did it is not part of the package.

| Area | Bug put in | Tests that failed |
|---|---|---|
| onboarding | A step with no owner is never flagged | 24 |
| onboarding | The same due day counts as out of order | 26 |
| onboarding | One day early is not caught | 1 |
| onboarding | A step id used twice is not caught | 21 |
| onboarding | Day 90 is not a required check-in | 24 |
| onboarding | A missing check-in is never flagged | 26 |
| onboarding | Exactly at the skill target counts as a gap | 59 |
| onboarding | A skill that was never rated counts as meeting the target | 24 |
| onboarding | The progress percentage rounds down | 1 |
| close | A task with no owner is never flagged | 20 |
| close | The same due day counts as due before | 22 |
| close | A missing dependency is not flagged | 34 |
| close | Due on the as-of date counts as overdue | 37 |
| close | A done task can be overdue | 20 |
| close | A task that waits for itself is not a cycle | 1 |
| close | A two-task cycle is not found | 24 |
| blocking | Done tasks are still walked | 7 |
| blocking | Every blocker is called ready | 4 |
| blocking | The shortest chain is shown instead of the longest | 4 |
| business days | Saturday counts as a business day | 37 |
| business days | Holidays are ignored | 34 |
| business days | The close start is not moved off a weekend | 3 |
| health | The flag is at 4 no answers | 22 |
| health | The flag is at 2 no answers | 20 |
| health | Sometimes scores 0 instead of 1 | 7 |
| health | Seven questions are accepted | 41 |
| loaders | An inherited name such as constructor can be read as a field | 3 |
| pages | A less-than sign is not escaped | 4 |
| pages | The status role is removed | 8 |
| csv | An @ formula is not defused | 1 |
| command line | One problem exits 0 | 2 |
| command line | The as-of date defaults silently | 1 |
| command line | The input size limit is removed | 1 |
| generator | The built-in missing owner is removed from the sample | 7 |
| dates | The year range is not enforced when a date is read | 14 |
| dates | A date can step past the last supported day | 6 |
| dates | The business-day count runs one day too far | 4 |
| command line | The entry-point check ignores symbolic links and junctions | 2 |
| csv | Text after a closing quote is accepted | 3 |
| csv | A quote in the middle of an unquoted value is accepted | 2 |
| console | Long middle columns are cut again | 3 |
| close | A lone in-progress sign-off is told it can start now | 2 |

## CI Integration

The package runs in the platform workflow as one row of the matrix in `.github/workflows/ci.yml`, with no browser:

```yaml
{ package: enablement-trackers, browsers: false, command: npm test }
```

It is also in the type-check list in `scripts/typecheck.mjs` and tagged `tools` in `packages/ci-and-flaky-tooling/data/job-tags.json`.

## Limits

| Limit | Value |
|---|---|
| Close tasks | 1000 |
| Roles and skills | 100 each |
| People | 1000 |
| Steps in a role | 200 |
| Business day number | 1 to 60 |
| Holidays | 200 |
| Years | 1900 to 2200 |
| Text field | 200 characters |
| Input file | 5,000,000 bytes |
