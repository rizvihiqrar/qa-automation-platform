[![access-review-check: eight rules that read a role-assignments file: no standing Owner, small blast radius](docs/banner.svg)](docs/banner.svg)

# access-review-check

A role-assignments file for a mock cloud subscription, and eight rules that read it: nobody holds Owner all the time, roles go to groups instead of people, break-glass (emergency) accounts are listed and left out of the other rules on purpose, the last access review is under 90 days old, no one can change more than a few resource groups (blast radius), and no role gives more than the job needs (least privilege). It is for anyone who has to show an auditor who can do what, and why. It reads a plain JSON file, so it needs no cloud account and no sign-in.

**In plain English:** an access review is a regular check of who has which keys. Most trouble comes from keys that were handed out once and never taken back: a person with permanent power over everything, a role given to one person instead of a team, a review that was last done a year ago, or one account that can break everything at once. This checker reads the list and says which of those habits are missing, by number, so they can be fixed or defended.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the access checker: the real file passes 8 of 8 rules and a built-in flawed file fails all 8](docs/console.svg)](docs/console.svg)

*The checker on the real file, then on a built-in flawed file (all eight rules broken on purpose). The picture is written from the real output by `npm run docs`.*

## Installation

```bash
cd packages/access-review-check && npm ci
```

Node 24 or later. No other tools.

## Quick Start

```bash
npm run check                                                      # 8 of 8 rules passed
npm run check -- --file examples/role-assignments.flawed.json      # 0 of 8 rules passed, 8 failed
npm run check -- --today now                                       # measure the review age against today's date
```

## At A Glance

- Eight rules, each with an id (AR-1 to AR-8), so a finding can be discussed by number.
- Reads one JSON file: the assignments, the break-glass list, the resource groups, the date of the last review.
- Blast radius is counted, not guessed: a write role on the whole subscription reaches every resource group, and the report says `4 of 4`.
- The clock is never read unless you ask: the day defaults to the file's own `snapshotDate`, so the same file gives the same answer every time.
- Break-glass accounts get their own rules, not a free pass: a reason, an owner, an alert when used, a place outside conditional access, and a test in the last 180 days.
- An account that looks like break-glass but is not on the list is a finding, so the exclusion cannot be borrowed.
- Exit code 0 all pass, 1 a rule failed, 2 the input is bad.
- 81 tests; every rule has a test that breaks the real file one way and a test that shows the fix passes.

## Features

### The Eight Rules

| Id | Rule | Fails when |
|---|---|---|
| AR-1 | No standing Owner | an Owner or User Access Administrator assignment is active all the time instead of eligible (switched on when needed). Listed break-glass accounts are exempt |
| AR-2 | Groups, not people | a role is given to a person, or to a principal whose type is missing or is not a group or service principal. Capitals do not matter. Listed break-glass accounts are exempt |
| AR-3 | Break-glass list | fewer than two accounts are listed, or one has no reason, no owner, no alert on use, is not left out of conditional access, or was last tested more than 180 days ago |
| AR-4 | Left out on purpose | an account that looks like break-glass (or is marked as one) is not on the list, or a listed account holds no assignment |
| AR-5 | Review under 90 days | the last access review is 90 days old or more, is dated in the future, or has no valid date |
| AR-6 | No expired assignments | an assignment's end date has passed and it is still listed |
| AR-7 | Blast radius | a principal can change more than 1 resource group (2 at most, whatever the file says), counting a write role at subscription scope as all of them, or a scope is not the subscription or a listed resource group. Eligible assignments and break-glass accounts are not counted |
| AR-8 | Least privilege | an assignment does not say whether it needs read or write, needs only read but holds a role that can change things, or a service principal holds a role that can hand out access |

### What A Flawed File Looks Like

```text
FAIL AR-1 Nobody holds Owner all the time (standing), except listed break-glass accounts: ra-101 sg-platform-owners (Owner) is a standing Owner; ...
FAIL AR-5 The last access review is under 90 days old: the last review was 212 days ago (limit: under 90)
```

## Results

- 81 tests: reading the file and the rules on both sides (58), the real file and the flawed file (6), the command line (10) and the docs (7).
- The flawed file fails exactly AR-1 to AR-8, each for the reason it was built to show.
- Time alone breaks the real file: it passes on its snapshot day, fails AR-5 once the review is 90 days old, and fails AR-3 as well once the last break-glass test is more than 180 days old.
- A blast-radius break shows its number: one deploy account moved from a resource group to the whole subscription goes from 1 of 4 to 4 of 4 resource groups and AR-7 fails.

## Development

```bash
npm ci
npm test            # 81 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
