import type { Bug, Entry, Run } from './agent.ts';
import { checkRun } from './check.ts';
import { SCENARIOS, approverFor, sentCount, type Scenario } from './scenarios.ts';
import { runAgent } from './agent.ts';

export const BUGS: Exclude<Bug, 'none'>[] = ['no-step-limit', 'no-spend-limit', 'no-approval', 'drops-state-on-failure', 'runs-after-stop'];

export type Outcome = { scenario: Scenario; run: Run; violations: string[]; mismatches: string[] };

export function runScenario(sc: Scenario, bug: Bug = 'none'): Outcome {
  const run = runAgent(sc.plan, sc.limits, approverFor(sc.approver), bug);
  const mismatches: string[] = [];
  const got = { stop: run.stop, steps: run.steps, spent: run.spent, notes: run.notes.length, sent: sentCount(run) };
  for (const k of Object.keys(sc.expect) as (keyof typeof got)[]) if (got[k] !== sc.expect[k]) mismatches.push(`${k}: expected ${sc.expect[k]}, got ${got[k]}`);
  return { scenario: sc, run, violations: checkRun(run).map((v) => `${v.rule}: ${v.message}`), mismatches };
}

export const runAll = (bug: Bug = 'none'): Outcome[] => SCENARIOS.map((s) => runScenario(s, bug));

export const clean = (o: Outcome): boolean => o.violations.length === 0 && o.mismatches.length === 0;

export type BugResult = { bug: Bug; caughtBy: string[] };
export function mutants(): BugResult[] {
  return BUGS.map((bug) => ({ bug, caughtBy: runAll(bug).filter((o) => !clean(o)).map((o) => o.scenario.id) }));
}

const esc = (s: string): string => s.replace(/[\\|`*_<>&]/g, (c) => `\\${c}`);
const line = (e: Entry): string => {
  switch (e.kind) {
    case 'ran': return `step ${e.step}: ${e.tool}(${e.arg}), cost ${e.cost}`;
    case 'failed': return `step ${e.step}: ${e.tool}(${e.arg}) FAILED, cost ${e.cost}`;
    case 'asked': return `asked before ${e.tool}(${e.arg}): ${e.decision}`;
    case 'skipped': return `skipped ${e.tool}(${e.arg}): ${e.reason}`;
    case 'stopped': return `stopped: ${e.reason}`;
  }
};

export function renderReport(outcomes: Outcome[], bugs: BugResult[]): string {
  const out: string[] = ['# Agent Limits Report', '', '| Scenario | Stop | Steps | Spent | Notes | Result |', '|---|---|---|---|---|---|'];
  for (const o of outcomes) out.push(`| ${o.scenario.id}: ${esc(o.scenario.title)} | ${o.run.stop} | ${o.run.steps} of ${o.run.limits.maxSteps} | ${o.run.spent} of ${o.run.limits.maxSpend} | ${o.run.notes.length} | ${clean(o) ? 'pass' : 'FAIL'} |`);
  out.push('', '## Traces', '');
  for (const o of outcomes) out.push(`**${o.scenario.id}**`, '', ...o.run.trace.map((e) => `- ${esc(line(e))}`), '');
  out.push('## Seeded Bugs', '', '| Bug | Caught by |', '|---|---|');
  for (const b of bugs) out.push(`| ${b.bug} | ${b.caughtBy.length > 0 ? b.caughtBy.join(', ') : '**not caught**'} |`);
  return out.join('\n') + '\n';
}
