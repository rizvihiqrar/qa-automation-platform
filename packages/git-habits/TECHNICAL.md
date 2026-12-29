[← Back to overview](README.md)

# git-habits: Technical Guide

How the audit reads a repository, what each rule means exactly, the settings file, and how it runs in CI.

- [How it runs](#how-it-runs)
- [The rules](#the-rules)
- [The settings file](#the-settings-file)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`src/repo.ts` reads a repository with four read-only commands: `git for-each-ref refs/heads` (the branches), `git log -20 --no-merges --format=%s` (the commit subjects), `git ls-files` (the tracked files) and plain file reads for the templates and `.gitignore`. It hands what it found to the pure functions in `src/rules.ts`, which return one result each. `src/audit.ts` joins the repository results and the settings results, and `src/cli.ts` prints them. A repository with no commits yet is audited too: the subject and tracked-file habits then say there is nothing to read.

## The rules

| Id | Exact rule |
|---|---|
| GIT-1 | `.github/pull_request_template.md`, `pull_request_template.md` or `docs/pull_request_template.md` has the headings What changed, Why, How it was tested and Risk and rollback, at any heading level and in any case |
| GIT-2 | `.github/CODEOWNERS`, `CODEOWNERS` or `docs/CODEOWNERS` has a line `* @owner` (a team, a user or an email), not commented out |
| GIT-3 | every local branch except `main`, `master` and `develop` matches `^(feature\|fix\|docs\|chore\|test)/[a-z0-9][a-z0-9-]*$` |
| GIT-4 | each of the last 20 non-merge subjects is 10 to 72 characters, does not end with `.`, and is not one of ten empty phrases such as "work in progress" or "fix stuff" |
| GIT-5 | `.gitignore` lists `node_modules` and `.env` (`.env*` counts), with or without a slash |
| GIT-6 | no tracked file is named `.env` or `.env.<name>`, `id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`, or ends in `.pem`, `.key`, `.p12` or `.pfx`; files ending `.example`, `.sample` or `.template` are allowed |
| PROT-1 to PROT-8 | the settings in the table below |

## The settings file

It is the answer of GitHub's branch protection API for the branch, saved as JSON:

```bash
gh api repos/OWNER/NAME/branches/main/protection > settings.json
```

| Key read | Habit |
|---|---|
| `required_pull_request_reviews.required_approving_review_count` (1 or more) | PROT-1 |
| `required_pull_request_reviews.dismiss_stale_reviews` (true) | PROT-2 |
| `required_status_checks.contexts` (at least one) | PROT-3 |
| `required_status_checks.strict` (true) | PROT-4 |
| `enforce_admins.enabled` (true) | PROT-5 |
| `allow_force_pushes.enabled` (false) | PROT-6 |
| `allow_deletions.enabled` (false) | PROT-7 |
| `required_conversation_resolution.enabled` (true) | PROT-8 |

A key that is missing is read as not set, so an incomplete file fails instead of passing by omission.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every habit passed |
| 1 | At least one habit failed |
| 2 | The input is bad: no option, an unknown option, a folder that is not a repository, a settings file that is missing or not a JSON object |

## Files

| File | What it holds |
|---|---|
| `src/rules.ts` | the 14 rules as pure functions |
| `src/repo.ts` | reads a repository with git and runs the six repository rules |
| `src/audit.ts` | reads the settings file, joins the results, formats the lines |
| `src/cli.ts` | the command line: options, exit codes, `--json` |
| `src/fixture.ts` | builds the tidy, built-in-fault and empty practice repositories in a temporary folder |
| `src/demo.ts` | the demo text |
| `src/render-docs.ts` | writes `docs/console.svg` and `docs/banner.svg` from the real output |
| `templates/` | the six files to copy |
| `examples/protection-good.json`, `examples/protection-weak.json` | two settings files |
| `test/rules.test.ts` | every rule at its limits |
| `test/repo.test.ts` | the rules on real Git repositories |
| `test/cli.test.ts` | options, exit codes, JSON, a real process |
| `test/templates.test.ts` | the templates keep the habits they teach |
| `test/docs.test.ts` | the docs match the code |

## Tests

```bash
npm test            # 186 tests
```

The repository tests build a real repository with `git init` in a temporary folder, with a fixed author and no global Git settings, so the same commands give the same answer on any machine.

## CI integration

The package runs as one job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. To audit a repository on every pull request:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- run: node packages/git-habits/src/cli.ts --repo .
```

## FAQ

### Does it call GitHub?

No. It reads a local repository and a saved settings file. Saving the settings is one `gh api` command you run yourself.

### Why only the last 20 commits?

So a repository is judged on how it is run now. Old history cannot be fixed, and failing on it teaches nothing.

### Why does a missing setting fail?

Because "not shown" is not "blocked". GitHub leaves a key out when the rule is off, so an absent key is a rule that is not set.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `is not a git repository (no .git folder)` | the folder is not the top of a clone | point `--repo` at the folder that holds `.git` |
| GIT-3 fails on `main` | the long-lived name is not `main`, `master` or `develop` | rename it, or work on a branch named `<type>/...` |
| GIT-4 reads fewer commits than expected | a shallow clone | use `fetch-depth: 0` in the checkout step |
| every `PROT` line fails | the settings file is the wrong API answer | save the answer of `branches/<name>/protection` |
