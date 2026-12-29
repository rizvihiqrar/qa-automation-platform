# playwright-reporter: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** a Playwright reporter class (`src/reporter.ts`) plus a pure analysis step (`src/analyze.ts`) and a page writer (`src/render.ts`).
- **What goes in:** the events Playwright sends a reporter: every attempt of every test, with its status, time and error.
- **What comes out:** `report.html`, `results.json` and `history.json` in the output folder.
- **What it does not do:** open a browser, call a network, or change anything under test.

## Files and formats

| File | What it holds |
|---|---|
| `src/signature.ts` | the failure signature and the plain hints |
| `src/analyze.ts` | grouping, flaky detection, slowest, trend and history, all pure functions |
| `src/render.ts` | the single-file page, with every value escaped |
| `src/reporter.ts` | the Playwright reporter, and the history file reader |
| `src/demo.ts` | runs the fixture suite and prints the summary |
| `fixtures/` | the made-up suite the tests and the demo run for real, with its own config |

`results.json` has `totals`, `verdict` (`pass`, `flaky` or `fail`), `failures` (groups), `flaky`, `slowest` and `trend` (`null` on a first run).

## How a failure is grouped

The signature is the first non-empty line of the error with the colour codes removed, plus the first `Received` line of an assertion (or the first `Expected` line when there is none), joined by ` | `. Then, in this order: ids (UUIDs) become `<id>`, file paths with line numbers become `<path>`, quoted values become `<value>`, numbers become `<n>`, spaces are collapsed, and the result is cut to 160 characters. The detail line is what tells a hidden element from a missing one when both fail the same assertion. A group is every failed test with the same signature, biggest group first, ties by signature. The message of the last attempt is used for a failed test, and the first failing attempt for a flaky one, because that is the one that went wrong.

## The hints

Five rules, tried in order on the first line: more than one element matched, a wait timed out, an element is not found, the page could not be reached, a value differs. The first match wins, so a strict-mode message that also says "timeout" gets the strict-mode hint. Anything else says plainly that there is no hint.

## Flaky tests and the history

Playwright says a test is flaky when it failed and then passed on a retry. The report lists it with the signature of its first failure. `history.json` keeps one entry per run (time, totals, and each test's outcome), newest 20. "Flaky in 3 of 6 runs" counts the earlier runs that held the test, plus this one.

A `history.json` that is not valid JSON, or holds entries of the wrong shape, is dropped (the good entries are kept) and the report is written, because a broken history file must never stop a report.

Two tests with one title (`repeatEach` does this) get ` (2)`, ` (3)` after their id, so each keeps its own result in the history.

## A run that ended early

The reporter reads the status Playwright gives the whole run. If it is not `passed` and no test failed and none was flaky (a setup error, a global timeout, an interrupt), the verdict is Fail, the page says the run ended early, and the run is not written to the history. A flaky run that Playwright fails because of `failOnFlakyTests` keeps the verdict Pass with flaky tests.

## Since the last run

Compared with the newest history entry: the change in failures, the change in run time in percent (0 when the earlier run took no time), the tests that fail now and did not fail then (a new test that fails is included), and the tests that failed then and do not fail now. A test with no earlier result is not newly failing.

## Design choices

- The analysis is pure and takes the time as an argument, so every test of it is repeatable; only the reporter reads the clock.
- Order never matters: tests are sorted by name before anything is counted, and a test checks that.
- The page uses words for the verdict and for each speed, so colour is never the only signal. It follows the light and dark setting of the reader.
- The reporter prints nothing, so it can be used beside `list` or `html`.

## FAQ

**Why a reporter and not a script on `results.json`?** A reporter sees every attempt, including the failed ones of a flaky test. The JSON reporter keeps them too, but a reporter needs no extra step in CI.

**Does it work with sharding?** Each shard writes its own page. Merging shards is not built.

## Troubleshooting

- *No history between runs in CI:* keep the output folder between runs with a cache or an artifact.
- *The page says first run every time:* the output folder is new each run, or `history.json` was removed.
- *Nothing is written:* the config must list the reporter by path, and the output folder must be writable.

## Tests

35 tests, run with `npm test`:

- `test/signature.test.ts`: the signature (including the Received line and paths with spaces) and the hints.
- `test/analyze.test.ts`: totals, verdict, grouping, flaky history, slowest ordering, the trend, early-ended runs, empty runs and history length.
- `test/render.test.ts`: the verdict first, escaping, one file with no outside loads, empty sections, words not colour.
- `test/reporter.test.ts`: a real Playwright run in a child process, read back; a second run compared with the first; `repeatEach` entries kept apart; a setup error that stops the run; a broken or wrong-shaped history file.
