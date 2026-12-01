// The warehouse rules without HTTP: the edges of each rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, SupplyError } from '../src/stock.js';

const code = (c) => (err) => err instanceof SupplyError && err.code === c;
const fast = () => createStore({ checkDelayMs: 0 });

test('over-receipt: exactly at the tolerance is accepted, one more is refused', () => {
  const s = fast();
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 50 }] });
  s.receive(po.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 55 }] });              // 50 + 10% = 55
  assert.throws(() => s.receive(po.id, { notice: 'A2', lines: [{ sku: 'BOLT-M8', qty: 1 }] }), code('over_receipt'));
});

test('over-receipt: the tolerance rounds down, so 10% of 7 allows no extra unit', () => {
  const s = fast();
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 7 }] });
  assert.throws(() => s.receive(po.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 8 }] }), code('over_receipt'));
});

test('over-receipt: a refused receipt with two lines changes neither line nor the shelf', () => {
  const s = fast();
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 10 }, { sku: 'WASHER-M8', qty: 10 }] });
  assert.throws(() => s.receive(po.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 10 }, { sku: 'WASHER-M8', qty: 12 }] }), code('over_receipt'));
  assert.deepEqual(s.purchaseOrder(po.id).lines.map((l) => l.received), [0, 0]);
  assert.equal(s.item('BOLT-M8').onHand, 40);
});

test('over-receipt: a tolerance of 15% allows exactly 115 of 100 (no floating-point shortfall)', () => {
  const s = createStore({ checkDelayMs: 0, tolerancePct: 15 });
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 100 }] });
  assert.equal(s.receive(po.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 115 }] }).purchaseOrder.lines[0].received, 115);
});

test('over-receipt: the same item twice in one receipt is refused, so two lines cannot slip past the limit together', () => {
  const s = fast();
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 20 }] });
  assert.throws(() => s.receive(po.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 15 }, { sku: 'BOLT-M8', qty: 15 }] }), code('invalid'));
  assert.throws(() => s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 1 }, { sku: 'BOLT-M8', qty: 1 }] }), code('invalid'));
  assert.equal(s.item('BOLT-M8').onHand, 40);
});

test('duplicate notice: a retry listing the same lines in another order is still a duplicate', () => {
  const s = fast();
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 10 }, { sku: 'WASHER-M8', qty: 10 }] });
  s.receive(po.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 5 }, { sku: 'WASHER-M8', qty: 5 }] });
  assert.equal(s.receive(po.id, { notice: 'A1', lines: [{ sku: 'WASHER-M8', qty: 5 }, { sku: 'BOLT-M8', qty: 5 }] }).duplicate, true);
  assert.equal(s.item('BOLT-M8').onHand, 45);
});

test('receiving an item that is not on the order is refused', () => {
  const s = fast();
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 10 }] });
  assert.throws(() => s.receive(po.id, { notice: 'A1', lines: [{ sku: 'GLOVE-L', qty: 1 }] }), code('not_on_order'));
});

test('a purchase order moves from open to partially received to received', () => {
  const s = fast();
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'TAPE-50', qty: 10 }] });
  assert.equal(po.status, 'open');
  assert.equal(s.receive(po.id, { notice: 'A1', lines: [{ sku: 'TAPE-50', qty: 4 }] }).purchaseOrder.status, 'partially_received');
  assert.equal(s.receive(po.id, { notice: 'A2', lines: [{ sku: 'TAPE-50', qty: 6 }] }).purchaseOrder.status, 'received');
  assert.equal(s.item('TAPE-50').onHand, 10);
});

test('duplicate notice: the same number on a different purchase order is a conflict, not a duplicate', () => {
  const s = fast();
  const a = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 10 }] });
  const b = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 10 }] });
  s.receive(a.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 5 }] });
  assert.throws(() => s.receive(b.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 5 }] }), code('notice_conflict'));
  assert.equal(s.item('BOLT-M8').onHand, 45);
});

test('duplicate notice: a refused receipt does not use up its notice number', () => {
  const s = fast();
  const po = s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 10 }] });
  assert.throws(() => s.receive(po.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 20 }] }), code('over_receipt'));
  assert.equal(s.receive(po.id, { notice: 'A1', lines: [{ sku: 'BOLT-M8', qty: 10 }] }).duplicate, false);
});

test('last unit: an order for more than is available is refused and reserves nothing', async () => {
  const s = fast();
  await assert.rejects(s.placeOrder({ sku: 'WASHER-M8', qty: 26 }), code('out_of_stock'));
  assert.equal(s.item('WASHER-M8').reserved, 0);
  await s.placeOrder({ sku: 'WASHER-M8', qty: 25 });
  assert.equal(s.item('WASHER-M8').available, 0);
});

test('last unit: an item with nothing on hand cannot be ordered', async () => {
  await assert.rejects(fast().placeOrder({ sku: 'TAPE-50', qty: 1 }), code('out_of_stock'));
});

test('partial shipment: shipping to zero closes the order; shipping a closed order is refused', async () => {
  const s = fast();
  const order = await s.placeOrder({ sku: 'GLOVE-L', qty: 3 });
  assert.equal(s.ship(order.id, { qty: 3 }).order.status, 'shipped');
  assert.throws(() => s.ship(order.id, { qty: 1 }), code('over_shipment'));
});

test('bad input is a 400, unknown things are a 404', async () => {
  const s = fast();
  for (const bad of [{}, { supplier: 'S' }, { supplier: 'S', lines: [] }, { supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 0 }] }, { supplier: 'S', lines: [{ sku: 'BOLT-M8', qty: 1.5 }] }]) {
    assert.throws(() => s.createPurchaseOrder(bad), code('invalid'), JSON.stringify(bad));
  }
  assert.throws(() => s.createPurchaseOrder({ supplier: 'S', lines: [{ sku: 'NOPE', qty: 1 }] }), code('unknown_sku'));
  assert.throws(() => s.receive('PO-1', { notice: 'A', lines: [{ sku: 'BOLT-M8', qty: 1 }] }), code('unknown_purchase_order'));
  await assert.rejects(s.placeOrder({ sku: 'BOLT-M8', qty: -1 }), code('invalid'));
  assert.throws(() => s.ship('SO-1', { qty: 1 }), code('unknown_sales_order'));
});

test('reset puts the seed data back', async () => {
  const s = fast();
  await s.placeOrder({ sku: 'STAND-1', qty: 1 });
  s.reset();
  assert.equal(s.item('STAND-1').available, 1);
});
