# NIST CSF 2.0 self-assessment: qa-practice-api

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** Written policies move scores little until someone uses them. Assesses this repository's own practice API, and is not an audit. **Five categories moved from 0 to 1.**

<details>
<summary>About this page</summary>

The practice API and the repository around it, scored against the 22 categories of the [NIST Cybersecurity Framework 2.0](https://doi.org/10.6028/NIST.CSWP.29), with a plan for the lowest scores and the first two items of that plan built.

**Overview:** The framework is a checklist of what an organisation should be able to do about security, in six groups. This scores a small demo system against it, says what is missing, and shows how little two documents change the picture until someone uses them.

This is a one-person project assessing its own demo system. Claude, an AI assistant, chose the scores, and Iqrar Rizvi has reviewed them. It is not an audit or a certification, the 0 to 3 scale was made for this page (not the framework's Tiers), and NIST has not reviewed it.

</details>

## Result

<!-- gen:summary -->
| Function | Categories | Before | Now |
|---|---|---|---|
| Govern (GV) | 6 | 0.67 | 1.00 |
| Identify (ID) | 3 | 2.00 | 2.00 |
| Protect (PR) | 5 | 2.00 | 2.00 |
| Detect (DE) | 2 | 1.00 | 1.00 |
| Respond (RS) | 4 | 0.75 | 1.25 |
| Recover (RC) | 2 | 0.50 | 1.00 |
| **All categories** | 22 | **1.18** | **1.41** |
<!-- /gen:summary -->

Two documents moved five categories from 0 to 1. Nothing moved past 1, because neither has been used. The strong scores come from automatic tests the project already had; the weak ones are governance, response and recovery.

## How scores are given

<details>
<summary>Show details</summary>

<!-- gen:scale -->
| Score | Meaning |
|---|---|
| 0 | Nothing |
| 1 | Started: partly done, or written down but never used |
| 2 | In place: done, with evidence in the repository |
| 3 | Checked: in place, and an automatic check fails if it stops |
<!-- /gen:scale -->

A function's score is the plain average of its categories. Every score above 0 links to evidence, and every 3 to the check that would fail.

</details>

## Plan

<details>
<summary>Show details</summary>

Lowest scores first, then the cheapest. Both finished items are files only. [The policy](../../../SECURITY.md) and [the incident plan](incident-plan.md) are what they produced. A finished item takes each category it names up one step, and never to 3, which needs an automatic check.

<!-- gen:plan -->
| Item | What | Categories | Status |
|---|---|---|---|
| CSF-1 | A security policy: who is responsible, what is covered and how to report a problem | GV.PO, GV.RR | done |
| CSF-2 | A security incident plan: contain, recover and tell people | RS.CO, RS.MI, RC.CO | done |
| CSF-3 | Practise the incident plan with a leaked-secret drill and write it up | RS.MA, RS.MI, RC.RP | open |
| CSF-4 | A dated review of this assessment, with the risk it accepts | GV.OV, GV.RM | open |
| CSF-5 | A list of services, secrets and data, checked against the workflows | ID.AM | open |
| CSF-6 | Record security training taken | PR.AT | open |
<!-- /gen:plan -->

</details>

## Scores by category

<details>
<summary>Show details</summary>

<!-- gen:detail -->
| Category | Before | Now | Evidence | Gap when assessed |
|---|---|---|---|---|
| GV.OC Organizational Context | 1 | 1 | [README.md](../../../packages/qa-practice-api/README.md) | The purpose is written; obligations and who depends on the service are not. |
| GV.RM Risk Management Strategy | 1 | 1 | [README.md](../../../docs/test-strategy/README.md) | Risks are scored for testing. No statement of how much security risk is acceptable. |
| GV.RR Roles, Responsibilities, and Authorities | 0 | 1 | [SECURITY.md](../../../SECURITY.md) | Nobody is named as responsible for security; the gates list has an owner column and no more. |
| GV.PO Policy | 0 | 1 | [SECURITY.md](../../../SECURITY.md) | No security policy. |
| GV.OV Oversight | 0 | 0 |  | Nothing reviews whether the security approach still fits. |
| GV.SC Cybersecurity Supply Chain Risk Management | 2 | 2 | [audit.mjs](../../../scripts/audit.mjs), [dependabot.yml](../../../.github/dependabot.yml) | Dependencies are audited and updated; suppliers such as the hosted services are not listed or ranked. |
| ID.AM Asset Management | 1 | 1 | [audit.mjs](../../../scripts/audit.mjs) | Software is listed in lockfiles. No list of services, secrets or data. |
| ID.RA Risk Assessment | 2 | 2 | [README.md](../../../docs/test-strategy/README.md), [ci.yml](../../../.github/workflows/ci.yml) | Vulnerabilities in dependencies are found automatically, but there was no way for anyone to report one in this code. |
| ID.IM Improvement | 3 | 3 | [README.md](../../../docs/rca/README.md), [rca.test.mjs](../../../scripts/rca.test.mjs) |  |
| PR.AA Identity Management, Authentication, and Access Control | 3 | 3 | [test-plan.md](../../../docs/test-strategy/test-plan.md), [access-control.spec.ts](../../../packages/qa-practice-api/tests/design/access-control.spec.ts) |  |
| PR.AT Awareness and Training | 0 | 0 |  | No security training is recorded for the maintainer. |
| PR.DS Data Security | 2 | 2 | [a02-cryptography.spec.ts](../../../packages/qa-practice-api/tests/owasp/a02-cryptography.spec.ts), [tls.spec.ts](../../../packages/qa-practice-api/tests/tls.spec.ts) | Passwords and data in transit are tested. There are no backups, so none are tested. |
| PR.PS Platform Security | 2 | 2 | [Dockerfile](../../../packages/qa-practice-api/Dockerfile), [ci.yml](../../../.github/workflows/ci.yml) | A scan checks the responses and the image runs without root, but nothing fails if the image goes back to root. |
| PR.IR Technology Infrastructure Resilience | 3 | 3 | [README.md](../../../packages/qa-practice-api/README.md), [resilience.spec.ts](../../../packages/qa-practice-api/tests/postgres/resilience.spec.ts) |  |
| DE.CM Continuous Monitoring | 1 | 1 | [README.md](../../../packages/qa-practice-api/README.md) | The API reports traces, metrics and logs, but nothing watches a running copy. |
| DE.AE Adverse Event Analysis | 1 | 1 | [game-day.spec.ts](../../../packages/qa-practice-api/tests/game-day.spec.ts) | One availability signal pages someone. No security event is looked for. |
| RS.MA Incident Management | 1 | 1 | [06-game-day-database-link-cut.md](../../../docs/rca/06-game-day-database-link-cut.md) | One drill and one runbook, both for availability. No security incident has been practised. |
| RS.AN Incident Analysis | 2 | 2 | [TEMPLATE.md](../../../docs/rca/TEMPLATE.md), [06-game-day-database-link-cut.md](../../../docs/rca/06-game-day-database-link-cut.md) | Root causes are written up; no rule says how to keep evidence during a security incident. |
| RS.CO Incident Response Reporting and Communication | 0 | 1 | [incident-plan.md](../../../docs/program-management/nist-csf/incident-plan.md) | No way to report a security problem and no rule on who is told. |
| RS.MI Incident Mitigation | 0 | 1 | [incident-plan.md](../../../docs/program-management/nist-csf/incident-plan.md) | No containment steps for a security incident. |
| RC.RP Incident Recovery Plan Execution | 1 | 1 | [06-game-day-database-link-cut.md](../../../docs/rca/06-game-day-database-link-cut.md) | Recovery steps exist for one availability fault only. |
| RC.CO Incident Recovery Communication | 0 | 1 | [incident-plan.md](../../../docs/program-management/nist-csf/incident-plan.md) | Nothing says what is announced once service is restored. |
<!-- /gen:detail -->

</details>

## What this does not cover

- **Categories, not subcategories.** The framework breaks each category into several outcomes; one score hides the differences between them.
- **No deployment.** Monitoring, response and recovery would be judged very differently for a service with users.
- **Evidence, not strength.** A test proves that a link or a quoted line is still there, not that the score is the right one. The scores are judgement.
- **Private vulnerability reporting** is a repository setting. The policy gives a way to report whether or not it is switched on, and no test can see the setting.

## Keeping it honest

[`assessment.json`](assessment.json) is the source. [`scripts/nist-csf.mjs`](../../../scripts/nist-csf.mjs) writes the tables, and [`scripts/nist-csf.test.mjs`](../../../scripts/nist-csf.test.mjs) runs with the root tests and fails if a category is missing or scored twice, a score lacks its evidence, a quoted line has left its file, a cited test is gone or skipped, one of the two items built first raises a category that was not at 0, or a table differs from the data.
