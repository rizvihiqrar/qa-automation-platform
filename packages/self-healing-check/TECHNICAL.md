# self-healing-check: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** a small measure. A page is plain data; a locator is a function from a page to an element or nothing.
- **Question it answers:** for each change to the page, does each strategy find the right button, find nothing, or find something it should not?
- **Why no browser:** the question is about the choice a locator makes, not about rendering. Plain data makes every result exact and repeatable.

## Files

| File | What it holds |
|---|---|
| `src/dom.ts` | the page as data, and flatten, find, clone, usable |
| `src/pages.ts` | the baseline page and the 21 changes, 13 harmless (`d01` to `d13`) and 8 defects (`f01` to `f08`) |
| `src/locate.ts` | the recorded element, the score, and the three strategies |
| `src/measure.ts` | the result for each change and strategy, and the totals |
| `src/report.ts` | the Markdown table |
| `src/cli.ts` | the command line |

## The strategies

**strict:** find an element whose id is the recorded id. Nothing else.

**naive:** try the id. If it is not there, score every element and take the best one with a score above zero. Ties go to the element first on the page.

**guarded:** try the id. If it is not there, score every element and take the best one only when all four hold:

1. its score is at least 5,
2. its label contains the recorded label or the other way round, and it is not empty,
3. it is not hidden and not disabled,
4. it beats the second best by at least 1.5.

Otherwise it finds nothing and returns the best guess as `suggestion`, so a person can approve it.

## The score

One point for the same tag; up to two for shared classes (two times the shared classes over all the classes either has); four for the same label, two when one label contains the other; one for the same type; four for the same name when one was recorded; half a point for the same parent tag. Labels are compared without case or extra spaces.

## The changes

Harmless: the id is renamed, the classes are renamed, a wrapper is added, the buttons are reordered, the label gains a word, the id is replaced by a name, the button becomes a link with `role=button`, a test id is added, the actions move to a new section, a build hash changes the classes and id, the label becomes upper case, a neighbour is removed, the label is reworded.

Defects: the button is gone, replaced by Delete order, hidden, disabled, duplicated, replaced by Subscribe, renamed Refund, or still labelled Pay but now sends a refund.

For a harmless change the right answer is the Pay button (`data-truth`). For a defect the right answer is nothing. **f08** is in on purpose: it cannot be found by looking at the page, so every healing strategy fails it, and the table says so.

## Results

`healed` and `missed` and `wrong` are for harmless changes; `caught` and `false heal` are for defects. The totals are in the README. A test writes out all 63 cells, so a change to the rules or the page that moves one result is seen at once.

## What the table does not cover

Every change either renames the id or removes it, because the question is what a locator does once the id no longer finds the element. A defect that keeps the id is found by id by all three strategies. That is not a heal, and the test then fails when it clicks a disabled or hidden button. A test checks that only d02, d03 and d04 keep the id. A duplicated id returns the first match; refusing it is not built.

## Design choices

- The answer key is never read by a locator, and a test checks that each harmless page still has exactly one usable Pay button.
- The page is rebuilt for every change from a clone, and a test checks that no change touches the shared baseline.
- `naive` is meant to be the version many tools ship. It is not a straw man for its own sake: it heals every harmless change. The cost shows only in the defect rows.

## FAQ

**Is this a review of any tool?** No. It shows how to measure the trade-off. Use the same 21 changes against the locator a tool would pick.

**Why is f08 counted against guarded?** Because the aim is an honest number. A locator cannot see what a click will do.

## Troubleshooting

- *A result changed after editing a rule:* the 63-cell test names the change and strategy.
- *`--out` is refused:* it needs a folder name after it.

## Tests

26 tests, run with `npm test`:

- `test/dom.test.ts`: flatten order and parents, attributes, find, clone, usable.
- `test/locate.test.ts`: the three strategies, the score arithmetic, the inclusive limits, label and usability refusals, ties.
- `test/measure.test.ts`: all 63 results, the totals, the answer key, the baseline kept clean, the five outcomes, the report, the command line (from any folder), and which changes keep the id.
