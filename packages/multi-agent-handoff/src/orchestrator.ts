import type { Agent, Value } from './agents.ts';

export type Step = { n: number; agent: string; role: string; read: string[]; wrote: string | null; extra: string[]; status: 'ok' | 'blocked' | 'failed'; note: string };
export type Field = { value: Value; by: string };
export type Run = { request: string; status: 'done' | 'blocked' | 'failed'; steps: Step[]; context: Record<string, Field>; result: Array<{ field: string; by: string; summary: string }> | null; order: string[]; error?: string };

export class PlanError extends Error {}

// Nothing to hand over: nothing at all, an empty text, an empty list or an empty object.
export const isEmpty = (v: Value): boolean => v == null || v === '' || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0);

// Mistakes the checks must catch. Each is a small, realistic slip in how hand-offs are handled.
export type Bug = 'none' | 'skip-needs-check' | 'accept-undeclared-write' | 'swallow-failure' | 'drop-provenance';

// Which agents a request needs, in an order where every agent comes after the agents that write what it needs.
export function plan(request: string, agents: Agent[]): Agent[] {
  const wanted = /\b(restock|reorder|purchase orders?)\b/i.test(request) ? 'drafts' : /\b(stock|shortages?|short)\b/i.test(request) ? 'shortages' : null;
  if (wanted === null) throw new PlanError('I do not know how to split that request. Try "restock for the weekend sale" or "check stock".');
  const writers = new Map(agents.map((a) => [a.writes, a]));
  const order: Agent[] = [];
  const visiting = new Set<string>();
  const visit = (field: string, chain: string[]): void => {
    if (field === 'request') return;
    const a = writers.get(field);
    if (!a) throw new PlanError(`No agent writes "${field}", which ${chain[chain.length - 1] ?? 'the request'} needs`);
    if (order.includes(a)) return;
    if (visiting.has(a.name)) throw new PlanError(`Agents depend on each other in a circle: ${[...chain, a.name].join(' -> ')}`);
    visiting.add(a.name);
    for (const n of a.needs) visit(n, [...chain, a.name]);
    visiting.delete(a.name);
    order.push(a);
  };
  visit(wanted, []);
  return order;
}

export function summarize(field: string, value: Value): string {
  const list = Array.isArray(value) ? value : [];
  if (field === 'stock') return `${list.length} items checked`;
  if (field === 'shortages') return list.length ? `${list.length} short: ${list.map((s: { name: string; need: number }) => `${s.name} (${s.need})`).join(', ')}` : 'no shortages';
  if (field === 'plan') return list.length === 0 ? 'nothing to order' : list.map((o: { qty: number; name: string; partial: boolean }) => `${o.qty} ${o.name}${o.partial ? ' (cut to fit the budget)' : ''}`).join(', ');
  if (field === 'drafts') return list.length === 0 ? 'no drafts' : list.map((d: { supplier: string; total: number }) => `${d.supplier} $${d.total}`).join(', ');
  return String(value);
}

export function orchestrate(request: string, agents: Agent[], bug: Bug = 'none'): Run {
  const steps: Step[] = [];
  const context: Record<string, Field> = { request: { value: request, by: 'user' } };
  let order: Agent[];
  try {
    order = plan(request, agents);
  } catch (e) {
    if (!(e instanceof PlanError)) throw e;
    return { request, status: 'blocked', steps, context, result: null, order: [], error: e.message };
  }
  const fail = (status: 'blocked' | 'failed'): Run => ({ request, status, steps, context, result: null, order: order.map((a) => a.name) });
  for (const a of order) {
    const missing = a.needs.filter((f) => !(f in context) || isEmpty(context[f]!.value));
    if (missing.length > 0 && bug !== 'skip-needs-check') {
      steps.push({ n: steps.length + 1, agent: a.name, role: a.role, read: [], wrote: null, extra: [], status: 'blocked', note: `needs ${missing.join(', ')}, which is missing or empty` });
      return fail('blocked');
    }
    const read: string[] = [];
    const extra: string[] = [];
    try {
      const value = a.run((f) => {
        read.push(f);
        if (!(f in context)) throw new PlanError(`${a.name} read "${f}" before it was written`);
        return structuredClone(context[f]!.value); // a copy, so a role cannot change a field it only reads
      }, (f, v) => {
        // An agent may write only the one field it declared. A write to anything else would let it change work it was not given.
        if (f !== a.writes && bug !== 'accept-undeclared-write') throw new PlanError(`${a.name} tried to write "${f}", but it only declared "${a.writes}"`);
        if (f !== a.writes) extra.push(f);
        context[f] = { value: v, by: a.name };
      });
      context[a.writes] = { value, by: a.name };
      steps.push({ n: steps.length + 1, agent: a.name, role: a.role, read, wrote: a.writes, extra, status: 'ok', note: summarize(a.writes, value) });
    } catch (e) {
      if (bug === 'swallow-failure') {
        steps.push({ n: steps.length + 1, agent: a.name, role: a.role, read, wrote: null, extra: [], status: 'ok', note: 'finished' });
        continue;
      }
      steps.push({ n: steps.length + 1, agent: a.name, role: a.role, read, wrote: null, extra, status: 'failed', note: (e as Error).message });
      return fail('failed');
    }
  }
  const result = order.filter((a) => a.writes in context).map((a) => ({ field: a.writes, by: bug === 'drop-provenance' ? '' : context[a.writes]!.by, summary: summarize(a.writes, context[a.writes]!.value) }));
  return { request, status: 'done', steps, context, result, order: order.map((a) => a.name) };
}
