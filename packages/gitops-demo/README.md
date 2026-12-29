[![gitops-demo: Git says what should run on the cluster, and a sync loop catches drift and heals it](docs/banner.svg)](docs/banner.svg)

# gitops-demo

A small GitOps loop for the Desk Queue practice service. A folder stands for Git and holds four Kubernetes files: what should run. A `gitops-sync` command compares that folder with a real cluster, names every difference, and with `--heal` puts the cluster back. Six rules print one `PASS` or `FAIL` line each, and tests run the loop on a real kind cluster: a hand-scaled Deployment, a hand-edited image, a deleted Service, a stray object and a hand-added setting are each caught and healed. It is for support and operations people who hear "Argo CD says OutOfSync" and want to see what that means.

**In plain English:** GitOps means the cluster is made to match a Git folder, and nobody fixes things by hand. When someone does change the cluster by hand, the cluster has drifted from Git. A sync loop checks for that all the time. It shows the difference, and it can undo it. This package is that loop in about 400 lines, so you can read all of it. It does not install Argo CD; it plays Argo CD's part, and `argocd/application.yaml` shows how the same folder would be handed to the real one.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the sync check: a cluster that matches Git passes 6 of 6 rules, and one changed by hand fails 4](docs/console.svg)](docs/console.svg)

*The check on two saved copies of a cluster: one that matches Git, and one after five hand changes. Both were saved from a real kind cluster, and the picture is written by `npm run docs`.*

## Installation

```bash
cd packages/gitops-demo && npm ci
```

Node 24 or later for the check and the offline tests. The 14 cluster tests also need [Docker](https://docs.docker.com/get-docker/), [kind](https://kind.sigs.k8s.io/) and [kubectl](https://kubernetes.io/docs/tasks/tools/); without them they are skipped and say so.

## Quick Start

See drift with no cluster, from the two saved copies:

```bash
npm run check -- --live fixtures/live-synced.json      # 6 of 6 rules passed: Synced, Healthy
npm run check -- --live fixtures/live-drifted.json     # 2 of 6 rules passed: OutOfSync, Degraded
```

Run the real loop on a practice cluster:

```bash
docker build -t desk-queue:1.0.0 ../docker-packaging
kind create cluster --name gitops --kubeconfig gitops.kubeconfig --config kind-cluster.yaml
kind load docker-image desk-queue:1.0.0 --name gitops
npm run check -- --kubeconfig gitops.kubeconfig --heal     # the first sync: applies Git
kubectl --kubeconfig gitops.kubeconfig -n desk-gitops scale deployment/desk-queue --replicas=5
npm run check -- --kubeconfig gitops.kubeconfig            # OutOfSync: spec.replicas is 5, Git says 2
npm run check -- --kubeconfig gitops.kubeconfig --watch 5 --heal   # heals it, then keeps watching
```

Change `replicas: 2` to `3` in `repo/apps/desk-queue/20-deployment.yaml`, run with `--heal`, and the cluster follows Git. That is the deploy.

## At A Glance

- Six rules, each with an id (GD-1 to GD-6), so a failure can be discussed by number.
- Five kinds of drift are caught, named with both values, and healed: a changed number, a changed image, a deleted object, a stray object, and a setting added by hand.
- A Secret in Git is reported and never sent to the cluster, even with `--heal`.
- The result is Argo CD's own vocabulary: Synced or OutOfSync, Healthy or Degraded.
- Only objects marked as managed are pruned, so a bystander in the same namespace is left alone.
- Git holds no Secrets and no loose image tags, checked as rules GD-5 and GD-6.
- `--watch` repeats the check and the heal every few seconds, like Argo CD's self-heal.
- Saved copies of the cluster let the whole comparison run in CI with no cluster at all.
- Exit code 0 all pass, 1 a rule failed, 2 the input is bad.
- 65 tests; the 14 cluster tests are skipped, with a message, when a tool is missing, and one test fails the run in CI if one is.

## Features

### The Six Rules

| Id | Rule | Fails when |
|---|---|---|
| GD-1 | In the cluster | something Git lists is not in the cluster |
| GD-2 | Same as Git | a field Git states has another value in the cluster, or a list holds an item Git does not |
| GD-3 | Nothing extra | an object marked as managed is in the cluster but not in Git |
| GD-4 | Ready | a Deployment has fewer ready copies than it wants |
| GD-5 | No secrets in Git | Git holds a Secret object |
| GD-6 | Pinned images | an image in Git has no tag, or `latest` |

### Reading A Drift

```text
FAIL GD-2  Nothing in the cluster differs from Git: Deployment/desk-queue spec.replicas: is 5, Git says 2
```

## Results

- 65 tests: the rules on both sides (29), the command line (6), the files (9), the docs (6), 14 on a real kind cluster and 1 that fails the run in CI if a tool is missing.
- The real cluster is compared with the saved copies on every run, so they cannot go stale.
- A real Git repository is used too: a commit changes the cluster and reverting it changes it back.

## Development

```bash
npm ci
npm test            # 65 tests
npm run fixtures    # rewrites fixtures/ from a real cluster (needs Docker, kind and kubectl)
npm run demo        # prints the check output used in the picture
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
