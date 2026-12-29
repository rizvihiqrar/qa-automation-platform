import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { call } from '../src/api.ts';
import { verifyTrail } from '../src/audit.ts';
import { startGateway } from '../src/gateway.ts';
import type { Defect } from '../src/gateway.ts';
import { clock, fakeApi, tmp } from './helpers.ts';

const cleanups: (() => Promise<void>)[] = [];
// Every test closes its servers even when an assertion fails, or the run would hang.
afterEach(async () => { for (const c of cleanups.splice(0)) await c(); });

async function setup(defect?: Defect) {
  const api = await fakeApi();
  const file = path.join(tmp(), 'trail.jsonl');
  const gw = await startGateway({ apiUrl: api.url, trailFile: file, now: clock(), defect, weakToken: 't:boss@x.test' });
  const approve = (over: Record<string, unknown> = {}) => call(gw.url, 'POST', '/approvals', { order_id: '1', status: 'processing', email: 'boss@x.test', password: 'boss-pw', reason: 'Checked', meaning: 'approved', ...over });
  const done = async () => { await gw.stop(); await api.stop(); };
  cleanups.push(done);
  return { api, gw, file, approve, done };
}

test('a good approval changes the order, returns the signature, and writes one done line', async () => {
  const s = await setup();
  const r = await s.approve();
  assert.equal(r.status, 200);
  assert.equal(s.api.orders.get('1')!.status, 'processing');
  assert.deepEqual(r.body.signature, { printed_name: 'Boss', signed_at: '2026-12-28T09:00:00.000Z', meaning: 'approved' });
  const t = s.gw.trail();
  assert.equal(t.length, 1);
  assert.deepEqual([t[0]!.user, t[0]!.record, t[0]!.from, t[0]!.to, t[0]!.reason, t[0]!.meaning, t[0]!.outcome, t[0]!.detail], ['boss@x.test', '1', 'pending', 'processing', 'Checked', 'approved', 'done', '']);
  assert.equal(r.body.entry.hash, t[0]!.hash);
  assert.deepEqual(verifyTrail(t, s.gw.head()), []);

});

test('a wrong password is refused with 401, changes nothing and is logged without the password', async () => {
  const s = await setup();
  const r = await s.approve({ password: 'not-it' });
  assert.equal(r.status, 401);
  assert.equal(r.body.code, 'bad-credentials');
  assert.equal(s.api.orders.get('1')!.status, 'pending');
  const [e] = s.gw.trail();
  assert.deepEqual([e!.outcome, e!.detail, e!.user], ['refused', 'bad-credentials', 'boss@x.test']);
  assert.ok(!fs.readFileSync(s.file, 'utf8').includes('not-it'));
  assert.ok(!fs.readFileSync(s.file, 'utf8').includes('boss-pw'));

});

test('a missing reason, a missing meaning and a meaning that is not on the list are each refused with 400 and logged', async () => {
  const s = await setup();
  const cases: [Record<string, unknown>, string][] = [[{ reason: '' }, 'missing-reason'], [{ reason: '   ' }, 'missing-reason'], [{ meaning: '' }, 'missing-meaning'], [{ meaning: 'whatever' }, 'missing-meaning']];
  for (const [over, code] of cases) {
    const r = await s.approve(over);
    assert.equal(r.status, 400, JSON.stringify(over));
    assert.equal(r.body.code, code);
  }
  assert.equal(s.api.orders.get('1')!.status, 'pending');
  assert.deepEqual(s.gw.trail().map((e) => e.detail), ['missing-reason', 'missing-reason', 'missing-meaning', 'missing-meaning']);

});

test('missing fields and a body that is not JSON are refused', async () => {
  const s = await setup();
  assert.equal((await s.approve({ email: '' })).status, 400);
  assert.equal((await s.approve({ order_id: '' })).status, 400);
  assert.equal((await s.approve({ password: '' })).status, 400);
  const bad = await fetch(`${s.gw.url}/approvals`, { method: 'POST', body: '{nope' });
  assert.equal(bad.status, 400);
  assert.equal(s.gw.trail().filter((e) => e.detail === 'missing-field').length, 3);

});

test('a customer with the right password is refused with 403, because only shop staff sign', async () => {
  const s = await setup();
  const r = await s.approve({ email: 'cust@x.test', password: 'cust-pw' });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'not-staff');
  assert.equal(s.api.orders.get('1')!.status, 'pending');

});

test('a change the API refuses is relayed with its status, logged as refused with the code, and leaves the order alone', async () => {
  const s = await setup();
  const r = await s.approve({ status: 'delivered' });
  assert.equal(r.status, 409);
  assert.equal(s.api.orders.get('1')!.status, 'pending');
  const [e] = s.gw.trail();
  assert.deepEqual([e!.outcome, e!.detail, e!.from, e!.to], ['refused', 'api-409', '', 'delivered'].map((x, i) => (i === 2 ? 'pending' : x)));
  const missing = await s.approve({ order_id: '99' });
  assert.equal(missing.status, 404);

});

test('two approvals at the same moment get different line numbers and the chain holds', async () => {
  const s = await setup();
  await Promise.all([s.approve({ order_id: '1' }), s.approve({ order_id: '2' })]);
  const t = s.gw.trail();
  assert.deepEqual(t.map((e) => e.seq), [1, 2]);
  assert.deepEqual(verifyTrail(t), []);

});

test('the audit route returns every line and the head, and the trail file is the record', async () => {
  const s = await setup();
  await s.approve();
  const a = await call(s.gw.url, 'GET', '/audit');
  assert.equal(a.body.entries.length, 1);
  assert.equal(a.body.head, a.body.entries[0].hash);
  assert.equal(fs.readFileSync(s.file, 'utf8').trim().split('\n').length, 1);
  assert.equal((await call(s.gw.url, 'GET', '/nothing')).status, 404);

});

test('a trail file that is edited after the fact is found by the check', async () => {
  const s = await setup();
  await s.approve({ order_id: '1' }); await s.approve({ order_id: '2' });
  fs.writeFileSync(s.file, fs.readFileSync(s.file, 'utf8').replace('Checked', 'Altered'));
  const a = await call(s.gw.url, 'GET', '/audit');
  assert.ok(verifyTrail(a.body.entries).some((f) => f.kind === 'edited'));

});

test('seeded fault skip-audit-on-cancel: a cancellation is done but leaves no line', async () => {
  const s = await setup('skip-audit-on-cancel');
  const r = await s.approve({ status: 'cancelled' });
  assert.equal(r.status, 200);
  assert.equal(s.api.orders.get('1')!.status, 'cancelled');
  assert.equal(s.gw.trail().length, 0);
  assert.equal(r.body.entry, null);

});

test('seeded fault weak-signature: a wrong password and no meaning are both accepted', async () => {
  const s = await setup('weak-signature');
  const r = await s.approve({ password: 'anything', meaning: '' });
  assert.equal(r.status, 200);
  assert.equal(s.api.orders.get('1')!.status, 'processing');

});

test('seeded fault no-reason: an approval with no reason is accepted', async () => {
  const s = await setup('no-reason');
  assert.equal((await s.approve({ reason: '' })).status, 200);

});

test('seeded fault weak-chain: lines are written but the chain check fails', async () => {
  const s = await setup('weak-chain');
  await s.approve({ order_id: '1' }); await s.approve({ order_id: '2' });
  assert.ok(verifyTrail(s.gw.trail()).some((f) => f.kind === 'link-broken'));

});

test('two approvals on the same order at once are logged one after the other, each with the true old status', async () => {
  const s = await setup();
  const rs = await Promise.all([s.approve(), s.approve()]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
  const t = s.gw.trail();
  assert.deepEqual(t.map((e) => [e.from, e.outcome]).sort(), [['pending', 'done'], ['processing', 'refused']]);
});

test('a body that is too big is refused, and a long reason is cut before it is stored', async () => {
  const s = await setup();
  const big = await call(s.gw.url, 'POST', '/approvals', { order_id: '1', status: 'processing', email: 'boss@x.test', password: 'boss-pw', reason: 'x'.repeat(40000), meaning: 'approved' });
  assert.equal(big.status, 400);
  assert.equal(s.gw.trail().length, 0);
  const r = await s.approve({ reason: 'y'.repeat(3000) });
  assert.equal(r.status, 200);
  assert.equal(s.gw.trail()[0]!.reason.length, 500);
});

test('if the audit line cannot be written, the reply says the change was made but not recorded', async () => {
  const s = await setup();
  fs.rmSync(s.file); fs.mkdirSync(s.file); // the trail file can no longer be read or written
  const r = await s.approve();
  assert.equal(r.status, 500);
  assert.equal(r.body.code, 'change-not-recorded');
  assert.equal(s.api.orders.get('1')!.status, 'processing');
});
