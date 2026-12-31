[← Back to overview](README.md)

# docker-packaging: Technical Guide

How the Desk Queue image is built, what each rule means exactly, how the tests build and run it, and how it runs in CI.

- [How it runs](#how-it-runs)
- [The rules](#the-rules)
- [The service](#the-service)
- [The image tests](#the-image-tests)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

The checker (`src/lint.ts`) reads the Dockerfile as text. It joins lines ending in a backslash, drops comments and blank lines, numbers the build stages, and runs nine pure functions over the result. It never calls Docker. The image tests (`test/image.test.ts`) are the other half: they call `docker build` and `docker run` and check what really came out.

## The rules

| Id | Exact rule |
|---|---|
| DK-1 | every `FROM` image has a tag that is not `latest`, or a `@sha256:` digest; `scratch` and the name of an earlier stage are fine; an image set by a build argument fails because the tag cannot be read |
| DK-2 | the last `USER` line of the final stage is not `root`, `0` or empty (a number, `name` or `name:group` all pass) |
| DK-3 | the final stage has a `HEALTHCHECK` with a `CMD`, and the last one is not `NONE` |
| DK-4 | no `ENV` or `ARG` whose name contains PASSWORD, PASSWD, SECRET, TOKEN, API_KEY, PRIVATE_KEY or ACCESS_KEY has a value; an empty value is allowed, but `$REFERENCE` is not, because `ENV` stores the value in the image |
| DK-5 | `.dockerignore` exists and lists `.git`, `node_modules` and `.env` (a leading slash, a `**/` prefix, a trailing slash and `.env*` all count; a later `!` line takes an entry back) |
| DK-6 | there is no `ADD` instruction |
| DK-7 | no `RUN` pipes `curl` or `wget` output into `sh`, `bash`, `zsh` or `dash`, or runs it with `sh -c "$(curl ...)"` or `bash <(curl ...)`; a download saved to a file and run later is not caught |
| DK-8 | the final stage has a `CMD` or `ENTRYPOINT`, and every one starts with `[` (exec form) |
| DK-9 | the final stage has an `EXPOSE` with a number, with or without `/tcp` or `/udp` |

Only the final stage is judged for DK-2, DK-3, DK-8 and DK-9, because only the final stage becomes the image.

## The service

`app/server.mjs` is plain Node with no libraries.

| Route | Answer |
|---|---|
| `GET /health` | 200 `{"status":"ok","uptimeSeconds":n}` |
| `GET /tickets` | 200 `{"tickets":[...]}` |
| `POST /tickets` | 201 with `{id, title, status:"open"}`; 400 for a title that is missing, blank, not text or over 80 characters, or a body that is not JSON; 413 over 1024 bytes |
| `GET /tickets/T-n` | 200, or 404 for an unknown or malformed id |
| a request target that is not a valid URL (`//`) | 400 `{"error":"bad request target"}` |
| anything else | 404 `{"error":"not found"}`; a wrong method on a known route is 405 with an `Allow` header |

On `SIGTERM` or `SIGINT` it stops accepting connections, lets open ones finish and exits 0; after 5 seconds it gives up and exits 1.

## The image tests

`test/image.test.ts` builds the image once with a unique tag, runs containers with a short health interval (1 second) so a test does not wait 10, and removes every container and the image afterwards.

| Test | What it proves |
|---|---|
| small | the image is under 250 MB |
| configured | user `node`, port 8080, a health check, `["node","server.mjs"]`, `NODE_ENV=production` |
| holds only the service | `/srv` contains one file, `server.mjs` |
| turns healthy and answers | the health status reaches `healthy`; health, create and list work through the mapped port |
| not root | `id -u` is not 0 |
| not writable | the `node` user cannot create a file in `/srv` |
| `PORT` | with `PORT=9090` the service answers on 9090 and the health check follows it to `healthy` |
| stops cleanly | `docker stop` ends it with exit code 0 in under 8 seconds and the log shows it saw SIGTERM |
| notices a dead service | a container that is up but not answering reaches `unhealthy` |

The tests use a random host port (`-p 127.0.0.1::8080`), so they never clash with anything already running. If `docker info` fails the whole group is skipped and the test report says so.

## The compose file

[`compose.yaml`](compose.yaml) runs the same image with run-time limits, so one command starts it the careful way: `docker compose up -d --wait`. The health check comes from the Dockerfile, and `--wait` returns only when it says healthy. `test/compose.test.ts` has three groups.

| Group | What it proves |
|---|---|
| the file as text | the project name, `build: .`, the image name `desk-queue-compose:1.0.0` (a different name from the other packages, so they never overwrite each other), every hardening line present, and no secret, privileged mode or Docker socket |
| resolved by Docker (`docker compose config --format json`) | builds from this folder, publishes only on `127.0.0.1`, read-only, `cap_drop: [ALL]`, `no-new-privileges`, not privileged, no host folder mounted, no `user` that would override the image user, a memory limit of at most 256 MB, restart `unless-stopped` |
| running | `up --wait` reaches healthy on a free port, answers `/health`, runs as a user that is not root, cannot write to the file system, has no Linux powers left (`CapEff` is zero), the built image is under 250 MB, the container carries the Dockerfile health check, the 128 MB limit and a read-only root, and `down` removes it |

The port is `DESK_QUEUE_PORT` (8080 if not set). The groups that need Docker are skipped, with a message, when no engine answers; the text group always runs.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every rule passed |
| 1 | At least one rule failed |
| 2 | The input is bad: a Dockerfile or a named `.dockerignore` that cannot be read, a missing option value, an unknown option |

A `.dockerignore` that is not named and is not beside the Dockerfile is not an error: it is the DK-5 failure "there is no .dockerignore".

## Files

| File | What it holds |
|---|---|
| `Dockerfile`, `.dockerignore` | the packing of the service |
| `app/server.mjs` | the Desk Queue service |
| `src/lint.ts` | the parser and the nine rules |
| `src/cli.ts` | the command line and exit codes |
| `src/docker.ts` | small helpers that call the `docker` command |
| `src/paths.ts` | the package folder |
| `src/demo.ts` | the demo text |
| `src/render-docs.ts` | writes `docs/console.svg` and `docs/banner.svg` from the real output |
| `examples/Dockerfile.seeded`, `examples/dockerignore.seeded` | a Dockerfile that breaks eight rules |
| `test/app.test.ts` | the service, in process |
| `test/lint.test.ts` | every rule on both sides |
| `test/cli.test.ts` | options and exit codes |
| `test/files.test.ts` | the real Dockerfile passes, the built-in one fails as stated |
| `compose.yaml` | the run-time limits: read-only, no Linux powers, local port, memory limit |
| `test/image.test.ts` | builds and runs the real image |
| `test/compose.test.ts` | the compose file as text, as Docker resolves it, and running |
| `test/docs.test.ts` | the docs match the code |

## Tests

```bash
npm test            # 101 tests
```

The service tests start the server on port 0 inside the test process. The lint tests are plain text in, findings out. Only the image tests need Docker.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. GitHub's Ubuntu runners have Docker, so the image tests run there. To check a Dockerfile on every pull request:

```yaml
- uses: actions/checkout@v4
- run: node packages/docker-packaging/src/cli.ts --dockerfile Dockerfile
```

## FAQ

### Why no libraries in the service?

So the image has nothing to install and the packing is the point. A service with libraries adds a `npm ci` step and usually a second build stage; the rules already handle several stages.

### Why is the image tested and not only the Dockerfile?

A Dockerfile can look right and build something else: a `.dockerignore` that does not match, a `USER` that is overridden. The text checker is fast and runs anywhere; the image tests prove the result.

### Why does DK-1 fail on a build argument?

`FROM ${BASE}` hides the tag from a text reader. Pin the tag in the Dockerfile, or check the value where it is set.

## Troubleshooting

- **The image tests are skipped.** No Docker engine answered `docker info`. Start Docker Desktop and run `npm test` again.
- **`docker build` is slow the first time.** It downloads the base image once; later builds use the cache.
- **A port is in use.** The tests use random ports. For your own run, change the left number: `-p 8081:8080`.
- **The container shows `starting` for a while.** The health check waits 2 seconds, then asks every 10; give it 10 to 15 seconds.
