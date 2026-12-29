[← Back to overview](README.md)

# gitops-demo: Technical Guide

How the loop reads Git and the cluster, what each rule means exactly, how healing works, and how the tests run it on a real cluster.

- [How it runs](#how-it-runs)
- [The rules](#the-rules)
- [How a difference is found](#how-a-difference-is-found)
- [How healing works](#how-healing-works)
- [The live tests](#the-live-tests)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

`src/sync.ts` reads every YAML file under `--dir` (the folder that stands for Git) in name order, and every document in each file. `src/cluster.ts` asks `kubectl` for the namespace and for the config maps, services and deployments in it, and keeps only what a comparison needs (no ids, versions or timestamps). Six pure functions then print one line each, plus the application status. With `--live FILE` the cluster side is read from a saved list instead, so nothing needs a cluster. It does not install Argo CD or any controller; this command is the whole loop.

## The rules

| Id | Exact rule |
|---|---|
| GD-1 | Every Namespace, ConfigMap, Service and Deployment in Git exists in the cluster, in the namespace Git names. |
| GD-2 | Every field Git states is in the live object with the same value. Fields only the cluster has (defaults, ids, status) are ignored. A list of items with a `name` (containers, env, ports) is matched by name, and an item only the cluster has is drift. A list of plain values must be equal. |
| GD-3 | No ConfigMap, Service or Deployment labelled `gitops-demo/managed: "true"` is in the namespace without being in Git. Objects without the label, such as the namespace's root certificate map, are never touched. |
| GD-4 | Every live Deployment has as many ready copies as it wants (`spec.replicas`, or 1), and its status does not count more copies than that. |
| GD-5 | No object in Git has kind `Secret`. The value is never printed. |
| GD-6 | Every container and init container image in Git has a tag that is not `latest`, or a digest. A registry port such as `registry.example:5000/app` does not count as a tag. |

GD-1 to GD-3 together decide Synced or OutOfSync, and GD-4 decides Healthy or Degraded, as in Argo CD.

## How a difference is found

`compare` walks the Git object and looks each field up in the live object.

| Case | Reported as |
|---|---|
| Field missing in the cluster | `path: is missing, Git says VALUE` |
| Different value | `path: is VALUE, Git says VALUE` |
| Named item missing | `path[name]: is missing, Git lists it` |
| Named item only in the cluster | `path[name]: is in the cluster, Git does not list it` |
| Object missing | `Kind/name is in Git but not in the cluster` |
| Managed object only in the cluster | `Kind/name is in the cluster, marked as managed, but not in Git` |

## How healing works

`--heal` does three things, in order, then reads the cluster again every two seconds until GD-1 to GD-4 pass or `--wait` seconds (90) are up.

1. `kubectl apply` of everything in Git except Secrets, which GD-5 reports and which are never sent to the cluster. This fixes a missing object, a changed number, a changed image and a deleted Service.
2. For a Deployment, ConfigMap or Service with an item Git does not list (a hand-added setting or port), `kubectl replace` with the Git version, because an apply never removes what it did not put there. A Service keeps the address the cluster gave it. A replace that meets a Conflict (a controller wrote status between its read and write) is tried again, up to five times.
3. `kubectl delete` of each managed object that Git does not list.

Healing fixes differences. A Deployment that matches Git but has crashing copies is reported as Degraded and is not touched, as in Argo CD: only a change in Git or a fix to the image can help.

With `--watch SECONDS` the whole pass repeats, and each cycle prints one line: `cycle 3: Synced, Healthy; found 1 difference, applied what Git says`. A cycle that fails to read or apply prints `cycle N: error: MESSAGE` and the next cycle tries again, so a blip in the API server does not end the watch. `--cycles N` stops after N cycles (it is how the tests end the loop); the exit code comes from the last cycle.

## The live tests

Each run starts its own kind cluster, builds the image from `../docker-packaging`, loads it, and deletes the cluster at the end.

| Test | What it proves |
|---|---|
| Empty cluster | Every object is reported missing and the exit code is 1. |
| First sync | `--heal` applies Git, waits, and ends Synced and Healthy; the service answers through the API server. |
| Saved copy | The real cluster has the same objects as `fixtures/live-synced.json` and both compare clean. |
| Second sync | Nothing is changed (the Deployment generation does not move). |
| Scale, image, Service | Each hand change is named with both values and healed. |
| Stray object | A managed stray ConfigMap is deleted; an unmarked one stays. |
| Hand-added setting | It is caught and the Deployment is replaced to remove it. |
| Hand-added port | It is caught and the Service is replaced with its address kept. |
| Secret in Git | It is reported, skipped, and not in the cluster afterwards. |
| All five at once | The findings equal those of `fixtures/live-drifted.json`, and one heal clears them. |
| Watch | A background loop heals a hand-scaled Deployment and keeps reporting Synced. |
| Git commit | A real `git commit` of `replicas: 3` changes the cluster, a committed annotation is compared and matches, and `git revert` changes the replicas back. |

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every rule passed. |
| 1 | At least one rule failed (after healing, if `--heal` was given). |
| 2 | An unknown option or missing value, a bad number, `--live` with `--heal` or `--watch`, `--cycles` without `--watch`, a folder or saved file that cannot be read, or a cluster `kubectl` cannot reach. |

## Files

```text
repo/apps/desk-queue/   the folder that stands for Git: four numbered files
argocd/                 the Argo CD Application the same folder would use
fixtures/               live-synced and live-drifted, saved from a real cluster
src/sync.ts             reading Git, the comparison and the six rules
src/cluster.ts          kubectl: read the cluster and heal it
src/cli.ts              gitops-sync
src/lab.ts              starts the kind cluster the tests and fixtures use
src/fixtures.ts         rewrites fixtures/ (npm run fixtures)
src/demo.ts             the console text used for the picture
test/                   rule, command line, file, docs and cluster tests
```

## Tests

```bash
npm test            # 65 tests
```

The rule tests change a copy of the saved cluster one field at a time. Only `cluster.test.ts` needs Docker, kind and kubectl. In CI (`CI` is set) a missing tool fails the run instead, because a skipped test counts as a pass.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): the shared kind install step (version pinned), `npm ci`, then `npm test`. To check a real folder against a real cluster in a pipeline:

```yaml
- run: node packages/gitops-demo/src/cli.ts --dir path/to/manifests
```

## FAQ

### Why not install Argo CD?

It needs several controllers and minutes to start, and the lesson is the loop itself: compare, report, heal. The Application file shows how the same folder is handed to the real thing, and the sync result uses its words.

### Why does a hand-added setting need a replace?

`kubectl apply` removes only what an earlier apply put there. A setting added with `kubectl set env` was never in Git, so apply leaves it, and the Deployment has to be replaced.

### How are values compared?

As written, with two allowances: a number in Git equals the same text in the cluster (`cpu: 1` comes back as `"1"`), and annotations written by kubectl or the Deployment controller are ignored. Write quantities the way Kubernetes reports them (`500m`, not `0.5`), or they will show as drift.

### Why are the saved copies committed?

So the rule tests and the picture run with no cluster. A live test compares the real cluster with the saved copy, so a saved copy cannot quietly go stale.

## Troubleshooting

- **The cluster tests are skipped:** install Docker, kind and kubectl, and start Docker.
- **`kubectl could not read the cluster`:** check the path given to `--kubeconfig`.
- **Healing waits and then fails GD-4:** the image is probably not loaded into the cluster; run `kind load docker-image desk-queue:1.0.0`.
- **The saved copies are out of date:** run `npm run fixtures` and commit the change, if you changed the folder on purpose.
