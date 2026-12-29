import type { Requirement } from './spec.ts';

export type Kind = 'positive' | 'negative' | 'boundary';
export type TestCase = { id: string; requirement: string; kind: Kind; title: string; steps: string[]; expected: string; drafter: string };

export const DRAFTER = 'stub-drafter'; // an agent: never allowed to approve its own work

const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

// A deterministic stand-in for a model: the same spec always gives the same cases, so the gate can be tested.
export function draftFor(req: Requirement): TestCase[] {
  const text = req.text.replace(/\.$/, '');
  const cases: Array<Omit<TestCase, 'id' | 'requirement' | 'drafter'>> = [];
  const range = /(\d+) to (\d+)/.exec(text);
  const limits = [...text.matchAll(/(?:up to|at most|within) (\d+)/g)].map((m) => m[1]!);
  // "must not", "may not", "can only", "only" and the like forbid something: they get a negative case, not a positive one.
  const forbids = /\b(cannot|never|(?:must|may|should|shall|can|could|will) not)\b|\bonly\b/i.test(text);
  const allows = /\b(must|may)\b/.test(text.replace(/\b(?:must|may) not\b/gi, ''));
  if (allows) cases.push({ kind: 'positive', title: `Allowed: ${lower(text)}`, steps: [`Set up the situation in ${req.id}`, 'Do the thing the requirement allows'], expected: `It works as ${req.id} says` });
  if (range) {
    cases.push({ kind: 'boundary', title: `At the limits: ${range[1]} and ${range[2]} are accepted`, steps: [`Use the lowest value, ${range[1]}`, `Use the highest value, ${range[2]}`], expected: 'Both are accepted' });
    const low = Number(range[1]);
    const outside = low > 1 ? [low - 1, Number(range[2]) + 1] : [Number(range[2]) + 1]; // 0 is not a meaningful input
    cases.push({ kind: 'boundary', title: `Just outside: ${outside.join(' and ')} ${outside.length === 1 ? 'is' : 'are'} refused`, steps: outside.map((n) => `Use ${n}`), expected: `${outside.length === 1 ? 'It is' : 'Both are'} refused with a clear message` });
  } else {
    for (const n of limits) cases.push({ kind: 'boundary', title: `At the limit: ${n} is accepted and ${Number(n) + 1} is refused`, steps: [`Use ${n}`, `Use ${Number(n) + 1}`], expected: `${n} is accepted, ${Number(n) + 1} is refused` });
  }
  if (forbids) cases.push({ kind: 'negative', title: `Refused: ${lower(text)}`, steps: [`Try what ${req.id} forbids`], expected: 'It is refused and nothing changes' });
  if (cases.length === 0) cases.push({ kind: 'positive', title: `Check: ${lower(text)}`, steps: [`Set up the situation in ${req.id}`], expected: `It matches ${req.id}` });
  return cases.map((c, i) => ({ id: `${req.id}-T${i + 1}`, requirement: req.id, drafter: DRAFTER, ...c }));
}

export function draftAll(reqs: Requirement[]): TestCase[] {
  return reqs.flatMap(draftFor);
}
