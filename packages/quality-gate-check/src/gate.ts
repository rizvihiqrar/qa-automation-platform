// A quality gate for new code, in two layers. Nine conditions say what a pull request must meet (the gate). Nine policy checks
// say the gate itself has not been loosened. A runner then reads a saved scanner report and judges it against the gate.
// Files in, findings out: no SonarCloud account, no network and no clock.

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export type Op = 'LT' | 'GT';

export interface Condition {
  id: string;
  metric: string;
  op: Op;
  error: number;
}

// The proposal: the strictest limits the gate may have. A gate may be stricter than this, never looser.
// LT: the gate fails when the value is below "error". GT: it fails when the value is above "error".
export const FLOORS: ReadonlyArray<Condition & { title: string }> = [
  { id: 'QG-1', metric: 'new_coverage', op: 'LT', error: 80, title: 'Coverage on new code is at least 80 percent' },
  { id: 'QG-2', metric: 'new_duplicated_lines_density', op: 'GT', error: 3, title: 'Duplicated lines on new code are at most 3 percent' },
  { id: 'QG-3', metric: 'new_blocker_violations', op: 'GT', error: 0, title: 'No new blocker issues' },
  { id: 'QG-4', metric: 'new_critical_violations', op: 'GT', error: 0, title: 'No new critical issues' },
  { id: 'QG-5', metric: 'new_violations', op: 'GT', error: 3, title: 'At most 3 new issues in total' },
  { id: 'QG-6', metric: 'new_security_hotspots_reviewed', op: 'LT', error: 100, title: 'Every new security hotspot is reviewed' },
  { id: 'QG-7', metric: 'new_reliability_rating', op: 'GT', error: 1, title: 'Reliability rating on new code is A' },
  { id: 'QG-8', metric: 'new_security_rating', op: 'GT', error: 1, title: 'Security rating on new code is A' },
  { id: 'QG-9', metric: 'new_maintainability_rating', op: 'GT', error: 1, title: 'Maintainability rating on new code is A' },
];

export class GateFileError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function parseJson(text: string, source: string): Obj {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new GateFileError(`${source}: not valid JSON (${(e as Error).message})`);
  }
  if (!isObj(raw)) throw new GateFileError(`${source}: the top level must be an object`);
  return raw;
}

export function parseGate(text: string, source = 'gate'): Condition[] {
  const raw = parseJson(text, source);
  if (!Array.isArray(raw.conditions)) throw new GateFileError(`${source}: no conditions list`);
  return raw.conditions.map((c, i): Condition => {
    const o = isObj(c) ? c : {};
    const op = str(o.op).toUpperCase();
    if (str(o.metric) === '') throw new GateFileError(`${source}: condition ${i + 1} needs a metric`);
    if (op !== 'LT' && op !== 'GT') throw new GateFileError(`${source}: condition ${i + 1} (${str(o.metric)}) needs op LT or GT`);
    if (typeof o.error !== 'number' || !Number.isFinite(o.error)) throw new GateFileError(`${source}: condition ${i + 1} (${str(o.metric)}) needs a number as its error limit`);
    return { id: str(o.id) || `#${i + 1}`, metric: str(o.metric), op, error: o.error };
  });
}

// Reads the measures answer SonarCloud gives (api/measures/component): each measure carries the value for new code in
// period.value, or a plain value for the whole project. A simple { "measures": { "new_coverage": 84.6 } } map is read too.
export function parseReport(text: string, source = 'report'): Map<string, number> {
  const raw = parseJson(text, source);
  const out = new Map<string, number>();
  const take = (metric: string, value: unknown): void => {
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
    if (metric !== '' && Number.isFinite(n)) out.set(metric, n);
  };
  const component = isObj(raw.component) ? raw.component : null;
  if (component !== null && Array.isArray(component.measures)) {
    for (const m of component.measures) {
      if (!isObj(m)) continue;
      take(str(m.metric), isObj(m.period) ? m.period.value : m.value);
    }
  } else if (isObj(raw.measures)) {
    for (const [k, v] of Object.entries(raw.measures)) take(k, v);
  } else throw new GateFileError(`${source}: no component.measures list and no measures map`);
  return out;
}

// Is the gate as strict as the proposal? One finding per proposed condition, GP-1 to GP-9.
export function checkGate(conditions: Condition[]): Finding[] {
  return FLOORS.map((floor, i) => {
    const id = `GP-${i + 1}`;
    const found = conditions.filter((c) => c.metric === floor.metric);
    const base = { id, title: `The gate holds: ${floor.title}` };
    if (found.length === 0) return { ...base, pass: false, detail: `no condition on ${floor.metric}` };
    const bad = found.filter((c) => c.op !== floor.op);
    if (bad.length > 0) return { ...base, pass: false, detail: `${floor.metric} is checked the wrong way round (${bad[0]!.op}, it should be ${floor.op})` };
    // Every condition on the metric counts, so a loose one cannot hide behind a strict one: the strictest limit is what matters.
    const strictest = floor.op === 'LT' ? Math.max(...found.map((c) => c.error)) : Math.min(...found.map((c) => c.error));
    const looser = floor.op === 'LT' ? strictest < floor.error : strictest > floor.error;
    return looser
      ? { ...base, pass: false, detail: `${floor.metric} fails the gate ${floor.op === 'LT' ? 'below' : 'above'} ${strictest}, but the limit is ${floor.error}` }
      : { ...base, pass: true, detail: `${floor.metric} ${floor.op === 'LT' ? 'below' : 'above'} ${strictest}` };
  });
}

export function format(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

// Judges a report against the gate's own conditions. A metric the report does not have is a failure, not a pass.
export function evaluate(conditions: Condition[], measures: Map<string, number>): Finding[] {
  return conditions.map((c) => {
    const floor = FLOORS.find((f) => f.metric === c.metric);
    const title = floor?.title ?? `${c.metric} ${c.op === 'LT' ? 'at least' : 'at most'} ${c.error}`;
    const value = measures.get(c.metric);
    if (value === undefined) return { id: c.id, title, pass: false, detail: `${c.metric} is not in the report` };
    const broken = c.op === 'LT' ? value < c.error : value > c.error;
    return { id: c.id, title, pass: !broken, detail: `${c.metric} is ${format(value)} (${c.op === 'LT' ? 'fails below' : 'fails above'} ${format(c.error)})` };
  });
}

export function render(findings: Finding[]): string {
  const lines = findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id} ${f.title}${f.pass ? '' : `: ${f.detail}`}`);
  const failed = findings.filter((f) => !f.pass).length;
  lines.push('', `${findings.length - failed} of ${findings.length} checks passed${failed === 0 ? '' : `, ${failed} failed`}`);
  return lines.join('\n');
}
