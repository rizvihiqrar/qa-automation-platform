import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkOnboarding, parseOnboarding, REQUIRED_CHECKINS } from '../src/onboarding.ts';
import { InputError } from '../src/validate.ts';
import { j, ob, person, role, rules, step } from './helpers.ts';

const run = (o: Record<string, unknown>) => checkOnboarding(parseOnboarding(j(o)));
const withRole = (over: Record<string, unknown>) => ob({ roles: [role(over)] });
const withPeople = (...p: Record<string, unknown>[]) => ob({ people: p });

describe('a clean file', () => {
  test('has no findings', () => assert.deepEqual(run(ob()).findings, []));
  test('counts roles, people and steps', () => { const r = run(ob()); assert.equal(r.data.roles.length, 1); assert.equal(r.data.people.length, 1); assert.equal(r.stepCount, 2); });
  test('the required check-ins are days 1, 7, 30, 60 and 90', () => assert.deepEqual([...REQUIRED_CHECKINS], [1, 7, 30, 60, 90]));
  test('a file with no people is fine', () => assert.deepEqual(run(ob({ people: [] })).findings, []));
  test('a role with no steps is fine', () => assert.deepEqual(run(ob({ roles: [role({ steps: [] })], people: [] })).findings, []));
});

describe('missing owner', () => {
  for (const owner of ['', '   ']) test(`owner "${owner}" is flagged`, () => assert.deepEqual(rules(run(withRole({ steps: [step({ owner })] }))), ['missing-owner:A1']));
  test('an absent owner field is flagged', () => { const s = step(); delete s.owner; assert.deepEqual(rules(run(withRole({ steps: [s] }))), ['missing-owner:A1']); });
  test('a null owner is flagged', () => assert.deepEqual(rules(run(withRole({ steps: [step({ owner: null })] }))), ['missing-owner:A1']));
  test('a named owner is clean', () => assert.deepEqual(run(withRole({ steps: [step({ owner: 'Ann' })] })).findings, []));
  test('a number owner is bad input', () => assert.throws(() => run(withRole({ steps: [step({ owner: 5 })] })), InputError));
  test('two steps without owners give two findings', () => assert.deepEqual(rules(run(withRole({ steps: [step({ owner: '' }), step({ id: 'A2', owner: '' })] }))), ['missing-owner:A1', 'missing-owner:A2']));
});

describe('due day order', () => {
  test('later is in order', () => assert.deepEqual(run(withRole({ steps: [step({ due_day: 1 }), step({ id: 'A2', due_day: 2 })] })).findings, []));
  test('the same day is in order (boundary)', () => assert.deepEqual(run(withRole({ steps: [step({ due_day: 3 }), step({ id: 'A2', due_day: 3 })] })).findings, []));
  test('one day earlier is out of order (boundary)', () => assert.deepEqual(rules(run(withRole({ steps: [step({ due_day: 3 }), step({ id: 'A2', due_day: 2 })] }))), ['due-out-of-order:A2']));
  test('the finding names both steps and days', () => { const m = run(withRole({ steps: [step({ due_day: 30 }), step({ id: 'A2', due_day: 5 })] })).findings[0]?.message ?? ''; assert.match(m, /A2 is due on day 5/); assert.match(m, /A1, is due on day 30/); });
  test('only the step after the drop is flagged, not the one after that', () => assert.deepEqual(rules(run(withRole({ steps: [step({ due_day: 30 }), step({ id: 'A2', due_day: 5 }), step({ id: 'A3', due_day: 6 })] }))), ['due-out-of-order:A2']));
  test('the first step is never out of order', () => assert.deepEqual(run(withRole({ steps: [step({ due_day: 99 })] })).findings, []));
  test('order is checked inside each role, not across roles', () => assert.deepEqual(run(ob({ roles: [role({ id: 'r1', steps: [step({ id: 'A1', due_day: 50 })] }), role({ id: 'r2', steps: [step({ id: 'B1', due_day: 1 })] })] })).findings, []));
});

describe('duplicate step ids', () => {
  test('the same id twice in one role', () => assert.deepEqual(rules(run(withRole({ steps: [step(), step({ due_day: 2 })] }))), ['duplicate-step-id:A1']));
  test('the same id in two roles', () => assert.deepEqual(rules(run(ob({ roles: [role({ id: 'r1' }), role({ id: 'r2' })] }))), ['duplicate-step-id:A1', 'duplicate-step-id:A2']));
  test('three uses give one finding that says 3', () => { const f = run(withRole({ steps: [step(), step({ due_day: 2 }), step({ due_day: 3 })] })).findings; assert.equal(f.length, 1); assert.match(f[0]?.message ?? '', /used 3 times/); });
  test('different ids are clean', () => assert.deepEqual(run(ob()).findings, []));
  test('ids that differ only in case are different', () => assert.deepEqual(run(withRole({ steps: [step({ id: 'a1' }), step({ id: 'A1', due_day: 2 })] })).findings, []));
  test('progress counts a duplicated id once', () => assert.equal(run(ob({ roles: [role({ steps: [step(), step({ due_day: 2 })] })] })).progress[0]?.total, 1));
});

describe('check-in plan', () => {
  for (const day of REQUIRED_CHECKINS) test(`a path missing day ${day} is flagged`, () => assert.deepEqual(rules(run(withRole({ checkins: REQUIRED_CHECKINS.filter((d) => d !== day) }))), [`missing-checkin:r1 ${day}`]));
  test('all five days is clean', () => assert.deepEqual(run(ob()).findings, []));
  test('extra check-in days are allowed', () => assert.deepEqual(run(withRole({ checkins: [1, 7, 14, 30, 60, 90, 180] })).findings, []));
  test('no check-ins gives five findings', () => assert.equal(run(withRole({ checkins: [] })).findings.length, 5));
  test('the plan has a cell per role and day', () => assert.equal(run(ob({ roles: [role({ id: 'r1' }), role({ id: 'r2', steps: [step({ id: 'B1' })] })] })).checkinPlan.length, 10));
  test('day 0 is bad input', () => assert.throws(() => run(withRole({ checkins: [0, 7] })), InputError));
  test('day 366 is bad input', () => assert.throws(() => run(withRole({ checkins: [366] })), InputError));
  test('a check-in as text is bad input', () => assert.throws(() => run(withRole({ checkins: ['7'] })), InputError));
});

describe('skills matrix', () => {
  test('below target is a gap', () => assert.deepEqual(rules(run(withPeople(person({ skills: { k1: 1 } })))), ['skill-gap:p1 k1']));
  test('exactly at target is clean (boundary)', () => assert.deepEqual(run(withPeople(person({ skills: { k1: 2 } }))).findings, []));
  test('above target is clean', () => assert.deepEqual(run(withPeople(person({ skills: { k1: 3 } }))).findings, []));
  test('not rated counts as level 0 and says so', () => { const f = run(withPeople(person())).findings[0]; assert.equal(f?.key, 'p1 k1'); assert.match(f?.message ?? '', /level 0 \(not rated\)/); });
  test('rated 0 is a gap but not "not rated"', () => { const f = run(withPeople(person({ skills: { k1: 0 } }))).findings[0]; assert.ok(!/not rated/.test(f?.message ?? '')); });
  test('a target of 0 can never be a gap', () => assert.deepEqual(run(ob({ roles: [role({ targets: { k1: 0 } })], people: [person()] })).findings, []));
  test('a skill with no target for the role is ignored', () => assert.deepEqual(run(withPeople(person({ skills: { k1: 2, k2: 0 } }))).findings, []));
  test('two gaps for one person give two findings', () => assert.deepEqual(rules(run(ob({ roles: [role({ targets: { k1: 2, k2: 3 } })], people: [person()] }))), ['skill-gap:p1 k1', 'skill-gap:p1 k2']));
  test('gaps appear in the progress row', () => assert.deepEqual(run(withPeople(person({ skills: { k1: 1 } }))).progress[0]?.gaps, [{ skill: 'k1', level: 1, target: 2, rated: true }]));
  test('level 4 is bad input', () => assert.throws(() => run(withPeople(person({ skills: { k1: 4 } }))), /0 to 3/));
  test('level -1 is bad input', () => assert.throws(() => run(withPeople(person({ skills: { k1: -1 } }))), InputError));
  test('level 2.5 is bad input', () => assert.throws(() => run(withPeople(person({ skills: { k1: 2.5 } }))), InputError));
  test('level as text is bad input', () => assert.throws(() => run(withPeople(person({ skills: { k1: '2' } }))), InputError));
  test('an unknown skill for a person is bad input', () => assert.throws(() => run(withPeople(person({ skills: { zzz: 1 } }))), /not in the skills list/));
  test('an unknown skill in a target is bad input', () => assert.throws(() => run(withRole({ targets: { zzz: 1 } })), /not in the skills list/));
  test('a target above 3 is bad input', () => assert.throws(() => run(withRole({ targets: { k1: 4 } })), InputError));
});

describe('progress per person', () => {
  const steps3 = [step({ id: 'A1' }), step({ id: 'A2', due_day: 2 }), step({ id: 'A3', due_day: 3 }), step({ id: 'A4', due_day: 4 })];
  const prog = (st: Record<string, string>) => run(ob({ roles: [role({ steps: steps3 })], people: [person({ steps: st, skills: { k1: 2 } })] })).progress[0];
  test('nothing done is 0 percent', () => assert.equal(prog({})?.percent, 0));
  test('one of four is 25 percent', () => assert.equal(prog({ A1: 'done' })?.percent, 25));
  test('all done is 100 percent', () => assert.equal(prog({ A1: 'done', A2: 'done', A3: 'done', A4: 'done' })?.percent, 100));
  test('doing does not count as done but is counted', () => { const p = prog({ A1: 'doing', A2: 'done' }); assert.equal(p?.done, 1); assert.equal(p?.doing, 1); });
  test('one of three rounds to 33', () => assert.equal(run(ob({ roles: [role({ steps: steps3.slice(0, 3) })], people: [person({ steps: { A1: 'done' }, skills: { k1: 2 } })] })).progress[0]?.percent, 33));
  test('a role with no steps shows 0 percent, not NaN', () => assert.equal(run(ob({ roles: [role({ steps: [] })], people: [person({ skills: { k1: 2 } })] })).progress[0]?.percent, 0));
  test('a status for a step not on the path is bad input', () => assert.throws(() => run(withPeople(person({ steps: { ZZ: 'done' } }))), /not on the r1 path/));
  test('a bad status is bad input', () => assert.throws(() => run(withPeople(person({ steps: { A1: 'finished' } }))), /todo, doing or done/));
  test('an uppercase status is bad input', () => assert.throws(() => run(withPeople(person({ steps: { A1: 'DONE' } }))), InputError));
});

describe('bad input', () => {
  test('not JSON', () => assert.throws(() => parseOnboarding('nope'), /not valid JSON/));
  test('a list instead of an object', () => assert.throws(() => parseOnboarding('[]'), /must be an object/));
  test('an unknown top-level field', () => assert.throws(() => parseOnboarding(j({ ...ob(), extra: 1 })), /unknown field "extra"/));
  test('a missing company', () => { const o = ob(); delete o.company; assert.throws(() => parseOnboarding(j(o)), /company is missing/); });
  test('a missing roles list', () => { const o = ob(); delete o.roles; assert.throws(() => parseOnboarding(j(o)), /roles must be a list/); });
  test('a person with an unknown role', () => assert.throws(() => run(withPeople(person({ role: 'nope' }))), /not in the roles list/));
  test('duplicate skill ids', () => assert.throws(() => run(ob({ skills: [{ id: 'k1', name: 'A' }, { id: 'k1', name: 'B' }] })), /appears twice/));
  test('duplicate role ids', () => assert.throws(() => run(ob({ roles: [role(), role()] })), /appears twice/));
  test('duplicate person ids', () => assert.throws(() => run(withPeople(person(), person())), /appears twice/));
  test('a step due day of 0', () => assert.throws(() => run(withRole({ steps: [step({ due_day: 0 })] })), InputError));
  test('a step due day as text', () => assert.throws(() => run(withRole({ steps: [step({ due_day: '3' })] })), InputError));
  test('an id with a space', () => assert.throws(() => run(withRole({ steps: [step({ id: 'A 1' })] })), /not a valid id/));
  test('an unknown field on a step', () => assert.throws(() => run(withRole({ steps: [step({ colour: 'red' })] })), /unknown field/));
  test('a constructor skill key in a person is refused, not read from the prototype', () => assert.throws(() => parseOnboarding(j(ob()).replace('"skills":{"k1":2}', '"skills":{"constructor":2}')), /not in the skills list/));
  test('a __proto__ key in steps is refused', () => assert.throws(() => parseOnboarding(j(ob()).replace('"steps":{"A1":"done"}', '"steps":{"__proto__":"done"}')), /not on the r1 path/));
  test('a __proto__ key in targets is refused', () => assert.throws(() => parseOnboarding(j(ob()).replace('"targets":{"k1":2}', '"targets":{"__proto__":2}')), /not in the skills list/));
  test('a step title that is blank', () => assert.throws(() => run(withRole({ steps: [step({ title: ' ' })] })), /blank/));
  test('too many skills', () => assert.throws(() => run(ob({ skills: Array.from({ length: 101 }, (_, i) => ({ id: `k${i}`, name: 'x' })) })), /limit is 100/));
  test('a byte order mark is accepted', () => assert.equal(parseOnboarding(`\ufeff${j(ob())}`).company, 'Test Co'));
});
