# ai-eval-gate: technical guide

[← Back to overview](README.md)

1. [How it works](#how-it-works)
2. [The eval set](#the-eval-set)
3. [The gate rules](#the-gate-rules)
4. [Recording a run](#recording-a-run)
5. [The tests](#the-tests)
6. [Deliberate breaks](#deliberate-breaks)
7. [CI](#ci)
8. [Files](#files)
9. [The incident set](#the-incident-set)

---

## How it works

A prompt is a text file with one placeholder, `{{report}}`. A run is one model's replies to the 50 questions under one prompt, stored in `runs/<name>.json`. Three things make the gate trustworthy without calling a model in CI:

- **A run is tied to its prompt.** Each run stores the SHA-256 of the prompt file and of every rendered prompt (`prompts[Q01]` and so on). `src/check.ts` recomputes them from the files in the repository. Change one character of a prompt and its run no longer matches.
- **The live prompt must have a run.** `feature/prompt.md` is the prompt the feature uses. If it has no recorded run, `npm run check` fails with "record one". This is the regression gate: a prompt edit cannot merge without answers recorded for it.
- **The gate judges that run against a reference.** The baseline run (`runs/baseline.json`, named in `gate.json`) is the last accepted answer set. The reference is the average of that run and every extra run of the same prompt in `noise/`, rounded to the nearest whole question, so one lucky or unlucky run does not set the bar. After a promotion the old repeats belong to the old prompt and the reference falls back to the one new run.

A reply is parsed strictly by `parseReply` in [`src/data.ts`](src/data.ts): one JSON object with exactly the keys `category` and `severity`, each a known word, and nothing else. Prose, code fences, an extra key or the wrong case is a bad reply. Bad replies are kept as written and counted against the prompt, because that is what the program reading the reply would see.

## The eval set

[`eval/questions.json`](eval/questions.json): 50 objects `{id, report, category, severity, tricky?}`.

| Category | Questions | Blocker / major / minor |
|---|---:|---|
| crash | 10 | 2 / 6 / 2 |
| data | 10 | 2 / 7 / 1 |
| ui | 10 | 0 / 4 / 6 |
| security | 10 | 4 / 6 / 0 |
| other | 10 | 0 / 4 / 6 |

10 questions carry a `tricky` note that says why a reader could go either way (for example Q32, a stack trace on an error page: it looks like a crash, but the harm is the exposed internals). The labels were drafted by Claude and are not reviewed by a second person. Reports are invented, in the style of this repository's own bugs.

## The gate rules

[`gate.json`](gate.json). Counts of questions, not percentages: 50 questions move in steps of 2 points, so "a 1 percent drop" would mean nothing. The reference is rounded to a whole question before a rule is applied, because a rule is a count of questions. The first values were guesses written before any candidate was recorded. The current ones come from the noise runs: `severityMaxDrop` is the biggest drop an unchanged run showed against the average of the others (6.8 across the first seven runs, 6 across all ten once rounded), kept at 7, and `categoryMaxDrop` is 1, because no unchanged run lost a category question and one question is the smallest step. They were set after the candidates had been scored, so they are not a blind test. Three of the ten runs were recorded after the rule was set and judged by it unchanged: all passed.

| Rule | Value | Blocks when |
|---|---:|---|
| `maxBadFormat` | 0 | any reply is not one well-formed JSON object |
| `categoryFloor` | 0.80 | category accuracy is under 80% (40 of 50) |
| `categoryMaxDrop` | 1 | the candidate gets more than 1 fewer category answers right than the reference |
| `severityMaxDrop` | 7 | the candidate gets more than 7 fewer severity answers right than the reference |
| `securityMaxNewMisses` | 0 | any security report that every reference run got right is wrong in the candidate (one lucky run does not count) |

All five checks run and are all listed, so one blocked edit shows every reason. Each rule has a test that fails only that rule.

## Promoting a change

`npm run promote -- <name>` accepts a proposed change that the gate passed. It keeps the old live prompt as `candidates/before-<name>.md` so the old baseline run still matches a file, makes the change the live prompt, points `gate.json` at its run as the new baseline, and rewrites `candidates/expected.json`. Every verdict is measured against the baseline, so a new baseline changes the others: after promoting `trimmed`, the old prompt would be blocked (35 on severity against 43). The new reference is then the single `trimmed` run, so record repeats for it with `--noise` before relying on the allowed loss. A blocked or unknown change is refused.

## Run-to-run noise

The model does not answer the same way twice. `noise/baseline-repeat-1.json` to `-9.json` are nine more runs of the live baseline prompt, recorded the same way as the others (`npm run record -- <answers.json> <name> <model> live --noise`). They are kept apart from `runs/` because `check` refuses two runs for one prompt.

`npm run noise` prints the severity and category score of each run, the spread (category 1, severity 9), every answer that changed between runs (16: 15 severity, 1 category), and the false alarm test: each run judged as a candidate against the average of the others. The gate must block none (it blocks 0 of 10), and `npm run check` fails if it ever does. A repeat answered under an edited prompt is refused like any other run.

## Recording a run

```bash
npm run prepare-run -- reworded        # writes work/reworded/Q01.txt … Q50.txt (not committed)
# a fresh Claude Code subagent reads only those files and writes answers.json: [{"id":"Q01","reply":"…"}, …]
npm run record -- answers.json reworded claude-haiku-5-5 reworded
npm run gate -- reworded
```

`record` refuses a missing, repeated or unknown question and a reply that is not text. It does not judge the replies. The runs in this repository were recorded by Haiku subagents with no access to the labels in their task. Each stores a `how` line saying so.

## The tests

67 tests with the Node test runner, no dependencies and no network (45 for the bug-triage set, 22 for the incident set).

| File | Tests | What it covers |
|---|---:|---|
| `questions.test.ts` | 4 | 50 unique ids, known labels, ten per category, every tricky one explained |
| `score.test.ts` | 6 | the reply parser (accepts one shape, refuses nine bad ones), category and severity scored apart, bad and missing replies, the range on 50 |
| `gate.test.ts` | 9 | a pass; the allowed loss still passes; each of the five rules blocks alone; an average reference is rounded to a whole question; `gate.json` is the values the tests assume |
| `noise.test.ts` | 11 | identical runs show no spread; a changed answer is listed; a rule tighter than the noise is caught; the reference is the average; a security miss counts only when every reference run was right; the recorded runs are real answers to the live prompt; the gate blocks none of them; the severity rule is at least the measured drop and within 2 of it; promotion keeps `check` green; a repeat under an edited prompt is refused |
| `record.test.ts` | 3 | a complete set is kept and sorted; every refusal; prose kept as written |
| `promote.test.ts` | 6 | accepting a change (live prompt, baseline and verdicts all move and CI still passes), a blocked or unknown change refused, two runs or two identical prompt files refused, a `$` in a report kept as written |
| `incident.test.ts` | 17 | see [The incident set](#the-incident-set) |
| `incident-recorded.test.ts` | 5 | one run per prompt, every run (and repeat) matches its prompts window by window, the repeats are runs of the live prompt, the baseline passes against its repeats, each edit gets its expected verdict for the reason the README gives |
| `recorded.test.ts` | 6 | one run per prompt, every run matches its prompts question by question, a one-character edit breaks the link, the baseline passes itself, each edit gets its expected verdict, the scores add up |

## Deliberate breaks

Each was put in, shown to fail, and taken out again.

| Break | What failed |
|---|---|
| Edited the live prompt without recording a run | `npm run check` ("no recorded run"), 4 tests |
| Loosened every rule in `gate.json` so `friendly` would ship | `npm run check` (said pass, expected block), 2 tests |
| Made the parser accept prose with JSON on the last line | `npm run check` (`friendly` passes), 1 test |
| Changed one word of `candidates/reworded.md` | `npm run check` ("not in this repository any more") |
| Put back the first guessed rule (`severityMaxDrop` 3) | `npm run check` ("the gate blocks an unchanged prompt"), 5 tests |
| Judged against the single baseline run, not the average | 2 tests |
| Counted a security miss when any one reference run was right, not all | 1 test |
| Judged against the unrounded average (found by the held-out runs: `reworded` blocked for losing 1.1 questions) | `npm run check`, 1 test |

## CI

One job, `ai-eval-gate`, in the platform matrix: `npm test && npm run check`. No browser, no model call, no secret. It is tagged `ai` in the CI dashboard.

## Files

| Path | What it is |
|---|---|
| `feature/prompt.md` | the live prompt |
| `candidates/*.md`, `candidates/expected.json` | five proposed edits and the verdict each should get |
| `eval/questions.json` | the 50 questions and their labels |
| `runs/*.json` | six recorded runs (baseline and the five edits), 50 answers each |
| `noise/*.json` | nine more runs of the baseline prompt, to measure noise |
| `gate.json` | the baseline's name and the five rules |
| `src/data.ts` | types, loading, hashing, the reply parser |
| `src/noise.ts` | the noise report and the false alarm test |
| `src/score.ts` | scores one run, and averages several (borrows the Wilson range from [`flaky-test-analyzer`](../flaky-test-analyzer), so a rename there breaks this package) |
| `src/gate.ts` | the five checks, the reference (baseline run plus its repeats), and the command line (`gate`, `score`) |
| `src/prepare.ts`, `src/record.ts` | write the prompts for a session, store its answers |
| `src/promote.ts` | accept a passing change as the live prompt |
| `src/check.ts` | the CI check |
| `src/incident.ts`, `src/incident-cli.ts`, `src/incident-check.ts` | the incident set: merge and window building, reply parsing, the groundedness check, scoring, the gate, the commands, the CI check |
| `incident/` | the second set: see below |

## The incident set

A second eval set in the same package, so the same gate idea covers a second kind of AI feature: one that must show its evidence. Everything is in [`incident/`](incident/) and [`src/incident.ts`](src/incident.ts); the bug-triage set is not touched.

**Input.** `incident/raw/` holds the four logs of a live game day (qa-practice-api, 2026-12-26: database cut at 14:29:58.416 UTC, restored at 14:30:45.651, 38 health checks answered 503). `merge()` in `src/incident.ts` puts the traffic, API and pager logs in time order, drops lines with no time, and keeps the source of each line. `ground-truth.txt` is the commander's note of the cut and the restore. It is never merged or shown to the model; a test checks the word COMMANDER appears in nothing the model sees, and another checks every failure line falls between the cut and the restore.

**Windows and labels.** `build()` takes 25 windows of 12 lines evenly across the outage and 15 across the quiet time before and after it. A calm window may hold no failure line and no pager line. A line is evidence when the API said the database was unavailable or a connection or pool error, a health or product check returned 503, or the pager paged. A window is an incident when it holds at least one evidence line, and its cause is then `database-unavailable`. `incident/merged.txt` and `incident/windows.json` are generated, and `check` rebuilds them from `raw/` and fails if either differs.

**Reply.** One JSON object with exactly `incident`, `what`, `line` and `quote`. `"no"` needs `what: "none"` and both `line` and `quote` null. `"yes"` needs a whole-number line and a text quote. Anything else, including a reply that leaves out the line and quote, is a bad reply and is kept as written.

**Grounded.** `grounded()` is true only if the cited line exists in the window and the quote is at least 8 characters and appears inside that line's text. The score separates three kinds of wrong: a quote that is not in the cited line (`ungrounded`), a grounded quote from a line that is not an evidence line (`notEvidence`), and a wrong yes or no (`falseAlarms`, `missed`).

**Gate rules** ([`incident/gate.json`](incident/gate.json)): bad replies 0; quotes not in the cited line at most 1 (a plain count, not compared with the baseline); incident or calm may lose 2 windows against the baseline average; at most 1 extra false alarm; the count of windows citing an evidence line may lose 2. They were set from five runs of the unchanged prompt before any edit was recorded. In those five runs the incident or calm score never moved (40 each time), false alarms stayed at 0, and one run had one quote taken from the wrong line, so the bad-quote limit is 1, not 0.

**Recording and commands.** `npm run incident:build`, `incident:prepare -- <prompt>`, `incident:record -- <answers.json> <name> <model> <prompt> [--noise]`, `incident:score -- <run>`, `incident:gate -- <run>` and `incident:noise`. `npm run check` runs the bug-triage check and then `node src/incident-cli.ts check`. The 10 runs (baseline, four repeats in `incident/noise/`, five edits) were recorded by Haiku 5.5 sessions that read only the rendered prompt files.

**The tests** (`incident.test.ts`, 17):

| Group | Tests | What it covers |
|---|---:|---|
| Windows | 8 | rebuilt exactly from raw, 25 and 15, labels agree with the ground truth, the answer key is never shown, a test that no incident file is hidden by `.gitignore`, calm windows hold no failure, merge order and source, build refuses logs it cannot cut honestly (no failure, too few quiet slices), build is deterministic |
| Reply and quote | 2 | one object with exactly four keys, yes carries a line and quote, no carries neither (eleven bad replies refused, including a cause of none with an incident); a quote must sit in its own line (a paraphrase, an over-long quote, a quote under 8 characters, a missing line, a real quote from another line) |
| Scoring and gate | 6 | a perfect run passes; paraphrased quotes blocked by the groundedness check alone; the bad-quote limit is a plain count; false alarms blocked; missed incidents, a wrong cited line and a missing citation blocked; a small loss inside the noise passes |
| Recording | 1 | a missing, repeated or unknown window refused |

**Deliberate breaks** (each put in, shown to fail, taken out):

| Break | What failed |
|---|---|
| `grounded()` made always true | 4 tests, and `node src/incident-cli.ts check` (`paraphrase`, `reworded`, `trimmed` all pass) |
| Minimum quote length 8 changed to 1 | 1 test (the first version of the test used a quote that was not in the line, so it did not catch this; fixed) |
| One label in `windows.json` edited by hand | 10 tests and the check ("not what incident/raw/ produces") |
| Bad-quote limit tightened to 0 | the check ("the gate blocks an unchanged prompt (baseline-repeat-4)") |
| Bad-quote limit loosened to 99 | 3 tests and the check |

**Limits** are in the [README](README.md#limits-of-this-set): one outage, a weak "cites an evidence line" check (it can fail in 2 windows only), healthy-only calm windows, batched answering, Haiku only.
