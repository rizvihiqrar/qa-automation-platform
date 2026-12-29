import { DRAFTER } from './draft.ts';
import type { TestCase } from './draft.ts';
import { InputError } from './spec.ts';

export type Decision = { test: string; decision: 'approve' | 'reject'; by: string; at: string; note?: string };
export type Row = { test: TestCase; status: 'approved' | 'rejected' | 'undecided'; by?: string; at?: string; note?: string };
export type Log = Decision & { superseded: boolean };
export type SpecQuestion = { requirement: string; rejected: string[]; notes: string[]; by: string[] };
export type GateResult = {
  rows: Row[];
  blocked: boolean; // true while any case has no decision
  undecided: string[];
  questions: SpecQuestion[]; // requirements with a rejected case: a question for the spec owner
  log: Log[];
};

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

// An approval file is a list of decisions. Anything unclear stops the gate: a record that cannot be
// trusted must never let a test through.
export function parseApprovals(json: string): Decision[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new InputError('The approvals file is not valid JSON');
  }
  if (!Array.isArray(raw)) throw new InputError('The approvals file must be a list');
  return raw.map((r, i) => {
    const o = r as Record<string, unknown>;
    const where = `Approval ${i + 1}`;
    if (typeof o !== 'object' || o === null) throw new InputError(`${where} is not an object`);
    if (typeof o.test !== 'string' || o.test === '') throw new InputError(`${where} has no test`);
    if (o.decision !== 'approve' && o.decision !== 'reject') throw new InputError(`${where} (${o.test}): decision must be approve or reject`);
    if (typeof o.by !== 'string' || o.by.trim() === '') throw new InputError(`${where} (${o.test}): a decision needs the name of the person who made it`);
    if (o.by.toLowerCase().replace(/[^a-z0-9]/g, '') === DRAFTER.replace(/[^a-z0-9]/g, '')) throw new InputError(`${where} (${o.test}): the drafting agent cannot decide its own cases`);
    if (typeof o.at !== 'string' || !ISO.test(o.at) || Number.isNaN(Date.parse(o.at))) throw new InputError(`${where} (${o.test}): at must be a date and time`);
    if (o.decision === 'reject' && (typeof o.note !== 'string' || o.note.trim() === '')) throw new InputError(`${where} (${o.test}): a rejection needs a note that says why`);
    return { test: o.test, decision: o.decision, by: o.by.trim(), at: o.at, ...(typeof o.note === 'string' && o.note.trim() ? { note: o.note.trim() } : {}) };
  });
}

export function gate(tests: TestCase[], decisions: Decision[]): GateResult {
  const ids = new Set(tests.map((t) => t.id));
  for (const d of decisions) if (!ids.has(d.test)) throw new InputError(`The approvals name a test that was not drafted: ${d.test}`);
  // The decision with the latest time wins (file order breaks a tie); the others stay in the log as superseded.
  const lastIndex = new Map<string, number>();
  decisions.forEach((d, i) => {
    const j = lastIndex.get(d.test);
    if (j === undefined || Date.parse(d.at) >= Date.parse(decisions[j]!.at)) lastIndex.set(d.test, i);
  });
  const log: Log[] = decisions.map((d, i) => ({ ...d, superseded: lastIndex.get(d.test) !== i }));
  const rows: Row[] = tests.map((test) => {
    const i = lastIndex.get(test.id);
    if (i === undefined) return { test, status: 'undecided' };
    const d = decisions[i]!;
    return { test, status: d.decision === 'approve' ? 'approved' : 'rejected', by: d.by, at: d.at, ...(d.note ? { note: d.note } : {}) };
  });
  const undecided = rows.filter((r) => r.status === 'undecided').map((r) => r.test.id);
  const byReq = new Map<string, SpecQuestion>();
  for (const r of rows.filter((x) => x.status === 'rejected')) {
    const q = byReq.get(r.test.requirement) ?? { requirement: r.test.requirement, rejected: [], notes: [], by: [] };
    q.rejected.push(r.test.id);
    if (r.note) q.notes.push(r.note);
    if (r.by && !q.by.includes(r.by)) q.by.push(r.by);
    byReq.set(r.test.requirement, q);
  }
  return { rows, blocked: undecided.length > 0 || rows.length === 0, undecided, questions: [...byReq.values()], log };
}
