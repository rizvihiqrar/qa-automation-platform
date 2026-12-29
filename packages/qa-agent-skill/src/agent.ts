import type { Skill } from './skill.ts';

export type Answer = { cause: string; evidence: string; next: string };

// Deterministic stand-in for a model. With the skill it follows the written steps: count the signs of each
// category in the log, take the category with the most (the first in the table on a tie), quote the first
// log line that holds one of its signs, and give the table's next step.
export function withSkill(log: string, skill: Skill): Answer {
  const lower = log.toLowerCase();
  let best = skill.categories[0]!;
  let bestHits = -1;
  for (const c of skill.categories) {
    const hits = c.signs.filter((s) => lower.includes(s)).length;
    if (hits > bestHits) {
      best = c;
      bestHits = hits;
    }
  }
  const line = log.split(/\r?\n/).find((l) => best.signs.some((s) => l.toLowerCase().includes(s))) ?? log.split(/\r?\n/)[0]!;
  return { cause: best.name, evidence: line.trim(), next: best.next };
}

// Without the skill the stand-in gives the answer most people give first: it calls the test flaky,
// points at the title line and says to rerun it or skip it.
export function withoutSkill(log: string): Answer {
  return { cause: 'flaky', evidence: log.split(/\r?\n/)[0]!.trim(), next: 'Rerun the test, and if it still fails, skip it for now.' };
}
