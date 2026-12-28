// compare(oldResponse, newResponse, rules): the pure heart of the tool. No network, no files.
import { matches, parsePattern, type Rules, type Seg } from './rules.ts';

export interface Response {
  status: number;
  /** Header names in lower case. */
  headers: Record<string, string>;
  body: string;
  /** How long the answer took, in milliseconds. */
  ms: number;
}

export type Kind = 'status' | 'header' | 'changed' | 'type' | 'missing' | 'extra' | 'order' | 'body' | 'invalid-json' | 'slower';

export const KINDS: Kind[] = ['status', 'header', 'changed', 'type', 'missing', 'extra', 'order', 'body', 'invalid-json', 'slower'];

export interface Difference {
  kind: Kind;
  where: string;
  old: string;
  new: string;
  note: string;
}

export interface Comparison {
  differences: Difference[];
  /** Differences that a rule said to ignore (ignored fields and headers, tolerance, order-insensitive arrays). */
  noise: number;
}

export const MISSING = '(missing)';
/** Headers that differ on every response for reasons that say nothing about behaviour. */
export const ALWAYS_IGNORED_HEADERS = ['date', 'content-length', 'connection', 'keep-alive', 'transfer-encoding'];
const MAX_MATCH = 2000;
const SHOW = 40;

const compiled = (list: string[]): string[][] => list.map((p) => parsePattern(p)).filter((p): p is string[] => p !== null);

interface Ctx {
  ignore: string[][];
  insensitive: string[][];
  tolerance: number;
  tolerancePaths: Array<[string[], number]>;
  out: Difference[];
  noise: number;
}

const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

export const show = (v: unknown, max = SHOW): string => {
  const s = v === undefined ? MISSING : JSON.stringify(v);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

export function pathText(path: Seg[]): string {
  let s = '$';
  for (const seg of path) {
    if (typeof seg === 'number') s += `[${seg}]`;
    else if (/^[A-Za-z_$][\w$-]*$/.test(seg)) s += `.${seg}`;
    else s += `[${JSON.stringify(seg)}]`;
  }
  return s;
}

const isIgnored = (ctx: Ctx, path: Seg[]): boolean => ctx.ignore.some((p) => matches(p, path, true));

function toleranceFor(ctx: Ctx, path: Seg[]): number {
  // The most specific entry wins (longest pattern; a later one wins a tie), whatever the file order.
  let best = -1;
  let tol = ctx.tolerance;
  for (const [p, t] of ctx.tolerancePaths) {
    if (matches(p, path, true) && p.length >= best) { best = p.length; tol = t; }
  }
  return tol;
}

function sameNumber(a: number, b: number, tol: number): boolean {
  if (a === b) return true;
  // With no tolerance, only exactly equal numbers match (large ids and epoch times differ by 1).
  if (tol === 0) return false;
  // The gap is rounded to 12 significant digits so that 1.3 - 1.2 (0.10000000000000009) meets a tolerance of 0.1.
  return Number(Math.abs(a - b).toPrecision(12)) <= tol;
}

const idList = (arr: unknown[]): string | null => {
  const ids = arr.map((e) => (typeof e === 'object' && e !== null && !Array.isArray(e) && Object.hasOwn(e, 'id') ? (e as Record<string, unknown>)['id'] : undefined));
  return ids.every((i) => typeof i === 'string' || typeof i === 'number') ? `ids ${ids.join(', ')}` : null;
};

const showArray = (arr: unknown[]): string => {
  const ids = idList(arr);
  const s = ids ?? show(arr, 200);
  return s.length > SHOW ? `${s.slice(0, SHOW - 1)}…` : s;
};

function equalUnderRules(ctx: Ctx, a: unknown, b: unknown, path: Seg[]): boolean {
  const sub: Ctx = { ...ctx, out: [], noise: 0 };
  diffValue(sub, a, b, path);
  return sub.out.length === 0;
}

/** Pairs each old element with an equal unused new element. Returns the pairing, or null when too long to try. */
function pair(ctx: Ctx, a: unknown[], b: unknown[], path: Seg[]): { to: number[]; usedNew: boolean[] } | null {
  if (a.length > MAX_MATCH || b.length > MAX_MATCH) return null;
  const to: number[] = a.map(() => -1);
  const usedNew = b.map(() => false);
  // Same position first, so identical lists cost one pass.
  a.forEach((x, i) => {
    if (i < b.length && equalUnderRules(ctx, x, b[i], [...path, i])) { to[i] = i; usedNew[i] = true; }
  });
  a.forEach((x, i) => {
    if (to[i] !== -1) return;
    for (let j = 0; j < b.length; j += 1) {
      if (!usedNew[j] && equalUnderRules(ctx, x, b[j], [...path, i])) { to[i] = j; usedNew[j] = true; return; }
    }
  });
  return { to, usedNew };
}

function diffArray(ctx: Ctx, a: unknown[], b: unknown[], path: Seg[]): void {
  const insensitive = ctx.insensitive.some((p) => matches(p, path, false));
  const aligned = a.length === b.length && a.every((x, i) => equalUnderRules(ctx, x, b[i], [...path, i]));
  if (aligned) return;
  const p = pair(ctx, a, b, path);
  if (p && a.length === b.length && p.to.every((j) => j !== -1)) {
    // Same elements in another order.
    if (insensitive) ctx.noise += 1;
    else ctx.out.push({ kind: 'order', where: pathText(path), old: showArray(a), new: showArray(b), note: 'same items in a different order' });
    return;
  }
  if (insensitive && p) {
    if (p.to.some((j, i) => j !== -1 && j !== i)) ctx.noise += 1;
    const leftOld = a.map((_, i) => i).filter((i) => (p.to[i] as number) === -1);
    const leftNew = b.map((_, j) => j).filter((j) => !p.usedNew[j]);
    const n = Math.min(leftOld.length, leftNew.length);
    for (let k = 0; k < n; k += 1) diffValue(ctx, a[leftOld[k] as number], b[leftNew[k] as number], [...path, leftOld[k] as number]);
    for (const i of leftOld.slice(n)) {
      if (isIgnored(ctx, [...path, i])) ctx.noise += 1;
      else ctx.out.push({ kind: 'missing', where: pathText([...path, i]), old: show(a[i]), new: MISSING, note: 'item missing in new' });
    }
    for (const j of leftNew.slice(n)) {
      if (isIgnored(ctx, [...path, j])) ctx.noise += 1;
      else ctx.out.push({ kind: 'extra', where: pathText([...path, j]), old: MISSING, new: show(b[j]), note: 'item only in new' });
    }
    return;
  }
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) diffValue(ctx, a[i], b[i], [...path, i]);
  for (let i = n; i < a.length; i += 1) {
    if (!isIgnored(ctx, [...path, i])) ctx.out.push({ kind: 'missing', where: pathText([...path, i]), old: show(a[i]), new: MISSING, note: 'item missing in new' });
  }
  for (let i = n; i < b.length; i += 1) {
    if (!isIgnored(ctx, [...path, i])) ctx.out.push({ kind: 'extra', where: pathText([...path, i]), old: MISSING, new: show(b[i]), note: 'item only in new' });
  }
}

function diffObject(ctx: Ctx, a: Record<string, unknown>, b: Record<string, unknown>, path: Seg[]): void {
  const keys = [...Object.keys(a), ...Object.keys(b).filter((k) => !Object.hasOwn(a, k))];
  for (const key of keys) {
    const child = [...path, key];
    const inA = Object.hasOwn(a, key);
    const inB = Object.hasOwn(b, key);
    if (isIgnored(ctx, child)) {
      if (!inA || !inB || !equalUnderRules({ ...ctx, ignore: [] }, a[key], b[key], child)) ctx.noise += 1;
      continue;
    }
    if (inA && inB) diffValue(ctx, a[key], b[key], child);
    else if (inA) ctx.out.push({ kind: 'missing', where: pathText(child), old: show(a[key]), new: MISSING, note: 'field missing in new' });
    else ctx.out.push({ kind: 'extra', where: pathText(child), old: MISSING, new: show(b[key]), note: 'field only in new' });
  }
}

function diffValue(ctx: Ctx, a: unknown, b: unknown, path: Seg[]): void {
  if (isIgnored(ctx, path)) {
    if (!equalUnderRules({ ...ctx, ignore: [] }, a, b, path)) ctx.noise += 1;
    return;
  }
  const ta = typeOf(a);
  const tb = typeOf(b);
  if (ta !== tb) {
    ctx.out.push({ kind: 'type', where: pathText(path), old: show(a), new: show(b), note: `type changed from ${ta} to ${tb}` });
    return;
  }
  if (ta === 'array') return diffArray(ctx, a as unknown[], b as unknown[], path);
  if (ta === 'object') return diffObject(ctx, a as Record<string, unknown>, b as Record<string, unknown>, path);
  if (ta === 'number') {
    const x = a as number;
    const y = b as number;
    if (x === y) return;
    if (sameNumber(x, y, toleranceFor(ctx, path))) { ctx.noise += 1; return; }
    ctx.out.push({ kind: 'changed', where: pathText(path), old: show(x), new: show(y), note: `number changed by ${+(y - x).toPrecision(6)}` });
    return;
  }
  if (a !== b) ctx.out.push({ kind: 'changed', where: pathText(path), old: show(a), new: show(b), note: `${ta} changed` });
}

const parseJson = (text: string): { ok: true; value: unknown } | { ok: false } => {
  if (text.trim() === '') return { ok: false };
  try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false }; }
};

const clip = (s: string): string => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > SHOW ? `${one.slice(0, SHOW - 1)}…` : one === '' ? '(empty)' : one;
};

export function compare(oldRes: Response, newRes: Response, rules: Rules): Comparison {
  const ctx: Ctx = {
    ignore: compiled(rules.ignoreFields),
    insensitive: compiled(rules.orderInsensitiveArrays),
    tolerance: rules.tolerance,
    tolerancePaths: rules.tolerancePaths.map(([p, t]) => [parsePattern(p) ?? [], t]),
    out: [],
    noise: 0,
  };

  if (oldRes.status !== newRes.status) {
    ctx.out.push({ kind: 'status', where: 'status', old: String(oldRes.status), new: String(newRes.status), note: 'status code changed' });
  }

  const skip = new Set([...ALWAYS_IGNORED_HEADERS, ...rules.ignoreHeaders.map((h) => h.toLowerCase())]);
  const names = [...Object.keys(oldRes.headers), ...Object.keys(newRes.headers).filter((h) => !Object.hasOwn(oldRes.headers, h))];
  for (const name of names) {
    const lower = name.toLowerCase();
    const inOld = Object.hasOwn(oldRes.headers, name);
    const inNew = Object.hasOwn(newRes.headers, name);
    const same = inOld && inNew && oldRes.headers[name] === newRes.headers[name];
    if (same) continue;
    if (ALWAYS_IGNORED_HEADERS.includes(lower)) continue;
    if (skip.has(lower)) { ctx.noise += 1; continue; }
    const o = inOld ? (oldRes.headers[name] as string) : MISSING;
    const n = inNew ? (newRes.headers[name] as string) : MISSING;
    ctx.out.push({ kind: 'header', where: `header ${lower}`, old: clip(o), new: clip(n), note: !inNew ? 'header missing in new' : !inOld ? 'header only in new' : 'header value changed' });
  }

  const po = parseJson(oldRes.body);
  const pn = parseJson(newRes.body);
  if (po.ok && pn.ok) diffValue(ctx, po.value, pn.value, []);
  else if (!po.ok && !pn.ok) {
    if (oldRes.body !== newRes.body) ctx.out.push({ kind: 'body', where: 'body', old: clip(oldRes.body), new: clip(newRes.body), note: 'text differs' });
  } else if ((po.ok ? newRes.body : oldRes.body).trim() === '') {
    ctx.out.push({ kind: 'body', where: 'body', old: clip(oldRes.body), new: clip(newRes.body), note: po.ok ? 'new body is empty' : 'old body is empty' });
  } else {
    ctx.out.push({ kind: 'invalid-json', where: 'body', old: clip(oldRes.body), new: clip(newRes.body), note: po.ok ? 'new body is not valid JSON' : 'old body is not valid JSON' });
  }

  const slower = newRes.ms - oldRes.ms;
  const byMs = rules.maxSlowerMs !== null && slower > rules.maxSlowerMs;
  const byRatio = rules.maxSlowerRatio !== null && newRes.ms > Math.max(oldRes.ms, 1) * rules.maxSlowerRatio;
  if (byMs || byRatio) {
    const limits = [byMs ? `limit ${rules.maxSlowerMs} ms` : '', byRatio ? `limit ${rules.maxSlowerRatio}x` : ''].filter(Boolean).join(' or ');
    ctx.out.push({ kind: 'slower', where: 'time', old: `${Math.round(oldRes.ms)} ms`, new: `${Math.round(newRes.ms)} ms`, note: `new is ${Math.round(slower)} ms slower (${limits})` });
  }

  return { differences: ctx.out, noise: ctx.noise };
}
