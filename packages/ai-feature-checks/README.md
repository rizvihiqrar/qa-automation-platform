[![ai-feature-checks: cost and speed, model updates and repeatable experiments](docs/banner.svg)](docs/banner.svg)

# ai-feature-checks

Three offline checks for an AI feature, run on recorded model output. One checks tokens, latency and cost against a budget. One compares a new model with the old one and blocks the update when answers get worse. One checks that an experiment was written down well enough for someone else to repeat it, and then repeats it.

**Overview:** an AI feature can break without any code changing. A longer prompt doubles the bill, a model update drops a safety refusal, and a result nobody can reproduce is only an anecdote. Each check here reads files, applies written rules and exits 0 or 1, so a build can stop on it. Nothing calls a model, so there is no key, no network and no cost. The company (Tasklane, a mock to-do app), the calls, the answers and the experiments are all mock and illustrative.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/ai-feature-checks && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. Only `@types/node` is installed, for type checking.

## Quick Start

```bash
npm run demo     # all five built-in examples; exits 0 when each one gives the answer it should
node src/cli.ts usage --calls examples/calls/longer-prompt.json --budget examples/budget.json --baseline examples/calls/current.json
node src/cli.ts behaviour --cases examples/cases.json --old examples/runs/model-a.json --new examples/runs/model-b-risky.json --policy examples/policy.json
node src/cli.ts hygiene --dir examples/experiments
```

## At A Glance

- **Cost and speed (`usage`):** per feature, the slow end of latency (p95), the longest answer, average cost per call, projected monthly cost, error rate, and how far p95 latency and cost rose against an earlier run. Each limit is optional and names the calls behind a breach.
- **Model update (`behaviour`):** the same fixed cases on the old and the new model. Each case is marked same, reworded, drift (the answer got much longer or shorter), fixed, regression or still failing. A case that must be refused and is now answered always blocks.
- **Experiment hygiene (`hygiene`):** a record must name the model with a date or version, the seed, the commit, and the prompt, data and results with their hashes. The check then runs the experiment again from the record and compares the results.
- **Exit codes:** 0 every check passes, 1 a check fails, 2 bad input. An unknown setting, a run that does not match its cases and a missing price all stop with 2, so a typo never looks like a pass.
- **Free and repeatable:** recorded files in, a verdict out; no clock, no network, no key. Money is counted in whole microdollars.
- **Read only:** it never changes an input file.
- Total tests: 76, with 9 deliberate breaks shown in the technical guide.

## Results

| Check | Example | Result |
|---|---|---|
| usage | current prompt | within budget: help-answer p95 850 ms, $0.003725 per call, about $223.50 a month |
| usage | longer prompt | 7 limits over: p95 4,000 ms, one 1,400-token answer, 2 failed calls, about $461.64 a month |
| behaviour | safe update | passes: 5 same, 5 reworded, 1 fixed, pass rate 83.3% to 91.7% |
| behaviour | risky update | blocked: 4 regressions, one is a lost refusal, pass rate 83.3% to 58.3% |
| hygiene | 4 experiment records | 1 reproducible; 3 fail with data changed, model not pinned and no seed |

Every number comes from `npm run demo` and is checked by the tests. The calls, answers and experiments are mock, so the numbers show how the checks behave, not how a real model performs.

## Limits

- The behaviour check uses plain rules (phrases, forbidden phrases, word counts, JSON keys, refusal wording). It cannot judge whether a reworded answer is still correct; for that, use a grader such as [llm-judge-check](../llm-judge-check/README.md). A true answer with none of the expected words is a regression here.
- Refusals are found by a short list of phrases. A model that refuses in other words will look like it answered.
- The experiment repeat uses a built-in stand-in scorer, not a real model. It proves the record holds enough to repeat a run, not that a real model is deterministic.
- Latency and token counts are whatever the recorded log says. Real latency varies by network and day, so set limits with room.
- Everything is mock: the company, the calls, the answers and the experiments.

## Development

```bash
npm test                                   # 76 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
