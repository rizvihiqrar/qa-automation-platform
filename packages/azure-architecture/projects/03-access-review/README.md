# Access review checker

**Status:** Built
**Ideas:** A525, A453

## Where it lives

In this repository: [access-review-check](../../../access-review-check/README.md).

## What it shows

Who can do what in a subscription: groups hold roles on the subscription or a resource group, a few emergency accounts are listed on purpose, and a checker reads the assignments file and reports against eight rules.

## The drawing

Dashed grey boxes are drawn only: they are in the picture to show the whole design, and are not deployed or tested.

```mermaid
flowchart LR
  subgraph file["role-assignments.json (mock export)"]
    groups["Groups hold roles"]
    sp["Service principal: deploy pipeline"]
    bg["Two break-glass accounts"]
    review["Last access review date"]
  end
  sub["Subscription: mock-sub"]
  rg1["rg-app"]
  rg2["rg-data"]
  checker["access-check: 8 rules"]
  report["PASS or FAIL per rule"]
  entra["Entra ID, PIM, Conditional Access"]:::drawn
  groups --> sub
  review --> checker
  sp --> rg1
  sub --> rg1
  sub --> rg2
  file --> checker
  checker --> report
  bg -.-> entra
  classDef drawn stroke-dasharray: 5 3,fill:#f1f5f9,stroke:#64748b,color:#334155
```

## What was tested

- 8 rules read a role-assignments file: no standing Owner, groups not people, break-glass accounts listed and tested, review under 90 days old, no expired assignments, a blast radius of at most two resource groups, and least privilege.
- 81 tests in [access-review-check](../../../access-review-check/README.md); each rule has a test that breaks the file and a test that fixes it.

## What was not deployed on purpose

- A real Azure subscription or Entra tenant: the file is a mock export
- Entra ID, PIM, Conditional Access: only their settings are described in the file
- Sign-in or role changes of any kind

[← All six projects](../../README.md)
