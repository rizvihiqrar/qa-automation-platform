[![azure-architecture: six Azure projects drawn in Mermaid, with what was tested and what was not deployed](docs/banner.svg)](docs/banner.svg)

# azure-architecture

Six Azure infrastructure projects, each drawn as a diagram in the repository and described in a short README that says what was tested and what was deliberately not deployed. The drawings are Mermaid text, so GitHub shows them in the page and a pull request shows what changed. A checker reads all six and keeps the drawings, the claims and the links honest. It is for anyone who has to explain a cloud design to someone who was not in the room, and show where the proof stops.

**In plain English:** a drawing of a system is easy to make look better than the system is. This folder makes it harder. Every box that costs money or needs an account is drawn dashed and listed as "not deployed". A project that has not been built says so, claims no tests, and links to nothing. A project that has been built links to the real tests and quotes their number.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the drawing checker: the six real drawings pass 8 of 8 rules and a built-in folder with problems fails all 8](docs/console.svg)](docs/console.svg)

*The checker on the six real projects, then on a built-in folder that breaks every rule. The picture is written from the real output by `npm run docs`.*

## Installation

```bash
cd packages/azure-architecture && npm ci
```

Node 24 or later. No Azure account and no drawing tool: the drawings are text.

## Quick Start

```bash
npm run check                                  # 8 of 8 rules passed
npm run check -- --dir examples/broken         # 0 of 8 rules passed, 8 failed
```

Open any `projects/NN-name/README.md` on GitHub to see its drawing.

## The Six Projects

| # | Project | Status | Drawing and notes |
|---|---|---|---|
| 1 | Landing zone policy checks | Planned, not built | [projects/01-landing-zone-policy](projects/01-landing-zone-policy/README.md) |
| 2 | Hub-and-spoke network rule tests | Planned, not built | [projects/02-hub-and-spoke-network](projects/02-hub-and-spoke-network/README.md) |
| 3 | Access review checker | Built: [access-review-check](../access-review-check/README.md) | [projects/03-access-review](projects/03-access-review/README.md) |
| 4 | Terraform pipeline in GitHub Actions | Built: [cicd-pipeline-demo](https://github.com/rizvihiqrar/cicd-pipeline-demo) | [projects/04-terraform-pipeline](projects/04-terraform-pipeline/README.md) |
| 5 | Kubernetes manifest policy tests | Built: [kubernetes-starter](../kubernetes-starter/README.md) | [projects/05-kubernetes-policy](projects/05-kubernetes-policy/README.md) |
| 6 | Alert and budget config tests | Built: [alert-budget-check](../alert-budget-check/README.md) | [projects/06-alerts-and-budgets](projects/06-alerts-and-budgets/README.md) |

Projects 1 and 2 are drawn and planned. Nothing is tested yet, and the pages say so.

## At A Glance

- Six drawings in Mermaid, kept in the repository next to the work, one folder and one README each.
- Each README has the same five sections: where it lives, what it shows, the drawing, what was tested, and what was not deployed on purpose.
- Every box that costs money or needs an account is dashed and listed under "not deployed", and nothing else is.
- A planned project claims no tests and links to nothing; a built one links to where it lives and quotes a count.
- The drawing in the README and the file `diagram.mmd` are the same text, checked.
- Only the part of Mermaid the drawings use is read, so a line the checker cannot understand is an error with its line number.
- Eight rules, AD-1 to AD-8, with exit codes 0, 1 and 2.
- 54 tests; every rule has a test that breaks a copy of the real folder one way.

## Features

### The Eight Rules

| Id | Rule | Fails when |
|---|---|---|
| AD-1 | Six numbered folders | there are not six folders named 01 to 06, or one has no README or no diagram |
| AD-2 | Status and sections | the status is not Built or Planned, not built, or the five sections are missing, empty or out of order |
| AD-3 | The drawing reads cleanly | an arrow joins a box that is never declared, a box is declared twice, a box floats alone, or a line is outside the part of Mermaid the checker reads |
| AD-4 | One drawing, two places | the drawing in the README differs from `diagram.mmd` |
| AD-5 | Drawn only means not deployed | a dashed box is not listed under "not deployed", or a list entry names a box that is not dashed |
| AD-6 | Status and claims agree | a built project has no link or no count, or a planned project links something or quotes a test count |
| AD-7 | Links work | a relative link points at a file that does not exist |
| AD-8 | Mock names only | a tenant or subscription id, a real-looking address or an IP address is present |

### What A Drawing Looks Like

```mermaid
flowchart LR
  pr["Pull request"]
  plan["terraform plan"]
  approve["Manual approval (environment)"]
  apply["terraform apply from the saved plan"]
  azure["Azure federated credential"]:::drawn
  pr --> plan
  plan --> approve
  approve --> apply
  apply -.-> azure
  classDef drawn stroke-dasharray: 5 3,fill:#f1f5f9,stroke:#64748b,color:#334155
```

The dashed box is drawn only: it shows what the real design would trust, and it is not deployed or tested.

## Results

- 54 tests: the drawing reader (8), the rules on both sides (28), the command line (5), the real projects (6) and the docs (7). The rule tests break a copy of the six real projects one way at a time.
- The built-in broken folder fails exactly AD-1 to AD-8.
- Figures quoted for the three built projects in this repository are checked against the real test counts of their packages, so a stale number fails the run.

## Development

```bash
npm ci
npm test            # 54 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
