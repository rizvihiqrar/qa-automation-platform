import fs from 'node:fs';
import { InputError, type Config, type CustomGate, type Gates, type Stage } from './types.ts';

const GATE_KEYS = ['maxErrorRate', 'maxSlowShare', 'maxP95Ms', 'minRequests', 'holdMargin', 'custom'];
const CONFIG_KEYS = ['service', 'release', 'defaults', 'stages'];
const STAGE_KEYS = ['name', 'percent', 'gates'];
const METRIC = /^[A-Za-z][A-Za-z0-9_]*$/;

type RawGates = Partial<Record<'maxErrorRate' | 'maxSlowShare' | 'maxP95Ms', number | null>> & { minRequests?: number; holdMargin?: number; custom?: CustomGate[] };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function unknownKeys(obj: Record<string, unknown>, allowed: string[], where: string, problems: string[]): void {
  for (const key of Object.keys(obj)) if (!allowed.includes(key)) problems.push(`${where}: unknown key "${key}". Known keys: ${allowed.join(', ')}.`);
}

function readGates(raw: unknown, where: string, problems: string[]): RawGates {
  const out: RawGates = {};
  if (raw === undefined) return out;
  if (!isObject(raw)) {
    problems.push(`${where}: must be an object.`);
    return out;
  }
  unknownKeys(raw, GATE_KEYS, where, problems);
  for (const key of ['maxErrorRate', 'maxSlowShare'] as const) {
    const v = raw[key];
    if (v === undefined) continue;
    if (v === null) out[key] = null;
    else if (isNumber(v) && v >= 0 && v <= 1) out[key] = v;
    else problems.push(`${where}.${key}: must be a number from 0 to 1 (0.02 means 2%), or null to switch it off.`);
  }
  const p95 = raw.maxP95Ms;
  if (p95 !== undefined) {
    if (p95 === null) out.maxP95Ms = null;
    else if (isNumber(p95) && p95 >= 0) out.maxP95Ms = p95;
    else problems.push(`${where}.maxP95Ms: must be a number of milliseconds, 0 or more, or null.`);
  }
  const min = raw.minRequests;
  if (min !== undefined) {
    if (isNumber(min) && Number.isInteger(min) && min >= 1) out.minRequests = min;
    else problems.push(`${where}.minRequests: must be a whole number, 1 or more.`);
  }
  const margin = raw.holdMargin;
  if (margin !== undefined) {
    if (isNumber(margin) && margin >= 0 && margin < 1) out.holdMargin = margin;
    else problems.push(`${where}.holdMargin: must be a number from 0 up to, not including, 1.`);
  }
  const custom = raw.custom;
  if (custom !== undefined) {
    if (!Array.isArray(custom)) problems.push(`${where}.custom: must be a list of { "metric", "max" }.`);
    else {
      const list: CustomGate[] = [];
      custom.forEach((c: unknown, i: number) => {
        const w = `${where}.custom[${i}]`;
        if (!isObject(c)) return void problems.push(`${w}: must be an object with "metric" and "max".`);
        unknownKeys(c, ['metric', 'max'], w, problems);
        const okMetric = typeof c.metric === 'string' && METRIC.test(c.metric);
        const okMax = isNumber(c.max) && c.max >= 0;
        if (!okMetric) problems.push(`${w}.metric: must be a name of letters, digits and underscores, starting with a letter.`);
        if (!okMax) problems.push(`${w}.max: must be a number, 0 or more.`);
        if (okMetric && okMax) list.push({ metric: c.metric as string, max: c.max as number });
      });
      out.custom = list;
    }
  }
  return out;
}

/** Checks a rollout config (already parsed from JSON). Every problem is listed at once. `defaultsOverride` is merged over the file's defaults. */
export function parseConfig(raw: unknown, defaultsOverride?: unknown): Config {
  const problems: string[] = [];
  if (!isObject(raw)) throw new InputError(['The rollout config must be a JSON object.']);
  unknownKeys(raw, CONFIG_KEYS, 'config', problems);
  const service = raw.service;
  const release = raw.release;
  if (typeof service !== 'string' || service.trim() === '') problems.push('config.service: must be a name.');
  if (typeof release !== 'string' || release.trim() === '') problems.push('config.release: must be a version or name.');
  const fileDefaults = readGates(raw.defaults, 'config.defaults', problems);
  const overrideDefaults = readGates(defaultsOverride, 'defaults override', problems);

  const stages: Stage[] = [];
  if (!Array.isArray(raw.stages) || raw.stages.length === 0) problems.push('config.stages: must be a list with at least one stage.');
  else {
    const names = new Set<string>();
    let previous = 0;
    raw.stages.forEach((s: unknown, i: number) => {
      const where = `config.stages[${i}]`;
      if (!isObject(s)) return void problems.push(`${where}: must be an object with "percent".`);
      unknownKeys(s, STAGE_KEYS, where, problems);
      const percent = s.percent;
      let ok = true;
      if (!isNumber(percent) || percent <= 0 || percent > 100) {
        problems.push(`${where}.percent: must be a number above 0 and at most 100.`);
        ok = false;
      } else if (percent <= previous) {
        problems.push(`${where}.percent: ${percent} is not above the stage before it (${previous}). Stages must go up in order.`);
        ok = false;
      }
      const name = s.name === undefined ? `${String(percent)}%` : s.name;
      if (typeof name !== 'string' || name.trim() === '') {
        problems.push(`${where}.name: must be a non-empty text.`);
        ok = false;
      } else if (names.has(name)) {
        problems.push(`${where}.name: "${name}" is used twice.`);
        ok = false;
      } else names.add(name);
      const own = readGates(s.gates, `${where}.gates`, problems);
      if (isNumber(percent)) previous = percent;
      if (!ok) return;
      const merged: RawGates = { ...fileDefaults, ...own, ...overrideDefaults };
      const minRequests = merged.minRequests;
      if (minRequests === undefined) return void problems.push(`${where}: no minRequests, set it in gates or in defaults.`);
      const gates: Gates = {
        maxErrorRate: merged.maxErrorRate ?? null,
        maxSlowShare: merged.maxSlowShare ?? null,
        maxP95Ms: merged.maxP95Ms ?? null,
        minRequests,
        holdMargin: merged.holdMargin ?? 0,
        custom: merged.custom ?? [],
      };
      if (gates.maxErrorRate === null && gates.maxSlowShare === null && gates.maxP95Ms === null && gates.custom.length === 0) {
        return void problems.push(`${where}: has no gate. Set at least one of maxErrorRate, maxSlowShare, maxP95Ms or custom.`);
      }
      stages.push({ name: name as string, percent: percent as number, gates });
    });
    const last = raw.stages[raw.stages.length - 1] as unknown;
    if (isObject(last) && isNumber(last.percent) && last.percent !== 100) problems.push('config.stages: the last stage must be 100, the whole of the traffic.');
  }
  if (problems.length > 0) throw new InputError(problems);
  return { service: service as string, release: release as string, stages };
}

export function readJson(file: string, what: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new InputError([`Cannot read the ${what} file ${file}.`]);
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new InputError([`The ${what} file ${file} is not valid JSON: ${(e as Error).message}`]);
  }
}

export function loadConfig(file: string): Config {
  return parseConfig(readJson(file, 'config'));
}
