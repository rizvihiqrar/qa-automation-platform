[← Back to overview](README.md)

# access-review-check: Technical Guide

How the file is shaped, what each rule means exactly, and how the checks stay repeatable.

- [How it runs](#how-it-runs)
- [The file](#the-file)
- [The rules](#the-rules)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`src/access.ts` parses the JSON file into a small model (assignments, the break-glass list, the resource groups, the review date and interval), then runs eight pure functions over it. It never reads the clock, a network or a cloud account: the day it measures against is an argument. `src/cli.ts` supplies that day: `--today YYYY-MM-DD`, or `--today now` for the real date on this computer's clock (local, not UTC), or by default the file's own `snapshotDate`, so the demo gives the same answer every day.

## The file

[`data/role-assignments.json`](data/role-assignments.json) is a mock export for an illustrative subscription. Every name uses the reserved `.example` domain.

| Field | Meaning |
|---|---|
| `snapshotDate` | The day the export was taken. Used as "today" unless `--today` is given. |
| `lastAccessReview` | The day someone last reviewed who holds what. |
| `reviewIntervalDays` | How old a review may get. 90 if left out. |
| `breakGlassAccounts[]` | `name`, `reason`, `owner`, `excludedFrom` (the policies it is left out of), `alertOnUse`, `lastTested`. |
| `resourceGroups[]` | The resource groups in the subscription. A subscription-scope role reaches all of them. |
| `maxBlastRadius` | How many resource groups one principal may change. 2 if left out, and never more than 2. |
| `assignments[]` | `id`, `principal` (`type` Group, User or ServicePrincipal, and `name`), `role`, `scope`, `mode` (`active` or `eligible`), `expires` (a day or `null`), `needs` (`read` or `write`), and `breakGlass: true` on emergency accounts. |

## The rules

| Id | Exact rule |
|---|---|
| AR-1 | Every assignment whose role is `Owner` or `User Access Administrator` (capitals do not matter) has `mode: eligible`. Assignments held by a principal on the break-glass list are skipped. The list decides, not the `breakGlass` flag. |
| AR-2 | Every assignment goes to a principal of type `Group`, `ServicePrincipal` or `ManagedIdentity` (capitals do not matter). A `User`, a `Guest`, or a missing type fails, because a missing type cannot be shown to be a group. Listed break-glass principals are skipped. |
| AR-3 | At least two different break-glass accounts are listed (the same name twice, in any capitals, counts once and is reported). Each has a reason, an owner, `alertOnUse: true`, `conditional-access` in `excludedFrom`, and a `lastTested` day no more than 180 days before today. A missing or invalid test day counts as never tested. |
| AR-4 | An assignment that is flagged `breakGlass`, or whose principal is not a group and whose name contains break-glass, emergency or firecall, but is not on the list, fails. (A group such as `sg-emergency-contacts` is an ordinary group, not a lookalike.) A listed account with no assignment also fails, because a list that names accounts that hold nothing is out of date. Names match without regard to capitals. |
| AR-5 | `lastAccessReview` is a real day, not after today, and fewer than the interval before today. The interval is `reviewIntervalDays` but never more than 90, so a file can be stricter than the rule and never looser. A `reviewIntervalDays` that is not a whole number of 1 or more is an error. 89 days passes; 90 fails. |
| AR-6 | No assignment has an `expires` day before today. An assignment ending today still counts. An end date that is not a real day fails. |
| AR-7 | Blast radius. For each principal that is not a listed break-glass account, count the resource groups it can change right now: an `active` assignment whose role is not read-only, at a resource-group scope (one group) or at the subscription scope (every group in `resourceGroups`). The count may not exceed `maxBlastRadius`, which the file may set lower but never above 2. `eligible` assignments are not counted (AR-1 limits those), and neither are read-only roles (Reader, Cost Management Reader, Monitoring Reader, Billing Reader, Security Reader, Log Analytics Reader). Any role the checker does not know counts as able to change things. `eligible` assignments are a stated limit: an engineer who is eligible for Contributor on the whole subscription is not counted until the role is activated, so a review of eligible reach is still a job for a person. A scope that is neither the subscription nor a listed resource group fails, and so does a file with no `resourceGroups` list, because the reach could not be counted. |
| AR-8 | Least privilege. Every assignment says `needs: read` or `needs: write` (capitals do not matter). A `read` need with a role that can change things fails. A service principal that holds Owner, User Access Administrator or Role Based Access Control Administrator fails, active or eligible, because a pipeline account that can hand out access can raise its own rights. Listed break-glass accounts are skipped. |

Why the break-glass accounts get rules of their own: they are the one place where "nobody holds standing Owner" and "no people" are deliberately broken, so the exception has to be written down, owned, alerted on and tested, or it becomes a standing back door.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every rule passed. |
| 1 | At least one rule failed. |
| 2 | The file could not be read, is not valid JSON, lacks an assignments list, has an assignment with no principal or role, has no `snapshotDate` while `--today` is missing, has a `reviewIntervalDays` or `maxBlastRadius` that is not a whole number, or an option is wrong. |

## Files

```text
data/role-assignments.json                 the mock export the rules pass on
examples/role-assignments.flawed.json      a built-in file that breaks all eight rules
src/access.ts                              the parser and the eight rules
src/cli.ts                                 access-check
src/demo.ts                                the console text used for the picture
src/render-docs.ts                         writes docs/banner.svg and docs/console.svg
test/                                      rule, file, command line and docs tests
```

## Tests

```bash
npm test            # 81 tests
```

Each rule has a test that breaks the real file one way, so the rule is shown to fail, and a test that leaves it alone, so the rule is shown to pass. The docs tests rewrite the pictures from the real output and compare, so a stale picture fails the run.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. To check a real export on a schedule, point the checker at it and pass today's date, so a stale review turns the run red:

```yaml
- uses: actions/checkout@v7
- uses: actions/setup-node@v7
  with: { node-version: 24 }
- run: node packages/access-review-check/src/cli.ts --file exports/role-assignments.json --today now
```

## FAQ

### Why count resource groups instead of resources?

It is the unit a role is usually given at, so it can be counted from the assignments file alone. The number answers one question: if this account is stolen or makes a mistake, how many separate places can be damaged? A deploy account with `Contributor` on one resource group scores 1 of 4. The same role on the subscription scores 4 of 4.

### Is this connected to a real Azure subscription?

No. It reads a file shaped like a role-assignments export. To use it on a real subscription, export the assignments (the Azure portal and the command line both can), reshape them to the fields above, and keep the break-glass list by hand.

### Why is the review age measured from the snapshot day by default?

So the same file always gives the same answer. With the real clock the demo would start failing 90 days after it was written, which would look like a bug. Pass `--today now` when you want the real age.

### Why 180 days for the break-glass test?

An emergency account that has not been signed in to for half a year may have a changed password policy or a locked sign-in nobody knows about. The limit is a constant in `src/access.ts` (`TEST_INTERVAL_DAYS`) and is checked against the docs by a test.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `cannot read data/role-assignments.json` | The command ran from another folder | Run it inside `packages/access-review-check`, or pass `--file` with a full path |
| `the file has no snapshotDate; pass --today YYYY-MM-DD` | The file has no `snapshotDate` field | Add one, or pass `--today` |
| AR-4 fails for an account you meant to keep | The name contains break-glass, emergency or firecall and the account is not on the list | List it with a reason and an owner, or rename it |
| AR-5 fails on the demo file with `--today now` | The mock review date is now more than 90 days old | Expected: that is the rule working. Update `lastAccessReview` after a real review |
