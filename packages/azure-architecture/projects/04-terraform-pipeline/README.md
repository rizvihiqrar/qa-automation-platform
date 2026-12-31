# Terraform pipeline in GitHub Actions

**Status:** Built
**Ideas:** A526

## Where it lives

In the repository [cicd-pipeline-demo](https://github.com/rizvihiqrar/cicd-pipeline-demo), pull request 22.

## What it shows

A pull request runs format, validate, TFLint and Checkov and gets the plan as a comment. After merge, apply runs from the saved plan only after a manual approval, and the login is keyless (OIDC), so no cloud key is stored.

## The drawing

Dashed grey boxes are drawn only: they are in the picture to show the whole design, and are not deployed or tested.

```mermaid
flowchart LR
  pr["Pull request"]
  fmt["fmt and validate"]
  lint["TFLint and Checkov"]
  plan["terraform plan"]
  comment["Plan posted as a PR comment"]
  merge["Merge to main"]
  approve["Manual approval (environment)"]
  apply["terraform apply from the saved plan"]
  state["Local provider state"]
  oidc["OIDC login, no stored secret"]
  azure["Azure federated credential"]:::drawn
  pr --> fmt
  fmt --> lint
  lint --> plan
  plan --> comment
  comment --> merge
  merge --> approve
  approve --> apply
  apply --> state
  oidc --> apply
  oidc -.-> azure
  classDef drawn stroke-dasharray: 5 3,fill:#f1f5f9,stroke:#64748b,color:#334155
```

## What was tested

- The workflow itself is read by 8 rules (no long-lived cloud key, narrow `id-token: write`, deploys wait on an environment and run only from main).
- Unit tests in cicd-pipeline-demo for the workflow checks, the approval-gate drill and the OIDC demo, each with a deliberate break. The Terraform steps run for real against a local provider.

## What was not deployed on purpose

- Azure itself: the plan and apply run against a free local provider, so there is no Azure bill
- Azure federated credential that would trust the repository (drawn only)

[← All six projects](../../README.md)
