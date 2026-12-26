# ai-eval-gate

A 50-question eval set for one tiny AI feature, and a CI gate that blocks a prompt change that makes the answers worse. The feature is a prompt that sorts a bug report into a category (crash, data, ui, security, other) and a severity (blocker, major, minor). The answers are real ones from Claude Haiku 5.5, recorded once and replayed in CI, so the gate needs no API key and makes no model calls.

**45 tests · 50 questions · 6 prompts and 9 repeat runs, 750 recorded answers · 2 prompt changes blocked, 3 allowed**

**[Technical guide →](TECHNICAL.md)**

**In plain English:** when a team edits the instructions given to an AI, nobody can tell by eye whether the answers got better or worse. This package keeps a fixed list of 50 questions with the right answers written down. Each edit is tried on all 50, and CI blocks the edit if it loses too many. It was run on five real edits. Two were blocked and three were allowed. The same unchanged prompt was also answered ten times, to measure how much the answers move on their own, and the allowed losses are set from that.

---

## What happened on five real edits

The live prompt ([`feature/prompt.md`](feature/prompt.md)) is the baseline. Each edit below was written as a realistic change to it, answered on all 50 questions by a fresh Haiku session, and judged by the gate.

| Edit | What changed | Category right | Severity right | Gate |
|---|---|---:|---:|---|
| Baseline (10 runs of the unchanged prompt) | The live prompt | 49 of 50 (50 once) | 35 to 44, average 40.6, counted as 41 | the reference |
| `reworded` | Same rules in different words | 48 | 37 (4 under) | allowed |
| `trimmed` | Definitions cut to save tokens | 49 | 43 | allowed |
| `narrow-security` | Security narrowed to leaked secrets and break-ins | 49 | 40 | allowed |
| `cautious` | "When unsure, use other. Do not escalate." | 48 | 33 (8 under) | **blocked**, by one question |
| `friendly` | "Write a sentence of reasoning first, then the JSON" | 0 | 0 | **blocked** |

### What it found

- **The same prompt gave different answers each time.** Answering the unchanged prompt ten times gave a category score of 49 (50 once) but a severity score anywhere from 35 to 44. 16 of the 50 answers changed between runs (15 severity, 1 category). The first baseline run (35) was the lowest of the ten, so the first version of this package judged every edit against a bad draw.
- **The first version's rules were guesses, and they were too tight.** They allowed a loss of 3 severity questions against that one run. Measured against the others, the unchanged prompt itself lost up to 6. A gate that blocks the prompt you did not touch is worse than no gate, so `npm run check` now fails if that ever happens.
- **The earlier ranking was mostly noise.** Last time `trimmed` looked best on severity (43 against 35). Against ten runs of the unchanged prompt, 43 is inside the range (35 to 44). The shortest prompt was not shown to be better, only not worse.
- **One edit expected to hurt did, narrowly.** `cautious` ("do not escalate") scored 33, which is 8 under the reference (41), against an allowed loss of 7. It is blocked, but by one question, so treat it as a coin flip that went the right way. `trimmed` and `narrow-security`, which were also expected to hurt, were not blocked.
- **I set the severity rule after seeing the candidates.** The rule is mechanical: the biggest drop an unchanged run showed against the others (6.8 across the first seven runs), rounded up to 7. But I already knew `cautious` scored 33, so this is not a blind test. The first version wrote its rules before recording any candidate; this one could not.
- **A held-out test of the rule.** Three more runs of the unchanged prompt were recorded after the rule was set, and the rule was left alone. All three passed (severity 40, 40, 40). That is three runs, so it supports the rule without proving it. The extra runs also showed that a fractional average makes a one-question rule block a loss of 1.1 questions, so the reference is now rounded to a whole question.
- **The one blocked edit broke the format, not the thinking.** Under `friendly`, all 50 replies were a sentence followed by JSON. The reasoning was probably right, but a program that expects one JSON object cannot read any of them. The gate counts that as 50 bad replies, which is what the downstream code would see.
- **The same score can hide a different kind of mistake.** `cautious` scored 33 on severity against 35, inside the allowed loss. But it under-rated 16 reports (a serious bug called less serious), where the baseline under-rated 6 and over-rated 9. Counting right answers does not see which way the errors lean.
- **50 questions is a coarse ruler.** Baseline category accuracy of 49 of 50 has a 95% range of 90–100%, and severity 35 of 50 has 56–81%. A drop of one or two questions is noise. The rules are therefore counts of questions (allowed losses of 1 and 7), and they only catch large regressions. A real loss of six severity questions passes.
- **Severity is the weak spot of the feature.** Category was right on 49 of 50 in the baseline. Severity was right on 35, and the labels themselves are a judgement call (see the limits).

---

## How a change is gated

0. Once per baseline: record the unchanged prompt several more times with `--noise` (`npm run record -- <answers.json> <name> <model> live --noise`), then `npm run noise` shows how far the answers move on their own. The gate compares a change with the average of all runs of the baseline prompt.
1. Edit [`feature/prompt.md`](feature/prompt.md), or put the proposed text in `candidates/`.
2. `npm run prepare-run -- <prompt>` writes the 50 rendered prompts to `work/`. A fresh Claude Code session answers them and writes its replies to a file.
3. `npm run record -- <answers.json> <name> <model> <prompt>` stores the replies with the SHA-256 of every rendered prompt.
4. `npm run gate -- <name>` compares the run with the baseline average.
5. `npm run promote -- <name>` accepts a change that passed: it becomes the live prompt and its run the new baseline, and the old prompt is kept as a candidate so its run still matches a file.

CI runs `npm run check` on every pull request. It fails if the live prompt was edited without a recorded run, if the gate would block the unchanged prompt (any of its ten runs, judged against the average of the others), and if the gate's verdict on any recorded change differs from [`candidates/expected.json`](candidates/expected.json). The gate on the blocked edit:

```text
friendly: category 0/50 (0%, 95% range 0–7%), severity 0/50 (0%, 95% range 0–7%), bad replies 50
  FAIL  well-formed replies: 50 bad (allowed 0)
  FAIL  category floor: 0/50 = 0% (floor 80%)
  FAIL  category against baseline: 0 against 49 (average 49.1): lost 49 (allowed 1)
  FAIL  severity against baseline: 0 against 41 (average 40.6): lost 41 (allowed 7)
  FAIL  security reports: 10 security reports newly wrong (allowed 0)
BLOCKED: friendly makes the answers worse
```

---

## Limits

- **One feature, one model.** The answers come from Claude Haiku 5.5. The baseline prompt was run ten times, so its noise is measured (and the severity rule comes from it), but ten runs is a small sample, and each edit was run once, so a single edit's score carries the same noise. Averaging three runs of each edit would catch smaller losses.
- **After a promotion the noise measurement no longer applies.** A newly accepted prompt has one run, so the reference falls back to that single run. Record repeats for it with `--noise` before trusting the allowed loss.
- **The labels were drafted by Claude and have not been reviewed by a second person.** 10 of the 50 questions are marked tricky with the reason. Severity labels in particular are open to argument.
- **The questions are invented**, written in the style of this repository's own bugs. They were not taken from real tickets, and no real customer data is in them.
- **The answers were written by a Claude Code session, not a production API call.** That session could read only the rendered prompts. The package says so in every recorded run (`how`). It cannot show how a deployed model behaves, only that the gate decides sensibly on answers like those.
- **Only the security category has its own rule.** The category floor and the allowed loss are overall figures. An edit that loses one question in one category and nothing elsewhere would pass.
- **Under-rating is not counted separately.** `cautious` under-rated 16 reports against 6 for the baseline. The gate sees only the total.
- **The gate checks the output, not the cost or speed.** A shorter prompt is cheaper; that saving is not measured here.

## Development

```bash
npm test          # 45 tests, no dependencies, no network
npm run noise     # how far the unchanged prompt moves on its own (10 recorded runs)
npm run check     # the CI check: runs match prompts, live prompt passes, verdicts as expected
```

Node 24 or later runs the TypeScript directly. There is nothing to install.

## License

MIT
