import { parseConfig, readJson } from './config.ts';
import { runRollout } from './engine.ts';
import { parseObservations } from './observations.ts';
import { parseProfile, simulate } from './simulate.ts';
import { InputError, type Config, type Observation, type Outcome, type RolloutResult } from './types.ts';

export interface Expected {
  outcome: Outcome;
  rollbackStage: string | null;
  rollbackGate: string | null;
  /** Stage name to decision, for every stage. */
  decisions: Record<string, string>;
}

export interface Scenario {
  name: string;
  description: string;
  seed: number;
  config: Config;
  observations: Observation[];
  expected: Expected;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const OUTCOMES = ['completed', 'held', 'rolled-back'];

function parseExpected(raw: unknown, config: Config, where: string, problems: string[]): Expected | null {
  if (!isObject(raw)) {
    problems.push(`${where}.expected: must be an object.`);
    return null;
  }
  const outcome = raw.outcome;
  if (typeof outcome !== 'string' || !OUTCOMES.includes(outcome)) problems.push(`${where}.expected.outcome: must be one of ${OUTCOMES.join(', ')}.`);
  const decisions = raw.decisions;
  if (!isObject(decisions)) problems.push(`${where}.expected.decisions: must map each stage name to its decision.`);
  else for (const s of config.stages) if (typeof decisions[s.name] !== 'string') problems.push(`${where}.expected.decisions: no decision for stage ${s.name}.`);
  if (problems.length > 0 && (typeof outcome !== 'string' || !isObject(decisions))) return null;
  return {
    outcome: outcome as Outcome,
    rollbackStage: typeof raw.rollbackStage === 'string' ? raw.rollbackStage : null,
    rollbackGate: typeof raw.rollbackGate === 'string' ? raw.rollbackGate : null,
    decisions: { ...(decisions as Record<string, string>) },
  };
}

/** Reads a scenarios file: one rollout config, shared by the scenarios, each with its own numbers (listed or simulated) and what the engine should say. */
export function parseScenarios(raw: unknown): Scenario[] {
  if (!isObject(raw)) throw new InputError(['The scenarios file must be a JSON object with "config" and "scenarios".']);
  const problems: string[] = [];
  if (!Array.isArray(raw.scenarios) || raw.scenarios.length === 0) throw new InputError(['The scenarios file needs a "scenarios" list with at least one scenario.']);
  const base = parseConfig(raw.config);
  const out: Scenario[] = [];
  const names = new Set<string>();
  raw.scenarios.forEach((s: unknown, i: number) => {
    const where = `scenarios[${i}]`;
    if (!isObject(s)) return void problems.push(`${where}: must be an object.`);
    const name = s.name;
    if (typeof name !== 'string' || name.trim() === '') return void problems.push(`${where}.name: must be a name.`);
    if (names.has(name)) return void problems.push(`${where}.name: "${name}" is used twice.`);
    names.add(name);
    const seed = s.seed === undefined ? 1 : s.seed;
    if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0) return void problems.push(`${where}.seed: must be a whole number, 0 or more.`);
    let config = base;
    try {
      if (s.defaults !== undefined) config = parseConfig(raw.config, s.defaults);
    } catch (e) {
      if (e instanceof InputError) return void problems.push(...e.problems.map((p) => `${where}: ${p}`));
      throw e;
    }
    const hasList = s.observations !== undefined;
    const hasSim = s.simulate !== undefined;
    if (hasList === hasSim) return void problems.push(`${where}: give either "observations" (a list) or "simulate" (a profile), not both and not neither.`);
    let observations: Observation[];
    try {
      observations = hasList ? parseObservations(s.observations) : simulate(config, parseProfile(s.simulate, config), seed);
    } catch (e) {
      if (e instanceof InputError) return void problems.push(...e.problems.map((p) => `${where}: ${p}`));
      throw e;
    }
    const expected = parseExpected(s.expected, config, where, problems);
    if (expected) out.push({ name, description: typeof s.description === 'string' ? s.description : '', seed, config, observations, expected });
  });
  if (problems.length > 0) throw new InputError(problems);
  return out;
}

export function loadScenarios(file: string): Scenario[] {
  return parseScenarios(readJson(file, 'scenarios'));
}

export interface ScenarioRun {
  scenario: Scenario;
  result: RolloutResult;
  /** What the engine said that the scenario did not expect. Empty when they agree. */
  mismatches: string[];
}

export function runScenario(scenario: Scenario): ScenarioRun {
  const result = runRollout(scenario.config, scenario.observations);
  const e = scenario.expected;
  const mismatches: string[] = [];
  if (result.outcome !== e.outcome) mismatches.push(`outcome is ${result.outcome}, expected ${e.outcome}`);
  if ((result.rollback?.stage ?? null) !== e.rollbackStage) mismatches.push(`rollback stage is ${result.rollback?.stage ?? 'none'}, expected ${e.rollbackStage ?? 'none'}`);
  if ((result.rollback?.gate ?? null) !== e.rollbackGate) mismatches.push(`rollback gate is ${result.rollback?.gate ?? 'none'}, expected ${e.rollbackGate ?? 'none'}`);
  for (const s of result.stages) if (s.decision !== e.decisions[s.name]) mismatches.push(`stage ${s.name} is ${s.decision}, expected ${e.decisions[s.name]}`);
  return { scenario, result, mismatches };
}
