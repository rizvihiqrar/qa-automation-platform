# Kubernetes manifest policy tests on a local cluster

**Status:** Built
**Ideas:** A527

## Where it lives

In this repository: [kubernetes-starter](../../../kubernetes-starter/README.md).

## What it shows

The Desk Queue service on a one-node kind cluster instead of paid AKS: two copies, probes, limits, a user that is not root, a deny-all network policy, and twelve rules that read the manifests.

## The drawing

Dashed grey boxes are drawn only: they are in the picture to show the whole design, and are not deployed or tested.

```mermaid
flowchart LR
  manifests["4 to 6 manifest files"]
  checker["k8s-check: 12 rules"]
  subgraph kind["kind cluster on this computer"]
    ns["Namespace: desk-queue"]
    deploy["Deployment: 2 replicas, probes, limits"]
    svc["Service"]
    deny["Network policy: deny all"]
  end
  aks["Azure Kubernetes Service"]:::drawn
  tests["Cluster tests: rollout, bad tag, drift, schema"]
  manifests --> checker
  manifests --> kind
  ns --> deploy
  deploy --> svc
  ns --> deny
  tests --> kind
  kind -.-> aks
  classDef drawn stroke-dasharray: 5 3,fill:#f1f5f9,stroke:#64748b,color:#334155
```

## What was tested

- 12 rules read the manifests, including the schema check, at least two replicas, resource limits, no secret in an environment variable and a deny-all network policy in every namespace.
- 110 tests in [kubernetes-starter](../../../kubernetes-starter/README.md), 9 of them on a real kind cluster (rollout, a bad tag, drift, the schema checked by the cluster itself).

## What was not deployed on purpose

- Azure Kubernetes Service (drawn only: a cluster bills while it runs)
- An Azure load balancer and ingress: the cluster test uses port forwarding

[← All six projects](../../README.md)
