// Requirements, the scripts that prove them, and what happened when the scripts ran: the traceability matrix, and the gaps in it.
import type { Script } from './scripts.ts';

export type Risk = 'high' | 'medium' | 'low';
export type Requirement = { id: string; text: string; risk: Risk };
export type RequirementsDoc = { system: string; version: string; requirements: Requirement[] };
export type StepRecord = { n: number; text: string; expected: string; actual: string; ok: boolean; negative: boolean };
export type ScriptRecord = { id: string; phase: string; title: string; requirements: string[]; ok: boolean; steps: StepRecord[] };
export type Execution = { system: string; version: string; started_at: string; finished_at: string; defect: string | null; node: string; api: string; scripts: ScriptRecord[] };
export type Finding = { kind: 'no-script' | 'unknown-requirement' | 'high-risk-thin' | 'duplicate-script' | 'empty-script' | 'failed' | 'not-run'; id: string; message: string };
export type Result = 'pass' | 'fail' | 'not run' | 'not tested';
export type Row = { id: string; text: string; risk: Risk; scripts: string[]; steps: number; negatives: number; result: Result };

export class InputError extends Error {}

export function parseRequirements(value: unknown): RequirementsDoc {
  const v = value as Partial<RequirementsDoc>;
  if (typeof v?.system !== 'string' || !v.system || typeof v.version !== 'string' || !v.version) throw new InputError('The requirements file needs a "system" and a "version"');
  if (!Array.isArray(v.requirements) || !v.requirements.length) throw new InputError('The requirements file needs a non-empty "requirements" list');
  const seen = new Set<string>();
  for (const r of v.requirements) {
    if (typeof r?.id !== 'string' || !/^URS-\d+$/.test(r.id)) throw new InputError(`A requirement id must look like URS-01, not ${JSON.stringify(r?.id)}`);
    if (typeof r.text !== 'string' || !r.text.trim()) throw new InputError(`${r.id} has no text`);
    if (!['high', 'medium', 'low'].includes(r.risk)) throw new InputError(`${r.id}: risk must be high, medium or low`);
    if (seen.has(r.id)) throw new InputError(`${r.id} is listed twice`);
    seen.add(r.id);
  }
  return { system: v.system, version: v.version, requirements: v.requirements };
}

// Gaps that exist before anything is run. A high-risk requirement needs at least two steps and one negative step, because a
// requirement that is only shown working once, on the happy path, has not been challenged.
export function staticFindings(doc: RequirementsDoc, scripts: readonly Script[]): Finding[] {
  const out: Finding[] = [];
  const ids = new Set(doc.requirements.map((r) => r.id));
  const seen = new Set<string>();
  for (const s of scripts) {
    if (seen.has(s.id)) out.push({ kind: 'duplicate-script', id: s.id, message: `script ${s.id} appears twice` });
    seen.add(s.id);
    if (!s.steps.length) out.push({ kind: 'empty-script', id: s.id, message: `script ${s.id} has no steps, so it proves nothing` });
    for (const r of s.requirements) if (!ids.has(r)) out.push({ kind: 'unknown-requirement', id: s.id, message: `${s.id} cites ${r}, which is not a requirement` });
  }
  for (const r of doc.requirements) {
    const covering = scripts.filter((s) => s.requirements.includes(r.id));
    if (!covering.length) { out.push({ kind: 'no-script', id: r.id, message: `${r.id} has no script that proves it` }); continue; }
    const steps = covering.flatMap((s) => s.steps);
    if (r.risk === 'high' && (steps.length < 2 || !steps.some((st) => st.negative))) out.push({ kind: 'high-risk-thin', id: r.id, message: `${r.id} is high risk and needs at least 2 steps including one that checks a refusal` });
  }
  return out;
}

export function buildMatrix(doc: RequirementsDoc, scripts: readonly Script[], execution?: Execution): Row[] {
  return doc.requirements.map((r) => {
    const covering = scripts.filter((s) => s.requirements.includes(r.id));
    const steps = covering.flatMap((s) => s.steps);
    let result: Result = covering.length ? 'not run' : 'not tested';
    if (execution && covering.length) {
      const ran = covering.map((s) => execution.scripts.find((x) => x.id === s.id));
      if (ran.every((x) => x)) result = ran.every((x) => x!.ok) ? 'pass' : 'fail';
      else result = ran.some((x) => x && !x.ok) ? 'fail' : 'not run';
    }
    return { id: r.id, text: r.text, risk: r.risk, scripts: covering.map((s) => s.id), steps: steps.length, negatives: steps.filter((s) => s.negative).length, result };
  });
}

export function executionFindings(rows: readonly Row[], execution: Execution): Finding[] {
  const out: Finding[] = [];
  for (const s of execution.scripts) for (const st of s.steps) if (!st.ok) out.push({ kind: 'failed', id: s.id, message: `${s.id} step ${st.n} failed: ${st.text}. Expected: ${st.expected}. Actual: ${st.actual}` });
  for (const r of rows) if (r.result === 'not run') out.push({ kind: 'not-run', id: r.id, message: `${r.id} was not run` });
  return out;
}

// Qualified only when nothing is missing, nothing failed and nothing was left out.
export const conclusion = (findings: readonly Finding[]): 'Qualified' | 'Not qualified' => (findings.length ? 'Not qualified' : 'Qualified');
