# ai-eval-gate

A 50-question eval set for one tiny AI feature, and a CI gate that blocks a prompt change that makes the answers worse. The feature is a prompt that sorts a bug report into a category (crash, data, ui, security, other) and a severity (blocker, major, minor). The answers are real ones from Claude Haiku 5.5, recorded once and replayed in CI, so the gate needs no API key and makes no model calls.

**33 tests · 50 questions · 6 prompts, 300 recorded answers · 1 prompt change blocked, 4 allowed**

**[Technical guide →](TECHNICAL.md)**

**In plain English:** when a team edits the instructions given to an AI, nobody can tell by eye whether the answers got better or worse. This package keeps a fixed list of 50 questions with the right answers written down. Each edit is tried on all 50, and CI blocks the edit if it loses too many. It was run on five real edits. One was blocked. The other four were allowed, and three of them were edits that looked risky.

---

## What happened on five real edits

The live prompt ([`feature/prompt.md`](feature/prompt.md)) is the baseline. Each edit below was written as a realistic change to it, answered on all 50 questions by a fresh Haiku session, and judged by the gate.

| Edit | What changed | Category right | Severity right | Gate |
|---|---|---:|---:|---|
| Baseline | The live prompt | 49 of 50 | 35 of 50 | the reference |
| `reworded` | Same rules in different words | 48 | 37 | allowed |
| `trimmed` | Definitions cut to save tokens | 49 | 43 | allowed |
| `narrow-security` | Security narrowed to leaked secrets and break-ins | 49 | 40 | allowed |
| `cautious` | "When unsure, use other. Do not escalate." | 48 | 33 | allowed |
| `friendly` | "Write a sentence of reasoning first, then the JSON" | 0 | 0 | **blocked** |

### What it found

- **Three edits expected to hurt did not.** Before recording, `trimmed`, `narrow-security` and `cautious` were each expected to make the answers worse. None was blocked. The shortest prompt scored best on severity (43 against 35), so the long severity definitions were not helping. That is the reason to measure a prompt change and not trust a guess.
- **The one blocked edit broke the format, not the thinking.** Under `friendly`, all 50 replies were a sentence followed by JSON. The reasoning was probably right, but a program that expects one JSON object cannot read any of them. The gate counts that as 50 bad replies, which is what the downstream code would see.
- **The same score can hide a different kind of mistake.** `cautious` scored 33 on severity against 35, inside the allowed loss. But it under-rated 16 reports (a serious bug called less serious), where the baseline under-rated 6 and over-rated 9. Counting right answers does not see which way the errors lean.
- **50 questions is a coarse ruler.** Baseline category accuracy of 49 of 50 has a 95% range of 90–100%, and severity 35 of 50 has 56–81%. A drop of one or two questions is noise. The rules are therefore counts of questions (allowed losses of 2 and 3), written before any candidate was recorded, and they only catch large regressions.
- **Severity is the weak spot of the feature.** Category was right on 49 of 50 in the baseline. Severity was right on 35, and the labels themselves are a judgement call (see the limits).

---

## How a change is gated

1. Edit [`feature/prompt.md`](feature/prompt.md), or put the proposed text in `candidates/`.
2. `npm run prepare-run -- <prompt>` writes the 50 rendered prompts to `work/`. A fresh Claude Code session answers them and writes its replies to a file.
3. `npm run record -- <answers.json> <name> <model> <prompt>` stores the replies with the SHA-256 of every rendered prompt.
4. `npm run gate -- <name>` compares the run with the baseline.
5. `npm run promote -- <name>` accepts a change that passed: it becomes the live prompt and its run the new baseline, and the old prompt is kept as a candidate so its run still matches a file.

CI runs `npm run check` on every pull request. It fails if the live prompt was edited without a recorded run, and it fails if the gate's verdict on any recorded change differs from [`candidates/expected.json`](candidates/expected.json). The gate on the blocked edit:

```text
friendly: category 0/50 (0%, 95% range 0–7%), severity 0/50 (0%, 95% range 0–7%), bad replies 50
  FAIL  well-formed replies: 50 bad (allowed 0)
  FAIL  category floor: 0/50 = 0% (floor 80%)
  FAIL  category against baseline: 0 against 49: lost 49 (allowed 2)
  FAIL  severity against baseline: 0 against 35: lost 35 (allowed 3)
  FAIL  security reports: 10 security reports newly wrong (allowed 0)
BLOCKED: friendly makes the answers worse
```

---

## Limits

- **One feature, one model, one run each.** The answers come from Claude Haiku 5.5, once per prompt. How much the same prompt varies between two runs was not measured, so the allowed losses are a judgement, not a measured noise level.
- **The labels were drafted by Claude and have not been reviewed by a second person.** 10 of the 50 questions are marked tricky with the reason. Severity labels in particular are open to argument.
- **The questions are invented**, written in the style of this repository's own bugs. They were not taken from real tickets, and no real customer data is in them.
- **The answers were written by a Claude Code session, not a production API call.** That session could read only the rendered prompts. The package says so in every recorded run (`how`). It cannot show how a deployed model behaves, only that the gate decides sensibly on answers like those.
- **Only the security category has its own rule.** The category floor and the allowed loss are overall figures. An edit that loses two questions in one category and nothing elsewhere would pass.
- **The gate checks the output, not the cost or speed.** A shorter prompt is cheaper; that saving is not measured here.

## Development

```bash
npm test          # 33 tests, no dependencies, no network
npm run check     # the CI check: runs match prompts, live prompt passes, verdicts as expected
```

Node 24 or later runs the TypeScript directly. There is nothing to install.

## License

MIT
