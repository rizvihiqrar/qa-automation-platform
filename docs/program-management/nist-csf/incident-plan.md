# Security incident plan

[← Back to the assessment](README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** How an incident would be contained and reported. Covers this repository's own practice API. **Not yet practised.**

<details>
<summary>About this page</summary>

For qa-practice-api and this repository. Claude, an AI assistant, wrote this plan, and Iqrar Rizvi has reviewed it. **It has not been practised:** until it has, the assessment scores what it covers as 1, written but never used. The one runbook that has been used is for [an unreachable database](../../rca/06-game-day-database-link-cut.md#prevention).

</details>

## When this starts

| Level | Meaning | Examples |
|---|---|---|
| High | Someone could act as someone else, or a real secret is exposed | A signing secret or API key in a commit, log or report; a way past sign-in |
| Medium | Data or behaviour is exposed without a secret being lost | One customer can read another's order |
| Low | A weakness with no known way to use it | An advisory in a dependency that the code never calls |

The maintainer declares the incident, writes down the time, and keeps notes in UTC.

## Contain

<details>
<summary>Show details</summary>

Do the reversible step first, then investigate.

| What happened | First step |
|---|---|
| A real key or token was published | Revoke it at the service that issued it. Deleting the file or commit is not enough: assume it was copied |
| The API's token signing secret is exposed | Set a new `JWT_SECRET` and restart. Every old token is then refused |
| The admin password is exposed | Stop the server. Change or remove the account in the database (on Postgres a restart with a new `ADMIN_PASSWORD` keeps the old one), and set a new `JWT_SECRET` before restarting: a token already issued is otherwise still accepted until it expires |
| A published report shows something it should not | Disable the Dashboard workflow first, or its next run publishes the page again; then unpublish the page and delete the report artifacts of the run it came from. Enable the workflow once the redaction is fixed |
| A way past access control | Stop the running copy until the fix is merged |
| A dependency advisory | Follow the audit's triage: update, or record why it cannot be reached and a date to look again |

Keep the logs and reports from before the change: do not overwrite them while investigating.

</details>

## Fix and recover

1. Write a test that fails because of the problem.
2. Fix it in a pull request; every required check must pass.
3. Restart, then check `/health/ready`, a sign-in and one order.
4. With the in-memory store a restart loses all data. That is expected here and would not be acceptable for real data.

## Tell people

| When | What is said | Where |
|---|---|---|
| A report arrives | That it was received | The private report |
| Contained | Nothing public yet | |
| Fixed and merged | What was affected, what to do, and the pull request | A closing issue, and a security advisory if someone else could be using the affected code |
| Within a week of the fix | Cause, timeline and the check that stops it returning | A page in [docs/rca](../../rca/README.md) |

## What the tests already show

<details>
<summary>Show details</summary>

These are the claims above that a test proves today. The rest of the plan is a statement of intent.

<!-- gen:claims -->
| Claim | Proven by |
|---|---|
| A token signed with any other secret is refused | [a07-authentication.spec.ts](../../../packages/qa-practice-api/tests/owasp/a07-authentication.spec.ts) |
| Two servers with no JWT_SECRET do not accept each other's tokens, so a restart signs everyone out | [a02-cryptography.spec.ts](../../../packages/qa-practice-api/tests/owasp/a02-cryptography.spec.ts) |
| One customer reading another customer's order gets 404 | [access-control.spec.ts](../../../packages/qa-practice-api/tests/design/access-control.spec.ts) |
| A line to the database that goes silent is answered with 503, and the API recovers when it returns | [resilience.spec.ts](../../../packages/qa-practice-api/tests/postgres/resilience.spec.ts) |
<!-- /gen:claims -->

</details>
