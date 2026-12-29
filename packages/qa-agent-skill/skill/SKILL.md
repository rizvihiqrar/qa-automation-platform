---
name: triage-failing-test
description: Use when a test fails in CI or locally and someone asks why it failed, whether it is flaky, or what to do next. Reads the failure log, names the cause, quotes the evidence line and gives one next step. Not for writing new tests or reviewing code style.
---

# Triage A Failing Test

## Steps

1. Read the whole log and find the first error line.
2. Pick one category from the table by its signs.
3. Quote the evidence line exactly as it appears in the log.
4. Give the next step for that category.

## Categories

| Category | Signs | Next step |
|---|---|---|
| timeout | timeout, exceeded, timed out | Check how long the step really takes, then raise the wait or fix the slow step. |
| selector | locator, not found, strict mode, no element | Open the page at the failing step and check the selector still matches one element. |
| assertion | expected, received, tobe, toequal | Compare the expected and received values and decide which one is wrong. |
| network | econnrefused, net::err, 502, 503, fetch failed | Check that the service under test was up, then rerun once to confirm. |
| data | duplicate key, unique constraint, fixture, seed | Reset the test data and check the setup creates what the test needs. |

## Output format

Cause: <category>
Evidence: "<exact log line>"
Next step: <one sentence>

## Rules

- Never suggest deleting or skipping the test.
- Say rerun only for a timeout or a network failure.
