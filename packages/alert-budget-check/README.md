[![alert-budget-check: seven rules that read alert, action group and budget files: nothing left unwatched](docs/banner.svg)](docs/banner.svg)

# alert-budget-check

Alert rules, action groups and budgets for a mock cloud subscription, held as plain files, and seven rules that read them: every kind of resource has an alert, every alert reaches a real action group and has a runbook, budgets warn at 50, 80 and 100 percent, every resource carries a cost tag, and every dev virtual machine shuts down at night. It is for anyone who has to show that someone is told when something breaks or costs too much. It reads files, so it needs no cloud account and no sign-in.

**In plain English:** an alert is only useful if it reaches a person who knows what to do. The usual gaps are small: a new kind of resource that nobody added an alert for, an alert that points at a notification list that was renamed, no runbook to open at 3 a.m., a budget that warns at 100 percent when it is already too late, or a test machine left running all weekend. This checker reads the files and names each gap by number.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the alert checker: the real files pass 7 of 7 rules and a built-in flawed set fails all 7](docs/console.svg)](docs/console.svg)

*The checker on the real files, then on a built-in flawed set (all seven rules broken on purpose). The picture is written from the real output by `npm run docs`.*

## Installation

```bash
cd packages/alert-budget-check && npm ci
```

Node 24 or later. No other tools.

## Quick Start

```bash
npm run check                               # 7 of 7 rules passed
npm run check -- --dir examples/flawed      # 0 of 7 rules passed, 7 failed
```

## At A Glance

- Seven rules, each with an id (AB-1 to AB-7), so a finding can be discussed by number.
- Four small files hold the setup: resources, alert rules, action groups and budgets, plus a folder of runbooks.
- A runbook is a real file the check opens, not just a link that looks right. A path that climbs out of the folder is refused.
- Budget alerts must exist at 50, 80 and 100 percent, and each must be sent to an action group that exists.
- The required cost tag and the dev shutdown time are checked on every resource, and the report names the one that is missing.
- Nothing reads the clock or the network: the same files always give the same answer.
- Exit code 0 all pass, 1 a rule failed, 2 the input is bad.
- 65 tests; every rule has a test that breaks the real files one way and a test that shows the fix passes.

## Features

### The Seven Rules

| Id | Rule | Fails when |
|---|---|---|
| AB-1 | A type, an alert | a resource type in the inventory has no alert rule aimed at it |
| AB-2 | An alert reaches someone | an alert rule names no action group, or one that is not defined |
| AB-3 | A runbook to open | an alert rule has no runbook, or its runbook path is not a file next to the data |
| AB-4 | Valid receivers | an action group has no receiver, is listed twice, or has an email, phone or web address that does not look right |
| AB-5 | Budget warnings | a budget has no alert at 50, 80 or 100 percent, has no amount, or sends an alert to an action group that does not exist |
| AB-6 | Cost tag | a resource has no value for the required tag (`cost-center`) |
| AB-7 | Dev shuts down | a dev virtual machine has no auto-shutdown, or a time that is not HH:MM, or no time zone |

### What A Flawed Set Looks Like

```text
FAIL AB-1 Every resource type in use has at least one alert rule: Microsoft.Network/applicationGateways (agw-test) has no alert rule
FAIL AB-5 Budget alerts exist at 50, 80 and 100 percent, each sent to an action group that exists: budget-test has no alert at 80 percent; ...
```

## Results

- 65 tests: loading the files and the rules on both sides (43), the real files and the flawed set (7), the command line (7) and the docs (8).
- The flawed set fails exactly AB-1 to AB-7, each for the reason it was built to show.
- Deleting one alert, one runbook file or one budget threshold from the real files turns exactly one rule red and names what was removed.

## Development

```bash
npm ci
npm test            # 65 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
