import { makeRng } from './rng.ts';
import { InputError, type Config, type Observation } from './types.ts';

export interface StageProfile {
  errorRate: number;
  slowRate: number;
  p95Ms: number;
  /** Multiplies the traffic of the stage, 0.4 means 40% of the usual requests. */
  volumeFactor: number;
  extras: Record<string, number>;
}

export interface Profile {
  /** Requests a stage would see at 100% of the traffic. */
  baseRequests: number;
  defaults: StageProfile;
  stages: Record<string, Partial<StageProfile>>;
}

const BASE: StageProfile = { errorRate: 0.003, slowRate: 0.01, p95Ms: 400, volumeFactor: 1, extras: {} };
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const KEYS = ['errorRate', 'slowRate', 'p95Ms', 'volumeFactor', 'extras'];

function readStageProfile(raw: unknown, where: string, problems: string[]): Partial<StageProfile> {
  const out: Partial<StageProfile> = {};
  if (raw === undefined) return out;
  if (!isObject(raw)) {
    problems.push(`${where}: must be an object.`);
    return out;
  }
  for (const k of Object.keys(raw)) if (!KEYS.includes(k)) problems.push(`${where}: unknown key "${k}". Known keys: ${KEYS.join(', ')}.`);
  for (const k of ['errorRate', 'slowRate'] as const) {
    const v = raw[k];
    if (v === undefined) continue;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) out[k] = v;
    else problems.push(`${where}.${k}: must be a number from 0 to 1.`);
  }
  for (const k of ['p95Ms', 'volumeFactor'] as const) {
    const v = raw[k];
    if (v === undefined) continue;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
    else problems.push(`${where}.${k}: must be a number, 0 or more.`);
  }
  if (raw.extras !== undefined) {
    if (!isObject(raw.extras)) problems.push(`${where}.extras: must be an object of metric names to numbers.`);
    else {
      const extras: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw.extras)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && /^[A-Za-z][A-Za-z0-9_]*$/.test(k)) extras[k] = v;
        else problems.push(`${where}.extras.${k}: must be a number, 0 or more, under a plain metric name.`);
      }
      out.extras = extras;
    }
  }
  return out;
}

export function parseProfile(raw: unknown, config: Config): Profile {
  const problems: string[] = [];
  if (!isObject(raw)) throw new InputError(['The simulation must be an object with "baseRequests".']);
  for (const k of Object.keys(raw)) if (!['baseRequests', 'defaults', 'stages'].includes(k)) problems.push(`simulate: unknown key "${k}".`);
  const base = raw.baseRequests;
  if (typeof base !== 'number' || !Number.isInteger(base) || base < 1 || base > 1_000_000) problems.push('simulate.baseRequests: must be a whole number from 1 to 1000000.');
  const defaults = { ...BASE, ...readStageProfile(raw.defaults, 'simulate.defaults', problems) };
  const stages: Record<string, Partial<StageProfile>> = {};
  if (raw.stages !== undefined) {
    if (!isObject(raw.stages)) problems.push('simulate.stages: must be an object of stage names to settings.');
    else {
      const names = new Set(config.stages.map((s) => s.name));
      for (const [name, p] of Object.entries(raw.stages)) {
        if (!names.has(name)) problems.push(`simulate.stages: "${name}" is not a stage of the config.`);
        else stages[name] = readStageProfile(p, `simulate.stages.${name}`, problems);
      }
    }
  }
  if (problems.length > 0) throw new InputError(problems);
  return { baseRequests: base as number, defaults, stages };
}

/** Makes one observation per stage for a made-up release. The same seed always gives the same numbers. */
export function simulate(config: Config, profile: Profile, seed: number): Observation[] {
  const rng = makeRng(seed);
  return config.stages.map((stage) => {
    const p: StageProfile = { ...profile.defaults, ...profile.stages[stage.name] };
    const requests = Math.round((profile.baseRequests * stage.percent) / 100 * p.volumeFactor);
    let errors = 0;
    let slow = 0;
    for (let i = 0; i < requests; i += 1) {
      if (rng.next() < p.errorRate) errors += 1;
      if (rng.next() < p.slowRate) slow += 1;
    }
    const p95Ms = Math.round(p.p95Ms * (0.95 + 0.1 * rng.next()));
    return { stage: stage.name, requests, errors, slow, p95Ms, extras: { ...p.extras } };
  });
}
