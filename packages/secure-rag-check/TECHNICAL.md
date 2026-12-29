# secure-rag-check: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** a tiny retrieval-and-answer pipeline with access control, a matrix of people and questions, and five built-in mistakes.
- **What it is for:** showing that "a user never sees a document they cannot open" is a property that can be tested, not just promised.

## Files

| File | What it holds |
|---|---|
| `data/documents.json` | 12 mock documents with `allow` and `deny` groups |
| `data/users.json` | 6 people and their groups |
| `data/questions.json` | 10 questions, each with the document that holds the answer |
| `src/rag.ts` | Word-count embedding, `canRead`, `retrieve`, `answer`, and the five mistakes |
| `src/check.ts` | The rules that read one answer, and the matrix run |
| `src/report.ts` | The built-in mistake run and the Markdown report |
| `src/cli.ts` | `demo [--out folder]` |

## The Order Of Steps

1. `readable(user)`: the documents the person may open (deny beats allow, exact group match).
2. Only chunks of those documents are scored against the question.
3. The best passages (up to 3, at least 0.25 and at least 40% of the best) are used.
4. The answer is one sentence from the best passage, with the documents cited. With nothing left, the fixed refusal is returned.

## Why Filtering First Matters

Filtering after ranking does not leak, but it loses answers: restricted passages fill the top slots, then get removed, and the allowed passage that would have ranked fourth is never seen. The check named `missed` catches that. Ignoring the filter leaks. Answering from the unfiltered list while citing only allowed documents looks clean in the citations and leaks in the text, which is why the text check exists.
