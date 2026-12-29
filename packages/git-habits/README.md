[![git-habits: fourteen good habits for a repository, each a pass or fail line](docs/banner.svg)](docs/banner.svg)

# git-habits

A small kit of Git and GitHub habits: branch, pull-request and review templates, a protected-branch checklist, and a script that audits a repository against them. The audit prints one `PASS` or `FAIL` line for each of 14 habits, 6 read from the repository itself (templates, branch names, commit subjects, `.gitignore`, tracked files) and 8 read from the branch protection settings. It is for new team members, support engineers who start to contribute, and anyone who has to keep a team's repositories tidy.

**In plain English:** most mess in a shared repository comes from small habits nobody wrote down: a pull request with no description, a branch called `my-branch`, a commit called `wip`, a password file committed by mistake, a main branch anyone can overwrite. This kit writes the habits down as templates a team can copy, and a script that checks whether a repository follows them.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the audit: a tidy repository passes 6 of 6, a built-in one fails 5, and branch protection settings pass 8 or fail 7](docs/console.svg)](docs/console.svg)

*The audit on a tidy repository, a built-in one (5 habits broken on purpose) and two branch protection files. The repositories are built fresh for each run from the templates in this package.*

## Installation

```bash
cd packages/git-habits && npm ci
```

Node 24 or later and `git`. There are no libraries to run it, only `@types/node` for type checking.

## Quick Start

```bash
node src/cli.ts --repo path/to/your/repo                       # the 6 repository habits
node src/cli.ts --protection settings.json                     # the 8 branch protection habits
gh api repos/OWNER/NAME/branches/main/protection > settings.json   # where the settings file comes from
npm run demo                                                   # the picture above
```

Copy the files in `templates/` into your own repository: `.github/pull_request_template.md`, `.github/CODEOWNERS` and `.github/ISSUE_TEMPLATE/bug_report.md` go in as they are.

## At A Glance

- 14 habits: 6 from the repository and 8 from the branch protection settings, each with an id, so a failure can be discussed by number.
- Templates to copy: pull request, CODEOWNERS, bug report, branch naming, review checklist and protected-branch checklist.
- Reads only. It runs `git log`, `git branch` and `git ls-files`, and a test checks nothing changes.
- A failing line names what is wrong: the branch, the commit subject, the file, the setting.
- Only the last 20 commits are judged, and merge commits are skipped, so old history does not make a clean repository fail.
- The settings come from a file (the answer of the branch protection API), so the audit runs offline and in CI.
- A setting that is missing counts as not set, never as passed.
- Exit code 0 all pass, 1 something failed, 2 the input is bad.
- `--json` for another tool.
- 186 tests, including one repository built with a single habit broken for each of the six repository habits.

## Features

### The 14 Habits

| Id | Habit | Fails when |
|---|---|---|
| GIT-1 | Pull request template | the file is missing or lacks a section: What changed, Why, How it was tested, Risk and rollback |
| GIT-2 | CODEOWNERS | there is no `*` rule with an owner |
| GIT-3 | Branch names | a branch is not `<type>/<short-description>` (types: feature, fix, docs, chore, test) |
| GIT-4 | Commit subjects | one is under 10 or over 72 characters, ends with a full stop, or says nothing ("work in progress") |
| GIT-5 | `.gitignore` | it does not list `node_modules` and `.env` |
| GIT-6 | Tracked files | one looks like a secret: `.env`, a private key, a `.pem` or `.key` file |
| PROT-1 | Reviews | a pull request is not required, or needs no approving review |
| PROT-2 | Stale approvals | new commits do not dismiss earlier approvals |
| PROT-3 | Status checks | none is required |
| PROT-4 | Up to date | a branch that is behind can still merge |
| PROT-5 | Administrators | they can skip the rules |
| PROT-6 | Force pushes | they are allowed |
| PROT-7 | Deleting the branch | it is allowed |
| PROT-8 | Conversations | open review conversations do not block a merge |

### Built-in Examples

The built-in repository breaks five habits on purpose and keeps GIT-2, so a fix that breaks a good habit shows up. The weak settings file fails 7 of 8 and keeps PROT-7.

```text
FAIL GIT-3  branch names that break <type>/<short-description>: Fix/Login-Redirect, my-branch
FAIL GIT-6  tracked files that look like secrets: .env
FAIL PROT-5  administrators can skip the rules
```

### The Templates

| File | What it is for |
|---|---|
| `templates/.github/pull_request_template.md` | four headings every pull request fills in |
| `templates/.github/CODEOWNERS` | who reviews what, with a catch-all first |
| `templates/.github/ISSUE_TEMPLATE/bug_report.md` | a bug report that can be acted on |
| `templates/branch-naming.md` | the branch name rule, with good and bad examples |
| `templates/review-checklist.md` | eight boxes for a reviewer |
| `templates/protected-branch-checklist.md` | the eight PROT settings, one line each |

## Results

- 186 tests: every habit on both sides of its limit (9 and 10 characters, 72 and 73), and each templates file checked against the rule it teaches.
- A real Git repository is built for each repository test, so the audit is tested against what `git` really reports.
- The built-in repository fails exactly GIT-1, 3, 4, 5 and 6; the weak settings fail PROT-1 to 6 and 8.

## Development

```bash
npm ci
npm test            # 186 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
