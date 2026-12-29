# multi-agent-handoff: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** four stand-in roles, a coordinator that orders them and checks every hand-off, eight scenarios, and four built-in mistakes.
- **What it is for:** showing that the hand-offs between assistants can be tested, and that the combined answer can say where each part came from.

## Files

| File | What it holds |
|---|---|
| `src/agents.ts` | The four roles, each with `needs`, `writes` and `run` |
| `src/orchestrator.ts` | `plan` (order and circle check), `orchestrate` (the run), the four built-in mistakes |
| `src/scenarios.ts` | Eight scenarios with the status and step count each must reach |
| `src/check.ts` | `checkRun` (rules on any run) and the built-in mistake run |
| `src/trace.ts` | The trace page |
| `src/cli.ts` | `demo [--out folder]` |
| `data/inventory.json` | Four mock items and a budget |

## How A Run Goes

1. `plan` picks the roles a request needs by walking back from the field it wants (`drafts` for a restock, `shortages` for a stock check) through what each role needs.
2. For each role, in order: every needed field must exist and not be empty, or the run is blocked and the reason is recorded.
3. The role runs with a `read` function that refuses a field that was not written and a `write` function that refuses any field but its declared one.
4. A thrown error stops the run as failed. The context so far is kept.
5. After the last role, the combined result is built from the context, with the writer of each field named.

## The Rules On Every Run

| Rule | Meaning |
|---|---|
| `needs-first` | A role read only fields written before it ran |
| `declared-only` | A role wrote only its declared field |
| `stop-on-failure` | Nothing ran after a failed or blocked step |
| `no-result-on-stop` | A stopped run has no combined result |
| `provenance` | Each result line names the role that wrote it |
| `expected` | The scenario ended with the status and step count it should |
