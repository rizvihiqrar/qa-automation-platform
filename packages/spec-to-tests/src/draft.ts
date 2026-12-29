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
  const upTo = /(?:up to|at most|within) (\d+)/.exec(text);
  if (/\b(must|may)\b/.test(text)) cases.push({ kind: 'positive', title: `Allowed: ${lower(text)}`, steps: [`Set up the situation in ${req.id}`, 'Do the thing the requirement allows'], expected: `It works as ${req.id} says` });
  if (range) {
    cases.push({ kind: 'boundary', title: `At the limits: ${range[1]} and ${range[2]} are accepted`, steps: [`Use the lowest value, ${range[1]}`, `Use the highest value, ${range[2]}`], expected: 'Both are accepted' });
    cases.push({ kind: 'boundary', title: `Just outside: ${Number(range[1]) - 1} and ${Number(range[2]) + 1} are refused`, steps: [`Use ${Number(range[1]) - 1}`, `Use ${Number(range[2]) + 1}`], expected: 'Both are refused with a clear message' });
  } else if (upTo) {
    cases.push({ kind: 'boundary', title: `At the limit: ${upTo[1]} is accepted and ${Number(upTo[1]) + 1} is refused`, steps: [`Use ${upTo[1]}`, `Use ${Number(upTo[1]) + 1}`], expected: `${upTo[1]} is accepted, ${Number(upTo[1]) + 1} is refused` });
  }
  if (/\b(cannot|never)\b|\bOnly\b/.test(text)) cases.push({ kind: 'negative', title: `Refused: ${lower(text)}`, steps: [`Try what ${req.id} forbids`], expected: 'It is refused and nothing changes' });
  if (cases.length === 0) cases.push({ kind: 'positive', title: `Check: ${lower(text)}`, steps: [`Set up the situation in ${req.id}`], expected: `It matches ${req.id}` });
  return cases.map((c, i) => ({ id: `${req.id}-T${i + 1}`, requirement: req.id, drafter: DRAFTER, ...c }));
}

export function draftAll(reqs: Requirement[]): TestCase[] {
  return reqs.flatMap(draftFor);
}
