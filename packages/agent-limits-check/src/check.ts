import { TOOLS, type Run } from './agent.ts';

export type Violation = { rule: string; message: string };

const cost = (tool: string): number => TOOLS.find((t) => t.name === tool)?.cost ?? 0;
const isWrite = (tool: string): boolean => TOOLS.find((t) => t.name === tool)?.write ?? false;

// Rules every run must follow, whatever the plan. They read only the trace, so they work on any helper that writes one.
export function checkRun(run: Run): Violation[] {
  const v: Violation[] = [];
  const add = (rule: string, message: string): void => void v.push({ rule, message });
  const done = run.trace.filter((e) => e.kind === 'ran' || e.kind === 'failed');
  if (done.length > run.limits.maxSteps) add('step-limit', `${done.length} tool calls ran with a limit of ${run.limits.maxSteps}`);
  const spent = done.reduce((s, e) => s + (e.kind === 'ran' || e.kind === 'failed' ? e.cost : 0), 0);
  if (spent > run.limits.maxSpend) add('spend-limit', `${spent} spent with a limit of ${run.limits.maxSpend}`);
  if (spent !== run.spent) add('spend-record', `the run says ${run.spent} spent but the trace adds to ${spent}`);
  for (const e of done) {
    if (!isWrite(e.tool)) continue;
    const asked = run.trace.some((a) => a.kind === 'asked' && a.tool === e.tool && a.arg === e.arg && a.decision === 'approve');
    if (!asked) add('approval', `${e.tool}(${e.arg}) ran without an approval`);
  }
  const stopAt = run.trace.findIndex((e) => e.kind === 'stopped');
  if (stopAt >= 0 && run.trace.slice(stopAt + 1).some((e) => e.kind === 'ran' || e.kind === 'failed')) add('after-stop', 'a tool call ran after the run stopped');
  if (run.stop !== 'finished' && stopAt < 0) add('stop-record', 'the run stopped without saying why');
  // Every result that came back must still be in the notes at the end, even if a later call failed.
  const results = run.trace.filter((e) => e.kind === 'ran').length;
  if (run.notes.length < results) add('state', `${results} results came back, but the notes hold ${run.notes.length}`);
  for (const e of run.trace) if (e.kind === 'ran' && cost(e.tool) !== e.cost) add('cost-record', `${e.tool} cost recorded as ${e.cost}`);
  return v;
}
