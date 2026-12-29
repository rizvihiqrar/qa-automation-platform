[![linux-drill: thirteen pass or fail lines for a practice Linux VM](docs/banner.svg)](docs/banner.svg)

# linux-drill

A pack of small shell scripts that check four things on a practice Linux VM: disk, logs, services and permissions. Each of the 13 checks prints one `PASS` or `FAIL` line with the number it saw and the limit, and the exit code says whether everything passed. The VM is a folder of plain text files (a snapshot of `df`, `ls -l`, `systemctl` and `find` output), so the drill runs the same on any computer, and a snapshot of a real VM can be dropped in the same way. It is for support engineers, junior operations staff and anyone who has to answer "is this server healthy?" from a terminal.

**In plain English:** a server can look fine and still be about to fall over: a disk nearly full, a service that quietly stopped, a password file anyone can read. These scripts are the checklist a careful person would walk through, written down so it runs the same way every time. Two practice machines come with it: a healthy one, and one with eight built-in problems on purpose for you to find.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the drill: the healthy VM passes 13 of 13 checks, the faulty VM fails 8](docs/console.svg)](docs/console.svg)

*The drill on both practice VMs. The 8 failures on the second are built in on purpose, in `snapshots/seeded`; the tests check that exactly those 8 checks fail.*

## Installation

```bash
cd packages/linux-drill && npm ci
```

The scripts need only `sh` and `awk`, which every Linux and macOS machine has (Git Bash on Windows). Node 24 or later is used for the tests and the demo.

## Quick Start

```bash
sh bin/drill.sh snapshots/healthy     # 13 PASS, exit code 0
sh bin/drill.sh snapshots/seeded      # 8 FAIL, exit code 1
npm run demo                          # both, as in the picture above
```

## At A Glance

- 13 checks in four scripts: disk (2), logs (4), services (2) and permissions (5).
- One line per check: `PASS` or `FAIL`, the check id, and what was seen against the limit.
- A value exactly at its limit fails where a limit means "at or over" (a disk at 90%), and passes where it means "no more than" (a log of exactly 50 MB).
- A failing line names the thing at fault: the filesystem, the log, the service, the path and its mode.
- Reads files only. It never changes the snapshot (a test hashes the folder before and after).
- Time is read from `now.txt`, not the clock, so a drill gives the same answer next week.
- Limits can be changed from the shell: `DISK_LIMIT`, `ERROR_LIMIT`, `LOG_MAX_BYTES`, `SETUID_ALLOWED`.
- Exit code 0 all pass, 1 something failed, 2 the snapshot is incomplete or a script broke (a crashed check never counts as a pass).
- Plain `sh` and `awk`, no bash-only syntax (a test checks).
- 146 tests, including one that breaks each check on its own and expects only that line to fail.

## Features

### The 13 Checks

| Id | What it checks | Fails when |
|---|---|---|
| DISK-1 | Space used on every filesystem | one is at 90% or more |
| DISK-2 | Inodes used on every filesystem | one is at 90% or more |
| LOG-1 | Size of every log file | one is over 50 MB |
| LOG-2 | Errors in the last 100 lines of `app.log` | 5 or more lines say `ERROR` |
| LOG-3 | When `app.log` was last written | more than 24 hours before `now.txt` |
| LOG-4 | Log rotation | there is no `app.log.1`, `app.log.1.gz` or dated copy such as `app.log-20261228` |
| SVC-1 | Required services (`sshd`, `cron`, `app-api` by default) | one is not `active` and `running` |
| SVC-2 | Failed services | any unit is in the `failed` state |
| PERM-1 | `/etc/shadow` | its mode is looser than 640 or its owner is not root |
| PERM-2 | World-writable files | one is outside `/tmp`, `/var/tmp` and `/dev/shm` and is not a sticky folder |
| PERM-3 | Private SSH keys | a file in an `.ssh` folder (not a public key, `authorized_keys`, `known_hosts` or `config`) can be read or written by group or others |
| PERM-4 | Application files | anything under `/opt/app` is not owned by `app` |
| PERM-5 | Setuid programs | one is not on the allowed list |

### The Two Practice VMs

`snapshots/healthy` passes everything. `snapshots/seeded` has one problem in each of 8 checks: `/var` at 93%, 7 errors in the log, no rotated log, `app-api` stopped, `backup.service` failed, a world-writable config file, an SSH key open to others, and a setuid program nobody approved. The other 5 checks pass on it, so a fix that breaks a good check shows up.

```text
FAIL DISK-1  space at or over 90%: /var 93%
FAIL SVC-1  required service not running: app-api (inactive/dead)
FAIL PERM-3  private SSH key open to others: /home/deploy/.ssh/id_ed25519 (644)
```

### Practise On Your Own Snapshot

A snapshot is a folder of six small text files that any Linux machine can make with `df -P`, `df -iP`, `ls -l`, `systemctl list-units` and `find ... -printf`. [The technical guide](TECHNICAL.md#the-snapshot-files) shows the exact commands and format.

## Results

- 146 tests, run in a clean shell for every snapshot they build.
- Every check has a pass case and a fail case right on its limit (89% and 90%, 50 MB and one byte over, 24 hours and 24 hours 1 minute, mode 640 and 641).
- The faulty VM fails exactly the 8 built-in checks, and nothing else.

## Development

```bash
npm ci
npm test            # 146 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
