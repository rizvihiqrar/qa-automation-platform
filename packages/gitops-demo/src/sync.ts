import fs from 'node:fs';
import path from 'node:path';
import { parseAllDocuments } from 'yaml';

export const MANAGED_LABEL = 'gitops-demo/managed';
// The kinds the demo reads from the cluster. Anything else in Git is still applied, but never compared.
export const KINDS = ['Namespace', 'ConfigMap', 'Service', 'Deployment'] as const;

export class SyncError extends Error {}

type Obj = Record<string, unknown>;
export interface K8sObject extends Obj {
  apiVersion: string;
  kind: string;
  metadata: { name: string; namespace?: string; labels?: Record<string, string> } & Obj;
}

export interface Finding {
  type: 'missing' | 'changed' | 'extra';
  object: string; // Kind/name
  namespace?: string;
  detail: string;
}

export interface Rule {
  id: string;
  title: string;
}

export interface RuleResult extends Rule {
  pass: boolean;
  detail: string;
}

export const RULES: Rule[] = [
  { id: 'GD-1', title: 'Everything in Git exists in the cluster' },
  { id: 'GD-2', title: 'Nothing in the cluster differs from Git' },
  { id: 'GD-3', title: 'Nothing the demo manages is missing from Git' },
  { id: 'GD-4', title: 'Every Deployment has all its copies ready' },
  { id: 'GD-5', title: 'Git holds no Secret objects' },
  { id: 'GD-6', title: 'Every image in Git has a pinned tag' },
];

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const nameOf = (o: K8sObject): string => `${o.kind}/${o.metadata.name}`;

// ── Reading Git ─────────────────────────────────────────────────────────────

function* yamlFiles(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* yamlFiles(p);
    else if (/\.ya?ml$/.test(e.name)) yield p;
  }
}

export function parseObjects(text: string, source: string): K8sObject[] {
  const out: K8sObject[] = [];
  for (const doc of parseAllDocuments(text)) {
    if (doc.errors.length > 0) throw new SyncError(`${source}: ${doc.errors[0]!.message}`);
    const o = doc.toJS() as unknown;
    if (o === null || o === undefined) continue;
    if (!isObj(o) || typeof o.kind !== 'string' || typeof o.apiVersion !== 'string' || !isObj(o.metadata) || typeof o.metadata.name !== 'string') {
      throw new SyncError(`${source}: every document needs apiVersion, kind and metadata.name`);
    }
    out.push(o as K8sObject);
  }
  return out;
}

export function readGit(dir: string): K8sObject[] {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new SyncError(`${dir} is not a folder`);
  const out: K8sObject[] = [];
  for (const f of yamlFiles(dir)) out.push(...parseObjects(fs.readFileSync(f, 'utf8'), path.relative(dir, f)));
  if (out.length === 0) throw new SyncError(`${dir} holds no Kubernetes objects`);
  const seen = new Set<string>();
  for (const o of out) {
    const k = `${nameOf(o)}@${o.metadata.namespace ?? ''}`;
    if (seen.has(k)) throw new SyncError(`${nameOf(o)} is defined twice in ${dir}`);
    seen.add(k);
  }
  return out;
}

// The namespaces Git writes into: the ones objects name, and the ones it creates.
export function namespacesOf(desired: K8sObject[]): string[] {
  const set = new Set<string>();
  for (const o of desired) {
    if (o.kind === 'Namespace') set.add(o.metadata.name);
    else if (o.metadata.namespace !== undefined) set.add(o.metadata.namespace);
  }
  return [...set].sort();
}

// ── Comparing ───────────────────────────────────────────────────────────────

const show = (v: unknown): string => (typeof v === 'string' ? `"${v}"` : JSON.stringify(v));

// Every field Git states must be in the cluster with the same value. Fields only the cluster has
// (defaults, status, ids) are ignored, but an extra named item in a list (an env var, a container) is drift.
function differences(desired: unknown, live: unknown, at: string): string[] {
  if (isObj(desired)) {
    if (!isObj(live)) return [`${at}: is ${show(live)}, Git says an object`];
    return Object.entries(desired).flatMap(([k, v]) => (k in live ? differences(v, live[k], at === '' ? k : `${at}.${k}`) : [`${at === '' ? k : `${at}.${k}`}: is missing, Git says ${show(v)}`]));
  }
  if (Array.isArray(desired)) {
    if (!Array.isArray(live)) return [`${at}: is ${show(live)}, Git says a list`];
    const named = desired.every((d) => isObj(d) && typeof d.name === 'string');
    if (!named) return JSON.stringify(desired) === JSON.stringify(live) ? [] : [`${at}: is ${show(live)}, Git says ${show(desired)}`];
    const out: string[] = [];
    for (const d of desired as Obj[]) {
      const l = live.find((x) => isObj(x) && x.name === d.name);
      out.push(...(l === undefined ? [`${at}[${String(d.name)}]: is missing, Git lists it`] : differences(d, l, `${at}[${String(d.name)}]`)));
    }
    for (const l of live) if (isObj(l) && !desired.some((d) => (d as Obj).name === l.name)) out.push(`${at}[${String(l.name)}]: is in the cluster, Git does not list it`);
    return out;
  }
  // The cluster returns some numbers as text (cpu: 1 comes back as "1"), so a number and the same text are equal.
  if ((typeof desired === 'number' && typeof live === 'string') || (typeof desired === 'string' && typeof live === 'number')) return String(desired) === String(live) ? [] : [`${at}: is ${show(live)}, Git says ${show(desired)}`];
  return desired === live ? [] : [`${at}: is ${show(live)}, Git says ${show(desired)}`];
}

export function compare(desired: K8sObject[], live: K8sObject[]): Finding[] {
  const findings: Finding[] = [];
  const liveBy = new Map(live.map((o) => [`${nameOf(o)}@${o.metadata.namespace ?? ''}`, o]));
  const want = new Set<string>();
  for (const d of desired) {
    if (!(KINDS as readonly string[]).includes(d.kind)) continue;
    const k = `${nameOf(d)}@${d.metadata.namespace ?? ''}`;
    want.add(k);
    const l = liveBy.get(k);
    if (l === undefined) {
      findings.push({ type: 'missing', object: nameOf(d), detail: `${nameOf(d)} is in Git but not in the cluster` });
      continue;
    }
    const { status: _s, ...rest } = d as Obj;
    for (const diff of differences(rest, l, '')) findings.push({ type: 'changed', object: nameOf(d), detail: `${nameOf(d)} ${diff}` });
  }
  for (const [k, l] of liveBy) {
    if (want.has(k)) continue;
    if (l.metadata.labels?.[MANAGED_LABEL] === 'true') findings.push({ type: 'extra', object: nameOf(l), namespace: l.metadata.namespace, detail: `${nameOf(l)} is in the cluster, marked as managed, but not in Git` });
  }
  return findings;
}

export function unready(live: K8sObject[]): string[] {
  const out: string[] = [];
  for (const o of live) {
    if (o.kind !== 'Deployment') continue;
    const spec = isObj(o.spec) ? o.spec : {};
    const status = isObj(o.status) ? o.status : {};
    const want = typeof spec.replicas === 'number' ? spec.replicas : 1;
    const ready = typeof status.readyReplicas === 'number' ? status.readyReplicas : 0;
    if (ready !== want || (typeof status.replicas === 'number' && status.replicas !== want)) out.push(`${nameOf(o)} has ${ready} of ${want} copies ready`);
  }
  return out;
}

export function images(desired: K8sObject[]): string[] {
  const out: string[] = [];
  for (const o of desired) {
    if (o.kind !== 'Deployment') continue;
    const podSpec = (((o.spec as Obj | undefined)?.template as Obj | undefined)?.spec ?? {}) as Obj;
    for (const list of [podSpec.containers, podSpec.initContainers]) {
      if (Array.isArray(list)) for (const c of list) if (isObj(c) && typeof c.image === 'string') out.push(`${nameOf(o)} ${String(c.name)}: ${c.image}`);
    }
  }
  return out;
}

export function checkSync(desired: K8sObject[], live: K8sObject[]): RuleResult[] {
  const findings = compare(desired, live);
  const by = (t: Finding['type']): string[] => findings.filter((f) => f.type === t).map((f) => f.detail);
  const secrets = desired.filter((o) => o.kind === 'Secret').map((o) => `${nameOf(o)} is stored in Git`);
  const loose = images(desired).filter((i) => {
    const ref = i.slice(i.indexOf(': ') + 2);
    if (ref.includes('@sha256:')) return false;
    const tag = /:([^/:]+)$/.exec(ref)?.[1];
    return tag === undefined || tag === 'latest';
  }).map((i) => `${i} has no pinned tag`);
  const details: string[][] = [by('missing'), by('changed'), by('extra'), unready(live), secrets, loose];
  return RULES.map((r, n) => ({ ...r, pass: details[n]!.length === 0, detail: details[n]!.join('; ') }));
}

export const isSynced = (results: RuleResult[]): boolean => results.slice(0, 3).every((r) => r.pass);
export const isHealthy = (results: RuleResult[]): boolean => results[3]!.pass;

export function format(results: RuleResult[], app: string): string {
  const lines = results.map((r) => (r.pass ? `PASS ${r.id}  ${r.title}` : `FAIL ${r.id}  ${r.title}: ${r.detail}`));
  const passed = results.filter((r) => r.pass).length;
  lines.push('', passed === results.length ? `${passed} of ${results.length} rules passed` : `${passed} of ${results.length} rules passed, ${results.length - passed} failed`);
  lines.push(`Application ${app}: ${isSynced(results) ? 'Synced' : 'OutOfSync'}, ${isHealthy(results) ? 'Healthy' : 'Degraded'}`);
  return `${lines.join('\n')}\n`;
}
