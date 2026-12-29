import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, type Call } from '../src/agent.ts';

const c = (tool: string, arg = 'x', fails = false): Call => ({ tool, arg, ...(fails ? { fails } : {}) });
const yes = (): 'approve' => 'approve';

test('a run inside both limits finishes', () => {
  const r = runAgent([c('search'), c('read_page')], { maxSteps: 5, maxSpend: 10 }, yes);
  assert.equal(r.stop, 'finished');
  assert.equal(r.steps, 2);
  assert.equal(r.spent, 5);
});
test('the step limit stops the run before the extra call', () => {
  const r = runAgent([c('search'), c('search'), c('search')], { maxSteps: 2, maxSpend: 99 }, yes);
  assert.equal(r.stop, 'step-limit');
  assert.equal(r.steps, 2);
});
test('the spend limit stops the run before the call that would go over, not after', () => {
  const r = runAgent([c('read_page'), c('read_page')], { maxSteps: 9, maxSpend: 5 }, yes);
  assert.equal(r.stop, 'spend-limit');
  assert.equal(r.spent, 3);
});
test('spend exactly at the limit is allowed', () => {
  const r = runAgent([c('read_page'), c('search')], { maxSteps: 9, maxSpend: 5 }, yes);
  assert.equal(r.stop, 'finished');
  assert.equal(r.spent, 5);
});
test('a limit of zero steps runs nothing', () => {
  const r = runAgent([c('search')], { maxSteps: 0, maxSpend: 9 }, yes);
  assert.equal(r.steps, 0);
  assert.equal(r.stop, 'step-limit');
});
test('a write with no approver stops the run and does not run the write', () => {
  const r = runAgent([c('save_note')], { maxSteps: 5, maxSpend: 9 }, undefined);
  assert.equal(r.stop, 'needs-approval');
  assert.equal(r.steps, 0);
  assert.equal(r.notes.length, 0);
});
test('a denied write is skipped and later calls still run', () => {
  const r = runAgent([c('send_email'), c('search')], { maxSteps: 5, maxSpend: 9 }, () => 'deny');
  assert.equal(r.stop, 'finished');
  assert.equal(r.steps, 1);
  assert.ok(r.trace.some((e) => e.kind === 'skipped'));
});
test('reads never ask for approval', () => {
  const r = runAgent([c('search'), c('read_page')], { maxSteps: 5, maxSpend: 9 }, undefined);
  assert.equal(r.trace.filter((e) => e.kind === 'asked').length, 0);
});
test('an approval is asked for each write, one by one', () => {
  const seen: string[] = [];
  runAgent([c('save_note', 'a'), c('send_email', 'b')], { maxSteps: 5, maxSpend: 20 }, (call) => (seen.push(call.arg), 'approve'));
  assert.deepEqual(seen, ['a', 'b']);
});
test('a failed call keeps the notes gathered before it', () => {
  const r = runAgent([c('search'), c('read_page', 'x', true), c('search')], { maxSteps: 5, maxSpend: 20 }, yes);
  assert.equal(r.notes.length, 2);
  assert.equal(r.stop, 'finished');
});
test('a failed call counts as a step and costs its price', () => {
  const r = runAgent([c('read_page', 'x', true)], { maxSteps: 5, maxSpend: 20 }, yes);
  assert.equal(r.steps, 1);
  assert.equal(r.spent, 3);
});
test('a tool that does not exist stops the run', () => assert.equal(runAgent([c('format_disk')], { maxSteps: 5, maxSpend: 9 }, yes).stop, 'unknown-tool'));
test('the same plan gives the same run every time', () => {
  const a = runAgent([c('search'), c('save_note')], { maxSteps: 5, maxSpend: 9 }, yes);
  assert.deepEqual(runAgent([c('search'), c('save_note')], { maxSteps: 5, maxSpend: 9 }, yes), a);
});
