// Check 1 (A408): tokens, latency and cost of an AI feature, worked out from a recorded call log and compared with a budget.
import { InputError, arr, num, obj, onlyKeys, str, whole } from './common.ts';
import type { Obj } from './common.ts';

export interface Call { id: string; feature: string; model: string; tokens_in: number; tokens_out: number; latency_ms: number; ok: boolean }
export interface Limits {
  max_p95_latency_ms?: number;
  max_tokens_out_per_call?: number;
  max_avg_cost_per_call_microdollars?: number;
  max_monthly_cost_dollars?: number;
  max_error_rate_percent?: number;
}
export interface Budget {
  pricing: Record<string, { in_per_million: number; out_per_million: number }>;
  calls_per_day: Record<string, number>;
  limits: Record<string, Limits>;
  max_increase_percent?: number;
}
export interface FeatureStats {
  feature: string; calls: number; errors: number; error_rate_percent: number;
  tokens_in: number; tokens_out: number; max_tokens_out: number;
  p50_latency_ms: number; p95_latency_ms: number;
  avg_cost_microdollars: number; total_cost_microdollars: number; monthly_cost_dollars: number;
}
export interface Breach { feature: string; rule: string; actual: number; limit: number; ids: string[] }
export interface UsageReport { features: FeatureStats[]; breaches: Breach[]; passed: boolean }

const LIMIT_KEYS = ['max_p95_latency_ms', 'max_tokens_out_per_call', 'max_avg_cost_per_call_microdollars', 'max_monthly_cost_dollars', 'max_error_rate_percent'];

export function parseCalls(raw: unknown, where = 'calls file'): Call[] {
  const top = obj(raw, where);
  onlyKeys(top, ['calls'], where);
  const seen = new Set<string>();
  const calls = arr(top.calls, `${where}.calls`).map((c, i) => {
    const w = `${where}.calls[${i}]`;
    const o = obj(c, w);
    onlyKeys(o, ['id', 'feature', 'model', 'tokens_in', 'tokens_out', 'latency_ms', 'ok'], w);
    if (typeof o.ok !== 'boolean') throw new InputError(`${w}.ok must be true or false`);
    const id = str(o.id, `${w}.id`);
    if (seen.has(id)) throw new InputError(`${where}: call id ${id} appears twice`);
    seen.add(id);
    return { id, feature: str(o.feature, `${w}.feature`), model: str(o.model, `${w}.model`), tokens_in: whole(o.tokens_in, `${w}.tokens_in`), tokens_out: whole(o.tokens_out, `${w}.tokens_out`), latency_ms: whole(o.latency_ms, `${w}.latency_ms`), ok: o.ok };
  });
  if (calls.length === 0) throw new InputError(`${where} has no calls`);
  return calls;
}

export function parseBudget(raw: unknown): Budget {
  const top = obj(raw, 'budget');
  onlyKeys(top, ['pricing', 'calls_per_day', 'limits', 'max_increase_percent'], 'budget');
  const pricing: Budget['pricing'] = {};
  for (const [m, p] of Object.entries(obj(top.pricing, 'budget.pricing'))) {
    const o = obj(p, `budget.pricing.${m}`);
    onlyKeys(o, ['in_per_million', 'out_per_million'], `budget.pricing.${m}`);
    pricing[m] = { in_per_million: num(o.in_per_million, `pricing.${m}.in_per_million`), out_per_million: num(o.out_per_million, `pricing.${m}.out_per_million`) };
  }
  const calls_per_day: Budget['calls_per_day'] = {};
  for (const [f, n] of Object.entries(obj(top.calls_per_day, 'budget.calls_per_day'))) calls_per_day[f] = whole(n, `calls_per_day.${f}`);
  const limits: Budget['limits'] = {};
  for (const [f, l] of Object.entries(obj(top.limits, 'budget.limits'))) {
    const o: Obj = obj(l, `budget.limits.${f}`);
    onlyKeys(o, LIMIT_KEYS, `budget.limits.${f}`);
    const out: Limits = {};
    for (const k of LIMIT_KEYS) if (o[k] !== undefined) (out as Record<string, number>)[k] = num(o[k], `limits.${f}.${k}`);
    limits[f] = out;
  }
  const b: Budget = { pricing, calls_per_day, limits };
  if (top.max_increase_percent !== undefined) b.max_increase_percent = num(top.max_increase_percent, 'budget.max_increase_percent');
  return b;
}

// Nearest-rank percentile: the smallest value that at least p percent of the calls are at or under.
export function percentile(sorted: number[], p: number): number {
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

// A token costs the price per million tokens in microdollars, so the sums are whole numbers.
export function callCost(c: Call, budget: Budget): number {
  const p = Object.hasOwn(budget.pricing, c.model) ? budget.pricing[c.model] : undefined;
  if (!p) throw new InputError(`No price for model ${c.model} (call ${c.id}). Add it to pricing.`);
  return Math.round(c.tokens_in * p.in_per_million + c.tokens_out * p.out_per_million);
}

export function featureStats(calls: Call[], budget: Budget): FeatureStats[] {
  const names = [...new Set(calls.map((c) => c.feature))];
  return names.map((feature) => {
    const own = calls.filter((c) => c.feature === feature);
    // A name is looked up as an own key only, so a feature or model called toString or constructor is never found on Object.prototype.
    const perDay = Object.hasOwn(budget.calls_per_day, feature) ? budget.calls_per_day[feature] : undefined;
    if (perDay === undefined) throw new InputError(`calls_per_day has no entry for feature ${feature}`);
    const latencies = own.map((c) => c.latency_ms).sort((a, b) => a - b);
    const total = own.reduce((s, c) => s + callCost(c, budget), 0);
    const avg = Math.round(total / own.length);
    const errors = own.filter((c) => !c.ok).length;
    return {
      feature, calls: own.length, errors, error_rate_percent: Math.round((errors / own.length) * 1000) / 10,
      tokens_in: own.reduce((s, c) => s + c.tokens_in, 0), tokens_out: own.reduce((s, c) => s + c.tokens_out, 0),
      max_tokens_out: Math.max(...own.map((c) => c.tokens_out)),
      p50_latency_ms: percentile(latencies, 50), p95_latency_ms: percentile(latencies, 95),
      avg_cost_microdollars: avg, total_cost_microdollars: total,
      monthly_cost_dollars: Math.round(((avg * perDay * 30) / 1e6) * 100) / 100,
    };
  });
}

export function checkUsage(calls: Call[], budget: Budget, baseline?: Call[]): UsageReport {
  const features = featureStats(calls, budget);
  const breaches: Breach[] = [];
  for (const s of features) {
    const lim = Object.hasOwn(budget.limits, s.feature) ? budget.limits[s.feature] : undefined;
    if (!lim) throw new InputError(`limits has no entry for feature ${s.feature}`);
    const own = calls.filter((c) => c.feature === s.feature);
    const over = (rule: string, actual: number, limit: number, ids: string[] = []) => breaches.push({ feature: s.feature, rule, actual, limit, ids });
    if (lim.max_p95_latency_ms !== undefined && s.p95_latency_ms > lim.max_p95_latency_ms) over('p95 latency (ms)', s.p95_latency_ms, lim.max_p95_latency_ms, own.filter((c) => c.latency_ms > lim.max_p95_latency_ms!).map((c) => c.id));
    if (lim.max_tokens_out_per_call !== undefined && s.max_tokens_out > lim.max_tokens_out_per_call) over('tokens out in one call', s.max_tokens_out, lim.max_tokens_out_per_call, own.filter((c) => c.tokens_out > lim.max_tokens_out_per_call!).map((c) => c.id));
    if (lim.max_avg_cost_per_call_microdollars !== undefined && s.avg_cost_microdollars > lim.max_avg_cost_per_call_microdollars) over('average cost per call (microdollars)', s.avg_cost_microdollars, lim.max_avg_cost_per_call_microdollars);
    if (lim.max_monthly_cost_dollars !== undefined && s.monthly_cost_dollars > lim.max_monthly_cost_dollars) over('projected monthly cost ($)', s.monthly_cost_dollars, lim.max_monthly_cost_dollars);
    if (lim.max_error_rate_percent !== undefined && s.error_rate_percent > lim.max_error_rate_percent) over('error rate (%)', s.error_rate_percent, lim.max_error_rate_percent, own.filter((c) => !c.ok).map((c) => c.id));
  }
  for (const f of Object.keys(budget.limits)) if (!features.some((s) => s.feature === f)) throw new InputError(`limits names feature ${f}, which has no calls`);
  if (baseline) {
    const max = budget.max_increase_percent;
    if (max === undefined) throw new InputError('A baseline needs max_increase_percent in the budget');
    const before = featureStats(baseline, budget);
    for (const s of features) {
      const b = before.find((x) => x.feature === s.feature);
      if (!b) throw new InputError(`The baseline has no calls for feature ${s.feature}`);
      for (const [rule, now, was] of [['p95 latency rise (%)', s.p95_latency_ms, b.p95_latency_ms], ['average cost per call rise (%)', s.avg_cost_microdollars, b.avg_cost_microdollars]] as const) {
        if (was === 0 && now === 0) continue;
        if (was === 0) { breaches.push({ feature: s.feature, rule: `${rule.replace(' rise (%)', '')} rose from 0`, actual: now, limit: 0, ids: [] }); continue; }
        const rise = Math.round(((now - was) / was) * 1000) / 10;
        if (rise > max) breaches.push({ feature: s.feature, rule, actual: rise, limit: max, ids: [] });
      }
    }
  }
  return { features, breaches, passed: breaches.length === 0 };
}
