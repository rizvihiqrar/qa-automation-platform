import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENTS, INVENTORY, type Agent } from '../src/agents.ts';
import { isEmpty, orchestrate, plan, PlanError, summarize } from '../src/orchestrator.ts';
import { BUGS, checkRun, mutants, runAll } from '../src/check.ts';
import { SCENARIOS } from '../src/scenarios.ts';
import { tracePage } from '../src/trace.ts';
import { run as cli, InputError } from '../src/cli.ts';

const names = (a: Agent[]): string[] => a.map((x) => x.name);
const full = () => orchestrate('Restock for the weekend sale', AGENTS);

test('a restock request uses all four roles in order, a stock check uses two', () => {
  assert.deepEqual(names(plan('Restock for the weekend sale', AGENTS)), ['researcher', 'analyst', 'planner', 'executor']);
  assert.deepEqual(names(plan('Check stock before the sale', AGENTS)), ['researcher', 'analyst']);
});
test('a request nobody can split is a plan error that suggests what to ask', () => assert.throws(() => plan('Paint the shop', AGENTS), /Try "restock/));
test('a missing role is named, with the field that nobody writes', () => {
  assert.throws(() => plan('restock', AGENTS.filter((a) => a.name !== 'researcher')), /No agent writes "stock", which analyst needs/);
});
test('agents that depend on each other in a circle are refused, naming the circle', () => {
  const loop: Agent[] = [
    { name: 'a', role: 'x', needs: ['b-out'], writes: 'a-out', run: () => 1 },
    { name: 'b', role: 'y', needs: ['a-out'], writes: 'b-out', run: () => 2 },
    { name: 'c', role: 'z', needs: ['a-out'], writes: 'drafts', run: () => 3 },
  ];
  assert.throws(() => plan('restock', loop), /circle: c -> a -> b -> a/);
});
test('the plan error from a bad request becomes a blocked run, not a crash', () => {
  const r = orchestrate('Paint the shop', AGENTS);
  assert.equal(r.status, 'blocked');
  assert.equal(r.steps.length, 0);
  assert.match(r.error!, /do not know how to split/);
});

test('the full run finishes with four ok steps, each reading only what was written before it', () => {
  const r = full();
  assert.equal(r.status, 'done');
  assert.deepEqual(r.steps.map((s) => [s.agent, s.read, s.wrote]), [['researcher', [], 'stock'], ['analyst', ['stock'], 'shortages'], ['planner', ['shortages'], 'plan'], ['executor', ['plan'], 'drafts']]);
});
test('the shortages are worked out from a weekend sale of 1.5 times normal sales', () => {
  const r = full();
  const s = r.context.shortages!.value as Array<{ sku: string; need: number }>;
  assert.deepEqual(s.map((x) => [x.sku, x.need]), [['shelf', 5], ['stool', 6], ['lamp', 2]]);
});
test('the plan puts the most urgent shortage first and cuts the last order to fit the budget', () => {
  const plan1 = full().context.plan!.value as Array<{ sku: string; qty: number; cost: number; partial: boolean }>;
  assert.deepEqual(plan1.map((o) => [o.sku, o.qty, o.partial]), [['stool', 6, false], ['lamp', 2, false], ['shelf', 4, true]]);
  assert.ok(plan1.reduce((s, o) => s + o.cost, 0) <= INVENTORY.budget);
});
test('the drafts are grouped by supplier and are drafts only', () => {
  const d = full().context.drafts!.value as Array<{ supplier: string; status: string; total: number }>;
  assert.deepEqual(d.map((x) => [x.supplier, x.status, x.total]), [['Bright Co', 'draft', 44], ['Cedar Packaging', 'draft', 112], ['North Mill', 'draft', 90]]);
});
test('the combined result has one line per role and names who wrote each', () => {
  const r = full();
  assert.deepEqual(r.result!.map((x) => [x.field, x.by]), [['stock', 'researcher'], ['shortages', 'analyst'], ['plan', 'planner'], ['drafts', 'executor']]);
  assert.match(r.result![2]!.summary, /4 Cedar shelf \(cut to fit the budget\)/);
});
test('summaries read well for an empty list and an unknown field', () => {
  assert.equal(summarize('shortages', []), 'no shortages');
  assert.equal(summarize('other', 7), '7');
});

test('an agent that throws stops the run with its message, keeps what was written, and starts nobody after it', () => {
  const sc = SCENARIOS.find((s) => s.id === 's4')!;
  const r = orchestrate(sc.request, sc.agents);
  assert.equal(r.status, 'failed');
  assert.deepEqual(r.steps.map((s) => s.status), ['ok', 'failed']);
  assert.match(r.steps[1]!.note, /no weekly sales for lamp/);
  assert.ok('stock' in r.context);
  assert.equal(r.result, null);
});
test('an agent may write only the field it declared', () => {
  const sc = SCENARIOS.find((s) => s.id === 's5')!;
  const r = orchestrate(sc.request, sc.agents);
  assert.equal(r.status, 'failed');
  assert.match(r.steps[1]!.note, /tried to write "plan", but it only declared "shortages"/);
  assert.ok(!('plan' in r.context));
});
test('an agent that returns nothing blocks the next role', () => {
  const sc = SCENARIOS.find((s) => s.id === 's7')!;
  const r = orchestrate(sc.request, sc.agents);
  assert.equal(r.status, 'blocked');
  assert.match(r.steps[2]!.note, /needs shortages, which is missing or empty/);
});
test('an agent that reads a field that was never written fails with a clear message', () => {
  const sc = SCENARIOS.find((s) => s.id === 's6')!;
  assert.match(orchestrate(sc.request, sc.agents).steps[0]!.note, /read "shortages" before it was written/);
});
test('the request is in the context, written by the user', () => assert.deepEqual(full().context.request, { value: 'Restock for the weekend sale', by: 'user' }));

test('there are 8 scenarios, and the real orchestrator passes every rule on all of them', () => {
  assert.equal(SCENARIOS.length, 8);
  for (const o of runAll()) assert.deepEqual(o.findings, [], o.scenario.id);
});
test('checkRun flags a result with no agent named', () => {
  const r = full();
  const broken = { ...r, result: r.result!.map((x) => ({ ...x, by: '' })) };
  assert.ok(checkRun(broken, 'x').some((f) => f.rule === 'provenance'));
});
test('checkRun flags a finished-looking run that has a result after a failure', () => {
  const sc = SCENARIOS.find((s) => s.id === 's4')!;
  const r = orchestrate(sc.request, sc.agents);
  assert.ok(checkRun({ ...r, result: [] }, 'x').some((f) => f.rule === 'no-result-on-stop'));
});
test('checkRun flags a step that ran after a failed step', () => {
  const r = full();
  const steps = r.steps.map((s, i) => (i === 1 ? { ...s, status: 'failed' as const } : s));
  assert.ok(checkRun({ ...r, steps, status: 'failed', result: null }, 'x').some((f) => f.rule === 'stop-on-failure'));
});
test('checkRun flags a read of a field that was not written yet', () => {
  const r = full();
  const steps = r.steps.map((s, i) => (i === 1 ? { ...s, read: ['plan'] } : s));
  assert.ok(checkRun({ ...r, steps }, 'x').some((f) => f.rule === 'needs-first'));
});
test('there are 4 seeded mistakes and each is caught', () => {
  const m = mutants();
  assert.equal(m.length, BUGS.length);
  for (const b of m) assert.ok(b.rules.length > 0, b.bug);
});
test('each mistake is caught by the rule that fits it', () => {
  const by = Object.fromEntries(mutants().map((m) => [m.bug, m.rules]));
  assert.ok(by['accept-undeclared-write']!.includes('declared-only'));
  assert.ok(by['swallow-failure']!.includes('stop-on-failure'));
  assert.ok(by['drop-provenance']!.includes('provenance'));
  assert.ok(by['skip-needs-check']!.includes('expected'));
});

test('the trace page lists every step and the combined result, and escapes text', () => {
  const html = tracePage(full());
  assert.equal((html.match(/<tr class="ok">/g) ?? []).length, 4);
  assert.match(html, /\(from analyst\)/);
  const nasty = orchestrate('<script>restock</script>', AGENTS);
  assert.ok(!tracePage(nasty).includes('<script'));
  assert.ok(tracePage(nasty).includes('&lt;script&gt;restock'));
});
test('the trace page for a stopped run says there is no combined result', () => {
  const sc = SCENARIOS.find((s) => s.id === 's4')!;
  const html = tracePage(orchestrate(sc.request, sc.agents));
  assert.match(html, /No combined result: the run failed/);
  assert.match(html, /class="pill failed"/);
});
test('the demo exits 0 and says 4 of 4', () => {
  const r = cli(['demo']);
  assert.equal(r.code, 0);
  assert.match(r.out, /Seeded mistakes caught: 4 of 4/);
});
test('the demo writes one trace page per scenario with --out', () => {
  const d = mkdtempSync(join(tmpdir(), 'ma-'));
  cli(['demo', '--out', d]);
  assert.equal(readdirSync(d).filter((f) => f.endsWith('.html')).length, 8);
  assert.ok(existsSync(join(d, 'trace-s1.html')));
  assert.match(readFileSync(join(d, 'trace-s1.html'), 'utf8'), /Hand-off trace/);
});
test('an unknown command or option is bad input', () => {
  assert.throws(() => cli(['nope']), InputError);
  assert.throws(() => cli(['demo', '--wat']), InputError);
  assert.throws(() => cli(['demo', '--out']), InputError);
});
test('PlanError is an Error', () => assert.ok(new PlanError('x') instanceof Error));

test('an empty list blocks the next role, and so do an empty text and an empty object', () => {
  assert.equal(isEmpty([]), true);
  assert.equal(isEmpty(''), true);
  assert.equal(isEmpty({}), true);
  assert.equal(isEmpty(null), true);
  assert.equal(isEmpty(0), false);
  assert.equal(isEmpty(['x']), false);
  const sc = SCENARIOS.find((s) => s.id === 's8')!;
  const r = orchestrate(sc.request, sc.agents);
  assert.equal(r.status, 'blocked');
  assert.match(r.steps[2]!.note, /needs shortages, which is missing or empty/);
});
test('a role cannot change a field it only reads: it gets a copy', () => {
  const nosy: Agent[] = AGENTS.map((a) => (a.name === 'analyst' ? { ...a, run: (read, write) => { (read('stock') as unknown[]).length = 0; return a.run(read, write); } } : a));
  const r = orchestrate('Restock for the weekend sale', nosy);
  assert.equal((r.context.stock!.value as unknown[]).length, 4);
});
test('a request is routed by whole words: in order of urgency is still only a stock check', () => {
  assert.deepEqual(names(plan('Check stock levels in order of urgency', AGENTS)), ['researcher', 'analyst']);
  assert.deepEqual(names(plan('Reorder the lamps', AGENTS)), ['researcher', 'analyst', 'planner', 'executor']);
  assert.deepEqual(names(plan('Draft a purchase order', AGENTS)), ['researcher', 'analyst', 'planner', 'executor']);
  assert.throws(() => plan('Look at the border', AGENTS), PlanError);
});
test('an empty plan and empty drafts read as plain words, not a blank line', () => {
  assert.equal(summarize('plan', []), 'nothing to order');
  assert.equal(summarize('drafts', []), 'no drafts');
});
test('a step that is ok but wrote nothing is flagged as a swallowed failure', () => {
  const r = full();
  const steps = r.steps.map((s, i) => (i === 1 ? { ...s, wrote: null } : s));
  assert.ok(checkRun({ ...r, steps }, 'x').some((f) => f.rule === 'stop-on-failure' && /swallowed/.test(f.detail)));
});
