[← Back to overview](README.md)

# terraform-stack: Technical Guide

How the stack is written, what each rule means exactly, how the tests run real Terraform, and how it runs in CI.

- [How it runs](#how-it-runs)
- [The rules](#the-rules)
- [The stack](#the-stack)
- [The live tests](#the-live-tests)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

The checker (`src/plan.ts`) reads the JSON from `terraform show -json PLANFILE`: the planned values, the list of resource changes, any drift found at refresh time, and the configuration (providers and variables). It runs eight pure functions over it. It never calls Terraform. The live tests (`test/live.test.ts`) are the other half: they copy the stack to a scratch folder, run Terraform there, and check what really happened.

## The rules

| Id | Exact rule |
|---|---|
| TF-1 | Every entry in `configuration.provider_config` has a non-empty `version_constraint`. |
| TF-2 | No `resource_changes` entry has `delete` in its actions (with `create` as well it is reported as replaced), and no `resource_drift` entry has `delete` or `update`. |
| TF-3 | In every planned `local_file` whose name ends in `docker-compose.yml` or `.yaml`, every service image has a tag that is not `latest` (or a digest) and every port starts with `127.0.0.1:`. A port such as `8080:8080` is open on every interface and fails. Content that is not YAML is reported. |
| TF-4 | Every such service has a `healthcheck`, a `mem_limit`, `read_only: true`, and a `user` that is set and is not 0 or root. |
| TF-5 | A plain `local_file` has a permission no more open than 0644 and no line that sets a variable named like a password, secret, token, API key, private key or access key. A `local_sensitive_file` has no group or other permission bits. A permission that is not octal counts as fully open. The finding never prints the value. |
| TF-6 | A root variable whose name looks like a secret has no `default` and has `sensitive = true`. |
| TF-7 | Resources are grouped by their `for_each` key; every group has the same sorted list of `type.name`. With a tie the first environment alphabetically is taken as normal. Resources with no key are ignored. |
| TF-8 | The number of `create` actions is at most 10. The real stack creates 8. |

## The stack

`infra/main.tf` has no cloud provider. It uses `hashicorp/local` and `hashicorp/random`, so it runs anywhere.

| Resource | Per environment | What it is |
|---|---|---|
| `random_password.db` | one | A 24-character password, letters and digits. |
| `local_file.compose` | one | A Compose file for Desk Queue: pinned image, `127.0.0.1` port, user 1000, read-only disk, memory limit, a health check. Built with `yamlencode`. |
| `local_file.settings` | one | Plain settings (`PORT`, `ENVIRONMENT`). |
| `local_sensitive_file.secrets` | one | `DB_PASSWORD=...`, permission 0600. |

The environments come from one map variable (`dev` and `staging`, with a port and a memory limit each). The `image` variable refuses `latest` and no tag with a validation rule. `infra/.terraform.lock.hcl` holds checksums for Linux, Windows and macOS (Apple silicon), so a laptop and CI install the same providers.

The built-in stack in `examples/seeded/main.tf` is what a stack written in a hurry looks like: no provider version, `latest`, ports on every interface, no health check, a password in a variable with a default and in a plain world-writable file, a stray extra file in one environment, and five environments.

## The live tests

Each run copies `infra/` to a temp folder, so no state, plugin or output file lands in the repository. Terraform's plugin cache is shared in the temp folder so the providers are downloaded once.

| Test | What it proves |
|---|---|
| Formatted and valid | `terraform fmt -check` and `validate` pass. |
| Plan | The plan passes all eight rules and equals `fixtures/plan-clean.json` (minus the timestamp). |
| Apply | Both environments get all three files; the compose file has the pinned image and the `127.0.0.1` port. |
| Passwords | 24 characters, different per environment, and not shown by `terraform show`. |
| Second plan | `-detailed-exitcode` is 0: nothing to do. |
| Drift | After a hand edit the plan exits 2, the checker fails TF-2 and names the file as changed outside Terraform, and apply puts the file back exactly. |
| Image check | `-var image=desk-queue:latest` is refused with the validation message. |
| Destroy | `plan -destroy` fails TF-2 only, and so does the committed destroy fixture. |
| Built-in | The built-in stack fails the same seven rules as its committed fixture. |

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every rule passed. |
| 1 | At least one rule failed. |
| 2 | No `--plan`, a file that cannot be read, JSON that is not a plan from `terraform show -json`, or an unknown option. |

## Files

```text
infra/            the stack, and its lock file
examples/seeded/  the stack written in a hurry
fixtures/         plan-clean, plan-destroy and plan-seeded, saved from real runs
src/plan.ts       the plan reader and the eight rules
src/cli.ts        tf-check
src/terraform.ts  runs Terraform in a scratch folder
src/fixtures.ts   rewrites fixtures/ (npm run fixtures)
src/demo.ts       the console text used for the picture
test/             rule, file, command line, docs and live tests
```

## Tests

```bash
npm test            # 76 tests
```

The rule tests change a copy of the clean plan one field at a time. Only `live.test.ts` needs Terraform; it is skipped, saying so, when Terraform is missing. In CI (`CI` is set) a missing Terraform fails the run instead, because a skipped test counts as a pass.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): the shared Terraform setup step (version pinned), `npm ci`, then `npm test`. To check a plan on every pull request:

```yaml
- run: terraform -chdir=infra init && terraform -chdir=infra plan -out=tfplan
- run: terraform -chdir=infra show -json tfplan > plan.json
- run: node packages/terraform-stack/src/cli.ts --plan plan.json
```

## FAQ

### Why does the stack write files and not cloud resources?

It costs nothing and needs no account, yet it has everything a review needs: for each, variables, secrets, a plan, drift and destroy. The rules read any plan, so the same checker works on a real cloud stack.

### Why is the drift a delete in the plan?

The `local_file` provider notices a changed file when it refreshes and drops the resource from the state, then plans to create it again. Terraform lists that refresh result under `resource_drift`, which TF-2 reads.

### Why are the saved plans committed?

So the rule tests run with no Terraform. A live test compares a fresh plan with the saved one, so a saved plan cannot quietly go stale.

## Troubleshooting

- **The live tests are skipped:** install Terraform 1.9 or later and put it on your path.
- **`terraform init` fails:** the first run downloads providers from registry.terraform.io, so it needs internet.
- **The saved plan is out of date:** run `npm run fixtures` and commit the change, if you changed the stack on purpose.
