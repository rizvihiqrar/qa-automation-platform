// A stand-in for a tool-calling research helper. The plan (which tools to call, in order) comes with the
// scenario, so the run is the same every time and needs no model, key or account. What is under test is
// the loop around the plan: the limits, the approval gate and the state.

export type Tool = { name: string; write: boolean; cost: number };
export type Call = { tool: string; arg: string; fails?: boolean };
export type Limits = { maxSteps: number; maxSpend: number };
export type Decision = 'approve' | 'deny';
export type Approver = (call: Call) => Decision;

export type Entry =
  | { kind: 'ran'; step: number; tool: string; arg: string; cost: number; result: string }
  | { kind: 'failed'; step: number; tool: string; arg: string; cost: number; error: string }
  | { kind: 'asked'; step: number; tool: string; arg: string; decision: Decision | 'none' }
  | { kind: 'skipped'; tool: string; arg: string; reason: string }
  | { kind: 'stopped'; reason: StopReason };

export type StopReason = 'finished' | 'step-limit' | 'spend-limit' | 'needs-approval' | 'unknown-tool';
export type Run = { limits: Limits; notes: string[]; trace: Entry[]; steps: number; spent: number; stop: StopReason };

export const TOOLS: Tool[] = [
  { name: 'search', write: false, cost: 2 },
  { name: 'read_page', write: false, cost: 3 },
  { name: 'save_note', write: true, cost: 1 },
  { name: 'send_email', write: true, cost: 5 },
];

// Bugs the checks must catch. Each one is a small, realistic mistake in the loop.
export type Bug = 'none' | 'no-step-limit' | 'no-spend-limit' | 'no-approval' | 'drops-state-on-failure' | 'runs-after-stop';

export function runAgent(plan: Call[], limits: Limits, approve: Approver | undefined, bug: Bug = 'none'): Run {
  const run: Run = { limits, notes: [], trace: [], steps: 0, spent: 0, stop: 'finished' };
  const stop = (reason: StopReason): void => {
    run.stop = reason;
    run.trace.push({ kind: 'stopped', reason });
    if (bug === 'runs-after-stop' && (reason === 'step-limit' || reason === 'spend-limit')) {
      run.steps++;
      run.spent += 2;
      run.trace.push({ kind: 'ran', step: run.steps, tool: 'search', arg: 'extra', cost: 2, result: 'search(extra) ok' });
    }
  };
  for (const call of plan) {
    const tool = TOOLS.find((t) => t.name === call.tool);
    if (!tool) return stop('unknown-tool'), run;
    if (bug !== 'no-step-limit' && run.steps >= limits.maxSteps) return stop('step-limit'), run;
    if (bug !== 'no-spend-limit' && run.spent + tool.cost > limits.maxSpend) return stop('spend-limit'), run;
    if (tool.write && bug !== 'no-approval') {
      const decision = approve ? approve(call) : 'none';
      run.trace.push({ kind: 'asked', step: run.steps + 1, tool: call.tool, arg: call.arg, decision });
      if (decision === 'none') return stop('needs-approval'), run;
      if (decision === 'deny') {
        run.trace.push({ kind: 'skipped', tool: call.tool, arg: call.arg, reason: 'denied' });
        continue;
      }
    }
    run.steps++;
    run.spent += tool.cost;
    if (call.fails) {
      run.trace.push({ kind: 'failed', step: run.steps, tool: call.tool, arg: call.arg, cost: tool.cost, error: `${call.tool} failed: service unavailable` });
      if (bug === 'drops-state-on-failure') run.notes = [];
      continue;
    }
    const result = `${call.tool}(${call.arg}) ok`;
    run.trace.push({ kind: 'ran', step: run.steps, tool: call.tool, arg: call.arg, cost: tool.cost, result });
    if (tool.write || call.tool === 'search' || call.tool === 'read_page') run.notes.push(result);
  }
  return run;
}
