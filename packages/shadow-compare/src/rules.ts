// The rules file: what to ignore, what counts as the same, and how slow is too slow.
// JSON only. Anything unknown is refused with every problem listed, so a typo is never a silent no-op.
import fs from 'node:fs';

export type Seg = string | number;

export interface Rules {
  ignoreFields: string[];
  ignoreHeaders: string[];
  orderInsensitiveArrays: string[];
  /** Absolute tolerance used when no path in `tolerancePaths` matches. */
  tolerance: number;
  tolerancePaths: Array<[string, number]>;
  maxSlowerMs: number | null;
  maxSlowerRatio: number | null;
  sampleRate: number;
}

export class RulesError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super(`Rules problem:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'RulesError';
    this.problems = problems;
  }
}

export const defaultRules = (): Rules => ({
  ignoreFields: [],
  ignoreHeaders: [],
  orderInsensitiveArrays: [],
  tolerance: 0,
  tolerancePaths: [],
  maxSlowerMs: null,
  maxSlowerRatio: null,
  sampleRate: 1,
});

const KEYS = ['ignoreFields', 'ignoreHeaders', 'orderInsensitiveArrays', 'numberTolerance', 'maxSlowerMs', 'maxSlowerRatio', 'sampleRate'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `$.items[*].id` becomes ['items', '*', 'id']. Returns null when the pattern is not a valid path. */
export function parsePattern(pattern: string): string[] | null {
  if (!pattern.startsWith('$')) return null;
  const segs: string[] = [];
  const re = /\.([^.[\]]+)|\[(\*|\d+)\]/y;
  let pos = 1;
  while (pos < pattern.length) {
    re.lastIndex = pos;
    const m = re.exec(pattern);
    if (!m) return null;
    segs.push((m[1] ?? m[2]) as string);
    pos = re.lastIndex;
  }
  return segs;
}

/** True when the pattern covers the path. With `prefix`, a pattern also covers everything below it. */
export function matches(pattern: string[], path: Seg[], prefix: boolean): boolean {
  if (prefix ? path.length < pattern.length : path.length !== pattern.length) return false;
  return pattern.every((p, i) => p === '*' || p === String(path[i]));
}

const stringList = (v: unknown, key: string, problems: string[], paths: boolean): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) { problems.push(`"${key}" must be a list of ${paths ? 'paths' : 'header names'}.`); return []; }
  const out: string[] = [];
  v.forEach((item, i) => {
    if (typeof item !== 'string' || item.trim() === '') problems.push(`"${key}" item ${i + 1} must be a non-empty string.`);
    else if (paths && parsePattern(item) === null) problems.push(`"${key}" item ${i + 1} ("${item}") is not a path: start with $ and use .name, [0] or [*].`);
    else out.push(paths ? item : item.trim().toLowerCase());
  });
  return out;
};

const positive = (v: unknown, key: string, problems: string[], allowZero: boolean): number | null => {
  if (v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || (!allowZero && v === 0)) {
    problems.push(`"${key}" must be a ${allowZero ? 'number of 0 or more' : 'number above 0'}.`);
    return null;
  }
  return v;
};

export function parseRules(raw: unknown): Rules {
  const problems: string[] = [];
  const rules = defaultRules();
  if (!isObject(raw)) throw new RulesError(['The rules file must hold one JSON object.']);
  for (const key of Object.keys(raw)) {
    if (!KEYS.includes(key)) problems.push(`Unknown rule "${key}". Known rules: ${KEYS.join(', ')}.`);
  }
  const get = (k: string): unknown => (Object.hasOwn(raw, k) ? raw[k] : undefined);
  rules.ignoreFields = stringList(get('ignoreFields'), 'ignoreFields', problems, true);
  rules.ignoreHeaders = stringList(get('ignoreHeaders'), 'ignoreHeaders', problems, false);
  rules.orderInsensitiveArrays = stringList(get('orderInsensitiveArrays'), 'orderInsensitiveArrays', problems, true);

  const tol = get('numberTolerance');
  if (tol !== undefined) {
    if (typeof tol === 'number') {
      if (!Number.isFinite(tol) || tol < 0) problems.push('"numberTolerance" must be 0 or more.');
      else rules.tolerance = tol;
    } else if (isObject(tol)) {
      for (const [k, v] of Object.entries(tol)) {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) { problems.push(`"numberTolerance" for "${k}" must be 0 or more.`); continue; }
        if (k === 'default') rules.tolerance = v;
        else if (parsePattern(k) === null) problems.push(`"numberTolerance" key "${k}" is not a path (or "default").`);
        else rules.tolerancePaths.push([k, v]);
      }
    } else problems.push('"numberTolerance" must be a number or an object of path to number.');
  }
  rules.maxSlowerMs = positive(get('maxSlowerMs'), 'maxSlowerMs', problems, true);
  rules.maxSlowerRatio = positive(get('maxSlowerRatio'), 'maxSlowerRatio', problems, false);
  if (rules.maxSlowerRatio !== null && rules.maxSlowerRatio < 1) {
    problems.push('"maxSlowerRatio" must be 1 or more (2 means twice as slow).');
    rules.maxSlowerRatio = null;
  }
  const rate = get('sampleRate');
  if (rate !== undefined) {
    if (typeof rate !== 'number' || !(rate > 0 && rate <= 1)) problems.push('"sampleRate" must be above 0 and at most 1.');
    else rules.sampleRate = rate;
  }
  if (problems.length > 0) throw new RulesError(problems);
  return rules;
}

export function loadRules(file: string): Rules {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new RulesError([`Cannot read the rules file ${file}.`]); }
  try { return parseRules(JSON.parse(text.replace(/^\uFEFF/, ''))); } catch (err) {
    if (err instanceof RulesError) throw err;
    throw new RulesError([`The rules file ${file} is not valid JSON.`]);
  }
}
