# spec-to-tests: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** three small steps with a hard stop between the second and the third: parse a spec, draft cases, gate on human decisions.
- **What it is for:** showing that an AI-drafted test list can be put behind an approval rule that is checked by tests, with a record of who decided what.

## Files

| File | What it holds |
|---|---|
| `src/spec.ts` | reads the spec; `InputError` for a line that is not a requirement, a repeated id or an empty spec |
| `src/draft.ts` | the drafting rules and the name of the agent that may never approve |
| `src/gate.ts` | reads the approvals, checks them, and works out the status of every case |
| `src/report.ts` | the released plan and the blocked message |
| `src/cli.ts` | `draft`, `gate` and `demo`, and the exit codes |
| `examples/` | the made-up spec and the reviewers' decisions |

## The drafting rules

For each requirement: `must` or `may` gives a positive case; `N to M` gives a case at both limits and a case just outside both; `up to`, `at most` or `within N` gives one case at the limit and one over it; `cannot`, `never` or `Only` gives a negative case. A requirement with none of these gets one plain check. Case ids are `R2-T1`, `R2-T2` and so on, and every case records that `stub-drafter` wrote it.

## The gate

A decision file is a list of `{ test, decision, by, at, note? }`. It is refused, with the entry number, when:

- `decision` is not `approve` or `reject`,
- `by` is empty, or is the drafting agent in any capitals,
- `at` is not a date and time,
- a rejection has no note,
- it names a case that was not drafted.

A case is `approved`, `rejected` or `undecided`. If more than one decision names a case, the last one counts and the earlier ones stay in the log with `superseded: true`. The gate is **blocked** while any case is undecided. A rejected case does not block; it adds its requirement to the questions for the spec owner.

## What is written

- `approval-log.json`: always. `blocked`, the undecided cases, the questions, and every decision with its `superseded` flag.
- `approved-tests.md`: only when not blocked. A table of every case with its decision, who and when, then each approved case with its steps and expected result. Names and notes cannot break a table cell: a pipe is escaped and a new line becomes a space.

## Design choices

- The block is the default. With no approvals file at all the answer is "blocked", not an error.
- A rejection must say why, so the spec owner gets a question and not a bare "no".
- The log keeps the history instead of rewriting it, so a changed mind is visible.
- The drafting is deterministic, so the whole gate can be tested without a model.

## FAQ

**Does it run the tests?** No. It produces the approved plan. A person or a test tool runs from it.

**Why can an agent not approve?** The point of the gate is a person's decision. The check is on the name, so the agent's name is refused; a real system would also check who is signed in.

## Troubleshooting

- *Exit code 2 with "an unclear approval":* the message names the entry number and the missing part.
- *Blocked with every case undecided:* no `--approvals` file was given, or the file is an empty list.

## Tests

28 tests, run with `npm test`:

- `test/spec-draft.test.ts`: reading a spec and every drafting rule.
- `test/gate.test.ts`: blocked and released, the seeded wrong requirement, superseded decisions, every refusal, the plan and its escaping.
- `test/cli.test.ts`: the commands, the files written, the exit codes, and the demo from any folder.
