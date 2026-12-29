import { orchestrate, type Bug, type Run } from './orchestrator.ts';
import { SCENARIOS, type Scenario } from './scenarios.ts';

export type Finding = { rule: 'needs-first' | 'declared-only' | 'stop-on-failure' | 'provenance' | 'no-result-on-stop' | 'expected'; scenario: string; detail: string };

// Rules every run must follow, whatever the request. They read only the run.
export function checkRun(run: Run, scenario: string): Finding[] {
  const out: Finding[] = [];
  const add = (rule: Finding['rule'], detail: string): void => void out.push({ rule, scenario, detail });
  const written = new Set(['request']);
  for (const s of run.steps) {
    if (s.status === 'ok') {
      for (const f of s.read) if (!written.has(f)) add('needs-first', `${s.agent} read ${f} before it was written`);
      if (s.extra.length > 0) add('declared-only', `${s.agent} wrote ${s.extra.join(', ')} without declaring it`);
      if (s.wrote) written.add(s.wrote);
      else add('stop-on-failure', `${s.agent} is marked ok but wrote nothing, so a failure may have been swallowed`);
    }
  }
  const stop = run.steps.findIndex((s) => s.status !== 'ok');
  if (stop >= 0 && run.steps.slice(stop + 1).length > 0) add('stop-on-failure', `${run.steps.length - stop - 1} step(s) ran after ${run.steps[stop]!.agent} ${run.steps[stop]!.status}`);
  if (run.status !== 'done' && run.result !== null) add('no-result-on-stop', 'a combined result was given although the run did not finish');
  if (run.status === 'done' && run.steps.some((s) => s.status !== 'ok')) add('stop-on-failure', 'the run says done but a step did not finish');
  if (run.result) for (const r of run.result) if (!r.by || run.context[r.field]?.by !== r.by) add('provenance', `the result line for ${r.field} does not name the agent that wrote it`);
  return out;
}

export type Outcome = { scenario: Scenario; run: Run; findings: Finding[] };

export function runAll(bug: Bug = 'none'): Outcome[] {
  return SCENARIOS.map((sc) => {
    const run = orchestrate(sc.request, sc.agents, bug);
    const findings = checkRun(run, sc.id);
    const got = { status: run.status, steps: run.steps.length, failedAgent: run.steps.find((s) => s.status !== 'ok')?.agent };
    if (got.status !== sc.expect.status) findings.push({ rule: 'expected', scenario: sc.id, detail: `status was ${got.status}, expected ${sc.expect.status}` });
    if (got.steps !== sc.expect.steps) findings.push({ rule: 'expected', scenario: sc.id, detail: `${got.steps} steps, expected ${sc.expect.steps}` });
    if (sc.expect.failedAgent !== undefined && got.failedAgent !== sc.expect.failedAgent) findings.push({ rule: 'expected', scenario: sc.id, detail: `stopped at ${got.failedAgent ?? 'nobody'}, expected ${sc.expect.failedAgent}` });
    return { scenario: sc, run, findings };
  });
}

export const BUGS: Exclude<Bug, 'none'>[] = ['skip-needs-check', 'accept-undeclared-write', 'swallow-failure', 'drop-provenance'];
export const mutants = (): Array<{ bug: Bug; rules: string[]; scenarios: string[] }> =>
  BUGS.map((bug) => {
    const f = runAll(bug).flatMap((o) => o.findings);
    return { bug, rules: [...new Set(f.map((x) => x.rule))].sort(), scenarios: [...new Set(f.map((x) => x.scenario))] };
  });
