# Operating cadence: an invented three-team program

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** A script finds decisions with no written record and gates with no evidence. The program and people are invented. **2 of 14 decisions have no record; 2 of 9 gates have no evidence.**

<details>
<summary>About this page</summary>

A one-page cadence for three teams: who meets, who decides what, which gates a change passes and what is written down. A checklist then runs over a sample of decisions and gates.

**Overview:** Teams lose time when nobody can say who decided something or where it is written. This page sets that out and shows a script finding the gaps in a sample that has them on purpose.

The program, its teams, people and decisions are invented. Claude, an AI assistant, wrote the page and its sample, and Iqrar Rizvi has reviewed them. It does not describe a program anyone has run. The CI jobs it links to are real jobs in this repository, borrowed as stand-ins.

</details>

## Forums

<details>
<summary>Show details</summary>

<!-- gen:forums -->
| Forum | Every | Chair | Decides | Written record |
|---|---|---|---|---|
| Team planning | Two weeks | Team lead | scope | Sprint plan |
| Cross-team sync | Week | Program lead | dependency, date | Decision log entry |
| Release review | Before each release | Quality lead | release, waiver | Go or no-go note |
| Monthly steering | Month | Program lead | priority, budget | Steering minutes |
<!-- /gen:forums -->

A decision goes to the one forum that holds its kind. A forum that cannot decide something passes it on in writing, with a date by which an answer is needed.

</details>

## Ownership boundaries

<!-- gen:ownership -->
| Team | Owns | Does not own |
|---|---|---|
| Shop | The shop pages and their browser tests | Sign-in rules, build pipeline |
| Accounts | Sign-in, access rules and their API tests | Shop pages, build pipeline |
| Platform | The build pipeline, test environments and load tests | Product behaviour |
<!-- /gen:ownership -->

## Quality gates and their evidence

<details>
<summary>Show details</summary>

<!-- gen:gates -->
| Gate | Starts when | Passes when | Owner | Evidence |
|---|---|---|---|---|
| G1 API tests | A change is proposed | Every API and design test passes | Accounts team lead | [CI job](../../../.github/workflows/ci.yml) |
| G2 Contracts | A change is proposed | Each consumer's expectations hold | Accounts team lead | [CI job](../../../.github/workflows/ci.yml) |
| G3 Dependencies | A change is proposed | No high or critical advisory without a recorded reason | Platform team lead | [CI job](../../../.github/workflows/ci.yml) |
| G4 Security scan | A change is proposed | No scan finding without a recorded decision | Platform team lead | [CI job](../../../.github/workflows/ci.yml) |
| G5 Load | A release is planned | Response times stay inside the limits | Platform team lead | [CI job](../../../.github/workflows/ci.yml) |
| G6 Accessibility | A page changes | The audit finds nothing new | Shop team lead | [CI job](../../../.github/workflows/ci.yml) |
| G7 Release decision | A release candidate exists | A go, or a no-go with its reasons | Quality lead | [CI job](../../../.github/workflows/ci.yml) |
| G8 Exploratory session | A new page is ready | A session report with its follow-ups | Shop team lead | None |
| G9 Rollback rehearsal | A release changes stored data | The old version runs on the new data | Platform team lead | None |
<!-- /gen:gates -->

A gate with no evidence is not passed by saying so: it is listed as a gap until a job or a written report produces it.

</details>

## Decision sample

<details>
<summary>Show details</summary>

<!-- gen:decisions -->
| Decision | Date | Forum | What was decided | Owner | Record |
|---|---|---|---|---|---|
| D-01 | 2026-10-05 | Team planning | Leave the gift card page out of sprint 1 | Shop team lead | Sprint plan 2026-10-05 |
| D-02 | 2026-10-07 | Cross-team sync | Accounts delivers the new sign-in reply before Shop starts its page | Program lead | Decision log 2026-10-07 |
| D-03 | 2026-10-12 | Monthly steering | Fix sign-in lockout before adding saved carts | Program lead | Steering minutes 2026-10-12 |
| D-04 | 2026-10-14 | Cross-team sync | Move the first release from 16 to 23 October | Program lead | Decision log 2026-10-14 |
| D-05 | 2026-10-16 | Cross-team sync | Platform builds the shared test data before Accounts needs it | Platform team lead | None |
| D-06 | 2026-10-19 | Team planning | Add the refused-upload message to sprint 2 | Shop team lead | Sprint plan 2026-10-19 |
| D-07 | 2026-10-22 | Release review | Release 1.0 goes ahead | Quality lead | Go note 2026-10-22 |
| D-08 | 2026-10-22 | Release review | Ship with one low-severity layout defect open until 1.1 | Quality lead | Go note 2026-10-22 |
| D-09 | 2026-10-28 | Release review | Skip the load test for the 1.0.1 text fix | Quality lead | None |
| D-10 | 2026-11-02 | Team planning | Take saved carts into sprint 3 | Shop team lead | Sprint plan 2026-11-02 |
| D-11 | 2026-11-04 | Team planning | Move release 1.1 by one week | Shop team lead | Sprint plan 2026-11-04 |
| D-12 | 2026-11-09 | Monthly steering | No second test environment this quarter | Program lead | Steering minutes 2026-11-09 |
| D-13 | 2026-11-11 | Cross-team sync | Someone updates the contract test when the sign-in reply changes | None | Decision log 2026-11-11 |
| D-14 | 2026-11-18 | Release review | Release 1.1 is held for one failing access test | Quality lead | No-go note 2026-11-18 |
<!-- /gen:decisions -->

</details>

## Review checklist

<!-- gen:checklist -->
| Rule | Check | Looked at | Failed |
|---|---|---|---|
| R1 | Every forum has a chair, a frequency, a record and something it decides | 4 | None |
| R2 | Every kind of decision belongs to exactly one forum | 7 | None |
| R3 | Every decision has an owner | 14 | D-13 |
| R4 | Every decision was taken by the forum that holds its kind | 14 | D-11 |
| R5 | Every decision has a written record | 14 | D-05, D-09 |
| R6 | Every gate has an owner, an entry condition and an exit condition | 9 | None |
| R7 | Every gate links to a job that produces its evidence | 9 | G8, G9 |
<!-- /gen:checklist -->

<!-- gen:result -->
**Result:** 2 of 14 decisions in the sample have no written record, and 2 of 9 gates have no evidence.
<!-- /gen:result -->

## What this does not show

- **A planted test.** The same author wrote the faults and the rules that find them. The result shows that the checklist works, not that any real program keeps good records.
- **Presence, not quality.** A record that exists passes even if nobody could act on it, and the script cannot open the invented records.
- **A job, not a result.** A gate's link proves the CI job is still defined, not that it passed for a given release.

## Keeping it honest

[`cadence.json`](cadence.json) is the source. [`scripts/operating-cadence.mjs`](../../../scripts/operating-cadence.mjs) writes the tables, and [its test](../../../scripts/operating-cadence.test.mjs) runs with the root tests and fails if the checklist misses a planted fault or finds one that was not planted, a linked CI job is gone, or a table differs from the data.
