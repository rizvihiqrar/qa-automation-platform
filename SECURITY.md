# Security policy

This repository is a personal practice project. Its APIs hold invented data and none of them is run as a service for anyone. It is still public code, and a real weakness in it is worth hearing about.

## What is covered

- The code, workflows and published reports and pages in this repository.
- Not covered: the third-party demo sites some tests visit. Report those to their owners.

Some weaknesses are deliberate or already recorded: the sample apps with planted bugs, tests marked expected-to-fail, and the known limits in each package's technical guide.

## Reporting a problem

1. Do not put details in a public issue.
2. On the repository's **Security** tab, choose **Report a vulnerability**.
3. If that button is not there, open an issue that says only that you have a security report. A private way to send it will be arranged.

Say what you did, what happened and what you expected. Never include a real credential or anyone's personal data.

## Who is responsible

The repository owner is the only maintainer: they read reports, decide what to do and publish the outcome. Replies are best effort, with no promised time.

## What happens next

A confirmed problem follows the [security incident plan](docs/program-management/nist-csf/incident-plan.md). The fix arrives as a pull request with a test that fails without it.
