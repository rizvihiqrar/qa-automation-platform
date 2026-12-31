// Seven checks on alert rules, action groups and budgets held as files. Files in, findings out: no Azure account and no network.
import fs from 'node:fs';
import path from 'node:path';

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const REQUIRED_THRESHOLDS = [50, 80, 100];
export const DEFAULT_COST_TAG = 'cost-center';
export const BUDGET_TYPES = ['actual', 'forecasted'];

export const RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'AB-1', title: 'Every resource type in use has at least one alert rule' },
  { id: 'AB-2', title: 'Every alert rule names an action group that exists' },
  { id: 'AB-3', title: 'Every alert rule has a runbook, and the runbook file exists' },
  { id: 'AB-4', title: 'Every action group has a receiver, and each receiver looks valid' },
  { id: 'AB-5', title: 'Budget alerts exist at 50, 80 and 100 percent, each sent to an action group that exists' },
  { id: 'AB-6', title: 'Every resource carries the required cost tag with a value' },
  { id: 'AB-7', title: 'Every dev virtual machine has an auto-shutdown time' },
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const asObj = (v: unknown): Obj => (isObj(v) ? v : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export class ConfigError extends Error {}

export interface Resource { name: string; type: string; environment: string; tags: Record<string, string>; autoShutdown: { time: string; timeZone: string } | null }
export interface AlertRule { id: string; name: string; targetType: string; actionGroup: string; runbook: string; severity: number | null }
export interface Receiver { type: string; target: string }
export interface ActionGroup { name: string; receivers: Receiver[] }
export interface Notification { threshold: number | null; type: string; actionGroup: string }
export interface Budget { name: string; amount: number | null; notifications: Notification[] }
export interface Model {
  requiredTag: string;
  resources: Resource[];
  alertRules: AlertRule[];
  actionGroups: ActionGroup[];
  budgets: Budget[];
}

const FILES = { resources: 'resources.json', alerts: 'alert-rules.json', groups: 'action-groups.json', budgets: 'budgets.json' } as const;

function readJson(dir: string, file: string): Obj {
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, file), 'utf8');
  } catch {
    throw new ConfigError(`cannot read ${file} in ${dir}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new ConfigError(`${file}: not valid JSON (${(e as Error).message})`);
  }
  if (!isObj(raw)) throw new ConfigError(`${file}: the top level must be an object`);
  return raw;
}

function list(raw: Obj, key: string, file: string): unknown[] {
  if (!Array.isArray(raw[key])) throw new ConfigError(`${file}: no ${key} list`);
  return raw[key] as unknown[];
}

export function loadModel(dir: string): Model {
  const res = readJson(dir, FILES.resources);
  const alr = readJson(dir, FILES.alerts);
  const grp = readJson(dir, FILES.groups);
  const bud = readJson(dir, FILES.budgets);
  const resources = list(res, 'resources', FILES.resources).map((r, i): Resource => {
    const o = asObj(r);
    if (str(o.name) === '' || str(o.type) === '') throw new ConfigError(`${FILES.resources}: resource ${i + 1} needs a name and a type`);
    const tags: Record<string, string> = {};
    for (const [k, v] of Object.entries(asObj(o.tags))) tags[k.toLowerCase()] = str(v);
    const a = asObj(o.autoShutdown);
    return { name: str(o.name), type: str(o.type), environment: str(o.environment).toLowerCase(), tags, autoShutdown: isObj(o.autoShutdown) ? { time: str(a.time), timeZone: str(a.timeZone) } : null };
  });
  const alertRules = list(alr, 'alertRules', FILES.alerts).map((r, i): AlertRule => {
    const o = asObj(r);
    return { id: str(o.id) || `#${i + 1}`, name: str(o.name), targetType: str(o.targetType), actionGroup: str(o.actionGroup), runbook: str(o.runbook), severity: typeof o.severity === 'number' ? o.severity : null };
  });
  const actionGroups = list(grp, 'actionGroups', FILES.groups).map((g): ActionGroup => {
    const o = asObj(g);
    return { name: str(o.name), receivers: asArr(o.receivers).map((r) => ({ type: str(asObj(r).type).toLowerCase(), target: str(asObj(r).target) })) };
  });
  const budgets = list(bud, 'budgets', FILES.budgets).map((b): Budget => {
    const o = asObj(b);
    return {
      name: str(o.name),
      amount: typeof o.amount === 'number' ? o.amount : null,
      notifications: asArr(o.notifications).map((n): Notification => {
        const x = asObj(n);
        return { threshold: typeof x.threshold === 'number' ? x.threshold : null, type: str(x.type), actionGroup: str(x.actionGroup) };
      }),
    };
  });
  return { requiredTag: (str(res.requiredTag) || DEFAULT_COST_TAG).toLowerCase(), resources, alertRules, actionGroups, budgets };
}

function fail(list: string[], ok: string): { pass: boolean; detail: string } {
  return list.length === 0 ? { pass: true, detail: ok } : { pass: false, detail: list.join('; ') };
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9][0-9 ()-]{6,}$/;
const CLOCK = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const VM = 'microsoft.compute/virtualmachines';

// runbookExists decides whether a runbook path points at a real file. The checks never read the disk themselves.
export function checkConfig(model: Model, runbookExists: (relative: string) => boolean): Finding[] {
  const results: Record<string, { pass: boolean; detail: string }> = {};
  const groups = new Set(model.actionGroups.map((g) => g.name.toLowerCase()).filter((n) => n !== ''));
  const alertLabel = (a: AlertRule): string => `${a.id} ${a.name || '(no name)'}`;

  const covered = new Set(model.alertRules.map((a) => a.targetType.toLowerCase()));
  const types = [...new Set(model.resources.map((r) => r.type.toLowerCase()))];
  const uncovered = types.filter((t) => !covered.has(t));
  results['AB-1'] = fail(
    uncovered.map((t) => `${model.resources.find((r) => r.type.toLowerCase() === t)!.type} (${model.resources.filter((r) => r.type.toLowerCase() === t).map((r) => r.name).join(', ')}) has no alert rule`),
    `${types.length} resource type${types.length === 1 ? '' : 's'} in use, each with an alert rule`,
  );

  results['AB-2'] = fail(
    model.alertRules.flatMap((a) => (a.actionGroup === '' ? [`${alertLabel(a)} names no action group`] : groups.has(a.actionGroup.toLowerCase()) ? [] : [`${alertLabel(a)} names the action group ${a.actionGroup}, which does not exist`])),
    `${model.alertRules.length} alert rule${model.alertRules.length === 1 ? '' : 's'} reach an action group`,
  );

  results['AB-3'] = fail(
    model.alertRules.flatMap((a) => {
      if (a.runbook === '') return [`${alertLabel(a)} has no runbook`];
      if (/^https?:\/\//i.test(a.runbook)) return []; // a web link is taken as given; a file path is checked below
      return runbookExists(a.runbook) ? [] : [`${alertLabel(a)} points at ${a.runbook}, which is not a file`];
    }),
    `${model.alertRules.length} alert rule${model.alertRules.length === 1 ? '' : 's'} have a runbook that can be opened`,
  );

  const problems: string[] = [];
  const seen = new Set<string>();
  for (const g of model.actionGroups) {
    if (g.name === '') problems.push('an action group has no name');
    else if (seen.has(g.name.toLowerCase())) problems.push(`${g.name} is listed more than once`);
    seen.add(g.name.toLowerCase());
    if (g.receivers.length === 0) problems.push(`${g.name || '(no name)'} has no receiver`);
    for (const r of g.receivers) {
      if (!['email', 'sms', 'voice', 'webhook'].includes(r.type)) {
        problems.push(`${g.name || '(no name)'} has a receiver of the type "${r.type}", which is not supported (email, sms, voice or webhook)`);
        continue;
      }
      const ok = r.type === 'email' ? EMAIL.test(r.target) : r.type === 'sms' || r.type === 'voice' ? PHONE.test(r.target) : /^https:\/\//.test(r.target);
      if (!ok) problems.push(`${g.name || '(no name)'} has ${r.type === 'email' ? 'an email' : `a ${r.type}`} receiver that does not look valid ("${r.target}")`);
    }
  }
  results['AB-4'] = fail(problems, `${model.actionGroups.length} action group${model.actionGroups.length === 1 ? '' : 's'}, each with a valid receiver`);

  const b5: string[] = [];
  if (model.budgets.length === 0) b5.push('no budget is defined');
  for (const b of model.budgets) {
    const have = new Set(b.notifications.filter((n) => BUDGET_TYPES.includes(n.type.toLowerCase())).map((n) => n.threshold));
    const missing = REQUIRED_THRESHOLDS.filter((t) => !have.has(t));
    if (missing.length > 0) b5.push(`${b.name || '(no name)'} has no alert at ${missing.join(', ')} percent`);
    if (b.amount === null || b.amount <= 0) b5.push(`${b.name || '(no name)'} has no amount above zero`);
    for (const n of b.notifications) {
      if (!BUDGET_TYPES.includes(n.type.toLowerCase())) b5.push(`${b.name || '(no name)'} at ${n.threshold ?? '?'} percent has the type "${n.type}", which must be Actual or Forecasted`);
      if (n.actionGroup === '' || !groups.has(n.actionGroup.toLowerCase())) b5.push(`${b.name || '(no name)'} at ${n.threshold ?? '?'} percent names ${n.actionGroup === '' ? 'no action group' : `${n.actionGroup}, which does not exist`}`);
    }
  }
  results['AB-5'] = fail(b5, `${model.budgets.length} budget${model.budgets.length === 1 ? '' : 's'} alert at 50, 80 and 100 percent`);

  results['AB-6'] = fail(
    model.resources.filter((r) => (r.tags[model.requiredTag] ?? '').trim() === '').map((r) => `${r.name} has no ${model.requiredTag} tag value`),
    `${model.resources.length} resource${model.resources.length === 1 ? '' : 's'} carry ${model.requiredTag}`,
  );

  const devVms = model.resources.filter((r) => r.type.toLowerCase() === VM && r.environment === 'dev');
  results['AB-7'] = fail(
    devVms.flatMap((r) => (r.autoShutdown === null ? [`${r.name} has no auto-shutdown`] : !CLOCK.test(r.autoShutdown.time) ? [`${r.name} has the auto-shutdown time "${r.autoShutdown.time}", which is not HH:MM`] : r.autoShutdown.timeZone === '' ? [`${r.name} has an auto-shutdown time but no time zone`] : [])),
    devVms.length === 0 ? 'no dev virtual machines to shut down' : `${devVms.length} dev virtual machine${devVms.length === 1 ? '' : 's'} shut down at night`,
  );

  return RULES.map((r) => ({ ...r, ...results[r.id]! }));
}

export function runbookChecker(dir: string): (relative: string) => boolean {
  return (rel) => {
    const full = path.resolve(dir, rel);
    return !path.relative(dir, full).startsWith('..') && fs.existsSync(full) && fs.statSync(full).isFile();
  };
}

export function format(findings: Finding[]): string {
  const lines = findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id} ${f.title}${f.pass ? '' : `: ${f.detail}`}`);
  const failed = findings.filter((f) => !f.pass).length;
  lines.push('', `${findings.length - failed} of ${findings.length} rules passed${failed === 0 ? '' : `, ${failed} failed`}`);
  return lines.join('\n');
}
