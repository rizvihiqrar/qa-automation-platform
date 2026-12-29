[![secure-rag-check: a question is answered only from the documents that person may open](docs/banner.svg)](docs/banner.svg)

# secure-rag-check

A small question-answering system over private documents, built so that who may read what is decided before anything is searched, and tests that prove a person never sees a document they cannot open.

**Overview:** a retrieval-based assistant finds the passages that match a question and writes an answer from them. If the passages come from a document the person is not allowed to open, the answer leaks it, even when no document is named. Here the permission check comes first: a passage the person cannot open is never scored, so it cannot take a slot in the results or colour the answer. The "embedding" and the answer writer are plain stand-ins (word counts and a quoted sentence), so no model, key or account is needed. The company, the 12 documents and the six people are made up.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/secure-rag-check && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo                              # 60 person and question pairs, then 5 seeded mistakes
node src/cli.ts demo --out output         # also writes output/secure-rag-report.md
```

## At A Glance

- 12 made-up documents, each with the groups that may open it and, for one, a group that may not. A deny beats an allow, and a group has to match exactly (`finance` does not open a `finance-audit` document).
- Six people and 10 questions make 60 pairs. The same question gets a different answer, or a plain refusal, depending on who asks.
- Retrieval filters first, then ranks. A passage must score at least 0.25 and at least 40% of the best one to be used or cited.
- A refusal is always the same sentence. It never names a document, so it does not reveal that one exists.
- **Checks on every pair:** nothing retrieved or cited that the person cannot open; no five-word run from a restricted document in the answer; a refusal that says nothing more; and a person who may open the document gets an answer that cites it.
- **Five seeded mistakes**, each caught: no filter at all, filtering after ranking (nothing leaks, but allowed answers are lost), a group matched by prefix, a deny that is ignored, and an answer written from hidden passages while the citations look clean.
- Exit codes: 0 no problems and every mistake caught, 1 otherwise, 2 bad input.
- Total tests: 36. Each rule was put back once broken to show a test fails.

## Results

| Check | Outcome |
|---|---|
| Person and question pairs | 60: 32 answered, 28 refused, 0 problems |
| Seeded mistakes caught | 5 of 5 |

## Limits

- The "embedding" counts hashed words. It cannot find a paraphrase with no shared words, which a real embedding model would. The permission design does not depend on it.
- The answer writer quotes one sentence. A real model could mix passages, which is why the check looks for five-word runs of restricted text and not only for citations.
- The leak check cannot see a fact that is restated in new words. It is a floor, not a proof.
- Groups are fixed in a file. Real groups change, and a real system must re-check access when they do.
- Everything is invented: the co-op, the documents and the people.

## Development

```bash
npm test                                   # 36 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
