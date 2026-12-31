# Alert and budget config tests

**Status:** Built
**Ideas:** A528

## Where it lives

In this repository: [alert-budget-check](../../../alert-budget-check/README.md).

## What it shows

Alert rules, action groups, budgets and runbooks held as files: every kind of resource has an alert, every alert reaches an action group and a runbook, budgets warn at 50, 80 and 100 percent, and dev machines shut down at night.

## The drawing

Dashed grey boxes are drawn only: they are in the picture to show the whole design, and are not deployed or tested.

```mermaid
flowchart LR
  subgraph files["Config files (mock)"]
    resources["resources.json"]
    alerts["alert-rules.json"]
    groups["action-groups.json"]
    budgets["budgets.json"]
    runbooks["runbooks folder"]
  end
  checker["alert-check: 7 rules"]
  report["PASS or FAIL per rule"]
  monitor["Azure Monitor and Cost Management"]:::drawn
  resources --> checker
  alerts --> checker
  groups --> checker
  budgets --> checker
  runbooks --> checker
  checker --> report
  files -.-> monitor
  classDef drawn stroke-dasharray: 5 3,fill:#f1f5f9,stroke:#64748b,color:#334155
```

## What was tested

- 7 rules read the four files and the runbook folder.
- 65 tests in [alert-budget-check](../../../alert-budget-check/README.md); each rule has a test that breaks a copy of the real files and a test that leaves it alone.

## What was not deployed on purpose

- Azure Monitor and Cost Management: the rules read exported settings, nothing is created
- Real action group receivers: no message is ever sent

[← All six projects](../../README.md)
