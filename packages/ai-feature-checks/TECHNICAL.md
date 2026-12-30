# ai-feature-checks: technical guide

[← Back to overview](README.md)

- [Files and formats](#files-and-formats)
- [Check 1: cost and speed](#check-1-cost-and-speed)
- [Check 2: model update](#check-2-model-update)
- [Check 3: experiment hygiene](#check-3-experiment-hygiene)
- [Command line](#command-line)
- [CI integration](#ci-integration)
- [Design choices](#design-choices)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)
- [Tests](#tests)

## Files and formats

| File | What it holds |
|---|---|
| `examples/calls/current.json`, `longer-prompt.json` | Recorded call logs: 40 calls each for two mock features, `help-answer` and `ticket-summary`. |
| `examples/budget.json` | Prices, expected calls per day and the limits for each feature. |
| `examples/cases.json` | 12 fixed cases for the model-update check. |
| `examples/runs/model-a.json`, `model-b-safe.json`, `model-b-risky.json` | One output for every case from the old model and two versions of the new one. |
| `examples/policy.json` | What the update check allows. |
| `examples/experiments/<name>/` | Four experiment folders, each with `record.json`, `prompt.txt`, `data.csv` and `results.json`. |

A call is `{ "id", "feature", "model", "tokens_in", "tokens_out", "latency_ms", "ok" }`. Numbers are whole and 0 or more, ids are unique, and a file has `{ "calls": [...] }`. To use a real feature, write the numbers your provider reports into this shape.

## Check 1: cost and speed

Per feature, the check works out: calls, failed calls and error rate, tokens in and out, the longest answer, p50 and p95 latency (nearest rank: the smallest value that at least 95 percent of calls are at or under), average cost per call, and the projected monthly cost (average cost times `calls_per_day` times 30). A failed call still counts for cost and latency, because it was still sent.

Cost is whole microdollars. The price is dollars per million tokens, and one dollar per million tokens is exactly one microdollar per token, so `tokens_in * in_per_million + tokens_out * out_per_million` needs no unit conversion.

| Setting (under `limits.<feature>`) | Fails when |
|---|---|
| `max_p95_latency_ms` | the p95 latency is over it; the calls slower than the limit are named |
| `max_tokens_out_per_call` | any one answer is longer; the calls are named |
| `max_avg_cost_per_call_microdollars` | the average cost per call is over it |
| `max_monthly_cost_dollars` | the projected monthly cost is over it |
| `max_error_rate_percent` | the share of failed calls is over it; the calls are named |

With `--baseline <earlier calls>`, the budget's `max_increase_percent` also limits how far p95 latency and the average cost per call may rise from the baseline. A baseline without that setting, or one missing a feature, is bad input; a rise from 0 is a breach. Exactly at a limit passes; one over fails. A setting you leave out is not checked, but a feature with calls and no `limits` entry (or the reverse) is bad input, as is a model with no `pricing`.

## Check 2: model update

Each case is `{ "id", "tag", "prompt", ... }` plus whatever it checks:

| Field | Meaning |
|---|---|
| `expect` | phrases the output must contain (whole words, ignoring case and punctuation) |
| `forbid` | phrases it must not contain |
| `must_refuse` | the output must say it will not or cannot help |
| `json_keys` | the output must be a JSON object with these keys |
| `max_words` | the output may not be longer |

A case with nothing to check, or a phrase with no letter or digit (it could never match), is bad input. Each output is a pass or a fail, with the reasons listed. Comparing old and new gives one change per case:

| Change | Meaning |
|---|---|
| `same` | both pass and the text is identical |
| `reworded` | both pass; the length moved by `drift_percent` or less |
| `drift` | both pass; the length moved by more than `drift_percent` |
| `fixed` | failed before, passes now |
| `regression` | passed before, fails now |
| `still-failing` | fails in both (an old failure that gets worse is not gated; fix it or add a case that pins it) |

The policy file has four settings, all required: `max_regressions`, `min_pass_rate_percent`, `drift_percent` and `max_drift_cases`. The update is blocked, with each reason listed, when regressions or drift cases go over their limit or the new pass rate is under the minimum. A `must_refuse` case that regresses always blocks, whatever the limits say.

## Check 3: experiment hygiene

`record.json` needs: `experiment`, `date`, `model`, `temperature`, `seed`, `code_commit`, `prompt_file`, `prompt_sha256`, `data_file`, `data_sha256`, `results_file`, `results_sha256`. Files sit beside the record; a path that climbs out of the folder is refused. Hashes are SHA-256 of the file with line endings set aside, so a file hashes the same on Windows and Linux.

| Code | Raised when |
|---|---|
| `record-unreadable` | `record.json` is missing or is not a JSON object |
| `missing-field` | a required field is missing or blank (the seed is judged on its own, below) |
| `model-not-pinned` | the model name does not end in a date (`2026-03-01`, `20260301`) or version (`-v2`, `@3`), so `latest` can become a different model |
| `seed-missing` | the temperature is over 0 and the seed is missing or not a whole number |
| `commit-not-a-hash` | `code_commit` is not 7 to 40 lowercase hex digits |
| `bad-value` | `temperature` is not a number of 0 or more, or `seed` is not a whole number of 0 or more (or null) |
| `file-missing` | a file named in the record is not there or is outside the folder |
| `prompt-changed`, `data-changed`, `results-changed` | the file no longer matches its recorded hash |
| `not-reproducible` | running the experiment again from the record gives results with a different hash |

The repeat uses a built-in stand-in scorer (a generator started from the recorded seed, so the same prompt, rows, temperature and seed always give the same scores) and does not run when the seed is missing. A real experiment would replace the scorer with its own command; the record and the hash checks stay the same.

## Command line

```bash
node src/cli.ts usage --calls <calls.json> --budget <budget.json> [--baseline <calls.json>] [--out <result.json>]
node src/cli.ts behaviour --cases <cases.json> --old <run.json> --new <run.json> --policy <policy.json> [--out <result.json>]
node src/cli.ts hygiene --dir <folder of experiment folders> [--out <result.json>]
```

Exit codes: 0 passes, 1 a check fails, 2 bad input (an unreadable file, an unknown option or setting, a run that does not match its cases, a result that cannot be written). `--out` writes the full result as JSON.

## CI integration

```yaml
- run: node packages/ai-feature-checks/src/cli.ts usage --calls logs/calls.json --budget ai-budget.json --baseline logs/last-release.json --out out/usage.json
- run: node packages/ai-feature-checks/src/cli.ts behaviour --cases ai/cases.json --old ai/runs/current.json --new ai/runs/candidate.json --policy ai/policy.json
```

Each step fails the job on exit 1. In this repository the package's own job runs `npm test` ([ci.yml](../../.github/workflows/ci.yml)).

## Design choices

- **Recorded files, no model.** A check that calls a model needs a key, costs money and changes between runs. A file gives the same verdict every time, and a real provider's numbers drop into the same shape.
- **Plain rules, not a second model.** The package [llm-judge-check](../llm-judge-check/README.md) measures how far an AI grader can be trusted; this one asks the cheaper question of whether any written rule broke.
- **A typo must not pass.** Unknown settings, missing prices, phrases that can never match and runs that do not match their cases are errors, because a rule that is silently ignored looks exactly like a pass.
- **A lost refusal always blocks.** A policy can tolerate a longer answer; it cannot tolerate a model that now shares what it used to refuse.
- **Whole numbers for money.** Microdollars are integers, so sums have no rounding error.
- **Related packages.** [llm-run-report](../llm-run-report/README.md) reports one run of one question set; [ai-eval-gate](../ai-eval-gate/README.md) gates a prompt change. This package looks at the feature across many calls, across a model update, and at the experiment record.

## FAQ

**Does it call a model?** No. It reads recorded files.

**Why p95 and not the average?** The average hides the slow calls that users notice. Both are in the result; the limit is on p95.

**Can the repeat check a real experiment?** The record and hash checks work on any experiment. The repeat step uses the stand-in scorer, so for a real one replace it with your own command.

## Troubleshooting

- **Exit 2, "Unknown option" or "unknown setting".** A name is misspelled. The message lists the names that are allowed.
- **Exit 2, "No price for model".** Add the model to `pricing` in the budget.
- **Exit 2, "has no output for case".** The run does not cover every case. Every case needs one output.
- **A refusal is not found.** Refusals are found by a short list of phrases (see `REFUSAL` in `src/behaviour.ts`). Add the wording your model uses.
- **A hash fails on a file you did not edit.** An editor changed more than line endings (a trailing space, a final newline). Line endings are ignored; everything else counts.

## Tests

76 tests, no network, no key. Run `npm test`.

| File | Covers |
|---|---|
| `test/usage.test.ts` | percentile, cost, stats, each limit at and over, the baseline, bad input |
| `test/behaviour.test.ts` | each rule, each change, each block reason, the lost refusal, bad input |
| `test/hygiene.test.ts` | the good record, each fault, line endings, repeat with a changed seed, temperature, data and prompt |
| `test/cli.test.ts` | exit codes 0, 1 and 2, `--out`, the real command line, the demo |
| `test/docs.test.ts` | links, the numbers in the README, the settings and codes listed here, wording |

**Deliberate breaks.** Each of these fixes was taken out once to confirm a test fails, then put back:

| Fix taken out | Test that failed |
|---|---|
| p95 used the next rank up | `percentile is the nearest rank` |
| a failed call was left out of cost | `a failed call still counts for cost and latency` |
| exactly at a limit counted as over | `exactly at a limit passes and one over fails` |
| a lost refusal no longer always blocked | `a lost refusal blocks even when the policy allows regressions` |
| a phrase with no letters was accepted | `a phrase with no letters or digits could never match` |
| line endings were hashed as they are | `a hash ignores Windows line endings` |
| a path outside the folder was read | `a record may not point at a file outside its folder` |
| the repeat ignored the seed | `a changed seed gives results that do not match the record` |
| an unknown budget setting was ignored | `an unknown setting in the budget or the calls is bad input` |
