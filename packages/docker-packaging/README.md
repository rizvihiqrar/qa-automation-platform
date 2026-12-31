[![docker-packaging: a small service in a Docker image, and nine checks on how it is packaged](docs/banner.svg)](docs/banner.svg)

# docker-packaging

A small mock service, Desk Queue, packaged as a Docker image the careful way: a pinned base image, a user that is not root, a health check, a `.dockerignore`, and a start command that stops cleanly. A checker reads the Dockerfile and prints one `PASS` or `FAIL` line for each of nine rules, and tests build and run the real image. It is for support and operations people who are asked to "put it in a container" and want to know what good looks like.

**In plain English:** a Docker image is a sealed box with a program inside. Most trouble comes from boxes packed in a hurry: the program runs as the all-powerful root user, nobody can tell if it is still alive, a password was left inside, or the box is a gigabyte because the whole project folder went in. This package packs one box well, and checks the packing list.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the Dockerfile checker: the real Dockerfile passes 9 of 9 and a built-in one fails 8](docs/console.svg)](docs/console.svg)

*The checker on the real Dockerfile, then on a built-in one (eight rules broken on purpose). The picture is written from the real output by `npm run docs`.*

## Installation

```bash
cd packages/docker-packaging && npm ci
```

Node 24 or later for the checker and the tests. Docker (Docker Desktop on Windows or Mac, or Docker Engine on Linux) is only needed to build and run the image; without it the image tests are skipped and say so.

## Quick Start

Run it yourself, five commands:

```bash
docker build -t desk-queue .                             # build the image (about a minute the first time)
docker run -d --name desk-queue -p 8080:8080 desk-queue  # start it, with port 8080 on your computer
curl http://localhost:8080/health                        # {"status":"ok","uptimeSeconds":3}
curl -X POST localhost:8080/tickets -d '{"title":"Printer on 3 is jammed"}'   # a ticket is created
docker ps                                                # the STATUS column says (healthy) after a few seconds
```

Then tidy up with `docker stop desk-queue && docker rm desk-queue`. Or use the compose file, one command with the run-time limits switched on:

```bash
docker compose up -d --wait   # builds, starts and waits until the health check says healthy
docker compose down
```

To check the packing list without Docker, run `npm run check`, or `npm run check -- --dockerfile path/to/Dockerfile` on your own file.

## At A Glance

- Nine Dockerfile rules, each with an id (DK-1 to DK-9), so a failure can be discussed by number.
- A real, tiny service with no libraries: `GET /health`, `GET /tickets`, `POST /tickets`, `GET /tickets/T-1`.
- The image is checked when built, not only the text: size, user, health check, the one file inside, a clean stop.
- A compose file adds the run-time limits: read-only, no Linux powers, local port only, memory capped; `docker compose up -d --wait` returns when the service is healthy.
- The health check is proven to work both ways: healthy when the service answers, unhealthy when it does not.
- `docker stop` ends the service with exit code 0 in well under the 10 second limit.
- The checker reads text only, so it runs anywhere, in CI, with no Docker engine.
- Exit code 0 all pass, 1 a rule failed, 2 the input is bad.
- 101 tests; the image and compose tests are skipped, with a message, when no Docker engine is running.

## Features

### The Nine Rules

| Id | Rule | Fails when |
|---|---|---|
| DK-1 | Pinned base image | a `FROM` has no tag, or uses `latest` |
| DK-2 | Not root | there is no `USER`, or the last one is root |
| DK-3 | Health check | the final image has no `HEALTHCHECK`, or it is `NONE` |
| DK-4 | No baked-in secrets | `ENV` or `ARG` gives a password, token or key a value |
| DK-5 | `.dockerignore` | it is missing, or leaves out `.git`, `node_modules` or `.env` |
| DK-6 | `COPY`, not `ADD` | `ADD` is used |
| DK-7 | No pipe into a shell | a `RUN` downloads with `curl` or `wget` and pipes it to `sh` |
| DK-8 | Exec form start | `CMD` or `ENTRYPOINT` is missing or written as a shell string |
| DK-9 | Port declared | the final image has no `EXPOSE` with a port number |

### The Service

Desk Queue keeps support tickets in memory. A new ticket needs a title of 1 to 80 characters and is stored as `T-1`, `T-2` and so on. Bodies over 1 KB are refused. The port comes from the `PORT` setting (8080 by default).

```text
FAIL DK-2  The final image runs as a user that is not root: no USER line, so the container runs as root
FAIL DK-8  The start command is in exec form: line 7 is in shell form, so SIGTERM never reaches the app
```

## Results

- 101 tests: the service (20), every Dockerfile rule on both sides (38), the checker's command line (5), the real files (6), the docs (7), 9 that build and run the real image, and 16 for the compose file (3 as text, 5 as Docker resolves it, 8 running).
- The built-in Dockerfile fails exactly DK-1 to DK-8 and keeps DK-9, so a fix that breaks a good habit shows up.
- With compose, the running container is healthy, not root, cannot write to disk and has no Linux powers left.
- The real image is well under the 250 MB limit the tests set, holds one file, runs as `node`, turns healthy, and stops with exit code 0.

## Development

```bash
npm ci
npm test            # 101 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
