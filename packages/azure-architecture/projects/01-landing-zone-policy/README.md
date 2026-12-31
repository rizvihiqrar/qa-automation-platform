# Landing zone policy checks

**Status:** Planned, not built
**Ideas:** A523

## Where it lives

Not built yet. When it is, it will be a package in this repository.

## What it shows

How a company-wide set of Azure rules (allowed regions, required tags, no public IP addresses) would sit on a management group tree, and how a Terraform plan is checked against those rules before anything is built.

## The drawing

Dashed grey boxes are drawn only: they are in the picture to show the whole design, and are not deployed or tested.

```mermaid
flowchart LR
  subgraph tree["Management group tree (mock names)"]
    root["mg-root"]
    platform["mg-platform"]
    landing["mg-landingzones"]
    prod["sub-prod"]
    dev["sub-dev"]
  end
  subgraph policies["Policies on mg-root"]
    regions["Allowed regions only"]
    tags["Required tags"]
    nopip["Deny public IP"]
  end
  plan["terraform plan file (never applied)"]
  checks["validate, TFLint, Checkov, Conftest"]
  verdict["Plan accepted or rejected"]
  fw["Azure Firewall"]:::drawn
  vpn["VPN Gateway"]:::drawn
  bastion["Azure Bastion"]:::drawn
  root --> platform
  root --> landing
  landing --> prod
  landing --> dev
  regions --> root
  tags --> root
  nopip --> root
  plan --> checks
  checks --> verdict
  platform -.-> fw
  platform -.-> vpn
  platform -.-> bastion
  classDef drawn stroke-dasharray: 5 3,fill:#f1f5f9,stroke:#64748b,color:#334155
```

## What was tested

- Nothing yet. This project is a drawing and a plan.
- When it is built: a plan that breaks each rule is rejected and a good plan passes, with `terraform validate`, TFLint, Checkov and a few Conftest rules, plan only.

## What was not deployed on purpose

- Azure Firewall (drawn only: it bills by the hour)
- VPN Gateway (drawn only: it bills by the hour)
- Azure Bastion (drawn only: it bills by the hour)
- The management groups and the policies themselves: the plan is read, never applied

[← All six projects](../../README.md)
