[![qa-agent-skill: a skill file, tested like code](docs/banner.svg)](docs/banner.svg)

# qa-agent-skill

A skill file that teaches an AI helper to triage a failing test, plus the checks that prove the skill is written well, fires on the right requests and makes the answers better.

**Overview:** a skill is a short Markdown file an AI helper reads when a request matches its description. Most are written once and never tested. This package treats one like code: a linter checks the file, 24 sample prompts check when it fires, and 8 made-up failure logs check whether the answers are better with the skill than without it. The helper here is a plain stand-in for a model, so it needs no key and gives the same answer every time.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/qa-agent-skill && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo          # lint, trigger check and benchmark in one run
node src/cli.ts lint  # or: trigger, bench, all
node src/cli.ts lint evals/bad-skill.md   # a badly written skill: exit code 1
```

## At A Glance

- The skill is [skill/SKILL.md](skill/SKILL.md): when to use it, four steps, a table of five failure categories, an output format and two rules (never suggest deleting or skipping the test; say rerun only for a timeout or a network failure).
- **Lint:** the name format, a description that says "Use when" and "Not for", no vague phrases, the needed sections, every category with signs and a next step, and a length limit of 80 lines.
- **Trigger check:** 24 prompts, 12 that should fire the skill and 12 that should not. The result is 22 of 24, and the two misses are kept in the set on purpose.
- **Benchmark:** 8 failure logs, five yes-or-no checks each (right category, a real log line, the key line, no skip or delete advice, rerun only when it fits). A case passes only when all five pass.
- Exit codes: 0 all good, 1 the lint found a problem or the trigger check (under 80% right) or the benchmark (under 75%, or not better than no skill) fell below its line, 2 bad input.
- Total tests: 42. Each rule of the lint, the rubric and the trigger score was put back once broken to show a test fails.

## Results

| Check | Outcome |
|---|---|
| Lint of the skill | Clean |
| Trigger prompts right | 22 of 24 (1 missed, 1 fired by mistake) |
| Benchmark with the skill | 7 of 8 |
| Benchmark without the skill | 0 of 8 |

The one benchmark miss is seeded. A log shows both a timeout and a missing element, the two categories score the same, and the table puts timeout first, so the skill says timeout. Moving the selector row first fixes it, which shows the order of the table matters.

## Limits

- The helper is a set of plain rules, not a model. A real model would fail in other ways, and the same files can be used to test it.
- The "without the skill" answer is a fixed generic reply, so 0 of 8 shows what the rubric rewards, not how a real model would do.
- The trigger check reads the description only. Real triggering depends on the model as well.
- The logs and the product names are invented.

## Development

```bash
npm test                                   # 42 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
