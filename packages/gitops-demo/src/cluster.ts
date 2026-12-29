import { run } from './kube.ts';
import { KINDS, MANAGED_LABEL, namespacesOf, nameOf, SyncError, type Finding, type K8sObject } from './sync.ts';
import { stringify } from 'yaml';

type Obj = Record<string, unknown>;

export interface Cluster {
  kubeconfig?: string;
}

function kubectl(c: Cluster, args: string[], timeout = 120000, input?: string) {
  return run('kubectl', [...(c.kubeconfig === undefined ? [] : ['--kubeconfig', c.kubeconfig]), ...args], timeout, input);
}

// Keeps what a comparison needs and drops what changes on every run (ids, versions, timestamps).
export function normalize(o: K8sObject): K8sObject {
  const { uid: _u, resourceVersion: _r, creationTimestamp: _c, generation: _g, managedFields: _m, selfLink: _s, annotations, ownerReferences: _o, ...meta } = o.metadata as Obj;
  // Annotations Git states must compare; the ones kubectl and the Deployment controller write themselves do not.
  const kept = Object.fromEntries(Object.entries((annotations ?? {}) as Record<string, string>).filter(([k]) => !/^(kubectl\.kubernetes\.io|deployment\.kubernetes\.io)\//.test(k)));
  if (Object.keys(kept).length > 0) meta.annotations = kept;
  const out: Obj = { apiVersion: o.apiVersion, kind: o.kind, metadata: meta };
  if (o.spec !== undefined) out.spec = o.spec;
  if (o.data !== undefined) out.data = o.data;
  if (o.kind === 'Deployment') {
    const st = (o.status ?? {}) as Obj;
    out.status = { replicas: st.replicas ?? 0, readyReplicas: st.readyReplicas ?? 0 };
  }
  return out as K8sObject;
}

// Reads the objects of the kinds the demo compares, in the namespaces Git writes to.
export function readLive(c: Cluster, desired: K8sObject[]): K8sObject[] {
  const out: K8sObject[] = [];
  for (const ns of namespacesOf(desired)) {
    const n = kubectl(c, ['get', 'namespace', ns, '-o', 'json']);
    if (n.code !== 0) {
      if (/NotFound/.test(n.err)) continue;
      throw new SyncError(`kubectl could not read the cluster: ${n.err}`);
    }
    out.push(normalize(JSON.parse(n.out) as K8sObject));
    const kinds = KINDS.filter((k) => k !== 'Namespace').map((k) => k.toLowerCase()).join(',');
    const r = kubectl(c, ['get', kinds, '-n', ns, '-o', 'json']);
    if (r.code !== 0) throw new SyncError(`kubectl could not read ${ns}: ${r.err}`);
    for (const item of (JSON.parse(r.out) as { items: K8sObject[] }).items) out.push(normalize(item));
  }
  return out;
}

export const toYaml = (objs: K8sObject[]): string => objs.map((o) => stringify(o)).join('---\n');

// Puts the cluster right: apply what Git says, replace a Deployment that has extra items, delete what Git does not list.
export function heal(c: Cluster, desired: K8sObject[], findings: Finding[], live: K8sObject[] = []): string[] {
  const done: string[] = [];
  // A Secret in Git is reported by GD-5 and is never sent to the cluster.
  const secrets = desired.filter((o) => o.kind === 'Secret');
  const apply = kubectl(c, ['apply', '-f', '-'], 120000, toYaml(desired.filter((o) => o.kind !== 'Secret')));
  if (apply.code !== 0) throw new SyncError(`kubectl apply failed: ${apply.err}`);
  done.push('applied what Git says');
  for (const s of secrets) done.push(`skipped ${nameOf(s)} (GD-5)`);
  const listExtras = findings.filter((f) => f.type === 'changed' && /is in the cluster, Git does not list it/.test(f.detail)).map((f) => f.object);
  for (const name of new Set(listExtras)) {
    const d = desired.find((o) => nameOf(o) === name && (o.kind === 'Deployment' || o.kind === 'ConfigMap' || o.kind === 'Service'));
    if (d === undefined) continue;
    // A Service keeps the address the cluster gave it, which a replace must repeat.
    const keep = d.kind === 'Service' ? live.find((o) => nameOf(o) === name && o.metadata.namespace === d.metadata.namespace) : undefined;
    const address = (keep?.spec as Obj | undefined)?.clusterIP;
    const doc = address === undefined ? d : ({ ...d, spec: { ...(d.spec as Obj), clusterIP: address } } as K8sObject);
    // A replace reads the object first, so a controller writing its status in between makes it say Conflict: try again.
    let r = kubectl(c, ['replace', '-f', '-'], 120000, toYaml([doc]));
    for (let tries = 0; r.code !== 0 && /Conflict/.test(r.err) && tries < 5; tries += 1) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
      r = kubectl(c, ['replace', '-f', '-'], 120000, toYaml([doc]));
    }
    if (r.code !== 0) throw new SyncError(`kubectl replace failed for ${name}: ${r.err}`);
    done.push(`replaced ${name}`);
  }
  for (const f of findings.filter((x) => x.type === 'extra')) {
    const [kind, name] = f.object.split('/') as [string, string];
    const r = kubectl(c, ['delete', kind.toLowerCase(), name, ...(f.namespace === undefined ? [] : ['-n', f.namespace]), '--ignore-not-found']);
    if (r.code !== 0) throw new SyncError(`kubectl delete failed for ${f.object}: ${r.err}`);
    done.push(`deleted ${f.object}`);
  }
  return done;
}

export { MANAGED_LABEL };
