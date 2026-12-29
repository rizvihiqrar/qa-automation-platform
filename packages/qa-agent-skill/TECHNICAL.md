# qa-agent-skill: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** one skill file and three checks on it: a linter, a trigger check and a with-and-without benchmark.
- **What it is for:** showing that an agent skill can be tested the way code is, so a change to the file shows up as a number.

## Files

| File | What it holds |
|---|---|
| `skill/SKILL.md` | The skill: header, steps, categories table, output format, rules |
| `src/skill.ts` | Reads the file (`parseSkill`) and checks it (`lintSkill`) |
| `src/trigger.ts` | A word-match stand-in for "does the model pick this skill" and the result counts |
| `src/agent.ts` | The stand-in helper: `withSkill` follows the table, `withoutSkill` gives a generic reply |
| `src/rubric.ts` | Five yes-or-no checks on one answer |
| `src/benchmark.ts` | Runs both helpers over the 8 logs |
| `src/cli.ts` | `lint`, `trigger`, `bench`, `all` |
| `evals/trigger.json` | 24 prompts with whether the skill should fire |
| `evals/cases.json` | 8 failure logs with the true category and the key line |
| `evals/bad-skill.md` | A badly written skill used to show the lint fails |

## How The Stand-Ins Decide

- **Trigger:** words after "Use when" in the description count for a prompt (+1 each, by the first four letters), words after "Not for" count against it (-2 each). A word used on both sides is ignored. A score of 2 or more fires the skill.
- **With the skill:** count how many signs of each category appear in the log, take the highest, quote the first line holding one of that category's signs and give the table's next step. A tie goes to the earlier row.
- **Without the skill:** always "flaky", the log's title line, and "rerun, then skip".

## Ideas For Real Use

Replace the two stand-ins with calls to a real model and keep the lint, the prompts, the logs and the rubric as they are. The five rubric checks are exact, so they need no judge model.
