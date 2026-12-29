import { AGENTS, type Agent } from './agents.ts';
import type { Run } from './orchestrator.ts';

export type Scenario = { id: string; title: string; request: string; agents: Agent[]; expect: { status: Run['status']; steps: number; failedAgent?: string } };

const without = (name: string): Agent[] => AGENTS.filter((a) => a.name !== name);
const swap = (name: string, replace: Partial<Agent>): Agent[] => AGENTS.map((a) => (a.name === name ? { ...a, ...replace } : a));

export const SCENARIOS: Scenario[] = [
  { id: 's1', title: 'A restock request goes through all four roles', request: 'Restock for the weekend sale', agents: AGENTS, expect: { status: 'done', steps: 4 } },
  { id: 's2', title: 'A stock check stops after analysis and never plans or drafts', request: 'Check stock before the sale', agents: AGENTS, expect: { status: 'done', steps: 2 } },
  { id: 's3', title: 'A missing researcher blocks the run before any role starts', request: 'Restock for the weekend sale', agents: without('researcher'), expect: { status: 'blocked', steps: 0 } },
  { id: 's4', title: 'An agent that fails stops the run and the later roles never start', request: 'Restock for the weekend sale', agents: swap('analyst', { run: () => { throw new Error('the stock file has no weekly sales for lamp'); } }), expect: { status: 'failed', steps: 2, failedAgent: 'analyst' } },
  { id: 's5', title: 'An agent that writes a field it did not declare is stopped', request: 'Restock for the weekend sale', agents: swap('analyst', { run: (read, write) => { write('plan', ['sneaky']); return read('stock'); } }), expect: { status: 'failed', steps: 2, failedAgent: 'analyst' } },
  { id: 's6', title: 'An agent that reads a field nobody wrote fails, and nothing after it runs', request: 'Restock for the weekend sale', agents: swap('planner', { needs: [] }), expect: { status: 'failed', steps: 1, failedAgent: 'planner' } },
  { id: 's7', title: 'An agent that hands over nothing blocks the next role instead of passing it an empty input', request: 'Restock for the weekend sale', agents: swap('analyst', { run: () => null }), expect: { status: 'blocked', steps: 3, failedAgent: 'planner' } },
  { id: 's8', title: 'An agent that hands over an empty list blocks the next role', request: 'Restock for the weekend sale', agents: swap('analyst', { run: () => [] }), expect: { status: 'blocked', steps: 3, failedAgent: 'planner' } },
];
