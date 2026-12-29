import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DRAFTER, draftAll, draftFor } from '../src/draft.ts';
import { InputError, parseSpec } from '../src/spec.ts';

const example = readFileSync(new URL('../examples/spec.md', import.meta.url), 'utf8');

test('a spec is read as one requirement per numbered line; headings and blank lines are skipped', () => {
  const r = parseSpec('# Title\n\nR1. A user must log in.\n\nR2. A user cannot log in twice.\n');
  assert.deepEqual(r, [{ id: 'R1', text: 'A user must log in.' }, { id: 'R2', text: 'A user cannot log in twice.' }]);
});

test('Windows line endings and extra spaces are fine', () => {
  assert.deepEqual(parseSpec('R1.   A thing must work.  \r\nR2. Another.\r\n').map((x) => x.text), ['A thing must work.', 'Another.']);
});

test('a line that is not a requirement stops the read and names the line', () => {
  assert.throws(() => parseSpec('R1. Fine.\nthis is prose\n'), (e: Error) => e instanceof InputError && /Line 2/.test(e.message));
});

test('a repeated id, an id with no text and an empty spec are refused', () => {
  assert.throws(() => parseSpec('R1. A.\nR1. B.'), /appears twice/);
  assert.throws(() => parseSpec('R1.'), /not a requirement/);
  assert.throws(() => parseSpec('# only a title'), /no requirements/);
});

test('the example spec has eight requirements and drafts thirteen cases', () => {
  const reqs = parseSpec(example);
  assert.equal(reqs.length, 8);
  const per = Object.fromEntries(reqs.map((r) => [r.id, draftFor(r).length]));
  assert.deepEqual(per, { R1: 1, R2: 3, R3: 1, R4: 2, R5: 1, R6: 1, R7: 1, R8: 3 });
  assert.equal(draftAll(reqs).length, 13);
});

test('a range gets a case at both limits and a case just outside both', () => {
  const [, at, outside] = draftFor({ id: 'R2', text: 'A ticket subject must be 5 to 80 characters long.' });
  assert.match(at!.steps.join(), /5.*80/);
  assert.match(outside!.title, /4 and 81 are refused/);
  assert.deepEqual([at!.kind, outside!.kind], ['boundary', 'boundary']);
});

test('an upper limit gets one case: the limit is accepted and one over is refused', () => {
  const cases = draftFor({ id: 'R4', text: 'An agent must reply within 4 hours.' });
  assert.equal(cases[1]!.title, 'At the limit: 4 is accepted and 5 is refused');
});

test('cannot, never and only each give a negative case; a requirement with no keyword still gets one check', () => {
  assert.equal(draftFor({ id: 'R1', text: 'A closed ticket cannot be reopened.' })[0]!.kind, 'negative');
  assert.equal(draftFor({ id: 'R1', text: 'A ticket is never deleted.' })[0]!.kind, 'negative');
  assert.equal(draftFor({ id: 'R1', text: 'Only a lead can approve.' })[0]!.kind, 'negative');
  const plain = draftFor({ id: 'R9', text: 'Tickets are listed newest first.' });
  assert.deepEqual([plain.length, plain[0]!.kind], [1, 'positive']);
});

test('every case has a unique id that starts with its requirement, and is marked as drafted by the agent', () => {
  const cases = draftAll(parseSpec(example));
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  for (const c of cases) {
    assert.ok(c.id.startsWith(`${c.requirement}-T`));
    assert.equal(c.drafter, DRAFTER);
    assert.ok(c.steps.length > 0 && c.expected !== '');
  }
});

test('the same spec always gives the same cases', () => {
  assert.deepEqual(draftAll(parseSpec(example)), draftAll(parseSpec(example)));
});

test('a negated requirement is a negative case, never an allowed one', () => {
  for (const text of ["A customer must not see another customer's tickets.", 'A reviewer may not approve their own change.', 'Staff can only edit their own team.', 'Staff should not export raw data.']) {
    const cases = draftFor({ id: 'R9', text });
    assert.deepEqual(cases.map((c) => c.kind), ['negative'], text);
  }
  assert.deepEqual(draftFor({ id: 'R9', text: 'A user must log in and may not share a seat.' }).map((c) => c.kind), ['positive', 'negative']);
});

test('a lower limit of 0 or 1 gets no below-minimum case, because 0 is not a meaningful input', () => {
  const [, , outside] = draftFor({ id: 'R1', text: 'A name must be 1 to 20 characters.' });
  assert.equal(outside!.title, 'Just outside: 21 is refused');
  assert.deepEqual(outside!.steps, ['Use 21']);
});

test('every upper limit in a requirement gets its own boundary case', () => {
  const cases = draftFor({ id: 'R8', text: 'A customer may attach up to 3 files of at most 5 MB each.' });
  assert.deepEqual(cases.map((c) => c.title.replace(/^.*?: /, '')).slice(1), ['3 is accepted and 4 is refused', '5 is accepted and 6 is refused']);
});
