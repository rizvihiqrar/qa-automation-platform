export type Decision = 'CONTINUE' | 'HOLD' | 'ROLLBACK';

export interface CustomGate {
  metric: string;
  max: number;
}

export interface Gates {
  maxErrorRate: number | null;
  maxSlowShare: number | null;
  maxP95Ms: number | null;
  minRequests: number;
  /** Share of a limit that counts as borderline: a value above limit * (1 - margin) but not over the limit gives HOLD. 0 turns it off. */
  holdMargin: number;
  custom: CustomGate[];
}

export interface Stage {
  name: string;
  percent: number;
  gates: Gates;
}

export interface Config {
  service: string;
  release: string;
  stages: Stage[];
}

export interface Observation {
  stage: string;
  requests: number;
  errors: number;
  slow: number;
  p95Ms: number | null;
  extras: Record<string, number>;
}

export type CheckStatus = 'pass' | 'borderline' | 'breach' | 'no-data';

export interface GateCheck {
  /** maxErrorRate, maxSlowShare, maxP95Ms or custom:<metric>. */
  gate: string;
  observed: number | null;
  limit: number;
  status: CheckStatus;
  text: string;
}

export interface Evaluation {
  decision: Decision;
  reason: string;
  checks: GateCheck[];
}

export interface Rollback {
  stage: string;
  percent: number;
  gate: string;
  observed: number;
  limit: number;
  reason: string;
  /** Every gate that was breached in that stage, the first one is `gate`. */
  breaches: string[];
  trafficNewVersion: 0;
  trafficPreviousVersion: 100;
}

export interface StageResult {
  name: string;
  percent: number;
  decision: Decision | 'NOT REACHED';
  reason: string;
  checks: GateCheck[];
  observation: Observation | null;
}

export type Outcome = 'completed' | 'held' | 'rolled-back';

export interface RolloutResult {
  service: string;
  release: string;
  outcome: Outcome;
  exitCode: 0 | 1;
  /** Share of traffic on the new version at the end. */
  trafficNewVersion: number;
  stages: StageResult[];
  rollback: Rollback | null;
  /** Observations given for stages that were never reached. */
  ignoredObservations: number;
}

/** Bad input of any kind: config, observations, scenarios. Lists every problem. */
export class InputError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(problems.join('\n'));
    this.name = 'InputError';
    this.problems = problems;
  }
}
