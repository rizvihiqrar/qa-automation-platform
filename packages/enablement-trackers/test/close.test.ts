import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { blockingText, checkClose, findCycles, parseCalendar, parseTasks, whatBlocksTheClose } from '../src/close.ts';
import { InputError } from '../src/validate.ts';
import { cal, close, j, rules, task } from './helpers.ts';

const HEAD = 'id,name,owner,due_day,depends_on,status';
const csv = (...rows: string[]): string => `${[HEAD, ...rows].join('\n')}\n`;

describe('missing owner', () => {
  test('blank owner is flagged', () => assert.deepEqual(rules(close([task('T1', { owner: '' }), task('T9')])), ['missing-owner:T1']));
  test('an owner is clean', () => assert.deepEqual(close([task('T9')]).findings, []));
  test('a done task with no owner is still flagged', () => assert.deepEqual(rules(close([task('T1', { owner: '', status: 'done' }), task('T9')])), ['missing-owner:T1']));
});

describe('missing and due-before dependencies', () => {
  test('a dependency that does not exist', () => assert.deepEqual(rules(close([task('T9', { dependsOn: ['X1'] })])), ['missing-dependency:T9 X1']));
  test('two missing dependencies give two findings', () => assert.equal(close([task('T9', { dependsOn: ['X1', 'X2'] })]).findings.length, 2));
  test('due before the dependency is flagged', () => assert.deepEqual(rules(close([task('T1', { dueDay: 5 }), task('T9', { dueDay: 4, dependsOn: ['T1'] })])), ['due-before-dependency:T9 T1']));
  test('due the same day as the dependency is clean (boundary)', () => assert.deepEqual(close([task('T1', { dueDay: 5 }), task('T9', { dueDay: 5, dependsOn: ['T1'] })]).findings, []));
  test('due one day after the dependency is clean', () => assert.deepEqual(close([task('T1', { dueDay: 5 }), task('T9', { dueDay: 6, dependsOn: ['T1'] })]).findings, []));
  test('a missing dependency is not also called due-before', () => assert.ok(!rules(close([task('T9', { dependsOn: ['X1'] })])).some((r) => r.startsWith('due-before'))));
  test('one late dependency among several is named', () => assert.deepEqual(rules(close([task('T1', { dueDay: 2 }), task('T2', { dueDay: 9 }), task('T9', { dueDay: 5, dependsOn: ['T1', 'T2'] })])), ['due-before-dependency:T9 T2']));
});

describe('circular dependencies', () => {
  test('two tasks waiting for each other', () => assert.deepEqual(rules(close([task('T1', { dependsOn: ['T2'] }), task('T2', { dependsOn: ['T1'] }), task('T9')])), ['circular-dependency:T1 T2']));
  test('a task waiting for itself', () => assert.deepEqual(rules(close([task('T1', { dependsOn: ['T1'] }), task('T9')])), ['circular-dependency:T1']));
  test('a ring of three is one finding', () => assert.deepEqual(rules(close([task('T1', { dependsOn: ['T3'] }), task('T2', { dependsOn: ['T1'] }), task('T3', { dependsOn: ['T2'] }), task('T9')])), ['circular-dependency:T1 T2 T3']));
  test('two separate cycles are two findings', () => assert.equal(close([task('A1', { dependsOn: ['A2'] }), task('A2', { dependsOn: ['A1'] }), task('B1', { dependsOn: ['B2'] }), task('B2', { dependsOn: ['B1'] }), task('T9')]).findings.filter((f) => f.rule === 'circular-dependency').length, 2));
  test('a task after a cycle is not itself called circular', () => assert.deepEqual(rules(close([task('T1', { dependsOn: ['T2'] }), task('T2', { dependsOn: ['T1'] }), task('T3', { dependsOn: ['T1'] }), task('T9')])).filter((r) => r.startsWith('circular')), ['circular-dependency:T1 T2']));
  test('a diamond is not a cycle', () => assert.deepEqual(findCycles([task('A'), task('B', { dependsOn: ['A'] }), task('C', { dependsOn: ['A'] }), task('D', { dependsOn: ['B', 'C'] })]), []));
  test('a straight chain is not a cycle', () => assert.deepEqual(findCycles([task('A'), task('B', { dependsOn: ['A'] }), task('C', { dependsOn: ['B'] })]), []));
  test('a missing dependency is not a cycle', () => assert.deepEqual(findCycles([task('A', { dependsOn: ['Z'] })]), []));
  test('a chain of 5000 tasks does not overflow the stack', () => { const t = Array.from({ length: 5000 }, (_, i) => task(`T${i}`, { dependsOn: i === 0 ? [] : [`T${i - 1}`] })); assert.deepEqual(findCycles(t), []); });
  test('a cycle at the end of a 3000-task chain is found', () => { const t = Array.from({ length: 3000 }, (_, i) => task(`T${i}`, { dependsOn: [i === 0 ? 'T2999' : `T${i - 1}`] })); assert.equal(findCycles(t)[0]?.length, 3000); });
});

describe('overdue and the calendar', () => {
  const c = { closeStart: '2027-03-01' };
  test('not done and due before the as-of date is overdue', () => assert.deepEqual(rules(close([task('T1', { dueDay: 1 }), task('T9', { dueDay: 5 })], c, '2027-03-02')), ['overdue:T1']));
  test('due on the as-of date is not overdue (boundary)', () => assert.deepEqual(close([task('T9', { dueDay: 2 })], c, '2027-03-02').findings, []));
  test('due the day before the as-of date is overdue (boundary)', () => assert.deepEqual(rules(close([task('T9', { dueDay: 1 })], c, '2027-03-02')), ['overdue:T9']));
  test('a done task is never overdue', () => assert.deepEqual(close([task('T9', { dueDay: 1, status: 'done' })], c, '2027-03-30').findings, []));
  test('a task in progress is overdue and says so', () => assert.match(close([task('T9', { dueDay: 1, status: 'doing' })], c, '2027-03-02').findings[0]?.message ?? '', /still in progress/));
  test('a task not started says so', () => assert.match(close([task('T9', { dueDay: 1 })], c, '2027-03-02').findings[0]?.message ?? '', /not started/));
  test('the weekend does not count as a business day: Friday day 5, Monday day 6', () => { const r = close([task('T9', { dueDay: 6 })], c, '2027-03-07'); assert.equal(r.dueDates.get('T9'), '2027-03-08'); assert.deepEqual(r.findings, []); });
  test('a task due Friday is overdue on the Saturday', () => assert.deepEqual(rules(close([task('T9', { dueDay: 5 })], c, '2027-03-06')), ['overdue:T9']));
  test('a task due Friday is not overdue on the Friday', () => assert.deepEqual(close([task('T9', { dueDay: 5 })], c, '2027-03-05').findings, []));
  test('a holiday moves the due date a day later', () => assert.equal(close([task('T9', { dueDay: 2 })], { ...c, holidays: [{ date: '2027-03-02', name: 'H' }] }).dueDates.get('T9'), '2027-03-03'));
  test('with that holiday the task is not overdue on the holiday', () => assert.deepEqual(close([task('T9', { dueDay: 2 })], { ...c, holidays: [{ date: '2027-03-02', name: 'H' }] }, '2027-03-03').findings, []));
  test('the close starting on a Saturday begins on the Monday', () => assert.equal(close([task('T9', { dueDay: 1 })], { closeStart: '2027-03-06' }).dueDates.get('T9'), '2027-03-08'));
  test('closeDay counts business days through the as-of date', () => assert.equal(close([task('T9')], c, '2027-03-04').closeDay, 4));
  test('closeDay is 0 before the close starts', () => assert.equal(close([task('T9')], c, '2027-02-20').closeDay, 0));
  test('a bad as-of date is bad input', () => assert.throws(() => close([task('T9')], c, '2027-02-30'), /not a real/));
  test('findings order: owner and dependency findings come before overdue', () => assert.ok(rules(close([task('T1', { owner: '', dueDay: 1 }), task('T9', { dueDay: 5 })], c, '2027-03-04')).indexOf('missing-owner:T1') < rules(close([task('T1', { owner: '', dueDay: 1 }), task('T9', { dueDay: 5 })], c, '2027-03-04')).indexOf('overdue:T1')));
  test('tasks come back sorted by due day then id', () => assert.deepEqual(close([task('B', { dueDay: 2 }), task('A', { dueDay: 2 }), task('C', { dueDay: 1 })]).tasks.map((t) => t.id), ['C', 'A', 'B']));
});

describe('what blocks the close', () => {
  const chain3 = [task('A', { dueDay: 1 }), task('B', { dueDay: 2, dependsOn: ['A'] }), task('C', { dueDay: 3, dependsOn: ['B'] })];
  test('a done sign-off means nothing blocks', () => { const b = whatBlocksTheClose([task('A', { status: 'done' })], 'A'); assert.ok(b.clear); assert.deepEqual(b.blockers, []); });
  test('a done sign-off ignores unfinished tasks before it', () => assert.ok(whatBlocksTheClose([task('A'), task('B', { status: 'done', dependsOn: ['A'] })], 'B').clear));
  test('a lone sign-off blocks itself and can start now', () => { const b = whatBlocksTheClose([task('A')], 'A'); assert.deepEqual(b.chain.map((t) => t.id), ['A']); assert.deepEqual(b.ready.map((t) => t.id), ['A']); });
  test('a chain of three lists all three', () => assert.deepEqual(whatBlocksTheClose(chain3, 'C').chain.map((t) => t.id), ['A', 'B', 'C']));
  test('only the first is ready in a chain', () => assert.deepEqual(whatBlocksTheClose(chain3, 'C').ready.map((t) => t.id), ['A']));
  test('a done task drops out of the chain', () => assert.deepEqual(whatBlocksTheClose([{ ...task('A'), status: 'done' }, task('B', { dependsOn: ['A'] }), task('C', { dependsOn: ['B'] })], 'C').chain.map((t) => t.id), ['B', 'C']));
  test('a done task hides the unfinished tasks behind it', () => assert.deepEqual(whatBlocksTheClose([task('A'), task('B', { status: 'done', dependsOn: ['A'] }), task('C', { dependsOn: ['B'] })], 'C').blockers.map((t) => t.id), ['C']));
  test('unrelated unfinished tasks are not blockers', () => assert.deepEqual(whatBlocksTheClose([task('X'), ...chain3], 'C').blockers.map((t) => t.id), ['A', 'B', 'C']));
  test('the longest chain wins over a shorter one', () => assert.deepEqual(whatBlocksTheClose([task('A'), task('B', { dependsOn: ['A'] }), task('S'), task('Z', { dependsOn: ['B', 'S'] })], 'Z').chain.map((t) => t.id), ['A', 'B', 'Z']));
  test('equal chains tie on the lower id', () => assert.deepEqual(whatBlocksTheClose([task('A'), task('B'), task('Z', { dependsOn: ['B', 'A'] })], 'Z').chain.map((t) => t.id), ['A', 'Z']));
  test('both branches are blockers even when one is not in the chain', () => assert.equal(whatBlocksTheClose([task('A'), task('S'), task('Z', { dependsOn: ['A', 'S'] })], 'Z').blockers.length, 3));
  test('a diamond counts each task once', () => assert.equal(whatBlocksTheClose([task('A'), task('B', { dependsOn: ['A'] }), task('C', { dependsOn: ['A'] }), task('D', { dependsOn: ['B', 'C'] })], 'D').blockers.length, 4));
  test('a missing dependency is listed and stops the task being ready', () => { const b = whatBlocksTheClose([task('A', { dependsOn: ['Q9'] }), task('B', { dependsOn: ['A'] })], 'B'); assert.deepEqual(b.missing, ['Q9']); assert.deepEqual(b.ready, []); });
  test('a cycle upstream gives no chain and says so', () => { const b = whatBlocksTheClose([task('A', { dependsOn: ['B'] }), task('B', { dependsOn: ['A'] }), task('C', { dependsOn: ['A'] })], 'C'); assert.ok(b.cyclic); assert.deepEqual(b.chain, []); });
  test('a cycle that the sign-off does not wait for is ignored', () => assert.ok(!whatBlocksTheClose([task('A', { dependsOn: ['B'] }), task('B', { dependsOn: ['A'] }), task('C')], 'C').cyclic));
  test('an unknown sign-off task is bad input', () => assert.throws(() => whatBlocksTheClose([task('A')], 'Z'), /not in the tasks file/));
  test('blockers are sorted by due day then id', () => assert.deepEqual(whatBlocksTheClose([task('B', { dueDay: 2 }), task('A', { dueDay: 2 }), task('Z', { dueDay: 3, dependsOn: ['A', 'B'] })], 'Z').blockers.map((t) => t.id), ['A', 'B', 'Z']));
  test('the words: one blocker', () => assert.match(blockingText(close([task('T9')]))[0] ?? '', /^1 unfinished task holds up the sign-off, T9/));
  test('the words: several blockers', () => assert.match(blockingText(close([task('T1'), task('T9', { dependsOn: ['T1'], dueDay: 2 })]))[0] ?? '', /^2 unfinished tasks hold up/));
  test('the words name the chain, owner and date', () => assert.match(blockingText(close([task('T1'), task('T9', { dependsOn: ['T1'], dueDay: 2 })])).join(' '), /T1 Task T1 \(Ann, due business day 1, 2027-03-01, todo\), then T9/));
  test('a sign-off that is the only unfinished task and in progress says so, not "can start now"', () => { const t = blockingText(close([task('T1', { status: 'done' }), task('T9', { dependsOn: ['T1'], status: 'doing' })])).join(' '); assert.match(t, /The sign-off is the only unfinished task: T9 Task T9 \(Ann, due business day 1, 2027-03-01, doing\)/); assert.doesNotMatch(t, /sign-off can start now/); });
  test('a sign-off that is the only unfinished task and not started says the same', () => assert.match(blockingText(close([task('T9')])).join(' '), /The sign-off is the only unfinished task/));
  test('the words say when nothing blocks', () => assert.match(blockingText(close([task('T9', { status: 'done' })]))[0] ?? '', /^Nothing blocks the close/));
  test('the words say a cycle must be fixed first', () => assert.ok(blockingText(close([task('T1', { dependsOn: ['T9'] }), task('T9', { dependsOn: ['T1'] })])).some((l) => /circular dependency/.test(l))));
  test('the words list tasks that are not in the file', () => assert.ok(blockingText(close([task('T9', { dependsOn: ['X1'] })])).some((l) => /not in the file: X1/.test(l))));
  test('a task with no owner reads "no owner" in the words', () => assert.match(blockingText(close([task('T9', { owner: '' })])).join(' '), /no owner/));
  test('blocking does not add findings', () => assert.deepEqual(close([task('T1'), task('T9', { dependsOn: ['T1'], dueDay: 2 })]).findings, []));
});

describe('parsing the tasks file', () => {
  test('reads a row', () => assert.deepEqual(parseTasks(csv('T1,Do it,Ann,3,,todo'))[0], { id: 'T1', name: 'Do it', owner: 'Ann', dueDay: 3, dependsOn: [], status: 'todo' }));
  test('reads dependencies split by semicolons and drops repeats', () => assert.deepEqual(parseTasks(csv('T1,x,Ann,3,A; B;A,todo'))[0]?.dependsOn, ['A', 'B']));
  test('reads columns in any order', () => assert.equal(parseTasks('status,id,name,owner,due_day,depends_on\ntodo,T1,x,Ann,2,\n')[0]?.dueDay, 2));
  test('reads uppercase headers and a status in capitals', () => assert.equal(parseTasks('ID,Name,Owner,Due_Day,Depends_On,Status\nT1,x,Ann,2,,DONE\n')[0]?.status, 'done'));
  test('a missing column is named', () => assert.throws(() => parseTasks('id,name\nT1,x\n'), /missing columns "owner"/));
  test('a header and no rows is bad input', () => assert.throws(() => parseTasks(`${HEAD}\n`), /no tasks/));
  test('an empty file is bad input', () => assert.throws(() => parseTasks(''), InputError));
  test('a repeated column is bad input', () => assert.throws(() => parseTasks(`${HEAD},id\nT1,x,Ann,1,,todo,T1\n`), /appears twice/));
  test('a duplicate task id is bad input', () => assert.throws(() => parseTasks(csv('T1,x,Ann,1,,todo', 'T1,y,Ann,2,,todo')), /appears twice/));
  test('a blank name is bad input', () => assert.throws(() => parseTasks(csv('T1,,Ann,1,,todo')), /blank/));
  for (const due of ['0', '61', '-1', '1.5', 'x', '', '1e1']) test(`a due day of "${due}" is bad input`, () => assert.throws(() => parseTasks(csv(`T1,x,Ann,${due},,todo`)), /due_day/));
  test('a due day of 60 is allowed (boundary)', () => assert.equal(parseTasks(csv('T1,x,Ann,60,,todo'))[0]?.dueDay, 60));
  test('a due day of 1 is allowed (boundary)', () => assert.equal(parseTasks(csv('T1,x,Ann,1,,todo'))[0]?.dueDay, 1));
  test('a bad status is bad input', () => assert.throws(() => parseTasks(csv('T1,x,Ann,1,,finished')), /todo, doing or done/));
  test('a bad task id is bad input', () => assert.throws(() => parseTasks(csv('T 1,x,Ann,1,,todo')), /not a valid id/));
  test('a bad dependency id is bad input', () => assert.throws(() => parseTasks(csv('T1,x,Ann,1,<b>,todo')), /not a valid task id/));
  test('a ragged row is bad input', () => assert.throws(() => parseTasks(`${HEAD}\nT1,x\n`), /values/));
  test('too many tasks is bad input', () => assert.throws(() => parseTasks(csv(...Array.from({ length: 1001 }, (_, i) => `T${i},x,Ann,1,,todo`))), /limit is 1000/));
  test('a task with a quoted comma in the name', () => assert.equal(parseTasks(csv('T1,"Match, then post",Ann,1,,todo'))[0]?.name, 'Match, then post'));
  test('a long name is bad input', () => assert.throws(() => parseTasks(csv(`T1,${'x'.repeat(201)},Ann,1,,todo`)), /longer than/));
});

describe('parsing the calendar file', () => {
  const ok = { company: 'C', close_start: '2027-03-01', signoff: 'T9', holidays: [{ date: '2027-03-17', name: 'Spring Day' }] };
  test('reads a calendar', () => assert.equal(parseCalendar(j(ok)).holidays[0]?.name, 'Spring Day'));
  test('holidays are optional', () => assert.deepEqual(parseCalendar(j({ ...ok, holidays: undefined })).holidays, []));
  test('a bad close start is bad input', () => assert.throws(() => parseCalendar(j({ ...ok, close_start: '2027-02-30' })), /not a real/));
  test('a bad holiday date is bad input', () => assert.throws(() => parseCalendar(j({ ...ok, holidays: [{ date: 'soon', name: 'x' }] })), /not a real/));
  test('a repeated holiday date is bad input', () => assert.throws(() => parseCalendar(j({ ...ok, holidays: [{ date: '2027-03-17', name: 'a' }, { date: '2027-03-17', name: 'b' }] })), /twice/));
  test('a missing sign-off is bad input', () => assert.throws(() => parseCalendar(j({ ...ok, signoff: undefined })), InputError));
  test('an unknown field is bad input', () => assert.throws(() => parseCalendar(j({ ...ok, weekend: 'fri' })), /unknown field/));
  test('not JSON is bad input', () => assert.throws(() => parseCalendar('{'), /not valid JSON/));
});

describe('the whole check', () => {
  test('checkClose refuses a bad as-of', () => assert.throws(() => checkClose([task('T9')], cal(), 'today'), InputError));
  test('an unknown sign-off stops the check', () => assert.throws(() => checkClose([task('T1')], cal({ signoff: 'ZZ' }), '2027-03-01'), /not in the tasks file/));
});
