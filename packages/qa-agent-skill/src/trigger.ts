import type { Skill } from './skill.ts';

export type TriggerCase = { prompt: string; should: boolean };

// A deterministic stand-in for the model that decides whether a skill applies. It reads only the
// skill description: words after "Use when" count for a request, words after "Not for" count against it.
const STOP = new Set(['a', 'an', 'the', 'in', 'or', 'and', 'to', 'of', 'it', 'is', 'for', 'when', 'use', 'on', 'with', 'about', 'someone', 'asks', 'whether', 'what', 'next', 'that', 'this', 'new', 'then', 'one']);
const words = (s: string): string[] => (s.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length > 2 && !STOP.has(w));
const stem = (w: string): string => w.replace(/s$/, '').slice(0, 4);

export function lexicon(description: string): { for: Set<string>; against: Set<string> } {
  const [positive, negative = ''] = description.split(/\bnot for\b/i);
  const use = (positive ?? '').split(/\buse when\b/i)[1] ?? positive ?? '';
  const positiveStems = new Set(words(use).map(stem));
  // A word the description uses on both sides (such as "test") says nothing either way.
  return { for: positiveStems, against: new Set(words(negative).map(stem).filter((w) => !positiveStems.has(w))) };
}

export const THRESHOLD = 2;

export function score(prompt: string, skill: Skill): number {
  const lex = lexicon(skill.description);
  const seen = new Set(words(prompt).map(stem));
  let s = 0;
  for (const w of seen) {
    if (lex.for.has(w)) s += 1;
    if (lex.against.has(w)) s -= 2;
  }
  return s;
}

export const fires = (prompt: string, skill: Skill): boolean => score(prompt, skill) >= THRESHOLD;

export type TriggerResult = { total: number; correct: number; truePositive: number; falseNegative: number; falsePositive: number; trueNegative: number; wrong: Array<{ prompt: string; should: boolean; score: number }> };

export function evalTrigger(cases: TriggerCase[], skill: Skill): TriggerResult {
  const r: TriggerResult = { total: cases.length, correct: 0, truePositive: 0, falseNegative: 0, falsePositive: 0, trueNegative: 0, wrong: [] };
  for (const c of cases) {
    const got = fires(c.prompt, skill);
    if (got && c.should) r.truePositive++;
    else if (!got && c.should) r.falseNegative++;
    else if (got && !c.should) r.falsePositive++;
    else r.trueNegative++;
    if (got === c.should) r.correct++;
    else r.wrong.push({ prompt: c.prompt, should: c.should, score: score(c.prompt, skill) });
  }
  return r;
}
