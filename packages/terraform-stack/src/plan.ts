// Eight policy rules on a Terraform plan. The plan is the JSON from "terraform show -json": no Terraform needed to read it.
import { parse } from 'yaml';

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const CREATE_BUDGET = 10;

export const RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'TF-1', title: 'Every provider has a version constraint' },
  { id: 'TF-2', title: 'The plan deletes or replaces nothing and finds nothing changed outside Terraform' },
  { id: 'TF-3', title: 'Compose files pin the image and bind ports to 127.0.0.1' },
  { id: 'TF-4', title: 'Compose services have a health check, a memory limit, a read-only disk and a user that is not root' },
  { id: 'TF-5', title: 'Secrets live in sensitive files with owner-only permission, and nothing else is open to all' },
  { id: 'TF-6', title: 'A variable named like a secret has no default and is marked sensitive' },
  { id: 'TF-7', title: 'Every environment gets the same set of resources' },
  { id: 'TF-8', title: `The plan creates at most ${CREATE_BUDGET} resources` },
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const asObj = (v: unknown): Obj => (isObj(v) ? v : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export class PlanError extends Error {}

interface Planned {
  address: string;
  type: string;
  name: string;
  index: string | null;
  values: Obj;
}

function plannedResources(plan: Obj): Planned[] {
  const out: Planned[] = [];
  const walk = (mod: Obj): void => {
    for (const r of asArr(mod.resources)) {
      const o = asObj(r);
      out.push({ address: str(o.address), type: str(o.type), name: str(o.name), index: o.index === undefined ? null : str(o.index), values: asObj(o.values) });
    }
    for (const child of asArr(mod.child_modules)) walk(asObj(child));
  };
  walk(asObj(asObj(plan.planned_values).root_module));
  return out;
}

export function parsePlan(text: string): Obj {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new PlanError('the plan is not valid JSON (use terraform show -json PLANFILE)');
  }
  if (!isObj(data) || !('planned_values' in data) || !('configuration' in data)) throw new PlanError('this is not a plan from terraform show -json (no planned_values or configuration)');
  return data;
}

export function imageProblem(image: string): string | null {
  if (image === '') return 'no image';
  if (image.includes('@sha256:')) return null;
  const colon = image.indexOf(':', image.lastIndexOf('/') + 1);
  if (colon < 0) return `${image} has no tag`;
  const tag = image.slice(colon + 1);
  return tag === '' || tag.toLowerCase() === 'latest' ? `${image} uses the latest tag` : null;
}

const SECRET_NAME = /(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY)/i;

// "0644" as a number. Anything that is not octal digits counts as fully open, so a typo cannot pass.
export function permission(v: unknown): number {
  const s = str(v);
  return /^[0-7]{3,4}$/.test(s) ? parseInt(s, 8) : 0o777;
}

function pass(list: string[], ok: string): { pass: boolean; detail: string } {
  return list.length === 0 ? { pass: true, detail: ok } : { pass: false, detail: list.join('; ') };
}

// Short form "127.0.0.1:18080:8080" or long form {target, published, host_ip}. Returns a description when the port is
// not bound to a loopback address, else null. Loopback is 127.0.0.1, [::1] and localhost.
const LOOPBACK = /^(127\.0\.0\.1|\[::1\]|localhost)$/;
export function portOpenToAll(p: unknown): string | null {
  if (isObj(p)) {
    const ip = str(p.host_ip);
    return LOOPBACK.test(ip) ? null : `${ip === '' ? '' : `${ip}:`}${str(p.published)}:${str(p.target)}`;
  }
  const port = str(p);
  // The address is everything before the last two colon-separated numbers: "127.0.0.1:18080:8080", "[::1]:18080:8080".
  const m = /^(.+):[^:]*:[^:]*$/.exec(port);
  return m !== null && LOOPBACK.test(m[1]!) ? null : port;
}

interface Compose {
  where: string;
  services: Array<[string, Obj]>;
}
function composeFiles(res: Planned[], problems: string[]): Compose[] {
  const out: Compose[] = [];
  for (const r of res.filter((x) => x.type === 'local_file' && /docker-compose\.ya?ml$/.test(str(x.values.filename)))) {
    let doc: unknown;
    try {
      doc = parse(str(r.values.content));
    } catch {
      problems.push(`${r.address}: the compose content is not valid YAML`);
      continue;
    }
    out.push({ where: r.address, services: Object.entries(asObj(asObj(doc).services)).map(([k, v]) => [k, asObj(v)]) });
  }
  return out;
}

// A compose "environment" is either a map or a list of KEY=value strings.
function environmentEntries(env: unknown): Array<[string, string]> {
  if (Array.isArray(env)) return env.map((e) => str(e)).map((e) => [e.split('=')[0]!, e.includes('=') ? e.slice(e.indexOf('=') + 1) : ''] as [string, string]);
  return Object.entries(asObj(env)).map(([k, v]) => [k, str(v)] as [string, string]);
}

export function checkPlan(plan: Obj): Finding[] {
  const res = plannedResources(plan);
  const changes = asArr(plan.resource_changes).map(asObj);
  const config = asObj(plan.configuration);
  const results: Record<string, { pass: boolean; detail: string }> = {};

  results['TF-1'] = pass(
    Object.entries(asObj(config.provider_config))
      .filter(([, v]) => str(asObj(v).version_constraint) === '')
      .map(([k]) => `provider ${k} has no version constraint`),
    `${Object.keys(asObj(config.provider_config)).length} providers constrained`,
  );
  const drift = asArr(plan.resource_drift)
    .map(asObj)
    .filter((c) => asArr(asObj(c.change).actions).some((a) => a === 'delete' || a === 'update'))
    .map((c) => `${str(c.address)} was changed outside Terraform`);
  results['TF-2'] = pass(
    [...drift, ...changes.filter((c) => asArr(asObj(c.change).actions).includes('delete')).map((c) => {
      const actions = asArr(asObj(c.change).actions);
      return `${str(c.address)} would be ${actions.includes('create') ? 'replaced' : 'deleted'}`;
    })],
    'nothing is deleted, replaced or changed outside Terraform',
  );

  const t5: string[] = [];
  const composeProblems: string[] = [];
  const composes = composeFiles(res, composeProblems);
  const t3 = [...composeProblems];
  const t4: string[] = [];
  for (const c of composes) {
    for (const [name, svc] of c.services) {
      const at = `${c.where} service ${name}`;
      const ip = imageProblem(str(svc.image));
      if (ip) t3.push(`${at}: ${ip}`);
      for (const p of asArr(svc.ports)) {
        const open = portOpenToAll(p);
        if (open !== null) t3.push(`${at}: port ${open} is open on every network interface`);
      }
      for (const [key, value] of environmentEntries(svc.environment)) if (SECRET_NAME.test(key) && value !== '') t5.push(`${c.where} service ${name}: environment ${key} has its value written in the compose file; use env_file`);
      if (!isObj(svc.healthcheck)) t4.push(`${at}: no healthcheck`);
      if (str(svc.mem_limit) === '') t4.push(`${at}: no mem_limit`);
      if (svc.read_only !== true) t4.push(`${at}: read_only is not true`);
      const user = str(svc.user);
      if (user === '' || user === '0' || user === 'root' || user.startsWith('0:') || user.startsWith('root:')) t4.push(`${at}: runs as root`);
    }
  }
  const nothing = composes.length === 0 ? ' (no compose file in this plan, so nothing to check)' : '';
  results['TF-3'] = pass(t3, `${composes.length} compose file${composes.length === 1 ? '' : 's'} bind to 127.0.0.1 with a pinned image${nothing}`);
  results['TF-4'] = pass(t4, `${composes.length} compose file${composes.length === 1 ? '' : 's'} complete${nothing}`);

  for (const r of res.filter((x) => x.type === 'local_file')) {
    if (permission(r.values.file_permission) & ~0o644) t5.push(`${r.address}: permission ${str(r.values.file_permission)} is open to more than the owner can write`);
    if (/(^|\n)\s*(-\s*)?["']?[A-Za-z0-9_]*(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY)[A-Za-z0-9_]*["']?\s*[=:]\s*\S/i.test(str(r.values.content))) t5.push(`${r.address}: holds a secret; use local_sensitive_file`);
  }
  for (const r of res.filter((x) => x.type === 'local_sensitive_file')) {
    if (permission(r.values.file_permission) & 0o077) t5.push(`${r.address}: permission ${str(r.values.file_permission)} lets others read a secret`);
  }
  results['TF-5'] = pass(t5, 'secret files are owner-only and plain files carry no secret');

  const vars = asObj(asObj(config.root_module).variables);
  results['TF-6'] = pass(
    Object.entries(vars)
      .filter(([k]) => SECRET_NAME.test(k))
      .flatMap(([k, v]) => {
        const o = asObj(v);
        const bad: string[] = [];
        if (o.default !== undefined) bad.push('has a default');
        if (o.sensitive !== true) bad.push('is not sensitive');
        return bad.length === 0 ? [] : [`variable ${k} ${bad.join(' and ')}`];
      }),
    'no secret variables, or all are sensitive with no default',
  );

  const byIndex = new Map<string, string[]>();
  for (const r of res) if (r.index !== null) (byIndex.get(r.index) ?? byIndex.set(r.index, []).get(r.index)!).push(`${r.type}.${r.name}`);
  const shapes = new Map([...byIndex].map(([k, v]) => [k, [...v].sort().join(', ')]));
  const distinct = [...new Set(shapes.values())];
  const t7: string[] = [];
  if (distinct.length > 1) {
    const common = distinct.map((s) => ({ s, n: [...shapes.values()].filter((x) => x === s).length })).sort((a, b) => b.n - a.n)[0]!.s;
    for (const [k, s] of shapes) if (s !== common) t7.push(`environment ${k} has ${s}, the others have ${common}`);
  }
  results['TF-7'] = pass(t7, `${byIndex.size} environment${byIndex.size === 1 ? '' : 's'}, one shape${byIndex.size === 0 ? ' (no environments in this plan, so nothing to check)' : ''}`);

  const creates = changes.filter((c) => asArr(asObj(c.change).actions).includes('create')).length;
  results['TF-8'] = creates > CREATE_BUDGET ? { pass: false, detail: `${creates} resources would be created, over the budget of ${CREATE_BUDGET}` } : { pass: true, detail: `${creates} of ${CREATE_BUDGET} creates` };

  return RULES.map((r) => ({ ...r, ...results[r.id]! }));
}

export function format(findings: Finding[]): string {
  const lines = findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id}  ${f.title}${f.pass ? '' : `: ${f.detail}`}`);
  const failed = findings.filter((f) => !f.pass).length;
  lines.push('', `${findings.length - failed} of ${findings.length} rules passed${failed === 0 ? '' : `, ${failed} failed`}`);
  return lines.join('\n');
}
