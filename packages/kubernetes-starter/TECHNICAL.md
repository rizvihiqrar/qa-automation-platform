[← Back to overview](README.md)

# kubernetes-starter: Technical Guide

How the manifests are written, what each rule means exactly, how the tests run a real cluster, and how it runs in CI.

- [How it runs](#how-it-runs)
- [The rules](#the-rules)
- [The manifests](#the-manifests)
- [The cluster tests](#the-cluster-tests)
- [Exit codes](#exit-codes)
- [Files](#files)
- [Tests](#tests)
- [CI integration](#ci-integration)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## How it runs

The checker (`src/manifest.ts`) parses every YAML document in the files with the `yaml` library and keeps the kind, name and namespace of each. It then runs twelve pure functions over the list. It never calls kubectl or a cluster. The cluster tests (`test/cluster.test.ts`) are the other half: they build the image, create a kind cluster, load the image, apply the folder and check what the cluster really did.

## The rules

| Id | Exact rule |
|---|---|
| K8-1 | Every container and init container in a Deployment, StatefulSet or DaemonSet names an image with a tag that is not `latest`, or a `@sha256:` digest. A registry port such as `registry:5000/app` is not a tag. |
| K8-2 | Every container has a `readinessProbe`. |
| K8-3 | Every container has a `livenessProbe`. |
| K8-4 | Every container has both `requests` and `limits`, and each holds `cpu` and `memory`. |
| K8-5 | `runAsUser` above 0 (container first, then pod), or else `runAsNonRoot: true`. A numeric user of 0 fails even if `runAsNonRoot` is set. |
| K8-6 | `privileged` is not `true` and `allowPrivilegeEscalation` is exactly `false`. Left out counts as a failure, because the default is `true`. |
| K8-7 | `readOnlyRootFilesystem` is exactly `true`. |
| K8-8 | Every Deployment has `replicas` of 2 or more. Left out counts as one. StatefulSets and DaemonSets are not held to this. |
| K8-9 | Every Service has a selector; the selector matches the pod labels of a workload in the same namespace; and every port's `targetPort` (a number, a name, or the port itself when left out) is opened by a matching container. |
| K8-10 | Every object except a Namespace and a cluster-wide kind has a `namespace` that is set and is not `default`. |
| K8-11 | No `env` entry named like a password, secret, token, API key, private key or access key has a literal `value`. An empty value and `valueFrom` are fine. The finding names the variable and never prints the value. |
| K8-12 | Every namespace that holds a Deployment, StatefulSet, DaemonSet, Pod, Job or CronJob (one with no namespace counts as `default`) has a NetworkPolicy in that namespace that is a real default deny: no `podSelector`, or an empty one (`{}`, `matchLabels: {}` and `matchExpressions: []` all select every pod); `policyTypes` lists both `Ingress` and `Egress`; and it has no `ingress` or `egress` rules (empty lists are fine). A policy that leaves Egress out fails, because outbound traffic stays open. A policy in another namespace does not count. The finding says why the nearest policy fell short. A namespace with no workloads needs none. |

## The manifests

| File | What it is |
|---|---|
| `manifests/00-namespace.yaml` | The `desk` namespace. The number prefixes make `kubectl apply -f manifests` create it first. |
| `manifests/10-deployment.yaml` | Two copies, a rolling update with `maxUnavailable: 0` and `maxSurge: 1`, both probes on the named port `http`, limits, a user of 1000, no extra privileges, a read-only disk, all capabilities dropped, no service account token. |
| `manifests/20-service.yaml` | A ClusterIP service, port 80 to the pods' `http` port. |
| `manifests/30-pdb.yaml` | A pod disruption budget: at least one copy stays up during a node drain. |
| `manifests/40-network-policy.yaml` | Two policies: `default-deny-all` selects every pod in `desk` and allows nothing in or out, and `allow-http-to-desk-queue` opens one hole, TCP 8080 into the Desk Queue pods. |

The image is `desk-queue:1.0.0` with `imagePullPolicy: IfNotPresent`, because kind loads it from the local Docker engine. On a real cluster you would push it to a registry and keep the tag.

## The cluster tests

One kind cluster is created for the run, with its own kubeconfig file in the temp folder, so your own kubectl settings are never read or changed. The service is reached through the API server's service proxy (`kubectl get --raw /api/v1/namespaces/desk/services/http:desk-queue:80/proxy/health`), so no ports are opened on your computer. The cluster is deleted at the end, pass or fail.

| Test | What it proves |
|---|---|
| Rollout | Two copies become ready. |
| Service | The proxy path answers `{"status":"ok"}`. |
| Disruption budget | `disruptionsAllowed` is 1. |
| Inside the container | `id -u` prints 1000 and `touch /should-fail` fails. |
| Pod deleted | The pod is replaced, two copies are ready again, and the service answered meanwhile. |
| Bad tag | After `kubectl set image ... desk-queue:9.9.9` the new pod is stuck on its image, both old copies stay ready (`maxUnavailable: 0`), the service still answers, and `rollout undo` recovers. |
| Drift | `kubectl diff` is clean, then reports a difference after `kubectl scale --replicas=1`, then is clean after `kubectl apply`. |
| Schema | `kubectl apply --dry-run=server` accepts every manifest as written and refuses a Deployment whose `replicas` is the word `two`. The cluster's own API server does what an offline schema checker such as kubeconform does, against the exact version running. |
| Policies | Both network policies are in the cluster, accepted by the API server. |

### What the policy rule does not prove

K8-12 reads the files. Whether the cluster drops the traffic depends on its network add-on. Kubernetes accepts a NetworkPolicy on any cluster, but only an add-on that enforces them (Calico or Cilium, for example) acts on it. A first version of the cluster tests also tried to prove enforcement, by connecting out of a pod with and without the policy, and on kind running under Docker Desktop on Windows the connection was never dropped, so that test was removed instead of left to pass or fail by environment. Treat K8-12 as "the policy is written and valid", and check enforcement on the real cluster you deploy to.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every rule passed. |
| 1 | At least one rule failed. |
| 2 | A file or folder could not be read, the YAML is broken (the message names the file and document), a document has no kind or name, or an option is wrong. |

## Files

```text
manifests/        the four manifests applied by the tests
kind-cluster.yaml a one-node practice cluster, no published ports
examples/         deployment.seeded.yaml: eleven rules broken on purpose
src/manifest.ts   the parser and the twelve rules
src/cli.ts        k8s-check
src/kube.ts       tool detection and a small command runner
src/demo.ts       the console text used for the picture
src/render-docs.ts writes docs/banner.svg and docs/console.svg
test/             rule, file, command line, docs and cluster tests
```

## Tests

```bash
npm test            # 110 tests
```

The rule tests are plain text in, findings out. Only `cluster.test.ts` needs Docker, kind and kubectl; it is skipped, with the missing tool named, when one is absent. In CI (`CI` is set) a missing tool fails the run instead, because a skipped test counts as a pass. The cluster tests take about two minutes.

## CI integration

One job in [`ci.yml`](../../.github/workflows/ci.yml): `npm ci`, then `npm test`. GitHub's Ubuntu runners have Docker, kind and kubectl, so the cluster tests run there. To check manifests on every pull request:

```yaml
- uses: actions/checkout@v4
- run: node packages/kubernetes-starter/src/cli.ts --dir k8s
```

## FAQ

### Why does the checker not call kubectl?

So it runs anywhere and tells you what is wrong in plain words. `kubectl apply --dry-run` needs a reachable cluster even for client-side checks, and it says whether the file is valid, not whether it is a good idea.

### Why is the built-in file valid YAML and valid Kubernetes?

Bad habits are not syntax errors. A deployment with `latest`, one copy and no probes is accepted by every cluster, which is exactly why a checker is useful.

### Why test through the API server proxy?

It needs no port on your computer and nothing extra to install, and it goes through the same service and readiness rules real traffic does.

## Troubleshooting

- **The cluster tests are skipped:** the message names what is missing. Install Docker, [kind](https://kind.sigs.k8s.io/docs/user/quick-start/#installation) and kubectl, and start the Docker engine.
- **The image build fails:** the tests build `../docker-packaging`, so that folder must be next to this one.
- **A test leaves a cluster behind:** `kind get clusters`, then `kind delete cluster --name ks-test-<number>`.
