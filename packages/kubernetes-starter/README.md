[![kubernetes-starter: Desk Queue on a local Kubernetes cluster, and twelve rules that read its manifests](docs/banner.svg)](docs/banner.svg)

# kubernetes-starter

The Desk Queue service from [docker-packaging](../docker-packaging) running on a Kubernetes cluster of its own, the careful way: two copies, a readiness and a liveness probe, CPU and memory limits, a user that is not root, a read-only disk, and a rollout that never drops below two ready copies. A checker reads the manifests and prints one `PASS` or `FAIL` line for each of twelve rules, and tests start a real one-node [kind](https://kind.sigs.k8s.io/) cluster to prove the manifests behave. It is for support and operations people who are told "it runs on Kubernetes" and want to know what a good setup looks like.

**In plain English:** Kubernetes is a manager that keeps a program running. You write down what you want ("two copies of this, checked every two seconds") and it keeps the real world matching the list. Most trouble comes from lists written in a hurry: no check for "is it alive", no limit on memory, a typo that leaves the front door pointing at nothing. This package writes one list well, and checks the list.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the manifest checker: the real manifests pass 12 of 12 and a built-in file fails 11](docs/console.svg)](docs/console.svg)

*The checker on the real manifests, then on a built-in file (eleven rules broken on purpose). The picture is written from the real output by `npm run docs`.*

## Installation

```bash
cd packages/kubernetes-starter && npm ci
```

Node 24 or later for the checker and the rule tests. The cluster tests also need Docker, [kind](https://kind.sigs.k8s.io/) and kubectl; without them the 9 cluster tests are skipped and say so.

## Quick Start

Check the files, no cluster needed:

```bash
npm run check                                              # 12 of 12 rules passed
npm run check -- --file examples/deployment.seeded.yaml    # 1 of 12 rules passed, 11 failed
```

Run it for real, six commands (the first builds the Desk Queue image from the neighbouring package):

```bash
docker build -t desk-queue:1.0.0 ../docker-packaging
kind create cluster --name desk --config kind-cluster.yaml
kind load docker-image desk-queue:1.0.0 --name desk
kubectl apply -f manifests
kubectl rollout status deployment/desk-queue -n desk
kubectl get --raw /api/v1/namespaces/desk/services/http:desk-queue:80/proxy/health   # {"status":"ok",...}
```

Then tidy up with `kind delete cluster --name desk`.

## At A Glance

- Twelve rules, each with an id (K8-1 to K8-12), so a failure can be discussed by number.
- Four manifests: a namespace, a deployment with two copies, a service, and a pod disruption budget.
- The checker reads text only, so it runs anywhere, in CI, with no cluster.
- The cluster tests prove the claims: both copies become ready, the service answers, a deleted pod is replaced, and a bad image tag stalls the rollout while the old copies keep serving.
- Drift is shown, not described: scale by hand and `kubectl diff` reports it, apply the files and it is gone.
- The container is checked from the inside: it runs as user 1000 and cannot write to its disk.
- Exit code 0 all pass, 1 a rule failed, 2 the input is bad.
- 110 tests; the 9 cluster tests are skipped, with a message, when Docker, kind or kubectl is missing.

## Features

### The Twelve Rules

| Id | Rule | Fails when |
|---|---|---|
| K8-1 | Pinned image | an image has no tag, or uses `latest` |
| K8-2 | Readiness probe | a container has none, so traffic can arrive before it is ready |
| K8-3 | Liveness probe | a container has none, so a stuck process is never restarted |
| K8-4 | Requests and limits | CPU or memory is missing from the requests or the limits |
| K8-5 | Not root | nothing sets a user above 0 or `runAsNonRoot` |
| K8-6 | No extra privileges | a container is privileged, or `allowPrivilegeEscalation` is not `false` |
| K8-7 | Read-only disk | `readOnlyRootFilesystem` is not `true` |
| K8-8 | Two copies | a Deployment has fewer than two replicas |
| K8-9 | Service finds its pods | a selector matches nothing, or a target port is not one a container opens |
| K8-10 | Own namespace | an object has no namespace, or uses `default` |
| K8-11 | No secrets in env | a variable named like a password, token or key has its value in the file |
| K8-12 | Deny all by default | a namespace that runs pods (a Deployment, StatefulSet, DaemonSet, Pod, Job or CronJob) has no NetworkPolicy that selects every pod, lists Ingress and Egress, and allows nothing |

### The Service On The Cluster

```text
FAIL K8-9  Every Service finds its pods and reaches a port they open: Service/desk-queue: its selector app=desk-queu matches no workload in its namespace
FAIL K8-8  Every Deployment runs at least two copies: Deployment/desk-queue: replicas is 1
```

## Results

- 110 tests: the rules on both sides (72), the real manifests and the kind file (13), the command line (9), the docs (6), 9 that run on a real kind cluster, and 1 that fails the run in CI if a tool for those is missing.
- The built-in file fails exactly K8-1 to K8-8 and K8-10 to K8-12, and keeps K8-9, so a fix that breaks a good habit shows up.
- On the cluster, a rollout to a tag that does not exist stalls with both old copies still ready, and `kubectl rollout undo` brings it back.

## Development

```bash
npm ci
npm test            # 110 tests
npm run docs        # rewrites docs/console.svg and docs/banner.svg from the real output
```

## License

MIT
