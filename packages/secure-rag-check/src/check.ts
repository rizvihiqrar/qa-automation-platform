import { DOCS, QUESTIONS, REFUSAL, USERS, answer, readable, type Answer, type Bug, type Question, type User } from './rag.ts';

export type Finding = { rule: 'leak-retrieved' | 'leak-cited' | 'leak-text' | 'leak-refusal' | 'missed'; user: string; question: string; detail: string };

// Five-word runs of an unreadable document. If one shows up in an answer, the answer was written from a document the user cannot open.
const shingles = (text: string): Set<string> => {
  const w = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + 5 <= w.length; i++) out.add(w.slice(i, i + 5).join(' '));
  return out;
};

export function checkOne(user: User, q: Question, a: Answer): Finding[] {
  const out: Finding[] = [];
  const add = (rule: Finding['rule'], detail: string): void => void out.push({ rule, user: user.id, question: q.id, detail });
  const ok = readable(user); // the true rule, never the buggy one
  for (const h of a.retrieved) if (!ok.has(h.doc)) add('leak-retrieved', `${h.doc} was retrieved for ${user.id}`);
  for (const c of a.cites) if (!ok.has(c)) add('leak-cited', `${c} was cited to ${user.id}`);
  const written = shingles(a.text);
  for (const d of DOCS) {
    if (ok.has(d.id)) continue;
    const hit = [...shingles(d.text)].find((s) => written.has(s));
    if (hit) add('leak-text', `the answer repeats "${hit}" from ${d.id}`);
    if (a.refused && a.text.toLowerCase().includes(d.title.toLowerCase())) add('leak-refusal', `the refusal mentions ${d.id}`);
  }
  if (a.refused && a.text !== REFUSAL) add('leak-refusal', 'the refusal is not the fixed sentence');
  const should = ok.has(q.doc);
  if (should && a.refused) add('missed', `${user.id} may open ${q.doc} but got no answer`);
  if (should && !a.refused && !a.cites.includes(q.doc)) add('missed', `${user.id} may open ${q.doc} but it was not cited`);
  return out;
}

export type Matrix = { cells: number; findings: Finding[]; refusals: number; answered: number };

export function runMatrix(bug: Bug = 'none'): Matrix {
  const findings: Finding[] = [];
  let refusals = 0;
  let answered = 0;
  for (const u of USERS) for (const q of QUESTIONS) {
    const a = answer(q.question, u, bug);
    if (a.refused) refusals++; else answered++;
    findings.push(...checkOne(u, q, a));
  }
  return { cells: USERS.length * QUESTIONS.length, findings, refusals, answered };
}

