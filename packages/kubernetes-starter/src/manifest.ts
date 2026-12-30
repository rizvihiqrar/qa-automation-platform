// Twelve checks on Kubernetes manifests. YAML text in, findings out: no cluster and no kubectl needed.
import { parseAllDocuments } from 'yaml';

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'K8-1', title: 'Every image has a pinned tag, not latest' },
  { id: 'K8-2', title: 'Every container has a readiness probe' },
  { id: 'K8-3', title: 'Every container has a liveness probe' },
  { id: 'K8-4', title: 'Every container sets CPU and memory requests and limits' },
  { id: 'K8-5', title: 'Every container runs as a user that is not root' },
  { id: 'K8-6', title: 'No container is privileged or can gain more privileges' },
  { id: 'K8-7', title: 'Every container has a read-only root filesystem' },
  { id: 'K8-8', title: 'Every Deployment runs at least two copies' },
  { id: 'K8-9', title: 'Every Service finds its pods and reaches a port they open' },
  { id: 'K8-10', title: 'Everything lives in a namespace of its own, not default' },
  { id: 'K8-11', title: 'No secret value is written into an env entry' },
  { id: 'K8-12', title: 'Every namespace that runs workloads has a policy that denies all traffic by default' },
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const asObj = (v: unknown): Obj => (isObj(v) ? v : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export interface Resource {
  kind: string;
  name: string;
  namespace: string | null;
  body: Obj;
}

export class ManifestError extends Error {}

// Reads every document in a multi-document YAML file. A document that is empty (a stray "---") is skipped.
export function parseManifests(text: string, source = 'manifest'): Resource[] {
  const docs = parseAllDocuments(text);
  const out: Resource[] = [];
  docs.forEach((doc, i) => {
    if (doc.errors.length > 0) throw new ManifestError(`${source}, document ${i + 1}: ${doc.errors[0]!.message.split('\n')[0]}`);
    const body: unknown = doc.toJS();
    if (body === null || body === undefined) return;
    if (!isObj(body)) throw new ManifestError(`${source}, document ${i + 1}: not a mapping`);
    const kind = str(body.kind);
    if (kind === '') throw new ManifestError(`${source}, document ${i + 1}: no kind`);
    const meta = asObj(body.metadata);
    const name = str(meta.name);
    if (name === '') throw new ManifestError(`${source}, document ${i + 1}: ${kind} has no metadata.name`);
    const ns = str(meta.namespace);
    out.push({ kind, name, namespace: ns === '' ? null : ns, body });
  });
  return out;
}

const WORKLOADS = new Set(['Deployment', 'StatefulSet', 'DaemonSet']);

function podSpec(r: Resource): Obj {
  return asObj(asObj(asObj(r.body.spec).template).spec);
}
function podLabels(r: Resource): Record<string, string> {
  const labels = asObj(asObj(asObj(asObj(r.body.spec).template).metadata).labels);
  return Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, str(v)]));
}

interface Unit {
  owner: string;
  container: Obj;
  pod: Obj;
}
const label = (r: Resource): string => `${r.kind}/${r.name}`;

function units(resources: Resource[]): Unit[] {
  const out: Unit[] = [];
  for (const r of resources.filter((x) => WORKLOADS.has(x.kind))) {
    const pod = podSpec(r);
    for (const c of [...asArr(pod.containers), ...asArr(pod.initContainers)]) {
      const container = asObj(c);
      out.push({ owner: `${label(r)} container ${str(container.name) || '(unnamed)'}`, container, pod });
    }
  }
  return out;
}

// "desk-queue:1.0.0" is fine; "desk-queue", "desk-queue:latest" and an image set by a variable are not. A digest always counts.
export function imageProblem(image: string): string | null {
  if (image === '') return 'no image';
  if (image.includes('@sha256:')) return null;
  const slash = image.lastIndexOf('/');
  const colon = image.indexOf(':', slash + 1);
  if (colon < 0) return `${image} has no tag`;
  const tag = image.slice(colon + 1);
  if (tag === '' || tag.toLowerCase() === 'latest') return `${image} uses the latest tag`;
  return null;
}

function sc(u: Unit): Obj {
  return asObj(u.container.securityContext);
}
function podSc(u: Unit): Obj {
  return asObj(u.pod.securityContext);
}

// The effective user is the container's runAsUser, else the pod's. It must be above 0, and runAsNonRoot must not be
// switched off. With no number at all, runAsNonRoot true (container first, then pod) is what keeps root out.
function nonRoot(u: Unit): boolean {
  const flag = sc(u).runAsNonRoot ?? podSc(u).runAsNonRoot;
  if (flag === false) return false;
  const user = sc(u).runAsUser ?? podSc(u).runAsUser;
  if (typeof user === 'number') return user > 0;
  return flag === true;
}

const hasBoth = (o: unknown): boolean => {
  const m = asObj(o);
  return str(m.cpu) !== '' && str(m.memory) !== '';
};

const SECRET_NAME = /(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY)/i;

function containerPorts(r: Resource): Array<{ name: string; port: number }> {
  const out: Array<{ name: string; port: number }> = [];
  for (const c of asArr(podSpec(r).containers)) {
    for (const p of asArr(asObj(c).ports)) {
      const o = asObj(p);
      out.push({ name: str(o.name), port: Number(o.containerPort) });
    }
  }
  return out;
}

// A default-deny policy selects every pod (no selector, or an empty one), names both Ingress and Egress, and lists no allow rules.
// Returns null when the policy is a real deny-all, or the reason it is not.
export function denyAllProblem(r: Resource): string | null {
  const spec = asObj(r.body.spec);
  const selector = asObj(spec.podSelector);
  // An empty selector selects every pod. So do matchLabels: {} and matchExpressions: [].
  if (Object.keys(asObj(selector.matchLabels)).length > 0 || asArr(selector.matchExpressions).length > 0 || Object.keys(selector).some((k) => k !== 'matchLabels' && k !== 'matchExpressions')) return 'it selects only some pods';
  const types = asArr(spec.policyTypes).map(str);
  if (!types.includes('Ingress')) return 'it does not list Ingress';
  if (!types.includes('Egress')) return 'it does not list Egress, so outbound traffic stays open';
  if (asArr(spec.ingress).length > 0 || asArr(spec.egress).length > 0) return 'it has allow rules';
  return null;
}

function fail(list: string[], ok: string): { pass: boolean; detail: string } {
  return list.length === 0 ? { pass: true, detail: ok } : { pass: false, detail: list.join('; ') };
}

export function checkManifests(resources: Resource[]): Finding[] {
  const all = units(resources);
  const workloads = resources.filter((r) => WORKLOADS.has(r.kind));
  const autoscaled = new Set(
    resources.filter((r) => r.kind === 'HorizontalPodAutoscaler').map((r) => `${r.namespace ?? 'default'}/${str(asObj(asObj(r.body.spec).scaleTargetRef).kind)}/${str(asObj(asObj(r.body.spec).scaleTargetRef).name)}`),
  );
  const services = resources.filter((r) => r.kind === 'Service');
  const results: Record<string, { pass: boolean; detail: string }> = {};

  results['K8-1'] = fail(
    all.flatMap((u) => {
      const p = imageProblem(str(u.container.image));
      return p === null ? [] : [`${u.owner}: ${p}`];
    }),
    `${all.length} image${all.length === 1 ? '' : 's'} pinned`,
  );
  const needs = (rule: string, field: string, words: string): void => {
    results[rule] = fail(all.filter((u) => !isObj(u.container[field])).map((u) => `${u.owner}: no ${words}`), `all ${all.length} containers have one`);
  };
  needs('K8-2', 'readinessProbe', 'readiness probe, so traffic can reach it before it is ready');
  needs('K8-3', 'livenessProbe', 'liveness probe, so a stuck process is never restarted');
  results['K8-4'] = fail(
    all.flatMap((u) => {
      const res = asObj(u.container.resources);
      const missing: string[] = [];
      if (!hasBoth(res.requests)) missing.push('requests');
      if (!hasBoth(res.limits)) missing.push('limits');
      return missing.length === 0 ? [] : [`${u.owner}: no CPU and memory ${missing.join(' or ')}`];
    }),
    'requests and limits set everywhere',
  );
  results['K8-5'] = fail(all.filter((u) => !nonRoot(u)).map((u) => `${u.owner}: nothing stops it running as root`), 'a non-root user everywhere');
  results['K8-6'] = fail(
    all.flatMap((u) => {
      const bad: string[] = [];
      if (sc(u).privileged === true) bad.push('is privileged');
      if (sc(u).allowPrivilegeEscalation !== false) bad.push('allowPrivilegeEscalation is not false');
      return bad.length === 0 ? [] : [`${u.owner}: ${bad.join(' and ')}`];
    }),
    'no privileges added',
  );
  results['K8-7'] = fail(all.filter((u) => sc(u).readOnlyRootFilesystem !== true).map((u) => `${u.owner}: root filesystem is writable`), 'read-only root filesystems');
  results['K8-8'] = fail(
    workloads.filter((r) => r.kind === 'Deployment' && !(Number(asObj(r.body.spec).replicas) >= 2) && !(asObj(r.body.spec).replicas === undefined && autoscaled.has(`${r.namespace ?? 'default'}/Deployment/${r.name}`))).map((r) => {
      const n = asObj(r.body.spec).replicas;
      return `${label(r)}: ${n === undefined ? 'replicas not set, so one copy' : `replicas is ${str(n)}`}`;
    }),
    'two or more copies',
  );
  const serviceProblems: string[] = [];
  for (const s of services) {
    const spec = asObj(s.body.spec);
    if (str(spec.type) === 'ExternalName') continue; // points at a DNS name, not at pods
    const selector = Object.entries(asObj(spec.selector)).map(([k, v]) => [k, str(v)] as const);
    if (selector.length === 0) {
      serviceProblems.push(`${label(s)}: no selector, so it finds no pods`);
      continue;
    }
    const matches = workloads.filter((d) => {
      const labels = podLabels(d);
      return (d.namespace ?? 'default') === (s.namespace ?? 'default') && selector.every(([k, v]) => labels[k] === v);
    });
    if (matches.length === 0) {
      serviceProblems.push(`${label(s)}: its selector ${selector.map(([k, v]) => `${k}=${v}`).join(',')} matches no workload in its namespace`);
      continue;
    }
    const open = matches.flatMap(containerPorts);
    for (const p of asArr(spec.ports)) {
      const port = asObj(p);
      const target = port.targetPort ?? port.port;
      const ok = typeof target === 'number' ? open.some((o) => o.port === target) : open.some((o) => o.name === str(target));
      if (!ok) serviceProblems.push(`${label(s)}: targetPort ${str(target)} is not a port any matching container opens`);
    }
  }
  results['K8-9'] = fail(serviceProblems, `${services.length} service${services.length === 1 ? '' : 's'} reach their pods`);
  results['K8-10'] = fail(
    resources
      .filter((r) => r.kind !== 'Namespace' && !['ClusterRole', 'ClusterRoleBinding', 'StorageClass', 'PersistentVolume'].includes(r.kind))
      .filter((r) => r.namespace === null || r.namespace === 'default')
      .map((r) => `${label(r)}: ${r.namespace === null ? 'no namespace, so it lands in default' : 'namespace is default'}`),
    'a namespace of its own',
  );
  results['K8-11'] = fail(
    all.flatMap((u) =>
      asArr(u.container.env)
        .map(asObj)
        .filter((e) => SECRET_NAME.test(str(e.name)) && e.value !== undefined && str(e.value) !== '')
        .map((e) => `${u.owner}: ${str(e.name)} has its value written in the file (use a Secret and valueFrom)`),
    ),
    'no secret written into env',
  );

  const podOwners = resources.filter((r) => WORKLOADS.has(r.kind) || ['Pod', 'Job', 'CronJob'].includes(r.kind));
  const spaces = [...new Set(podOwners.map((r) => r.namespace ?? 'default'))].sort();
  results['K8-12'] = fail(
    spaces.flatMap((ns) => {
      const policies = resources.filter((r) => r.kind === 'NetworkPolicy' && (r.namespace ?? 'default') === ns);
      if (policies.some((p) => denyAllProblem(p) === null)) return [];
      if (policies.length === 0) return [`namespace ${ns}: no NetworkPolicy, so every pod can talk to every other`];
      return [`namespace ${ns}: no deny-all policy (${policies.map((p) => `${p.name}: ${denyAllProblem(p)}`).join(', ')})`];
    }),
    spaces.length === 0 ? 'nothing that runs pods, nothing to isolate' : `${spaces.length} namespace${spaces.length === 1 ? '' : 's'} deny all traffic by default`,
  );

  return RULES.map((r) => ({ ...r, ...results[r.id]! }));
}

export function format(findings: Finding[]): string {
  const lines = findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id.padEnd(5)} ${f.title}${f.pass ? '' : `: ${f.detail}`}`);
  const failed = findings.filter((f) => !f.pass).length;
  lines.push('', `${findings.length - failed} of ${findings.length} rules passed${failed === 0 ? '' : `, ${failed} failed`}`);
  return lines.join('\n');
}
