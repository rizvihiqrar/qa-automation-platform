# knowledge-graph-demo: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** a rule-based reader that turns sentences into a graph of entities and relationships, with sources on every edge, a query step, an answer key and four built-in mistakes.
- **What it is for:** showing how to build and test a graph so each insight can be traced to the sentence behind it.

## Files

| File | What it holds |
|---|---|
| `data/documents.json` | Six short mock documents |
| `data/gold.json` | The 12 relationships a careful reader would find |
| `src/graph.ts` | The sentence shapes, `buildGraph`, `neighbors`, `path` |
| `src/check.ts` | Precision and recall, the rules on a graph, and the built-in mistake run |
| `src/cli.ts` | `demo [--out folder]` and the Markdown report |

## How A Sentence Becomes An Edge

1. Split the document at full stops.
2. Try each of six shapes (such as `X manages the Y.`). No match: the sentence is listed as left out.
3. A pronoun subject or a negation: left out, with the reason.
4. Otherwise: a leading "The" is dropped, both names are matched in full, and the edge is added or, if it exists, gets another source.

## Rules On A Graph

| Rule | Meaning |
|---|---|
| `precision` | Every edge is in the answer key |
| `recall` | Every labelled relationship is found |
| `provenance` | Every edge has a source, and each source sentence names both ends |
| `negation` | The negated sentence did not become an edge |
| `pronoun` | No edge starts at a pronoun |
| `identity` | Two people with one first name are still two nodes |

## Paths

`path` is a breadth-first search over the edges taken in either direction, so it returns a shortest chain. A step followed against its edge is marked as such. It only ever returns stored edges.
