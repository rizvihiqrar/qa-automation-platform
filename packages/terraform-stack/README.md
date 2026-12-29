[![terraform-stack: the Desk Queue practice stack as Terraform, and eight rules that read its plan](docs/banner.svg)](docs/banner.svg)

# terraform-stack

The Desk Queue practice stack written as Terraform code, with no cloud account: two environments, dev and staging, each made of a Compose file, a settings file and a secrets file with its own random password. Eight policy rules read the plan that Terraform produces and print one `PASS` or `FAIL` line each, and tests run the real thing: plan, apply, a second plan that finds nothing, a hand edit that shows up as drift, and a plan to destroy it all. It is for support and operations people who are asked to "put it in Terraform" and want to see what a reviewed change looks like.

**In plain English:** Terraform is a list of what should exist. You run `plan` to see what it would change, and `apply` to make it so. The risky moment is the plan: does it delete something, open a port to the world, or leave a password in a plain file? This package writes one small list, and reads every plan against eight rules before anyone says yes.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the plan checker: the real stack passes 8 of 8, a destroy plan fails 1 and a built-in stack fails 7](docs/console.svg)](docs/console.svg)

*The checker on three plans: the real stack, the plan to destroy it, and a built-in stack (seven rules broken on purpose). The plans are saved from real Terraform runs, and the picture is written by `npm run docs`.*

## Installation

```bash
cd packages/terraform-stack && npm ci
```

Node 24 or later for the checker and the rule tests. The live tests also need [Terraform](https://developer.hashicorp.com/terraform/install) 1.9 or later and an internet connection the first time (it downloads two small providers); without Terraform the 9 live tests are skipped and say so.

## Quick Start

Check a saved plan, no Terraform needed:

```bash
npm run check -- --plan fixtures/plan-clean.json     # 8 of 8 rules passed
npm run check -- --plan fixtures/plan-seeded.json    # 1 of 8 rules passed, 7 failed
```

Make and check your own plan, five commands:

```bash
cd infra && terraform init
terraform plan -out tfplan -var output_dir=/tmp/desk
terraform show -json tfplan > ../plan.json
cd .. && npm run check -- --plan plan.json
cd infra && terraform apply tfplan        # writes dev and staging folders into /tmp/desk
```

Hand-edit a generated `docker-compose.yml` and run the plan again: Terraform reports the change, and the checker flags it as drift.

## At A Glance

- Eight rules, each with an id (TF-1 to TF-8), so a failure can be discussed by number.
- The stack builds files, not cloud resources, so it costs nothing and runs on a laptop.
- Two environments from one definition (`for_each`), with a check that they stay the same shape.
- Passwords are random, per environment, held in a sensitive file with owner-only permission, and never printed by `terraform show`.
- A variable check refuses `latest` before any plan is made.
- Drift and destroy are shown for real: a hand edit and a destroy plan both fail TF-2.
- The checker reads saved plan JSON, so it runs anywhere, in CI, with no Terraform and no internet.
- Exit code 0 all pass, 1 a rule failed, 2 the input is bad.
- 76 tests; the 9 live tests are skipped, with a message, when Terraform is missing.

## Features

### The Eight Rules

| Id | Rule | Fails when |
|---|---|---|
| TF-1 | Providers constrained | a provider has no version constraint |
| TF-2 | No deletes, no drift | the plan deletes or replaces a resource, or a resource changed outside Terraform |
| TF-3 | Image and ports | a Compose image has no tag or uses `latest`, or a port is open on every interface |
| TF-4 | Service hygiene | a Compose service has no health check, no memory limit, a writable disk, or runs as root |
| TF-5 | Files and secrets | a secret sits in a plain file, a plain file is open to more than 0644, or a sensitive file is readable by others |
| TF-6 | Secret variables | a variable named like a password or token has a default or is not sensitive |
| TF-7 | Same shape | one environment has resources the others lack |
| TF-8 | Budget | the plan creates more than 10 resources |

### Reading A Drift

```text
FAIL TF-2  The plan deletes or replaces nothing and finds nothing changed outside Terraform: local_file.compose["dev"] was changed outside Terraform
```

## Results

- 76 tests: the rules on both sides (44), the stack files and saved plans (9), the command line (7), the docs (6), 9 that run the real Terraform, and 1 that fails the run in CI if Terraform is missing.
- The built-in stack fails exactly TF-1 and TF-3 to TF-8, and keeps TF-2, so a fix that breaks a good habit shows up.
- The saved plans are compared with a fresh real plan on every run, so they cannot go stale.

## Development

```bash
npm ci
npm test            # 76 tests
npm run fixtures    # rewrites fixtures/ from real Terraform runs (needs Terraform)
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
