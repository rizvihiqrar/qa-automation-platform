[← Back to overview](README.md)

# linux-drill: Technical Guide

How the drill works, the snapshot format, the limits you can change, and how it runs in CI.

- [How it runs](#how-it-runs)
- [The snapshot files](#the-snapshot-files)
- [Configuration](#configuration)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`bin/drill.sh` checks that the six input files exist (exit 2 if one is missing, before any check runs), then runs the four scripts in `checks/` in order and counts the `PASS` and `FAIL` lines. A script that stops with an error, or a total other than 13 lines, is exit 2, so a broken check can never look like a pass. Each script is plain `sh` that hands the real work to `awk`, so there is nothing to install. A script prints one line per check and always exits 0; only `drill.sh` decides the exit code.

Time is the one thing a drill must not take from the machine. `LOG-3` compares the time `app.log` was written with `now.txt`, using its own day count (leap years and month ends included), so the same snapshot gives the same answer on any day.

## The snapshot files

A snapshot is a folder. On a real Linux machine each file comes from one command:

| File | Made with | Used by |
|---|---|---|
| `df.txt` | `df -P` | DISK-1 |
| `dfi.txt` | `df -iP` | DISK-2 |
| `logs.txt` | `ls -l --time-style=long-iso /var/log` (files only) | LOG-1, LOG-3, LOG-4 |
| `var/log/app.log` | a copy of the application log | LOG-2 |
| `services.txt` | `systemctl list-units --type=service --no-legend --all` | SVC-1, SVC-2 |
| `perms.txt` | `find / -printf '%m %u %g %p\n'` | PERM-1 to PERM-5 |
| `now.txt` | `date '+%Y-%m-%d %H:%M'` | LOG-3 |
| `required-services.txt` | written by hand, one service name per line (optional) | SVC-1 |

A line in `perms.txt` looks like this: mode, owner, group, path.

```text
640 root shadow /etc/shadow
4755 root root /usr/bin/sudo
```

## Configuration

| Variable | Default | What it changes |
|---|---|---|
| `DISK_LIMIT` | `90` | the percent at which DISK-1 and DISK-2 fail |
| `ERROR_LIMIT` | `5` | LOG-2 fails at this many `ERROR` lines |
| `LOG_MAX_BYTES` | `52428800` | LOG-1 fails above this size |
| `SETUID_ALLOWED` | `/usr/bin/sudo /usr/bin/passwd /usr/bin/su /usr/bin/mount` | the setuid programs PERM-5 accepts |

```bash
DISK_LIMIT=80 sh bin/drill.sh snapshots/healthy
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | All checks passed |
| 1 | At least one check failed |
| 2 | The folder is missing, one of the six files is, or a check script stopped early or printed the wrong number of lines |

## Files

| File | What it holds |
|---|---|
| `bin/drill.sh` | runs the four scripts and decides the exit code |
| `checks/disk.sh` | DISK-1 and DISK-2 |
| `checks/logs.sh` | LOG-1 to LOG-4 |
| `checks/services.sh` | SVC-1 and SVC-2 |
| `checks/permissions.sh` | PERM-1 to PERM-5 |
| `src/drill.ts` | runs the scripts from a test and reads their lines |
| `src/demo.ts` | the demo text: both practice VMs |
| `src/render-docs.ts` | writes `docs/console.svg` and `docs/banner.svg` from the real output |
| `snapshots/healthy`, `snapshots/seeded` | the two practice VMs |
| `test/checks.test.ts` | every check at its limit, and one edit breaking one check |
| `test/drill.test.ts` | the two VMs, bad input, read-only, plain-sh |
| `test/docs.test.ts` | the docs match the code |
| `test/helpers.ts` | copies the healthy snapshot and changes one line |

## Tests

```bash
npm test            # 146 tests
```

Each test copies the healthy snapshot to a temporary folder, changes one line, and runs the real shell scripts. The "one edit breaks one check" group repeats every failing case and asserts that only that check id is in the list of failures, so a check can never fail for the wrong reason without a test noticing. Because each case starts a real `sh`, the suite takes about two minutes on Windows and well under a minute on Linux.

## CI integration

The package runs as one job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. There are no browsers. The same command line runs on a real server:

```yaml
- name: Drill the server snapshot
  run: sh packages/linux-drill/bin/drill.sh ./snapshot
```

## FAQ

### Does it run commands on the VM?

No. It reads a snapshot. Making the snapshot is a separate, read-only step, so the drill can be run on a copy and never needs access to the server.

### Why does a disk at exactly 90% fail but a log of exactly 50 MB pass?

The wording of each limit decides it: "at or over" for the disk, "over" for the log. The tests pin both sides of both limits.

### Why `now.txt` instead of the date?

So the answer never depends on the day it is run. A stale log is stale against the moment the snapshot was taken.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `the snapshot has no perms.txt` | a file of the six is missing | make it with the command in the table above |
| every check fails on a real snapshot | the file format differs (for example `ls` without `--time-style=long-iso`) | recreate it with the exact command |
| `sh: not found` on Windows | no POSIX shell on the path | use Git Bash, or WSL |
