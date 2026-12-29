# llm-run-report: technical guide

[← Back to overview](README.md)

- [Files and formats](#files-and-formats)
- [How an answer is judged](#how-an-answer-is-judged)
- [The budget](#the-budget)
- [The stub model](#the-stub-model)
- [Command line](#command-line)
- [CI integration](#ci-integration)
- [Design choices](#design-choices)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)
- [Tests](#tests)

## Files and formats

| File | What it holds |
|---|---|
| `examples/source.md` | The only text the assistant may use. Made-up Tasklane help text, one fact per sentence. |
| `examples/questions.json` | The fixed question set: 12 questions, 10 with an `expect` list and 2 marked `unanswerable`. |
| `examples/runs/<profile>.json` | A recorded run: the model name and, for each question, the answer, `latency_ms`, `tokens_in` and `tokens_out`. |
| `examples/budget.json` | The limits and the price per 1,000 tokens. |
| `output/<name>/` | What `report` writes: `report.html`, `results.json`, `results.csv`. Ignored by git. |

A question is `{ "id": "q03", "question": "What snooze options are there?", "expect": ["10 minutes", "1 hour", "tomorrow"] }`, or `{ "id", "question", "unanswerable": true }`. Ids are unique. An `expect` phrase matches whole words, ignoring case and punctuation, so `15 minutes` is not found in `115 minutes`.

A run file is `{ "model": "name", "answers": [{ "id", "answer", "latency_ms", "tokens_in", "tokens_out" }] }`. The numbers are whole and 0 or more. There must be exactly one answer for each question and none for a question that is not in the set. To use a real model, write its answers and the timings and token counts its API reports into this shape.

## How an answer is judged

Two separate checks, both plain rules. The same text always gives the same result.

1. **Correct.** Every `expect` phrase is in the answer. For an unanswerable question the answer must say the source does not have it (for example "That is not in the source", "I do not know", "I cannot find that") and state nothing else; any other statement is flagged `answered-without-source`.
2. **Unsupported statement.** Each sentence of the answer is checked in this order and flagged on the first rule it breaks. A sentence that is only a refusal is never flagged; in a sentence that refuses and also states something, the refusal words are set aside and the rest is checked.

| Reason | Flagged when | Example from the demo |
|---|---|---|
| `number-not-in-source` | The sentence has a number (digits or a word such as `two`) that is in neither the source nor the question | "up to 60 days ahead", the source says 30 |
| `name-not-in-source` | It has a capitalised word that does not start the sentence and is in neither the source nor the question | "from the Admin Console" |
| `no-source-sentence` | Fewer than half of its content words appear in the closest single source sentence | "Yes, you can pay by card." |
| `answered-without-source` | The question is unanswerable and the answer states something instead of saying so | any plain statement |

Content words are the words left after dropping common words such as `the`, `can` and `how`, with one ending removed so `locked`, `locks` and `lock` match. Half is the constant `MIN_BACKED` in `src/judge.ts`.

The verdict on a row is one of **correct**, **wrong** (an expected phrase is missing), **unsupported** (right but with a made-up extra) or **wrong and unsupported**. The page shows a tick or a cross and the word, so the verdict never relies on colour.

What it cannot see: a wrong fact built only from words the source contains. The test `a swapped pair of numbers that are both in the source` documents it.

## The budget

All settings are optional and read strictly: an unknown name, a negative number or a non-number stops the run with exit 2.

| Setting | Over budget when | Names the questions |
|---|---|---|
| `max_latency_ms` | the slowest question is above it | yes |
| `max_average_latency_ms` | the average, rounded to a whole millisecond, is above it | no |
| `max_tokens_out` | the longest answer is above it | yes |
| `max_question_cost_microdollars` | the dearest question is above it | yes |
| `max_total_cost_microdollars` | the sum is above it | no |
| `max_cost_per_correct_microdollars` | the total cost divided by the correct answers is above it (compared without rounding; shown rounded up); with no correct answer it always fails, and the breach says so | no |
| `max_flagged_answers` | more answers have an unsupported statement | yes |
| `min_correct` | fewer answers are fully correct | the ones that are not |
| `pricing` | not a limit, but required by the three cost limits: `{ "input_per_1k", "output_per_1k" }` in microdollars | |

A microdollar is a millionth of a dollar, so $3 per million input tokens is 3,000 per 1,000 tokens. Cost per question is `round((tokens_in × input_per_1k + tokens_out × output_per_1k) / 1000)`. A cost limit needs `pricing` (without it every cost is 0 and the limit could never fail, so the budget is refused). Exactly at a limit passes; one over fails.

## The stub model

`src/stub.ts` answers by finding the source sentence that shares the most words with the question (at least half of the question's content words) and repeating it. When nothing matches it says "That is not in the source." Latency is `180 + 7 × tokens_out + 3 × tokens_in + (index mod 4) × 10` milliseconds and a text's tokens are `ceil(words × 1.3)`. Nothing reads a clock or a random number, so the same questions always give the same run.

| Profile | What it does | What the budget catches |
|---|---|---|
| `steady` | Answers from the source | nothing |
| `inventive` | Makes up q02, q06, q11 and q12, one for each rule | flagged answers and correct answers |
| `slow` | Right answers, but q03 and q08 take 5 times as long and q07 says its answer four times | latency, average, length, one question's cost, total cost |

## Command line

```bash
node src/cli.ts report --run <run.json> --questions <questions.json> --source <source.md> [--budget <budget.json>] [--out <folder>]
node src/cli.ts stub --profile steady|inventive|slow --questions <questions.json> --source <source.md> --out <run.json>
```

| Exit code | Meaning |
|---|---|
| 0 | within budget (or no budget given) |
| 1 | over budget; the files are still written to `--out` so a build can keep them |
| 2 | bad input: an unreadable file, invalid JSON, a run that does not match the questions, an unknown option or budget setting, or an output file or folder that cannot be written |

Options come in pairs, and an option name is looked up in a list, so `--constructor` is just unknown. Input files may have a byte order mark and CRLF line ends.

## CI integration

```yaml
- name: Check the assistant run against its budget
  working-directory: packages/llm-run-report
  run: node src/cli.ts report --run runs/latest.json --questions questions.json --source source.md --budget budget.json --out output/latest
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: llm-run-report, path: packages/llm-run-report/output/latest }
```

The step fails the job on exit 1, and `if: always()` keeps the report when it does. In this repository the package's own job runs `npm test` ([ci.yml](../../.github/workflows/ci.yml)).

## Design choices

- **Plain rules, not a second model.** A grader model needs a key, costs money and changes between runs. The package [llm-judge-check](../llm-judge-check/README.md) already measures how far an AI grader can be trusted; this one answers a cheaper question for each run: did anything pass a number you wrote down?
- **Recorded runs.** Reading a file makes the report repeatable, and lets a real model's output be dropped in without changing any code.
- **Whole numbers for money.** Microdollars are integers, so adding 12 costs never gives 0.30000000000000004.
- **A typo must not pass.** Unknown budget names and mismatched runs are errors, because a limit that is silently ignored looks exactly like a pass.
- **Not a prompt gate.** [ai-eval-gate](../ai-eval-gate/README.md) blocks a prompt change that makes answers worse across many recorded runs. This package reports one run, and adds the made-up-statement flag and the cost and speed limits.

## FAQ

**Does it call a model?** No. It reads a run file. The stub is a stand-in.

**Why is the stub's latency not measured?** So the demo and the tests give the same answer on every machine.

**Can it judge a paraphrase?** Only partly. A reworded true answer can lose the `expect` phrase or fall under half overlap. Write `expect` as the short fact (`30 days`), not a sentence.

**What counts as cost?** Input and output tokens at the price in `pricing`. Anything else (storage, retries) is not counted.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| Exit 2: "The run has no answer for q05" | The run file is missing a question | Add the answer, or remove the question |
| Exit 2: "Unknown budget setting max_latnecy_ms" | A misspelled limit | Fix the name; the message lists the valid ones |
| A true answer is flagged `no-source-sentence` | It is a long paraphrase | Shorten it to the source's words, or accept the flag; the rule is deliberately plain |
| A correct answer is marked wrong | The `expect` phrase is worded differently | Write `expect` as the fact itself, such as `15 minutes` |
| The cost is $0.0000 | No `pricing` in the budget | Add `pricing` |

## Tests

70 tests, no network and no key, run with `npm test`. They cover the text helpers, each judge rule at its boundary, every budget limit at, one under and one over, the three recorded runs (and that they equal what the stub writes now), the CSV and HTML output including hostile text, strict reading of every input, and the command line exit codes. Each rule was also broken once on purpose and a named test failed: the half-overlap constant, `>` against `>=` in the limits, a stem ending, the CSV formula guard, the HTML escape, the missing-answer check, the stub's match threshold, the unknown-setting error, the first-word skip, the refusal skip, the exit code and the `min_correct` limit.
