// Seven checks on a Prometheus and Grafana setup, run on the files and on the metric names the service really exports.
import { parse } from 'yaml';

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const MIN_FOR_SECONDS = 10;

export const RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'MP-1', title: `Every alert waits at least ${MIN_FOR_SECONDS} seconds before it fires` },
  { id: 'MP-2', title: 'Every alert has a severity of page or ticket' },
  { id: 'MP-3', title: 'Every alert has a summary and a runbook' },
  { id: 'MP-4', title: 'Every metric an alert uses is one the service exports' },
  { id: 'MP-5', title: 'Every dashboard panel has a title, a unit and a query on a metric the service exports' },
  { id: 'MP-6', title: 'Alerts use a job that is scraped, and the scrape finds the service and its metrics path' },
  { id: 'MP-7', title: 'Alert names are unique and written in CamelCase' },
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const asObj = (v: unknown): Obj => (isObj(v) ? v : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export class MonitorError extends Error {}

export function parseYaml(text: string, what: string): Obj {
  try {
    return asObj(parse(text));
  } catch {
    throw new MonitorError(`${what} is not valid YAML`);
  }
}
export function parseDashboard(text: string): Obj {
  try {
    return asObj(JSON.parse(text));
  } catch {
    throw new MonitorError('the dashboard is not valid JSON');
  }
}

// The names a /metrics page exports. A histogram "x" also exports x_bucket, x_sum and x_count.
export function exportedMetrics(text: string): Set<string> {
  const names = new Set<string>();
  for (const line of text.split('\n')) {
    const type = /^# TYPE (\S+) (\S+)/.exec(line);
    if (type) {
      names.add(type[1]!);
      if (type[2] === 'histogram') for (const s of ['_bucket', '_sum', '_count']) names.add(type[1]! + s);
      if (type[2] === 'summary') for (const s of ['_sum', '_count']) names.add(type[1]! + s);
    }
  }
  return names;
}

const WORDS = new Set(['and', 'or', 'unless', 'by', 'without', 'on', 'ignoring', 'group_left', 'group_right', 'bool', 'offset', 'inf', 'nan']);

// The metric names in a PromQL expression: identifiers that are not functions, keywords, labels, numbers or text.
export function metricsInExpr(expr: string): string[] {
  const text = expr
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\boffset\s+-?(?:\d+[a-z]+)+/gi, ' ')
    .replace(/\$\{?\w+\}?/g, ' ')
    .replace(/\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/gi, ' ')
    .replace(/\b(by|without|on|ignoring|group_left|group_right)\s*\([^)]*\)/gi, ' ');
  const out: string[] = [];
  for (const m of text.matchAll(/[A-Za-z_:][A-Za-z0-9_:]*(?!\w)/g)) {
    const after = text.slice(m.index! + m[0].length).trimStart();
    if (after.startsWith('(')) continue; // a function name
    if (WORDS.has(m[0].toLowerCase())) continue;
    if (/^\d/.test(m[0])) continue;
    out.push(m[0]);
  }
  return [...new Set(out)];
}

const BUILT_IN = new Set(['up']);

export function seconds(d: unknown): number {
  // A Prometheus duration may chain units, such as 1m30s or 2h30m.
  const text = str(d).trim();
  if (!/^(\d+(ms|s|m|h|d|w|y))+$/.test(text)) return 0;
  const unit = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400, w: 604800, y: 31536000 } as Record<string, number>;
  let total = 0;
  for (const m of text.matchAll(/(\d+)(ms|s|m|h|d|w|y)/g)) total += Number(m[1]) * unit[m[2]!]!;
  return total;
}

interface Alert {
  name: string;
  expr: string;
  forSec: number;
  labels: Obj;
  annotations: Obj;
}
function alertsOf(rules: Obj): Alert[] {
  const out: Alert[] = [];
  for (const g of asArr(rules.groups)) {
    for (const r of asArr(asObj(g).rules)) {
      const o = asObj(r);
      if (o.alert === undefined) continue;
      out.push({ name: str(o.alert), expr: str(o.expr), forSec: seconds(o.for), labels: asObj(o.labels), annotations: asObj(o.annotations) });
    }
  }
  return out;
}

interface Panel {
  title: string;
  unit: string;
  exprs: string[];
}
function panelsOf(dashboard: Obj): Panel[] {
  const out: Panel[] = [];
  const walk = (list: unknown[]): void => {
    for (const p of list) {
      const o = asObj(p);
      if (o.type === 'row') {
        walk(asArr(o.panels));
        continue;
      }
      out.push({ title: str(o.title), unit: str(asObj(asObj(o.fieldConfig).defaults).unit), exprs: asArr(o.targets).map((t) => str(asObj(t).expr)).filter((e) => e !== '') });
    }
  };
  walk(asArr(dashboard.panels));
  return out;
}

export interface Inputs {
  alerts: Obj;
  prometheus: Obj;
  dashboard: Obj;
  exported: Set<string>;
  service: { host: string; port: number; path: string };
}

function pass(list: string[], ok: string): { pass: boolean; detail: string } {
  return list.length === 0 ? { pass: true, detail: ok } : { pass: false, detail: list.join('; ') };
}

export function checkMonitoring(i: Inputs): Finding[] {
  const alerts = alertsOf(i.alerts);
  const panels = panelsOf(i.dashboard);
  const r: Record<string, { pass: boolean; detail: string }> = {};
  const known = (m: string): boolean => i.exported.has(m) || BUILT_IN.has(m);

  r['MP-1'] = pass(alerts.filter((a) => a.forSec < MIN_FOR_SECONDS).map((a) => `${a.name}: waits ${a.forSec === 0 ? 'no time' : `${a.forSec} seconds`}, so one bad scrape fires it`), `${alerts.length} alerts wait`);
  r['MP-2'] = pass(alerts.filter((a) => !['page', 'ticket'].includes(str(a.labels.severity))).map((a) => `${a.name}: severity is ${str(a.labels.severity) === '' ? 'missing' : str(a.labels.severity)}`), 'every alert says who gets woken');
  r['MP-3'] = pass(
    alerts.flatMap((a) => ['summary', 'runbook'].filter((k) => str(a.annotations[k]).trim() === '').map((k) => `${a.name}: no ${k}`)),
    'summaries and runbooks everywhere',
  );
  r['MP-4'] = pass(
    alerts.flatMap((a) => metricsInExpr(a.expr).filter((m) => !known(m)).map((m) => `${a.name} uses ${m}, which the service does not export, so it can never fire`)),
    'every alert metric exists',
  );
  r['MP-5'] = pass(
    panels.flatMap((p, n) => {
      const at = p.title === '' ? `panel ${n + 1}` : `panel ${p.title}`;
      const bad: string[] = [];
      if (p.title === '') bad.push(`${at}: no title`);
      if (p.unit === '') bad.push(`${at}: no unit`);
      if (p.exprs.length === 0) bad.push(`${at}: no query`);
      for (const e of p.exprs) for (const m of metricsInExpr(e)) if (!known(m)) bad.push(`${at}: ${m} is not exported, so the panel stays empty`);
      return bad;
    }),
    `${panels.length} panels complete`,
  );
  const jobs = asArr(i.prometheus.scrape_configs).map(asObj);
  const jobNames = new Set(jobs.map((j) => str(j.job_name)));
  const t6: string[] = [];
  for (const a of alerts) for (const m of a.expr.matchAll(/\bjob\s*(=~|=)\s*"([^"]+)"/g)) if (!(m[1] === '=~' ? [...jobNames].some((n) => new RegExp(`^(?:${m[2]})$`).test(n)) : jobNames.has(m[2]!))) t6.push(`${a.name}: job "${m[2]}" is not a scrape job (${[...jobNames].join(', ') || 'none'})`);
  const wanted = `${i.service.host}:${i.service.port}`;
  const targets = jobs.flatMap((j) => asArr(j.static_configs).flatMap((s) => asArr(asObj(s).targets).map(str)));
  if (!targets.includes(wanted)) t6.push(`no scrape target is ${wanted} (found ${targets.join(', ') || 'none'})`);
  for (const j of jobs) if ((str(j.metrics_path) || '/metrics') !== i.service.path) t6.push(`job ${str(j.job_name)} scrapes ${str(j.metrics_path) || '/metrics'}, the service answers on ${i.service.path}`);
  r['MP-6'] = pass(t6, `scrapes ${wanted}${i.service.path}`);
  const seen = new Map<string, number>();
  for (const a of alerts) seen.set(a.name, (seen.get(a.name) ?? 0) + 1);
  r['MP-7'] = pass(
    [...[...seen].filter(([, n]) => n > 1).map(([k, n]) => `${k} appears ${n} times`), ...alerts.filter((a) => !/^[A-Z][A-Za-z0-9]*$/.test(a.name)).map((a) => `${a.name} is not CamelCase`)],
    `${alerts.length} unique names`,
  );
  return RULES.map((x) => ({ ...x, ...r[x.id]! }));
}

export function format(findings: Finding[]): string {
  const lines = findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id}  ${f.title}${f.pass ? '' : `: ${f.detail}`}`);
  const failed = findings.filter((f) => !f.pass).length;
  lines.push('', `${findings.length - failed} of ${findings.length} rules passed${failed === 0 ? '' : `, ${failed} failed`}`);
  return lines.join('\n');
}
