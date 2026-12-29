[![knowledge-graph-demo: facts pulled from text into a graph, every link showing its source](docs/banner.svg)](docs/banner.svg)

# knowledge-graph-demo

Entities and relationships pulled from six short made-up documents into a graph that can be queried, where every relationship shows the sentence it came from and the result is checked against hand-labelled answers.

**Overview:** a knowledge graph turns scattered sentences into connected facts, so a question such as "how is this person connected to that supplier?" can be answered by following links. The risk is that a graph looks certain whether or not the extraction was right. This package keeps the extraction plain (fixed sentence shapes, so no model, key or account), refuses to guess, and shows its working: each edge lists its source sentences, a sentence it could not use is listed with the reason, and a labelled answer key gives a precision and recall figure. The people, shops and suppliers are made up.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/knowledge-graph-demo && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo                          # build the graph, check it, then 4 seeded mistakes
node src/cli.ts demo --out output     # also writes output/knowledge-graph-report.md
```

## At A Glance

- 6 documents of plain sentences give **11 entities and 12 relationships** of six kinds: manages, works at, reports to, buys from, supplies, based in.
- **Provenance:** every edge keeps the document and sentence it came from. The same fact in two documents is one edge with two sources. A check confirms each source sentence names both ends.
- **It does not guess.** A negated sentence ("Marcus Webb does not manage the North Mill") is left out, not turned into a relationship. A sentence that starts with a pronoun ("He manages the Harbor Depot") is left out, because guessing who "He" means could join the wrong people. Both appear in a list of sentences left out, with the reason.
- **Identity:** Marcus Webb and Marcus Lee stay two people.
- **Queries:** the neighbours of an entity, and the shortest chain between two entities (for example Priya Nair works at Pine Street Shop, which buys from Cedar Packaging, which is based in Hamilton), each step with its sources. An unknown entity gives no path, never an invented one.
- **Checked against an answer key** of 12 labelled relationships: precision 1.00 and recall 1.00 on this data.
- **Four seeded mistakes**, each caught: reading a negated sentence as a fact, guessing a pronoun, merging people by first name, and dropping the sources.
- Exit codes of the demo: 0 no findings and every mistake caught, 1 otherwise, 2 bad input.
- Total tests: 34. Each rule was put back once broken to show a test fails.

## Results

| Check | Outcome |
|---|---|
| Entities and relationships | 11 and 12 |
| Precision and recall against 12 labelled relationships | 1.00 and 1.00 |
| Sentences left out | 3 (two negations, one pronoun) |
| Seeded mistakes caught | 4 of 4 |

## Limits

- Extraction reads six fixed sentence shapes. Real text has many more, and real extraction would use a model; the answer key, the provenance rule and the "do not guess" rules would stay the same.
- The perfect score is on a small set written to match the rules. It shows the checks work, not that extraction is easy.
- Names are plain capitalised words. A title such as "Dr.", a hyphen, an apostrophe or a digit splits or breaks a name, and the sentence is then left out as having no known shape.
- Entities are matched by full name. Real documents use nicknames and abbreviations, which need an explicit alias list.
- Everything is invented: the people, the shops and the documents.

## Development

```bash
npm test                                   # 34 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
