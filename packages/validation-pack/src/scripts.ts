// The qualification scripts. Each script has a number, the requirements it proves and numbered steps, and each step says what was
// done, what should happen, and runs. IQ (installation) shows the system is the one named and is running; OQ (operation) shows each
// requirement works, including the refusals; PQ (performance) runs one real job from start to finish. A step marked negative checks
// that something wrong is refused or caught, which is the half of a requirement that a happy path never shows.
import { call } from './api.ts';
import type { Entry } from './audit.ts';
import { verifyTrail } from './audit.ts';

export type StepResult = { ok: boolean; actual: string };
export type Step = { text: string; expected: string; negative?: boolean; run: (c: Ctx) => Promise<StepResult> };
export type Script = { id: string; phase: 'IQ' | 'OQ' | 'PQ'; title: string; requirements: string[]; steps: Step[] };

export type Person = { email: string; password: string; token: string; id: number };
export type Ctx = {
  api: string;
  gateway: string;
  admin: { email: string; password: string };
  adminToken: string;
  customer: (label: string) => Promise<Person>;
  product: (stock: number) => Promise<number>;
  order: (who: Person, productId: number, quantity: number) => Promise<{ id: string; status: number }>;
  approve: (orderId: string, status: string, over?: Record<string, unknown>) => Promise<{ status: number; body: any }>;
  trail: () => Promise<{ entries: Entry[]; head: string }>;
  stock: (productId: number) => Promise<number>;
  orderStatus: (orderId: string) => Promise<string>;
  adminName: string;
  memo: Record<string, any>;
};

const yes = (ok: boolean, actual: string): StepResult => ({ ok, actual });
const eq = (a: unknown, b: unknown, what: string): StepResult => yes(a === b, `${what}: ${String(a)}`);

export const SCRIPTS: Script[] = [
  {
    id: 'IQ-01', phase: 'IQ', title: 'The system is identified and running', requirements: ['URS-10'],
    steps: [
      { text: 'Ask the practice API for its health and readiness', expected: 'status ok and ready', run: async (c) => {
        const h = await call(c.api, 'GET', '/health'); const r = await call(c.api, 'GET', '/health/ready');
        return yes(h.status === 200 && h.body.status === 'ok' && r.body?.status === 'ready', `health ${h.body?.status}, readiness ${r.body?.status}`);
      } },
      { text: 'Ask the approvals gateway for its health', expected: 'status ok', run: async (c) => {
        const h = await call(c.gateway, 'GET', '/health');
        return yes(h.status === 200 && h.body.status === 'ok', `gateway ${h.body?.status}, version ${h.body?.gateway}`);
      } },
    ],
  },
  {
    id: 'IQ-02', phase: 'IQ', title: 'The qualification accounts work', requirements: ['URS-10'],
    steps: [
      { text: 'Sign in as the shop administrator', expected: '200 and the role is admin', run: async (c) => {
        const l = await call(c.api, 'POST', '/auth/login', c.admin);
        return yes(l.status === 200 && l.body.user.role === 'admin', `status ${l.status}, role ${l.body?.user?.role}`);
      } },
      { text: 'Register a new customer and sign in as them', expected: '201 on register, role user', run: async (c) => {
        const p = await c.customer('iq');
        const me = await call(c.api, 'GET', '/auth/me', undefined, p.token);
        return yes(me.status === 200 && me.body.role === 'user', `me status ${me.status}, role ${me.body?.role}`);
      } },
    ],
  },
  {
    id: 'OQ-01', phase: 'OQ', title: 'Orders need a signed-in user', requirements: ['URS-01'],
    steps: [
      { text: 'List orders with no token', expected: '401', negative: true, run: async (c) => eq((await call(c.api, 'GET', '/orders')).status, 401, 'status') },
      { text: 'Change an order status with no token', expected: '401', negative: true, run: async (c) => eq((await call(c.api, 'PATCH', '/orders/1/status', { status: 'processing' })).status, 401, 'status') },
      { text: 'List orders with a bad token', expected: '401', negative: true, run: async (c) => eq((await call(c.api, 'GET', '/orders', undefined, 'not-a-token')).status, 401, 'status') },
    ],
  },
  {
    id: 'OQ-02', phase: 'OQ', title: 'A customer sees only their own orders', requirements: ['URS-02'],
    steps: [
      { text: 'Customer A places an order', expected: '201', run: async (c) => {
        const a = await c.customer('oq02a'); const p = await c.product(5); const o = await c.order(a, p, 1);
        c.memo.oq02 = { orderId: o.id, a };
        return eq(o.status, 201, 'status');
      } },
      { text: 'Customer B asks for that order by its number', expected: '404, as if it did not exist', negative: true, run: async (c) => {
        const b = await c.customer('oq02b');
        c.memo.oq02.b = b;
        return eq((await call(c.api, 'GET', `/orders/${c.memo.oq02.orderId}`, undefined, b.token)).status, 404, 'status');
      } },
      { text: 'Customer B lists orders', expected: 'the list does not contain that order', negative: true, run: async (c) => {
        const l = await call(c.api, 'GET', '/orders', undefined, c.memo.oq02.b.token);
        const ids = (l.body as any[]).map((o) => String(o.id));
        return yes(!ids.includes(String(c.memo.oq02.orderId)), `B sees ${ids.length} orders`);
      } },
      { text: 'Customer A asks for their own order', expected: '200', run: async (c) => eq((await call(c.api, 'GET', `/orders/${c.memo.oq02.orderId}`, undefined, c.memo.oq02.a.token)).status, 200, 'status') },
    ],
  },
  {
    id: 'OQ-03', phase: 'OQ', title: 'Only shop staff move an order; a customer can only cancel', requirements: ['URS-03'],
    steps: [
      { text: 'A customer tries to mark their own order processing', expected: '403', negative: true, run: async (c) => {
        const u = await c.customer('oq03'); const p = await c.product(5); const o = await c.order(u, p, 1);
        c.memo.oq03 = { u, p };
        const r = await call(c.api, 'PATCH', `/orders/${o.id}/status`, { status: 'processing' }, u.token);
        return yes(r.status === 403 && (await c.orderStatus(o.id)) === 'pending', `status ${r.status}, order still ${await c.orderStatus(o.id)}`);
      } },
      { text: 'The same customer cancels their own pending order', expected: '200 and cancelled', run: async (c) => {
        const o = await c.order(c.memo.oq03.u, c.memo.oq03.p, 1);
        const r = await call(c.api, 'PATCH', `/orders/${o.id}/status`, { status: 'cancelled' }, c.memo.oq03.u.token);
        return yes(r.status === 200 && r.body.status === 'cancelled', `status ${r.status}, order ${r.body?.status}`);
      } },
    ],
  },
  {
    id: 'OQ-04', phase: 'OQ', title: 'An order follows the allowed path only', requirements: ['URS-04'],
    steps: [
      { text: 'Approve pending, processing, shipped and delivered in turn', expected: '200 each time, ending delivered', run: async (c) => {
        const u = await c.customer('oq04'); const p = await c.product(5); const o = await c.order(u, p, 1);
        c.memo.oq04 = { orderId: o.id, u, p };
        const seen: number[] = [];
        for (const s of ['processing', 'shipped', 'delivered']) seen.push((await c.approve(o.id, s)).status);
        return yes(seen.every((s) => s === 200) && (await c.orderStatus(o.id)) === 'delivered', `statuses ${seen.join(', ')}, order ${await c.orderStatus(o.id)}`);
      } },
      { text: 'Try to move the delivered order back to pending', expected: '409 and still delivered', negative: true, run: async (c) => {
        const r = await c.approve(c.memo.oq04.orderId, 'pending');
        return yes(r.status === 409 && (await c.orderStatus(c.memo.oq04.orderId)) === 'delivered', `status ${r.status}, order ${await c.orderStatus(c.memo.oq04.orderId)}`);
      } },
      { text: 'Try to jump a new order from pending straight to delivered', expected: '409 and still pending', negative: true, run: async (c) => {
        const o = await c.order(c.memo.oq04.u, c.memo.oq04.p, 1);
        const r = await c.approve(o.id, 'delivered');
        return yes(r.status === 409 && (await c.orderStatus(o.id)) === 'pending', `status ${r.status}, order ${await c.orderStatus(o.id)}`);
      } },
    ],
  },
  {
    id: 'OQ-05', phase: 'OQ', title: 'Cancelling returns the stock', requirements: ['URS-05'],
    steps: [
      { text: 'Place an order for 2 of a product with 5 in stock', expected: 'stock falls to 3', run: async (c) => {
        const u = await c.customer('oq05'); const p = await c.product(5); const o = await c.order(u, p, 2);
        c.memo.oq05 = { orderId: o.id, p };
        return eq(await c.stock(p), 3, 'stock after the order');
      } },
      { text: 'Approve the cancellation', expected: '200 and stock back to 5', run: async (c) => {
        const r = await c.approve(c.memo.oq05.orderId, 'cancelled', { reason: 'Customer asked to cancel' });
        return yes(r.status === 200 && (await c.stock(c.memo.oq05.p)) === 5, `status ${r.status}, stock ${await c.stock(c.memo.oq05.p)}`);
      } },
    ],
  },
  {
    id: 'OQ-06', phase: 'OQ', title: 'Every approval is in the audit trail', requirements: ['URS-06'],
    steps: [
      { text: 'Approve one order to processing and read the last trail line', expected: 'one new line with who, order, from, to, reason, meaning and time', run: async (c) => {
        const u = await c.customer('oq06'); const p = await c.product(5); const o = await c.order(u, p, 1);
        c.memo.oq06 = { orderId: o.id, u, p };
        const before = (await c.trail()).entries.length;
        const r = await c.approve(o.id, 'processing', { reason: 'Stock checked', meaning: 'reviewed' });
        const after = (await c.trail()).entries;
        const e = after[after.length - 1]!;
        const ok = r.status === 200 && after.length === before + 1 && e.user === c.admin.email && e.record === o.id && e.from === 'pending' && e.to === 'processing' && e.reason === 'Stock checked' && e.meaning === 'reviewed' && e.outcome === 'done' && /^\d{4}-\d\d-\d\dT/.test(e.at);
        return yes(ok, `lines ${before} to ${after.length}; last: ${e.user} ${e.from} to ${e.to}, ${e.outcome}`);
      } },
      { text: 'Approve a cancellation and read the last trail line', expected: 'a line for the cancellation too', run: async (c) => {
        const o = await c.order(c.memo.oq06.u, c.memo.oq06.p, 1);
        const before = (await c.trail()).entries.length;
        const r = await c.approve(o.id, 'cancelled', { reason: 'Customer asked to cancel' });
        const after = (await c.trail()).entries;
        const e = after[after.length - 1]!;
        return yes(r.status === 200 && after.length === before + 1 && e.to === 'cancelled' && e.outcome === 'done', `lines ${before} to ${after.length}; last to ${e.to}, ${e.outcome}`);
      } },
      { text: 'Try an approval the API refuses (processing to delivered) and read the last line', expected: '409, and a refused line with the reason code', negative: true, run: async (c) => {
        const before = (await c.trail()).entries.length;
        const r = await c.approve(c.memo.oq06.orderId, 'delivered');
        const after = (await c.trail()).entries;
        const e = after[after.length - 1]!;
        return yes(r.status === 409 && after.length === before + 1 && e.outcome === 'refused' && e.detail === 'api-409', `status ${r.status}; last ${e.outcome} ${e.detail}`);
      } },
      { text: 'Check the whole trail chain', expected: 'no findings', run: async (c) => {
        const f = verifyTrail((await c.trail()).entries);
        return yes(f.length === 0, `${f.length} findings: ${f.map((x) => x.kind).join(', ') || 'none'}`);
      } },
    ],
  },
  {
    id: 'OQ-07', phase: 'OQ', title: 'A change to the audit trail is detected', requirements: ['URS-07'],
    steps: [
      { text: 'Edit the reason on one line of a copy of the trail', expected: 'the check finds an edited line', negative: true, run: async (c) => {
        const { entries } = await c.trail();
        const copy = entries.map((e) => ({ ...e })); copy[1]!.reason = 'Changed afterwards';
        const kinds = verifyTrail(copy).map((f) => f.kind);
        return yes(kinds.includes('edited'), `findings: ${kinds.join(', ') || 'none'}`);
      } },
      { text: 'Remove a line from the middle of a copy', expected: 'the check finds a broken link', negative: true, run: async (c) => {
        const { entries } = await c.trail();
        const kinds = verifyTrail(entries.filter((_, i) => i !== 1)).map((f) => f.kind);
        return yes(kinds.includes('link-broken'), `findings: ${kinds.join(', ') || 'none'}`);
      } },
      { text: 'Swap two lines in a copy', expected: 'the check finds a problem', negative: true, run: async (c) => {
        const { entries } = await c.trail();
        const copy = [...entries]; [copy[1], copy[2]] = [copy[2]!, copy[1]!];
        return yes(verifyTrail(copy).length > 0, `findings: ${verifyTrail(copy).map((f) => f.kind).join(', ') || 'none'}`);
      } },
      { text: 'Cut the last line off a copy, with and without the head written down', expected: 'seen only with the head', negative: true, run: async (c) => {
        const { entries, head } = await c.trail();
        const cut = entries.slice(0, -1);
        const without = verifyTrail(cut).length; const withHead = verifyTrail(cut, head).map((f) => f.kind);
        return yes(without === 0 && withHead.includes('head'), `without the head ${without} findings; with it ${withHead.join(', ')}`);
      } },
      { text: 'Check the real, untouched trail', expected: 'no findings', run: async (c) => {
        const { entries, head } = await c.trail();
        return eq(verifyTrail(entries, head).length, 0, 'findings');
      } },
    ],
  },
  {
    id: 'OQ-08', phase: 'OQ', title: 'A signature needs the signer, a meaning and a reason', requirements: ['URS-08'],
    steps: [
      { text: 'Sign with a wrong password', expected: '401, the order is unchanged, a refused line is written', negative: true, run: async (c) => {
        const u = await c.customer('oq08'); const p = await c.product(5); const o = await c.order(u, p, 1);
        c.memo.oq08 = { orderId: o.id, u };
        const before = (await c.trail()).entries.length;
        const r = await c.approve(o.id, 'processing', { password: 'wrong-password-1' });
        const after = (await c.trail()).entries; const e = after[after.length - 1];
        return yes(r.status === 401 && (await c.orderStatus(o.id)) === 'pending' && after.length === before + 1 && e?.outcome === 'refused' && e.detail === 'bad-credentials', `status ${r.status}, order ${await c.orderStatus(o.id)}, last ${e?.outcome} ${e?.detail}`);
      } },
      { text: 'Sign with no reason', expected: '400 and the order is unchanged', negative: true, run: async (c) => {
        const r = await c.approve(c.memo.oq08.orderId, 'processing', { reason: '' });
        return yes(r.status === 400 && (await c.orderStatus(c.memo.oq08.orderId)) === 'pending', `status ${r.status}, order ${await c.orderStatus(c.memo.oq08.orderId)}`);
      } },
      { text: 'Sign with no meaning', expected: '400 and the order is unchanged', negative: true, run: async (c) => {
        const r = await c.approve(c.memo.oq08.orderId, 'processing', { meaning: '' });
        return yes(r.status === 400 && (await c.orderStatus(c.memo.oq08.orderId)) === 'pending', `status ${r.status}, order ${await c.orderStatus(c.memo.oq08.orderId)}`);
      } },
      { text: 'A customer signs with their own correct password', expected: '403 (only shop staff sign) and the order is unchanged', negative: true, run: async (c) => {
        const u = c.memo.oq08.u as Person;
        const r = await c.approve(c.memo.oq08.orderId, 'processing', { email: u.email, password: u.password });
        return yes(r.status === 403 && (await c.orderStatus(c.memo.oq08.orderId)) === 'pending', `status ${r.status}, order ${await c.orderStatus(c.memo.oq08.orderId)}`);
      } },
    ],
  },
  {
    id: 'OQ-09', phase: 'OQ', title: 'A signature shows name, time and meaning, kept with the record', requirements: ['URS-09'],
    steps: [
      { text: 'Approve an order and read the signature in the reply and the trail line', expected: 'printed name, time and meaning in both, and the same in both', run: async (c) => {
        const u = await c.customer('oq09'); const p = await c.product(5); const o = await c.order(u, p, 1);
        const r = await c.approve(o.id, 'processing', { meaning: 'released', reason: 'Packed and checked' });
        const entries = (await c.trail()).entries; const e = entries[entries.length - 1]!;
        const s = r.body?.signature;
        const ok = r.status === 200 && s?.printed_name === c.adminName && c.adminName !== '' && typeof s.signed_at === 'string' && s.meaning === 'released' && e.meaning === 'released' && e.user === c.admin.email && r.body.entry.hash === e.hash && s.signed_at === e.at;
        return yes(ok, `name ${s?.printed_name}, meaning ${s?.meaning}, same hash and time in reply and trail: ${r.body?.entry?.hash === e.hash && s?.signed_at === e.at}`);
      } },
    ],
  },
  {
    id: 'PQ-01', phase: 'PQ', title: 'An order from placement to delivery with signed approvals', requirements: ['URS-11', 'URS-06'],
    steps: [
      { text: 'A customer places an order for 2 items; the shop signs processing, shipped and delivered', expected: 'delivered, three signatures with their meanings, stock down by 2', run: async (c) => {
        const u = await c.customer('pq01'); const p = await c.product(10); const o = await c.order(u, p, 2);
        const before = (await c.trail()).entries.length;
        const steps: [string, string][] = [['processing', 'reviewed'], ['shipped', 'approved'], ['delivered', 'released']];
        const got: number[] = [];
        for (const [s, m] of steps) got.push((await c.approve(o.id, s, { meaning: m, reason: `Moved to ${s}` })).status);
        const mine = (await c.trail()).entries.slice(before);
        const ok = got.every((s) => s === 200) && (await c.orderStatus(o.id)) === 'delivered' && (await c.stock(p)) === 8 && mine.length === 3 && mine.map((e) => e.meaning).join() === 'reviewed,approved,released' && mine.map((e) => e.to).join() === 'processing,shipped,delivered';
        return yes(ok, `statuses ${got.join(', ')}; order ${await c.orderStatus(o.id)}; stock ${await c.stock(p)}; ${mine.length} new lines`);
      } },
      { text: 'Check the whole trail after the full job', expected: 'no findings', run: async (c) => {
        const { entries, head } = await c.trail();
        return eq(verifyTrail(entries, head).length, 0, 'findings');
      } },
    ],
  },
];
