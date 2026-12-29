[![enablement-trackers: onboarding paths, the month-end close and a process health check, on plain files](docs/banner.svg)](docs/banner.svg)

# enablement-trackers

Three small trackers for an enablement or operations team, run on plain files. The onboarding tracker reads role-based learning paths, a check-in plan and a skills matrix, and says which steps have no owner, which are due out of order and who is below the skill target for their role. The month-end close checklist reads tasks with owners, due business days and dependencies, finds circular and missing dependencies and overdue work, and says in plain words which unfinished tasks hold up the final sign-off. The process health check scores eight yes, no or sometimes answers and flags a process with three or more no answers. Each one also builds a single static page you can open or share.

**Overview:** a team lead should be able to answer "who is stuck, what is late and what is blocking us?" without opening five spreadsheets. These trackers do that from small files, never change them, and give the same answer every time: the as-of date is always given, never taken from the clock, and business days are counted from a calendar file that lists the weekends and holidays to skip.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the demo: the onboarding findings, what blocks the month-end close and the process health result](docs/console.svg)](docs/console.svg)

*The demo on a mock company, Tamarack Row Goods: 8 onboarding findings, 7 close findings and 1 flagged process, 16 problems in all. The problems are built in on purpose and listed in `examples/seeded-problems.json`; the checks find all of them and nothing else.*

## Installation

```bash
cd packages/enablement-trackers && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. Only `@types/node` is installed, for type checking.

## Quick Start

One command per tracker, or `all` for the three together with the pages.

```bash
npm run demo          # makes the sample files, runs all three, writes the pages to output/report; exits 1 on purpose because it finds the built-in problems
# or on your own files:
node src/cli.ts onboarding --onboarding onboarding.json
node src/cli.ts close --tasks tasks.csv --calendar calendar.json --as-of 2027-01-08
node src/cli.ts health --questions questions.json --answers answers.json --out report
```

The checked-in sample pages are in [examples/report](examples/report/index.html): [onboarding](examples/report/onboarding.html), [close](examples/report/close.html) and [health](examples/report/health.html).

## At A Glance

- Onboarding: role paths with steps, an owner and a due day for each, a check-in plan (days 1, 7, 30, 60 and 90) and a skills matrix with levels 0 to 3 and a target per role.
- Five onboarding checks: step with no owner, due day out of order, duplicate step id, role path missing a check-in, and a skill below the target (not rated counts as level 0).
- Month-end close: tasks with an owner, a due business day, dependencies and a status.
- Five close checks: circular dependency, dependency that does not exist, task due before the task it waits for, missing owner, and overdue as of a given date.
- "What blocks the close": the chain of unfinished tasks that hold up the sign-off, in plain words, with who owns each one and what can start now.
- Business-day maths is explicit: weekends and the holidays in the calendar file are skipped, and the due date of every task is shown next to its business day number.
- Process health check: 8 questions, yes is 2 points, sometimes is 1 and no is 0. Exactly 3 no answers flag the process; 2 do not.
- Each no answer shows what it means and one next step.
- One static page per tracker and an index: light and dark, labels in words as well as colour, 44 pixel targets, no network, nothing loaded from outside.
- Console tables, `--json` for other tools, and `--out <folder>` for the pages and `report.json`.
- Read only: it never changes an input file and writes nothing unless `--out` is given.
- Exit code 0 when clean, 1 when problems or flags are found, 2 when the input is bad. A missing file, a bad number or an operating system error stops the run and never looks like a clean one.
- Everything is mock: the company, people, steps and tasks. A generator builds the sample with 16 built-in problems and 4 boundary cases that must stay clean.
- Total tests: 625, including one that checks the checks find exactly the built-in problems and nothing else, for five different seeds.

## Features

### The Onboarding Tracker

| Check | Built into the demo |
|---|---|
| Step with no owner | 1 step |
| Due day out of order | 2 steps |
| Duplicate step id | 1 id |
| Role path missing a check-in | 2 paths |
| Skill below the role target | 2 people |

The page shows progress per person, the skills matrix with a Gap label where someone is below target, the check-in plan with Missing where a day has no check-in, and each learning path.

### The Month-End Close Checklist

| Check | Built into the demo |
|---|---|
| Dependency that does not exist | 1 task |
| Circular dependency | 1 pair of tasks |
| Due before the task it waits for | 2 tasks |
| Missing owner | 1 task |
| Overdue on the as-of date | 2 tasks |

In the demo the sign-off, C-20, is held up by 12 unfinished tasks. The longest chain starts with C-07, which is already late, and runs through 6 tasks to the sign-off. Tasks that can start now are listed separately.

### The Process Health Check

| Answers | Result |
|---|---|
| 0, 1 or 2 no | Not flagged |
| 3 or more no | Flagged |

The questions are in a file you can change, as long as there are exactly 8. The answers file names the process and gives one answer per question.

### Boundary Cases That Must Stay Clean

| Case | Result |
|---|---|
| A step due the same day as the step before it | In order |
| A skill exactly at the target | No gap |
| A task due on the as-of date | Not overdue |
| 2 no answers out of 8 | Not flagged |

### Stay Safe

| Default | Why |
|---|---|
| Input files are only read | A checker that edits your files cannot be trusted to audit them. |
| Nothing is written without `--out` | Running it on a shared drive leaves no trace. |
| A bad file stops the whole run with exit 2 | A half-read file would look like a clean one. |
| The as-of date is required | Today's date would make the same files give different answers on different days. |
| Every value on a page is escaped | A task name with markup in it shows as text and never runs. |

## Results

| Proof | Number |
|---|---|
| Tests | Total tests: 625, run three times in a row with no failure |
| Built-in problems found | 16 of 16, and 0 extra, for the default seed and 4 other seeds |
| Boundary cases kept clean | 4 of 4 |
| Deliberate breaks | 42 bugs put in one at a time; all 42 made tests fail (see the technical guide) |

## License

MIT
