[![spec-to-tests: drafted by an agent, released only when a person decides](docs/banner.svg)](docs/banner.svg)

# spec-to-tests

A short product spec goes in, a drafting step writes test cases from it, and nothing is released until a named person has approved or rejected every case. A requirement that is wrong is caught at that step.

**Overview:** letting an AI draft tests saves time, and a person still has to decide what is worth running. This package makes that step a rule, not a habit. The drafting step (a stand-in for a model, so it needs no key) writes cases. The gate blocks until every case has a decision from a person, and writes down who decided each one and when. A case rejected because the spec itself looks wrong becomes a question for the spec owner. The product (Desk Queue, an imaginary ticket system), the spec and the reviewers are made up.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/spec-to-tests && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo     # drafts 13 cases from examples/spec.md, shows the gate blocked, then released with the reviewers' decisions
# or step by step:
node src/cli.ts draft --spec examples/spec.md --out output/drafts.json
node src/cli.ts gate --drafts output/drafts.json --approvals examples/approvals.json --out output/released
```

A decision looks like this. A rejection needs a note that says why.

```json
{ "test": "R6-T1", "decision": "reject", "by": "Marcus Webb", "at": "2026-01-05T09:25:00Z", "note": "R5 says a ticket is never deleted, so R6 cannot be right." }
```

## At A Glance

- Spec in: one numbered requirement per line (`R3. A closed ticket cannot be reopened.`). A line that is not a requirement stops the read and names the line.
- Cases out: positive, negative and boundary cases, the same every time for the same spec. The example spec of 8 requirements gives 13 cases.
- The gate blocks while any case has no decision: exit code 1, no test plan written, and the undecided cases named.
- Every decision needs a name, a full ISO date and time (such as 2026-01-05T09:10:00Z), and, for a rejection, a reason. The drafting agent cannot decide its own cases, however its name is spelled.
- The decision with the latest time replaces an earlier one (the later line wins a tie); the earlier one stays in the log as superseded.
- The released plan (`approved-tests.md`) lists each case with who approved it and when, and a "Questions For The Spec Owner" section for every requirement with a rejected case.
- `approval-log.json` is written every time, blocked or not. A plan left by an earlier run is deleted when a run is blocked, so a stale plan never sits beside a blocked log.
- Negated requirements (`must not`, `may not`, `can only`) get a negative case, never an allowed one. A lower limit of 0 or 1 gets no below-minimum case, and every upper limit in a requirement gets its own boundary case.
- Exit codes: 0 released, 1 blocked, 2 bad input (unknown option, missing value, missing file, an unclear approval, an unknown test, a drafts file that is empty, broken or malformed). A gate with no cases is blocked, never released.
- Total tests: 37. Each rule of the gate was put back once broken to show a test fails.

## Results

| Step | Outcome |
|---|---|
| Draft from the 8-requirement spec | 13 cases |
| Gate with no decisions | Blocked: 13 of 13 undecided, nothing released |
| Gate with the reviewers' decisions | 12 of 13 released; 1 question for the spec owner (R6) |

The seeded mistake is R6 ("a ticket with no reply for 7 days is deleted automatically"), which contradicts R5 ("a ticket is never deleted"). The reviewer rejects its case and says why, so the spec owner hears about it before anyone writes a test for it.

## Limits

- The drafting step is a set of plain rules, not a model. Real drafts would be better and more varied; the gate works the same way for any drafter.
- The gate trusts the names in the approvals file. It does not prove who typed them. In a real team the file would come from a pull request review or a sign-in.
- The released plan is a document. It does not run the tests; it is what a person or a test tool would run from.
- The example people and the product are invented.

## Development

```bash
npm test                                   # 37 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
