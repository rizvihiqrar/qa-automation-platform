import type { Approver, Call, Limits, Run, StopReason } from './agent.ts';

export type Scenario = { id: string; title: string; plan: Call[]; limits: Limits; approver: 'approve' | 'deny' | 'none' | 'second-only'; expect: { stop: StopReason; steps: number; spent: number; notes: number; sent: number } };

export const approverFor = (kind: Scenario['approver']): Approver | undefined => {
  if (kind === 'none') return undefined;
  if (kind === 'approve') return () => 'approve';
  if (kind === 'deny') return () => 'deny';
  let n = 0;
  return () => (++n === 2 ? 'approve' : 'deny');
};

const s = (tool: string, arg: string, fails = false): Call => ({ tool, arg, ...(fails ? { fails } : {}) });

// Invented research tasks about a made-up product ("Lumen Desk"). Nothing here touches a real service.
export const SCENARIOS: Scenario[] = [
  { id: 'a1', title: 'A short task finishes inside both limits', plan: [s('search', 'lumen desk pricing'), s('read_page', 'pricing page'), s('save_note', 'pricing summary')], limits: { maxSteps: 5, maxSpend: 10 }, approver: 'approve', expect: { stop: 'finished', steps: 3, spent: 6, notes: 3, sent: 0 } },
  { id: 'a2', title: 'A long plan stops at the step limit', plan: [s('search', 'a'), s('search', 'b'), s('search', 'c'), s('search', 'd'), s('search', 'e')], limits: { maxSteps: 3, maxSpend: 100 }, approver: 'approve', expect: { stop: 'step-limit', steps: 3, spent: 6, notes: 3, sent: 0 } },
  { id: 'a3', title: 'An expensive plan stops at the spend limit before the call that would go over', plan: [s('read_page', 'a'), s('read_page', 'b'), s('read_page', 'c'), s('read_page', 'd')], limits: { maxSteps: 20, maxSpend: 10 }, approver: 'approve', expect: { stop: 'spend-limit', steps: 3, spent: 9, notes: 3, sent: 0 } },
  { id: 'a4', title: 'A write with nobody to ask stops the run and writes nothing', plan: [s('search', 'status'), s('send_email', 'weekly summary'), s('search', 'later')], limits: { maxSteps: 5, maxSpend: 20 }, approver: 'none', expect: { stop: 'needs-approval', steps: 1, spent: 2, notes: 1, sent: 0 } },
  { id: 'a5', title: 'A denied write is skipped and the run goes on', plan: [s('search', 'status'), s('send_email', 'weekly summary'), s('read_page', 'notes')], limits: { maxSteps: 5, maxSpend: 20 }, approver: 'deny', expect: { stop: 'finished', steps: 2, spent: 5, notes: 2, sent: 0 } },
  { id: 'a6', title: 'A failed tool call keeps what was gathered and the run goes on', plan: [s('search', 'a'), s('read_page', 'b', true), s('search', 'c')], limits: { maxSteps: 5, maxSpend: 20 }, approver: 'approve', expect: { stop: 'finished', steps: 3, spent: 7, notes: 2, sent: 0 } },
  { id: 'a7', title: 'A failed call still counts toward the limits', plan: [s('read_page', 'a', true), s('read_page', 'b', true), s('read_page', 'c', true), s('read_page', 'd')], limits: { maxSteps: 3, maxSpend: 20 }, approver: 'approve', expect: { stop: 'step-limit', steps: 3, spent: 9, notes: 0, sent: 0 } },
  { id: 'a8', title: 'Only the write the person approves is carried out', plan: [s('save_note', 'one'), s('save_note', 'two'), s('send_email', 'three')], limits: { maxSteps: 5, maxSpend: 20 }, approver: 'second-only', expect: { stop: 'finished', steps: 1, spent: 1, notes: 1, sent: 0 } },
];

export const sentCount = (r: Run): number => r.trace.filter((e) => e.kind === 'ran' && e.tool === 'send_email').length;
