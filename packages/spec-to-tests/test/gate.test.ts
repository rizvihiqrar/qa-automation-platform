import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { draftAll } from '../src/draft.ts';
import { gate, parseApprovals } from '../src/gate.ts';
import type { Decision } from '../src/gate.ts';
import { renderBlocked, renderPlan } from '../src/report.ts';
import { parseSpec } from '../src/spec.ts';

const tests = draftAll(parseSpec(readFileSync(new URL('../examples/spec.md', import.meta.url), 'utf8')));
const approvalsText = readFileSync(new URL('../examples/approvals.json', import.meta.url), 'utf8');
const ok = (o: Partial<Decision> = {}): Decision => ({ test: 'R1-T1', decision: 'approve', by: 'Priya Nair', at: '2026-01-05T09:10:00Z', ...o });

test('with no decisions every case is undecided and the gate is blocked', () => {
  const g = gate(tests, []);
  assert.equal(g.blocked, true);
  assert.equal(g.undecided.length, 13);
  assert.ok(g.rows.every((r) => r.status === 'undecided'));
});

test('one missing decision is enough to block, and the case is named', () => {
  const all = parseApprovals(approvalsText);
  const g = gate(tests, all.filter((d) => d.test !== 'R8-T3'));
  assert.equal(g.blocked, true);
  assert.deepEqual(g.undecided, ['R8-T3']);
  assert.equal(gate(tests, all).blocked, false);
});

test('the seeded wrong requirement is caught: R6 is a question for the spec owner, with who and why', () => {
  const g = gate(tests, parseApprovals(approvalsText));
  assert.deepEqual(g.questions.map((q) => q.requirement), ['R6']);
  assert.deepEqual(g.questions[0]!.by, ['Marcus Webb']);
  assert.match(g.questions[0]!.notes[0]!, /never deleted/);
  assert.equal(g.rows.filter((r) => r.status === 'approved').length, 12);
});

test('a later decision for a case wins and the earlier one stays in the log as superseded', () => {
  const g = gate(tests, [ok({ decision: 'reject', note: 'wrong', at: '2026-01-05T09:00:00Z' }), ok({ at: '2026-01-05T10:00:00Z' })]);
  assert.equal(g.rows.find((r) => r.test.id === 'R1-T1')!.status, 'approved');
  assert.deepEqual(g.log.map((l) => l.superseded), [true, false]);
  assert.equal(g.questions.length, 0); // the rejection no longer stands
});

test('a decision for a case that was never drafted is refused', () => {
  assert.throws(() => gate(tests, [ok({ test: 'R99-T1' })]), /not drafted: R99-T1/);
});

test('the drafting agent cannot decide its own cases, in any capitals', () => {
  for (const by of ['stub-drafter', ' Stub-Drafter ']) assert.throws(() => parseApprovals(JSON.stringify([ok({ by })])), /cannot decide its own cases/);
});

test('a decision needs a name, a real date and, for a rejection, a reason', () => {
  assert.throws(() => parseApprovals(JSON.stringify([ok({ by: '   ' })])), /name of the person/);
  assert.throws(() => parseApprovals(JSON.stringify([ok({ at: 'yesterday' })])), /date and time/);
  assert.throws(() => parseApprovals(JSON.stringify([ok({ decision: 'reject' })])), /needs a note/);
  assert.throws(() => parseApprovals(JSON.stringify([ok({ decision: 'reject', note: '  ' })])), /needs a note/);
  assert.throws(() => parseApprovals(JSON.stringify([ok({ decision: 'maybe' as never })])), /approve or reject/);
  assert.throws(() => parseApprovals(JSON.stringify([{ decision: 'approve', by: 'a', at: '2026-01-01T00:00:00Z' }])), /has no test/);
});

test('the approvals file must be valid JSON and a list', () => {
  assert.throws(() => parseApprovals('{ nope'), /not valid JSON/);
  assert.throws(() => parseApprovals('{}'), /must be a list/);
  assert.throws(() => parseApprovals('[1]'), /not an object/);
  assert.deepEqual(parseApprovals('[]'), []);
});

test('the name is trimmed before it is kept', () => {
  assert.equal(parseApprovals(JSON.stringify([ok({ by: '  Priya Nair ' })]))[0]!.by, 'Priya Nair');
});

test('the released plan lists who approved each case, leaves rejected cases out of the approved cases, and asks the spec owner', () => {
  const md = renderPlan(gate(tests, parseApprovals(approvalsText)));
  assert.match(md, /12 of 13 drafted cases were approved by a named person/);
  assert.match(md, /\| R1-T1 \| R1 \| positive \| approved \| Priya Nair \| 2026-01-05T09:10:00Z \|/);
  assert.match(md, /## Questions For The Spec Owner/);
  const approvedSection = md.slice(md.indexOf('## Approved Cases'));
  assert.ok(approvedSection.includes('### R5-T1'));
  assert.ok(!approvedSection.includes('### R6-T1'));
});

test('with no rejection there is no question section', () => {
  const all = parseApprovals(approvalsText).map((d) => (d.decision === 'reject' ? { ...d, decision: 'approve' as const } : d));
  assert.ok(!renderPlan(gate(tests, all)).includes('Questions For The Spec Owner'));
});

test('a table cell cannot be broken by a pipe or a new line in a name or note', () => {
  const d = parseApprovals(approvalsText).map((x) => (x.test === 'R6-T1' ? { ...x, by: 'A | B', note: 'line one\nline two | three' } : x));
  const md = renderPlan(gate(tests, d));
  assert.match(md, /A \\\| B/);
  assert.ok(!/\| line one\nline two/.test(md));
  assert.match(md, /line one line two \\\| three/);
});

test('the blocked message says how many cases wait and that nothing is released', () => {
  const text = renderBlocked(gate(tests, []));
  assert.match(text, /^Blocked: 13 of 13 drafted cases have no decision yet/);
  assert.match(text, /Nothing is released/);
});

test('the decision with the latest time wins, whatever the order in the file', () => {
  const g = gate(tests, [ok({ decision: 'reject', note: 'newer', at: '2026-01-05T10:00:00Z' }), ok({ at: '2026-01-05T09:00:00Z' })]);
  assert.equal(g.rows.find((r) => r.test.id === 'R1-T1')!.status, 'rejected');
  assert.deepEqual(g.log.map((l) => l.superseded), [false, true]);
  const tie = gate(tests, [ok({ decision: 'reject', note: 'x', at: '2026-01-05T10:00:00Z' }), ok({ at: '2026-01-05T10:00:00Z' })]);
  assert.equal(tie.rows.find((r) => r.test.id === 'R1-T1')!.status, 'approved'); // a tie goes to the later line
});

test('the time must be a full date and time, not a loose string that a date parser accepts', () => {
  for (const at of ['5', '2026', 'Jan 5 2026', '2026-01-05', '2026-01-05 09:10']) assert.throws(() => parseApprovals(JSON.stringify([ok({ at })])), /date and time/, at);
  for (const at of ['2026-01-05T09:10Z', '2026-01-05T09:10:00+02:00', '2026-01-05T09:10:00.250Z']) assert.equal(parseApprovals(JSON.stringify([ok({ at })])).length, 1, at);
});

test('the agent name is refused however it is spelled', () => {
  for (const by of ['stub_drafter', 'Stub Drafter', 'STUB-DRAFTER', 'stub.drafter']) assert.throws(() => parseApprovals(JSON.stringify([ok({ by })])), /cannot decide its own cases/, by);
});

test('a gate with no drafted cases is blocked, not released', () => {
  assert.equal(gate([], []).blocked, true);
  assert.match(renderBlocked(gate([], [])), /no drafted cases/);
});
