[![playwright-reporter: one test run, one page](docs/banner.svg)](docs/banner.svg)

# playwright-reporter

A Playwright reporter you add with one line of config. After a run it writes one page: failures grouped by cause with a plain hint, the tests that passed only on a retry, the slowest tests, and what changed since the last run.

**Overview:** a long list of red tests hides the fact that ten of them failed for the same reason. This reporter groups failures by their cause (the message with numbers, quoted values and paths taken out), says what to check first, and remembers the last runs in a small history file. It spots a test that passed only on a retry, and says how often that test has been flaky before. It opens no browser itself, needs no network and sends nothing anywhere. The shop checkout tests in the fixture suite are made up.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the demo: 8 tests, 3 failed in two causes, 1 flaky, 1 skipped](docs/console.svg)](docs/console.svg)

*The demo: a fixture suite of 8 tests. Two failures share one cause (a wrong value), one is a timeout, one test passes only on a retry, and one is skipped.*

## Installation

```bash
cd packages/playwright-reporter && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo     # runs the fixture suite with the reporter and prints the summary; the page is output/demo/report.html
```

In your own `playwright.config.ts`:

```ts
reporter: [['list'], ['./path/to/playwright-reporter/src/reporter.ts', { outputDir: 'smart-report', slowMs: 1000 }]],
```

## At A Glance

- One run in, one page out: `report.html` is a single file with the verdict first, the totals, then each section. It loads nothing from anywhere and escapes everything it shows.
- Failures by cause: two failures with the same cause are one group, whatever the numbers, quoted values or file paths in the message. The first Received line of an assertion tells "hidden" from "element not found". Each group names its tests and gives a one-sentence hint.
- Flaky tests: a test that failed and then passed on a retry is listed with its first failure and "Flaky in 3 of 6 runs" from the history.
- Slowest tests: the five slowest, each marked Slow or Fine against the limit you set. A test exactly at the limit is Fine.
- Since the last run: failures up or down, run time in percent, the tests that are newly failing (including a new test that fails) and the tests that are fixed.
- A history file (`history.json`) keeps the newest 20 runs. A file that is missing, not valid, or holding entries of the wrong shape is dropped; it never stops the report. A run that ended early (a setup error, a global timeout, an interrupt) with no failed test is counted as a fail, says so on the page, and is not kept in the history.
- `results.json` holds the same analysis for other tools.
- Read only: it never changes a test, a result or a config. It prints nothing to the console, so it sits beside the `list` reporter.
- Total tests: 35. The reporter tests run a real Playwright suite in a child process and read what it wrote.

## Results

| Run of the fixture suite | Passed | Failed | Flaky | Skipped | Causes |
|---|---:|---:|---:|---:|---:|
| First run, one retry | 3 | 3 | 1 | 1 | 2 |
| Second run, no retries | 3 | 4 | 0 | 1 | 3 |

In the second run the flaky test fails because it has no retry, so the page names it as newly failing, shows failures up by one and adds a third cause. Every number comes from the tests.

## Limits

- Grouping uses the first line of the message. Two different problems that start the same way land in one group, and the same problem worded two ways lands in two. The full error stays in Playwright's own report.
- The hints are plain rules about the first line, not a diagnosis. They say what to check first.
- A sharded run writes one page per shard into the folder it is given, and a filtered run (`--grep`, `--last-failed`) is kept in the history as a full run. Give each shard its own folder, and do not trust the trend of a filtered run.
- A flaky history needs the same folder between runs. In CI, keep `history.json` with a cache or an artifact, or each run is the first.
- It reads Playwright's reporter events. It does not read a finished `results.json` from another tool.
- Everything is invented: the checkout tests and their failures.

## Development

```bash
npm test                                   # 35 tests, no browser, no network
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
