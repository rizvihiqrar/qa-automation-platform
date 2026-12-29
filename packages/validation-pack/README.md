[![validation-pack: requirements, qualification scripts, an audit trail and signatures, ending in one qualified or not](docs/banner.svg)](docs/banner.svg)

# validation-pack

A computer system validation pack for regulated work, run on the practice API. It has numbered requirements, qualification scripts (installation, operation, performance), a traceability matrix that shows which script proves which requirement, an approvals gateway that keeps a tamper-evident audit trail and checks electronic signatures, and one summary report that says Qualified or Not qualified, with every deviation named.

**Overview:** in regulated industries (medicine, food, finance), software that keeps records has to be shown to do what it was bought to do, and the proof has to be on paper. This package builds that proof for a small mock order desk. It writes the requirements, runs 12 scripts of 34 numbered steps against a real server, ties every step back to a requirement, and writes the summary a reviewer signs. To show the scripts really catch problems, it also runs the whole pack against four built-in faults, and each one makes the result Not qualified. Everything is mock: the company (Harbourline), the orders, the people and the requirements.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the qualification demo: Qualified with no built-in fault, and Not qualified for each of four built-in faults, naming the scripts that failed](docs/console.svg)](docs/console.svg)

*The demo qualifies the practice API once clean and once for each built-in fault in the approvals gateway: a cancellation that leaves no audit line, a signature that accepts any password, an approval with no reason, and an audit chain that is not kept. Each fault fails the scripts named on its line.*

## Installation

```bash
cd packages/validation-pack && npm ci && npm ci --prefix ../qa-practice-api
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. The practice API is started for you on a free port for each run.

## Quick Start

```bash
npm run demo        # a clean run and one run for each built-in fault; exits 0 when the clean run is qualified and the others are not
npm run qualify     # one run, evidence in output/qualification/
npm run trace       # no server needed: shows which script proves each requirement and finds any with none
```

Open `output/qualification/summary.html` for the report a reviewer reads, or `summary.md` for the same text as Markdown.

## At A Glance

- 11 numbered requirements (URS-01 to URS-11), each with a risk level of high, medium or low.
- 12 qualification scripts, 34 numbered steps: 2 installation (IQ), 9 operation (OQ), 1 performance (PQ). Every step says what is done, what should happen and what did happen.
- A traceability matrix from requirement to scripts to result. A requirement with no script, a script that cites a requirement that does not exist, and a high-risk requirement never challenged by a refusal check are each a gap, found before anything runs.
- An approvals gateway that signs an order status change only with the signer's own password, a stated meaning and a reason, and refuses everyone else, logging the refusal too.
- An audit trail of one line per approval, each carrying the hash of the line before it, so an edited line, a removed line or a swapped pair is found.
- The summary says Qualified only when nothing is missing, nothing failed and nothing was left out. It lists each deviation with the step, what was expected and what happened.
- Four built-in faults in the gateway, each caught by the scripts that should catch it and by no others.
- The run is repeatable: the clock is a counter, so the same run writes the same evidence, byte for byte, apart from the Node version.
- Exit code 0 when qualified, 1 when not, 2 for bad input. A requirements file with a bad id, a missing option or an unreachable API stops with 2.
- Total tests: 66, including real runs that start the practice API (about 15 seconds, all at the same time).

## Results

| Run | Result | Scripts that failed |
|---|---|---|
| No built-in fault | Qualified: 11 of 11 requirements, 34 of 34 steps | none |
| `skip-audit-on-cancel` | Not qualified | OQ-06 |
| `weak-signature` | Not qualified | OQ-08, OQ-09 |
| `no-reason` | Not qualified | OQ-08 |
| `weak-chain` | Not qualified | OQ-06, OQ-07, PQ-01 |

Every row is checked by the tests, which start the practice API and run the whole pack.

## Limits

- This shows the shape of a validation pack. It does not make a system compliant with any regulation, and a real regulated company needs its own procedures and a quality reviewer. The summary is AI-drafted and says a person must read and sign it.
- The approvals gateway is part of this package, not of the practice API. The practice API has no audit trail or signatures of its own, so the pack adds them in front of it and tests that.
- The audit trail is a file. A copy cut short at the end cannot be seen from the file alone: it takes the head hash that was written down somewhere else. The scripts and tests show both cases.
- One performance scenario (a single order from placement to delivery) is not a load test.
- A signature here is a login check plus a stated meaning. It is not a certificate, a hardware token or a witnessed signature.
- Everything is mock: the company, the data and the requirements.

## Development

```bash
npm test      # 66 tests; starts the practice API for the runs
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
