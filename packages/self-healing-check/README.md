[![self-healing-check: do self-healing locators heal, or hide bugs](docs/banner.svg)](docs/banner.svg)

# self-healing-check

Do self-healing test locators actually heal? This package measures three ways of finding a button, on a made-up checkout page, against 13 harmless changes that should heal and 8 real defects that must not be healed over.

**Overview:** a "self-healing" locator finds an element again after the page changes. That is useful when a developer renames a class. It is dangerous when the Pay button has been deleted and the locator quietly clicks the Cancel button instead, because the test goes green and the bug ships. Tool vendors report how often they heal. Few report how often they heal something they should not. This package counts both. It uses plain data for the page, so there is no browser, no network and no vendor tool. The page, the shop and every change are made up.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/self-healing-check && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo     # prints the table; npm run report also writes output/report.md and output/results.json
```

## At A Glance

- Three strategies. **strict** finds the button by its recorded id and never heals. **naive** heals by taking the element that looks most like the old one, whatever it is. **guarded** heals only when the match is strong, the label agrees, the element can be used and there is one clear winner. A refused heal still names its best guess for a person.
- 21 changes to one page: 13 harmless (an id is renamed, a wrapper is added, the label is reworded) and 8 defects (the button is gone, replaced by Delete order, hidden, disabled, duplicated, relabelled, or still labelled Pay but now sends a refund).
- Five results per change: healed, missed, wrong element, defect refused (good), defect healed over (bad).
- The answer key (`data-truth`) is on the element a person means. No locator reads it.
- A table for each change and strategy, plus totals. The same numbers go to `results.json` for other tools.
- Exit code 0, or 2 for an unknown option or an `--out` with no folder.
- Total tests: 26, including the full 63-cell answer written out, so the table cannot drift.

## Results

| Strategy | Harmless changes healed | Defects refused | Defects healed over |
|---|---:|---:|---:|
| strict | 3 of 13 | 8 of 8 | 0 |
| naive | 13 of 13 | 0 of 8 | 8 |
| guarded | 12 of 13 | 7 of 8 | 1 |

The naive locator never misses a harmless change and hides every defect. The strict one hides nothing and breaks on ten of the thirteen harmless changes. The guarded one heals twelve of thirteen and refuses seven of eight defects. The one it misses (a label reworded to "Complete purchase") is the price of refusing on a different label. The one it heals over is a button that still says Pay but now sends a refund. No locator can see that. Only a check of what the click does can, which is why a healed locator still needs an assertion on the result.

## Limits

- The page, the shop and the healing rules are small and made up. The numbers show how the measure works, not how a commercial tool performs. To test a real tool, put its choice into `locate` and keep the same 21 changes.
- The guard's limits (a score of 5, a margin of 1.5) were set with this page in view. A real team would set its own and measure again.
- Every change renames or removes the id, so the locator has to decide. A defect that keeps the id (a disabled Pay button with the same id) is found by id by every strategy, because finding it by id is not healing; the click then fails on its own. That case is not in the table.
- A duplicated id returns the first element. A guarded strategy could refuse it; this one does not.
- One element and one page. More pages would give a better rate but the same lesson.
- Everything is invented.

## Development

```bash
npm test                                   # 26 tests, no browser, no network
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
