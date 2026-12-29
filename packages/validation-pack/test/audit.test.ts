import test from 'node:test';
import assert from 'node:assert/strict';
import { appendEntry, GENESIS, hashEntry, headOf, parseTrail, toLines, verifyTrail } from '../src/audit.ts';
import type { Entry, Fields } from '../src/audit.ts';

const f = (to: string, o: Partial<Fields> = {}): Fields => ({ user: 'boss@x.test', action: 'status-change', record: '1', from: 'pending', to, reason: 'why', meaning: 'approved', outcome: 'done', detail: '', ...o });
const build = (n = 4): Entry[] => { const t: Entry[] = []; for (let i = 0; i < n; i += 1) t.push(appendEntry(t, f(`s${i}`), `2026-12-28T09:00:0${i}Z`)); return t; };
const kinds = (t: readonly Entry[], head?: string) => verifyTrail(t, head).map((x) => x.kind);

test('the first entry follows the genesis hash and each later entry carries the hash before it', () => {
  const t = build();
  assert.equal(t[0]!.prev, GENESIS);
  assert.equal(t[0]!.seq, 1);
  for (let i = 1; i < t.length; i += 1) { assert.equal(t[i]!.prev, t[i - 1]!.hash); assert.equal(t[i]!.seq, i + 1); }
  assert.equal(headOf(t), t[3]!.hash);
  assert.equal(headOf([]), GENESIS);
});

test('the same entry always has the same hash, and any field changes it', () => {
  const t = build(1);
  const { hash, ...body } = t[0]!;
  assert.equal(hashEntry(body), hash);
  assert.match(hash, /^[0-9a-f]{64}$/);
  for (const k of ['user', 'record', 'from', 'to', 'reason', 'meaning', 'outcome', 'detail', 'at', 'seq', 'prev'] as const) {
    assert.notEqual(hashEntry({ ...body, [k]: k === 'seq' ? 9 : 'changed' }), hash, k);
  }
});

test('an untouched trail, and an empty one, have no findings', () => {
  assert.deepEqual(verifyTrail(build()), []);
  assert.deepEqual(verifyTrail([]), []);
  assert.deepEqual(verifyTrail(build(), headOf(build())), []);
});

test('an edited entry is found, whichever field was edited', () => {
  for (const k of ['user', 'to', 'reason', 'meaning', 'outcome', 'at'] as const) {
    const t = build().map((e) => ({ ...e }));
    (t[1] as any)[k] = k === 'at' ? '2026-12-28T09:30:00Z' : 'changed';
    assert.ok(kinds(t).includes('edited'), k);
  }
});

test('an edit that also recalculates its own hash is still found, because the next entry no longer follows it', () => {
  const t = build().map((e) => ({ ...e }));
  t[1]!.reason = 'quietly changed';
  const { hash: _h, ...body } = t[1]!;
  t[1]!.hash = hashEntry(body);
  assert.deepEqual(kinds(t), ['link-broken']);
});

test('a removed middle entry, a swapped pair and an entry from another trail break the chain', () => {
  const t = build();
  assert.ok(kinds(t.filter((_, i) => i !== 1)).includes('link-broken'));
  assert.ok(kinds([t[0]!, t[2]!, t[1]!, t[3]!]).length > 0);
  const other: Entry[] = [];
  for (let i = 0; i < 4; i += 1) other.push(appendEntry(other, f(`s${i}`, { user: 'someone@x.test' }), `2026-12-28T09:00:0${i}Z`));
  assert.deepEqual(verifyTrail(other), []); // a good chain on its own
  assert.ok(kinds([t[0]!, other[1]!, t[2]!]).includes('link-broken'));
});

test('a removed first entry is found', () => {
  assert.ok(kinds(build().slice(1)).includes('link-broken'));
});

test('a copy cut short at the end is invisible alone and found when the head was written down', () => {
  const t = build();
  const cut = t.slice(0, -1);
  assert.deepEqual(verifyTrail(cut), []);
  assert.deepEqual(kinds(cut, headOf(t)), ['head']);
  assert.deepEqual(kinds([], headOf(t)), ['head']);
});

test('a line number out of order and a time that goes backwards are found', () => {
  const t = build();
  assert.ok(kinds([t[0]!, { ...t[1]!, seq: 5 }]).includes('sequence'));
  const back: Entry[] = []; back.push(appendEntry(back, f('a'), '2026-12-28T09:00:05Z')); back.push(appendEntry(back, f('b'), '2026-12-28T09:00:01Z'));
  assert.deepEqual(kinds(back), ['time-backwards']);
});

test('an entry with a missing field is reported as a shape problem and does not crash the check', () => {
  const t = build().map((e) => ({ ...e }));
  delete (t[1] as any).reason;
  assert.ok(kinds(t).includes('shape'));
  assert.ok(verifyTrail([{} as Entry]).some((x) => x.kind === 'shape'));
});

test('lines round-trip, and a line that is not JSON is an error with its line number', () => {
  const t = build();
  assert.deepEqual(parseTrail(toLines(t)), t);
  assert.deepEqual(parseTrail(toLines(t).replace(/\n/g, '\r\n')), t);
  assert.deepEqual(parseTrail(''), []);
  assert.equal(toLines([]), '');
  assert.throws(() => parseTrail(`${toLines(t.slice(0, 1))}{broken\n`), /line 2 of the trail is not valid JSON/);
});

test('a bad line is one finding, and the line after it is not blamed for it', () => {
  const t = build(3);
  const cut = t.map((e, i) => (i === 1 ? ({ ...e, reason: undefined } as unknown as Entry) : e));
  assert.deepEqual(kinds(cut), ['shape']);
});
