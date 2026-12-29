[![llm-run-report: right answers, made-up claims, speed and cost on one page](docs/banner.svg)](docs/banner.svg)

# llm-run-report

A readable report for one run of an LLM question set. Each answer is checked against what it should say and against the source text it was allowed to use. Each question gets its latency and token cost. The run fails, with an exit code a build can read, when cost, speed or accuracy passes a limit you set.

**Overview:** when a team puts an AI assistant in front of customers, "it seemed fine" is not a result. This package takes a fixed list of questions with the right answers written down, a recorded run of a model on them, and a budget. It says which answers are right, which state something the source never said, what each answer cost, and whether the run is inside the budget. A stub model that needs no key or network makes the whole thing runnable and testable for free. The questions, source and company (Tasklane, an imaginary to-do app) are made up.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the demo: the steady run is within budget, the inventive run has 4 unsupported answers, and the slow run breaks 5 limits](docs/console.svg)](docs/console.svg)

*The demo: three stub runs of the same 12 questions against one budget. The steady run passes. The inventive run has 4 unsupported answers (a wrong number, an admin screen that is not in the source, a card payment and a phone app from a team in Lisbon). The slow run is right on every answer but breaks 5 limits.*

## Installation

```bash
cd packages/llm-run-report && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. Only `@types/node` is installed, for type checking.

## Quick Start

```bash
npm run demo     # three stub runs, a report for each in output/<profile>/; exits 0 when steady passes and the others fail
# or on your own run file:
node src/cli.ts report --run run.json --questions questions.json --source source.md --budget budget.json --out output/mine
```

```json
{ "max_latency_ms": 900, "max_average_latency_ms": 600, "max_total_cost_microdollars": 4300, "max_flagged_answers": 0, "min_correct": 12 }
```

The JSON above is a budget. Every limit is optional; one you leave out is not checked. [`examples/budget-per-correct.json`](examples/budget-per-correct.json) sets only `max_cost_per_correct_microdollars` (400): the steady run passes at 332 and the inventive run fails at 536.

## At A Glance

- One run in, one page out: `report.html` is a single file with the verdict first, four totals, and a row for every question.
- Three files per run: `report.html`, `results.json` for other tools and `results.csv` for a spreadsheet (formulas in answers are defused).
- Correctness: every phrase in a question's `expect` list must be in the answer. A question marked unanswerable is only answered correctly by saying the source does not have it.
- Made-up statements: a sentence is flagged when it has a number the source and the question do not have, a name they do not have, or too few of its words in any one source sentence. The reason is named on the row.
- Latency and tokens per question, and cost in whole microdollars from a price you set, so sums have no rounding error.
- Eight limits: slowest question, average speed, longest answer, one question's cost, total cost, cost per correct answer, flagged answers, and correct answers.
- Cost per correct answer: the total cost divided by the correct answers, so a cheap run that is often wrong shows up as the dearer one. A run with no correct answer has no figure and fails that limit. Exactly at a limit is fine; one over fails and names the questions behind it.
- Exit code 0 within budget, 1 over budget, 2 bad input. A run that does not match the questions, an unknown option and a misspelled budget setting all stop with 2, so a typo can never look like a pass.
- A deterministic stub model with three profiles (steady, inventive, slow) so the demo and the tests need no key, no network and no clock. The three recorded runs are tested to match what the stub writes.
- Read only: it never changes an input file. The report page loads nothing from anywhere and escapes everything it shows.
- Total tests: 70, including three recorded runs that must equal what the stub writes now, so the examples cannot drift.

## Results

| Run | Correct | Unsupported | Average | Slowest | Cost | Per correct | Budget |
|---|---:|---:|---:|---:|---:|---:|---|
| steady | 12 of 12 | 0 | 429 ms | 507 ms | $0.0040 | $0.000332 | within |
| inventive | 8 of 12 | 4 | 441 ms | 522 ms | $0.0043 | $0.000536 | 2 limits over |
| slow | 12 of 12 | 0 | 767 ms | 2,535 ms | $0.0045 | $0.000371 | 5 limits over |

Every number comes from `npm run demo` and is checked by the tests. The stub's latency and token counts are worked out from the text, not measured, so they show how the report behaves, not how a real model performs.

## Limits

- The made-up-statement check finds a new number, a new name, or a claim with little overlap with the source. It cannot find a wrong fact built only from words the source has, such as a swapped pair of numbers that both appear in it. The `expect` phrases catch that case when the question has them. A test shows this blind spot on purpose.
- It judges by plain rules, not by asking another model. That keeps it free and repeatable, and means a clever paraphrase of a true fact can be flagged.
- It reads a recorded run. It does not call a model; the stub is a stand-in. Put a real run in the run file format (see the technical guide) to use it on one.
- Latency in a real run depends on the network and the day. Set limits with room, and expect some noise.
- Everything is invented: the company, the help text and the questions.

## Development

```bash
npm test                                   # 70 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
