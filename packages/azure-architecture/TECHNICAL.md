[← Back to overview](README.md)

# azure-architecture: Technical Guide

How the drawings are written, what each rule means exactly, and how the claims are kept honest.

- [How it runs](#how-it-runs)
- [A project folder](#a-project-folder)
- [The part of Mermaid that is read](#the-part-of-mermaid-that-is-read)
- [The rules](#the-rules)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`src/projects.ts` reads every folder under `projects/` (a README and a `diagram.mmd`), reads each drawing with `src/diagrams.ts`, and runs eight pure functions over the result. It never calls Azure, a drawing service or a network. `src/cli.ts` is `arch-check [--dir DIR]`; the folder defaults to `projects`.

## A project folder

```text
projects/03-access-review/
  README.md      status, five sections, and the drawing in a mermaid block
  diagram.mmd    the same drawing, as a file
```

The README has this shape, in this order:

| Part | Holds |
|---|---|
| `**Status:**` | `Built` or `Planned, not built` |
| `## Where it lives` | for a built project, a link to the package or repository; for a planned one, "Not built yet" |
| `## What it shows` | one paragraph on the design |
| `## The drawing` | the diagram in a mermaid block, and a line saying dashed grey boxes are drawn only |
| `## What was tested` | for a built project, the rules and the test count; for a planned one, "Nothing yet" and what will be tested |
| `## What was not deployed on purpose` | one bullet per dashed box, starting with its name, then anything else left out |

## The part of Mermaid that is read

Every line the checker reads is valid Mermaid. A drawing may use only these lines; anything else is an error with its line number, so a drawing cannot go wrong in a way the checker cannot see.

| Line | Example |
|---|---|
| the start | `flowchart LR` (or `TB`, `RL`, `BT`, `TD`) |
| a box | `fw["Azure Firewall"]` or with a class `fw["Azure Firewall"]:::drawn` |
| a group | `subgraph hub["Hub network"]` ... `end` |
| an arrow | `a --> b`, `a -.-> b` (dashed) or `a --- b`, with an optional label `a -->\|"text"\| b` |
| a class | `classDef drawn stroke-dasharray: 5 3,fill:#f1f5f9,stroke:#64748b,color:#334155` |
| a comment | `%% text` |

An arrow may end at a group as well as a box. Groups need no arrow of their own; boxes do.

## The rules

| Id | Exact rule |
|---|---|
| AD-1 | `projects/` holds exactly six folders. Sorted, the first is named `01-...`, the second `02-...`, and so on, with lowercase letters, digits and dashes after the number. Each has `README.md` and `diagram.mmd`. |
| AD-2 | The `**Status:**` line is `Built` or `Planned, not built`. The `##` headings are exactly the five above, in that order, and each section has text. |
| AD-3 | Every drawing parses with no problems: it starts with `flowchart` and a direction, every line is one of the lines above, no id is declared twice, every arrow joins declared ids, every box has at least one arrow, groups are closed, and there is at least one arrow. |
| AD-4 | The first mermaid block in the README is the same text as `diagram.mmd`, ignoring blank space at the ends. |
| AD-5 | Every box with the class `drawn` has a bullet under "not deployed" that starts with its label (capitals do not matter). A bullet that starts with the label of a box that is not `drawn` fails. The match is on the start of the bullet, so a short label such as "Service" is not mistaken for part of "Azure Kubernetes Service". |
| AD-6 | A built project's "Where it lives" has a link and its "What was tested" has a count of rules or tests and does not begin "Nothing yet". A planned project's "What was tested" first bullet begins "Nothing yet", its "Where it lives" begins "Not built yet" and links to nothing, and it quotes no test count (the "When it is built" bullet may describe tests it will have). |
| AD-7 | Every relative link in a README, apart from web links and links inside the page, points at a file that exists, measured from the project folder. A link repeated is reported once. |
| AD-8 | No GUID in the text, no email address that is not on a `.example` domain, and no IP address (apart from the default route `0.0.0.0/0`). |

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every rule passed. |
| 1 | At least one rule failed. An empty folder fails AD-1. |
| 2 | The folder cannot be read, or an option is wrong. |

## Files

```text
projects/            the six project folders
examples/broken/     two project folders that break every rule
src/diagrams.ts      reads the part of Mermaid the drawings use
src/projects.ts      loads the folders and holds the eight rules
src/cli.ts           arch-check
src/demo.ts          the console text used for the picture
src/render-docs.ts   writes docs/banner.svg and docs/console.svg
test/                drawing, rule, command line, file and docs tests
```

## Tests

```bash
npm test            # 54 tests
```

The rule tests copy the six real projects to a temporary folder, change one thing, and check which rule fails and what it says. Links from the copy still reach stand-ins for the three packages the built projects point at. The file tests check that the quoted test counts match the real packages. The docs tests rewrite the pictures from the real output and compare.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. To keep any folder of drawings honest on every pull request:

```yaml
- uses: actions/checkout@v7
- uses: actions/setup-node@v7
  with: { node-version: 24 }
- run: node packages/azure-architecture/src/cli.ts --dir docs/architecture
```

## FAQ

### Why Mermaid and not draw.io?

Mermaid is text, so the drawing lives in the same pull request as the change, shows in the GitHub page without a tool, and can be read by a checker. A draw.io file is an image plus a blob.

### Why draw projects that are not built?

Because the plan is the first half of the work, and because saying so plainly is worth more than leaving a gap. The two planned pages claim nothing: no tests, no links, and the checker enforces it.

### Why are some boxes dashed?

Azure Firewall, VPN Gateway, Bastion and a managed Kubernetes cluster bill by the hour, and some services need a real tenant. They are drawn to show the whole design and deliberately not deployed. Listing them is the point: it says exactly where the proof stops.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `line 7: not a line this checker reads` | The drawing uses Mermaid outside the part listed above | Rewrite the line in the listed form |
| AD-4 fails after an edit | One of the two copies of the drawing was changed | Copy the block from the README into `diagram.mmd`, or the other way round |
| AD-5 fails for a new dashed box | The box is not listed under "not deployed" | Add a bullet that starts with the box's label |
| AD-6 fails for a built project | The quoted number is missing, or "Nothing yet" is still in the section | Quote the real count and link the package |
