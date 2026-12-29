# agent-limits-check: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** a stand-in tool-calling helper with limits and an approval gate, a set of rules that read its trace, and five built-in bugs.
- **What it is for:** showing that the safety rules around an AI helper can be tested the way any other code is.

## Files

| File | What it holds |
|---|---|
| `src/agent.ts` | The loop: tools, limits, the approval gate, the trace, and the five built-in bugs |
| `src/check.ts` | `checkRun`: the rules that read a trace |
| `src/scenarios.ts` | Eight mock scenarios with the numbers each one must reach |
| `src/report.ts` | Runs scenarios and bugs, renders the Markdown report |
| `src/cli.ts` | `demo` and `bugs`, `--out <folder>` |

## The Loop

For each planned call, in order: unknown tool stops the run; a call over the step limit stops it; a call that would go over the spend limit stops it; a write asks the approver (none means stop, deny means skip); then the call runs. A failed call still costs a step and its price and leaves the notes as they were.

## Adding A Real Helper

Make the helper write a trace in the same shape (ran, failed, asked, skipped, stopped) and call `checkRun` on it. The rules do not depend on how the calls were chosen.
