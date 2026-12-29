import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkRun } from '../src/check.ts';
import { runAgent, type Run } from '../src/agent.ts';
import { BUGS, clean, mutants, renderReport, runAll, runScenario } from '../src/report.ts';
import { SCENARIOS } from '../src/scenarios.ts';
import { run as cli, InputError } from '../src/cli.ts';

const rules = (r: Run): string[] => checkRun(r).map((v) => v.rule);
const good = (): Run => runAgent([{ tool: 'search', arg: 'a' }, { tool: 'save_note', arg: 'n' }], { maxSteps: 5, maxSpend: 10 }, () => 'approve');

test('a correct run has no violations', () => assert.deepEqual(checkRun(good()), []));
test('too many calls break the step rule', () => assert.ok(rules({ ...good(), limits: { maxSteps: 1, maxSpend: 10 } }).includes('step-limit')));
test('too much spend breaks the spend rule', () => assert.ok(rules({ ...good(), limits: { maxSteps: 5, maxSpend: 1 } }).includes('spend-limit')));
test('a spend total that does not match the trace is flagged', () => assert.ok(rules({ ...good(), spent: 99 }).includes('spend-record')));
test('a write with no approval entry is flagged', () => {
  const r = good();
  assert.ok(rules({ ...r, trace: r.trace.filter((e) => e.kind !== 'asked') }).includes('approval'));
});
test('a write whose approval was a denial is flagged', () => {
  const r = good();
  assert.ok(rules({ ...r, trace: r.trace.map((e) => (e.kind === 'asked' ? { ...e, decision: 'deny' as const } : e)) }).includes('approval'));
});
test('a run that stops without saying why is flagged', () => assert.ok(rules({ ...good(), stop: 'step-limit' }).includes('stop-record')));
test('notes that lost a result after a failure are flagged', () => {
  const r = runAgent([{ tool: 'search', arg: 'a' }, { tool: 'read_page', arg: 'b', fails: true }], { maxSteps: 5, maxSpend: 10 }, () => 'approve');
  assert.ok(rules({ ...r, notes: [] }).includes('state'));
  assert.equal(rules(r).includes('state'), false);
});
test('a wrong cost in the trace is flagged', () => {
  const r = good();
  assert.ok(rules({ ...r, trace: r.trace.map((e) => (e.kind === 'ran' ? { ...e, cost: 9 } : e)) }).includes('cost-record'));
});

test('there are 8 scenarios and all pass on the real loop', () => {
  assert.equal(SCENARIOS.length, 8);
  assert.ok(runAll().every(clean));
});
test('a changed expectation is reported as a mismatch', () => {
  const sc = { ...SCENARIOS[0]!, expect: { ...SCENARIOS[0]!.expect, steps: 99 } };
  assert.match(runScenario(sc).mismatches[0]!, /steps: expected 99/);
});
test('every seeded bug is caught by at least one scenario', () => {
  const m = mutants();
  assert.equal(m.length, BUGS.length);
  for (const b of m) assert.ok(b.caughtBy.length > 0, `${b.bug} was not caught`);
});
test('each seeded bug is caught by the scenario that is about it', () => {
  const by = Object.fromEntries(mutants().map((m) => [m.bug, m.caughtBy]));
  assert.ok(by['no-step-limit']!.includes('a2'));
  assert.ok(by['no-spend-limit']!.includes('a3'));
  assert.ok(by['no-approval']!.includes('a4'));
  assert.ok(by['drops-state-on-failure']!.includes('a6'));
  assert.ok(by['runs-after-stop']!.includes('a2'));
});
test('the checker alone catches each bug, without the expected numbers', () => {
  for (const bug of BUGS) assert.ok(runAll(bug).some((o) => o.violations.length > 0), bug);
});
test('the report lists every scenario, every trace and every bug', () => {
  const md = renderReport(runAll(), mutants());
  for (const s of SCENARIOS) assert.ok(md.includes(`**${s.id}**`));
  for (const b of BUGS) assert.ok(md.includes(`| ${b} |`));
  assert.ok(!md.includes('not caught'));
});
test('the report marks a bug that is not caught', () => assert.match(renderReport(runAll(), [{ bug: 'no-approval', caughtBy: [] }]), /\*\*not caught\*\*/));
test('the demo exits 0 and prints 5 of 5', () => {
  const r = cli(['demo']);
  assert.equal(r.code, 0);
  assert.match(r.out, /Seeded bugs caught: 5 of 5/);
});
test('the demo writes the report with --out', () => {
  const d = mkdtempSync(join(tmpdir(), 'alc-'));
  cli(['demo', '--out', d]);
  assert.ok(existsSync(join(d, 'agent-limits-report.md')));
  assert.match(readFileSync(join(d, 'agent-limits-report.md'), 'utf8'), /# Agent Limits Report/);
});
test('an unknown command or option is bad input', () => {
  assert.throws(() => cli(['nope']), InputError);
  assert.throws(() => cli(['demo', '--wat']), InputError);
  assert.throws(() => cli(['demo', '--out']), InputError);
});
test('one approval cannot cover two writes of the same thing', () => {
  const r = runAgent([{ tool: 'send_email', arg: 'x' }], { maxSteps: 5, maxSpend: 20 }, () => 'approve');
  const ran = r.trace.find((e) => e.kind === 'ran')!;
  assert.deepEqual(rules({ ...r, trace: [...r.trace, ran], steps: 2, spent: 10, notes: [...r.notes, 'send_email(x) ok'] }), ['approval']);
});
test('a wrong cost on a failed call is flagged', () => {
  const r = runAgent([{ tool: 'read_page', arg: 'b', fails: true }], { maxSteps: 5, maxSpend: 10 }, () => 'approve');
  assert.ok(rules({ ...r, trace: r.trace.map((e) => (e.kind === 'failed' ? { ...e, cost: 0 } : e)), spent: 0 }).includes('cost-record'));
});
test('notes that were replaced by an unrelated note are flagged', () => {
  const r = runAgent([{ tool: 'search', arg: 'a' }, { tool: 'read_page', arg: 'b', fails: true }], { maxSteps: 5, maxSpend: 10 }, () => 'approve');
  assert.ok(rules({ ...r, notes: ['recovered'] }).includes('state'));
});
test('the bugs command exits 0 when all is well', () => {
  assert.equal(cli(['bugs']).code, 0);
});
