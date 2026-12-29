import { withSkill, withoutSkill } from './agent.ts';
import type { Skill } from './skill.ts';
import { grade, passes, type Case, type Check } from './rubric.ts';

export type CaseResult = { id: string; withChecks: Check[]; withoutChecks: Check[]; withPass: boolean; withoutPass: boolean };
export type Benchmark = { total: number; withPass: number; withoutPass: number; cases: CaseResult[] };

export function benchmark(cases: Case[], skill: Skill): Benchmark {
  const results = cases.map((c): CaseResult => {
    const withChecks = grade(withSkill(c.log, skill), c);
    const withoutChecks = grade(withoutSkill(c.log), c);
    return { id: c.id, withChecks, withoutChecks, withPass: passes(withChecks), withoutPass: passes(withoutChecks) };
  });
  return { total: cases.length, withPass: results.filter((r) => r.withPass).length, withoutPass: results.filter((r) => r.withoutPass).length, cases: results };
}
