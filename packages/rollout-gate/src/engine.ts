import { checkAgainstConfig } from './observations.ts';
import type { CheckStatus, Config, Decision, Evaluation, GateCheck, Observation, Outcome, Rollback, RolloutResult, Stage, StageResult } from './types.ts';

/** Rounds to 12 significant digits, so 7 of 100 equals a limit of 0.07 whatever the floating point says. */
export const round12 = (x: number): number => Number(x.toPrecision(12));

/** A share as text without trailing noise: 0.02 is "2%", 0.021 is "2.1%". */
export const pct = (x: number): string => `${String(Number((x * 100).toPrecision(6)))}%`;

export function judge(observed: number, limit: number, margin: number): CheckStatus {
  const o = round12(observed);
  const l = round12(limit);
  if (o > l) return 'breach';
  if (margin > 0 && o > round12(l * (1 - margin))) return 'borderline';
  return 'pass';
}

function check(gate: string, label: string, observed: number | null, limit: number, margin: number, show: (n: number) => string, detail: string): GateCheck {
  if (observed === null) return { gate, observed: null, limit, status: 'no-data', text: `${label} was not reported, so the limit ${show(limit)} cannot be checked` };
  const status = judge(observed, limit, margin);
  const text =
    status === 'breach'
      ? `${label} ${show(observed)} is above the limit ${show(limit)}${detail}`
      : status === 'borderline'
        ? `${label} ${show(observed)} is within ${pct(margin)} of the limit ${show(limit)}${detail}`
        : `${label} ${show(observed)} is within the limit ${show(limit)}${detail}`;
  return { gate, observed, limit, status, text };
}

const ms = (n: number): string => `${String(Number(n.toPrecision(6)))} ms`;
const num = (n: number): string => String(Number(n.toPrecision(6)));

/** Decides one stage from what was seen. The order: too little data holds, any breach rolls back, a borderline value holds, otherwise continue. */
export function evaluateStage(stage: Stage, observation: Observation | null): Evaluation {
  const g = stage.gates;
  if (observation === null) return { decision: 'HOLD', reason: `no observations for ${stage.name} yet`, checks: [] };
  if (observation.requests < g.minRequests) {
    return { decision: 'HOLD', reason: `only ${observation.requests} requests so far, ${g.minRequests} are needed before a decision`, checks: [] };
  }
  const n = observation.requests;
  const checks: GateCheck[] = [];
  if (g.maxErrorRate !== null) checks.push(check('maxErrorRate', 'error rate', observation.errors / n, g.maxErrorRate, g.holdMargin, pct, ` (${observation.errors} of ${n} requests)`));
  if (g.maxSlowShare !== null) checks.push(check('maxSlowShare', 'slow-request share', observation.slow / n, g.maxSlowShare, g.holdMargin, pct, ` (${observation.slow} of ${n} requests)`));
  if (g.maxP95Ms !== null) checks.push(check('maxP95Ms', 'p95', observation.p95Ms, g.maxP95Ms, g.holdMargin, ms, ''));
  for (const c of g.custom) {
    const seen = Object.hasOwn(observation.extras, c.metric) ? (observation.extras[c.metric] as number) : null;
    checks.push(check(`custom:${c.metric}`, c.metric, seen, c.max, g.holdMargin, num, ''));
  }
  const breaches = checks.filter((c) => c.status === 'breach');
  if (breaches.length > 0) {
    const more = breaches.length > 1 ? ` (${breaches.length - 1} more gate${breaches.length > 2 ? 's' : ''} also breached)` : '';
    return { decision: 'ROLLBACK', reason: `${(breaches[0] as GateCheck).text}${more}`, checks };
  }
  const waiting = checks.find((c) => c.status === 'no-data');
  if (waiting) return { decision: 'HOLD', reason: waiting.text, checks };
  const edge = checks.find((c) => c.status === 'borderline');
  if (edge) return { decision: 'HOLD', reason: `borderline: ${edge.text}`, checks };
  return { decision: 'CONTINUE', reason: `all ${checks.length} gate${checks.length === 1 ? '' : 's'} passed with ${n} requests`, checks };
}

export class RolloutClosedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RolloutClosedError';
  }
}

/**
 * A rollout in progress. Stages go in order. A HOLD can be answered with more data for the same stage.
 * A ROLLBACK is final: nothing is accepted after it, whatever the numbers say.
 */
export class RolloutState {
  readonly config: Config;
  readonly results: StageResult[] = [];
  rollback: Rollback | null = null;
  private index = 0;
  private lastHeld = false;

  constructor(config: Config) {
    this.config = config;
  }

  get outcome(): 'in-progress' | 'held' | Outcome {
    if (this.rollback) return 'rolled-back';
    if (this.index >= this.config.stages.length) return 'completed';
    return this.lastHeld ? 'held' : 'in-progress';
  }

  /** The stage that takes the next observation, or null when the rollout is over. */
  get nextStage(): Stage | null {
    if (this.rollback || this.index >= this.config.stages.length) return null;
    return this.config.stages[this.index] as Stage;
  }

  submit(observation: Observation): StageResult {
    if (this.rollback) throw new RolloutClosedError(`The rollout was rolled back at ${this.rollback.stage} (${this.rollback.gate}). A rollback is final: no later stage can start.`);
    const stage = this.nextStage;
    if (stage === null) throw new RolloutClosedError('The rollout already reached 100%. There is no later stage.');
    if (observation.stage !== stage.name) {
      const known = this.config.stages.some((s) => s.name === observation.stage);
      throw new RolloutClosedError(known ? `Stage ${observation.stage} is not next. The rollout is at ${stage.name}, and stages go in order.` : `No stage called ${observation.stage}.`);
    }
    const ev = evaluateStage(stage, observation);
    const result: StageResult = { name: stage.name, percent: stage.percent, decision: ev.decision, reason: ev.reason, checks: ev.checks, observation };
    this.results[this.index] = result;
    this.lastHeld = ev.decision === 'HOLD';
    if (ev.decision === 'CONTINUE') this.index += 1;
    if (ev.decision === 'ROLLBACK') {
      const breaches = ev.checks.filter((c) => c.status === 'breach');
      const first = breaches[0] as GateCheck;
      this.rollback = {
        stage: stage.name,
        percent: stage.percent,
        gate: first.gate,
        observed: first.observed as number,
        limit: first.limit,
        reason: ev.reason,
        breaches: breaches.map((b) => b.gate),
        trafficNewVersion: 0,
        trafficPreviousVersion: 100,
      };
    }
    return result;
  }

  /** Records that a stage has no observation yet: a HOLD. */
  holdForData(): StageResult {
    const stage = this.nextStage;
    if (stage === null) throw new RolloutClosedError('The rollout is over. There is no stage waiting for data.');
    const ev = evaluateStage(stage, null);
    const result: StageResult = { name: stage.name, percent: stage.percent, decision: 'HOLD', reason: ev.reason, checks: [], observation: null };
    this.results[this.index] = result;
    this.lastHeld = true;
    return result;
  }
}

/** Runs a whole rollout from the observations, one per stage, in stage order. Stops at the first HOLD or ROLLBACK. */
export function runRollout(config: Config, observations: Observation[]): RolloutResult {
  const resolved = checkAgainstConfig(config, observations);
  const byStage = new Map(resolved.map((o) => [o.stage, o]));
  const state = new RolloutState(config);
  for (const stage of config.stages) {
    const obs = byStage.get(stage.name);
    if (obs === undefined) {
      state.holdForData();
      break;
    }
    const r = state.submit(obs);
    if (r.decision !== 'CONTINUE') break;
  }
  const stages: StageResult[] = config.stages.map((s, i) => {
    const done = state.results[i];
    if (done) return done;
    const why = state.rollback ? `not reached: the rollout was rolled back at ${state.rollback.stage}` : 'not reached: an earlier stage is on hold';
    return { name: s.name, percent: s.percent, decision: 'NOT REACHED', reason: why, checks: [], observation: null };
  });
  const outcome = state.outcome as Outcome;
  const heldAt = stages.find((s) => s.decision === 'HOLD');
  const traffic = outcome === 'completed' ? 100 : outcome === 'rolled-back' ? 0 : (heldAt as StageResult).percent;
  const ignored = resolved.filter((o) => stages.find((s) => s.name === o.stage)?.decision === 'NOT REACHED').length;
  return {
    service: config.service,
    release: config.release,
    outcome,
    exitCode: outcome === 'completed' ? 0 : 1,
    trafficNewVersion: traffic,
    stages,
    rollback: state.rollback,
    ignoredObservations: ignored,
  };
}

export type { Decision };
