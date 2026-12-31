[← Back to overview](README.md)

# alert-budget-check: Technical Guide

How the files are shaped, what each rule means exactly, and how the checks stay repeatable.

- [How it runs](#how-it-runs)
- [The files](#the-files)
- [The rules](#the-rules)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`src/alerts.ts` loads four JSON files from one folder into a small model, then runs seven pure functions over it. The only thing that touches the disk after loading is the runbook check, and it is passed in as a function (`runbookChecker`), so the rules can be tested with any answer. Nothing reads the clock or a network, and no cloud account is needed. `src/cli.ts` is `alert-check [--dir DIR]`; the folder defaults to `data`.

## The files

All names use the reserved `.example` domain and mock values. Nothing is a real resource.

| File | Holds |
|---|---|
| [`data/resources.json`](data/resources.json) | `requiredTag` (default `cost-center`) and `resources[]`: `name`, `type`, `environment`, `tags`, and for a machine `autoShutdown` with `time` (HH:MM) and `timeZone` |
| [`data/alert-rules.json`](data/alert-rules.json) | `alertRules[]`: `id`, `name`, `targetType`, `metric`, `operator`, `threshold`, `severity`, `actionGroup`, `runbook` |
| [`data/action-groups.json`](data/action-groups.json) | `actionGroups[]`: `name` and `receivers[]` (`type` email, sms, voice or webhook, and `target`) |
| [`data/budgets.json`](data/budgets.json) | `budgets[]`: `name`, `scope`, `amount`, `currency`, `timeGrain` and `notifications[]` (`threshold` in percent, `type` Actual or Forecasted, `actionGroup`) |
| `data/runbooks/` | One short Markdown file per alert: when it fires and the first steps |

## The rules

| Id | Exact rule |
|---|---|
| AB-1 | Every distinct `type` in `resources.json` appears as the `targetType` of at least one alert rule. Capitals do not matter. The finding names the type and the resources of that type. |
| AB-2 | Every alert rule has an `actionGroup` that is the name of a group in `action-groups.json` (capitals do not matter). An empty name fails too. |
| AB-3 | Every alert rule has a `runbook`. A web link (`http` or `https`) is taken as given. Anything else is a path relative to the data folder, and it must be an existing file inside that folder: a folder, a missing file, or a path that climbs out with `..` fails. |
| AB-4 | Every action group has a name that is used once, and at least one receiver. An email must look like `name@host.tld`, an sms or voice number must be digits with an optional plus, spaces, brackets and dashes, a webhook must start with `https://`, and any other receiver type fails. |
| AB-5 | There is at least one budget. Each budget has an amount above zero, a notification at 50, 80 and 100 percent (others are allowed, such as 90, but 75 does not stand in for 80), every notification has the type Actual or Forecasted (a notification with no type does not count toward a threshold), and every notification names an action group that exists. |
| AB-6 | Every resource has a non-blank value for the tag named by `requiredTag`. Tag names are matched without regard to capitals. |
| AB-7 | Every virtual machine whose `environment` is `dev` (capitals do not matter) has an `autoShutdown` with a `time` from 00:00 to 23:59 and a `timeZone`. Production machines and other resource types are not asked for one. |

Why runbooks are checked as files: a link that looks right but leads nowhere is found at 3 a.m. A file on disk, next to the alert that points at it, can be found in a pull request.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every rule passed. |
| 1 | At least one rule failed. |
| 2 | A file is missing or is not valid JSON, a list is missing, a resource has no name or type, or an option is wrong. |

## Files

```text
data/                          the four files the rules pass on, and data/runbooks/
examples/flawed/               a built-in set that breaks all seven rules
src/alerts.ts                  the loader and the seven rules
src/cli.ts                     alert-check
src/demo.ts                    the console text used for the picture
src/render-docs.ts             writes docs/banner.svg and docs/console.svg
test/                          rule, file, command line and docs tests
```

## Tests

```bash
npm test            # 65 tests
```

Each rule has a test that breaks a copy of the real folder one way, so the rule is shown to fail, and a test that leaves it alone, so the rule is shown to pass. The docs tests rewrite the pictures from the real output and compare, so a stale picture fails the run.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. To check real exports, put them in the four files and run the checker in a pull request:

```yaml
- uses: actions/checkout@v7
- uses: actions/setup-node@v7
  with: { node-version: 24 }
- run: node packages/alert-budget-check/src/cli.ts --dir monitoring/config
```

## FAQ

### Is this connected to a real Azure subscription?

No. It reads files shaped like the settings an alert, an action group and a budget have. To use it on a real subscription, export those settings (the portal and the command line both can) and reshape them to the fields above.

### Why are the budget thresholds fixed at 50, 80 and 100?

Fifty percent is an early look, 80 percent leaves time to act, and 100 percent means the money is gone. The three numbers are a constant in `src/alerts.ts` (`REQUIRED_THRESHOLDS`), and a docs test keeps this page in step with it.

### Why check receivers by shape only?

The checker cannot send a message, so it only checks that an address could work. A real notification test belongs in the monitoring system itself.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `cannot read resources.json in ...` | The folder has none of the four files, or the command ran from another folder | Run it inside `packages/alert-budget-check`, or pass `--dir` with a full path |
| AB-3 fails for a runbook that exists | The path is relative to the data folder, not to where the command ran | Write `runbooks/name.md`, not a path from the repository root |
| AB-1 fails after adding a resource | The new type has no alert rule | Add a rule with the type as `targetType`, an action group and a runbook |
| AB-7 fails for a machine that is never on at night | It is marked `dev` | Set a shutdown time anyway, or give the machine its real environment |
