// The HTTP layer: routes, status codes and error bodies.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BODY_BYTES, start } from '../src/server.js';

let app;
before(async () => { app = await start({ checkDelayMs: 0 }); });
after(async () => { await app.close(); });

const call = async (method, path, body, raw) => {
  const res = await fetch(app.url + path, { method, headers: { 'Content-Type': 'application/json' }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  return { status: res.status, body: await res.json() };
};

test('health, items and one item', async () => {
  assert.deepEqual((await call('GET', '/health')).body, { ok: true });
  const items = await call('GET', '/items');
  assert.equal(items.body.length, 5);
  assert.deepEqual((await call('GET', '/items/STAND-1')).body, { sku: 'STAND-1', name: 'Display stand, floor model', onHand: 1, reserved: 0, available: 1 });
});

test('errors come back with their status and code', async () => {
  assert.equal((await call('GET', '/items/NOPE')).body.error, 'unknown_sku');
  assert.equal((await call('GET', '/items/NOPE')).status, 404);
  assert.deepEqual(await call('GET', '/nowhere').then((r) => [r.status, r.body.error]), [404, 'not_found']);
  assert.deepEqual(await call('DELETE', '/items').then((r) => [r.status, r.body.error]), [405, 'method_not_allowed']);
  assert.deepEqual(await call('POST', '/sales-orders', undefined, '{not json').then((r) => [r.status, r.body.error]), [400, 'invalid_json']);
  assert.deepEqual(await call('POST', '/sales-orders', { sku: 'STAND-1' }).then((r) => [r.status, r.body.error]), [400, 'invalid']);
});

test('a broken escape, a null body and an oversized body are answered, and the server keeps running', async () => {
  assert.deepEqual(await call('GET', '/items/%E0').then((r) => [r.status, r.body.error]), [400, 'invalid_path']);
  assert.deepEqual(await call('POST', '/sales-orders', undefined, 'null').then((r) => [r.status, r.body.error]), [400, 'invalid']);
  assert.deepEqual(await call('POST', '/sales-orders', undefined, '[1]').then((r) => [r.status, r.body.error]), [400, 'invalid']);
  const big = JSON.stringify({ sku: 'STAND-1', qty: 1, pad: 'x'.repeat(MAX_BODY_BYTES) });
  assert.deepEqual(await call('POST', '/sales-orders', undefined, big).then((r) => [r.status, r.body.error]), [413, 'too_large']);
  assert.equal((await call('GET', '/health')).status, 200);
});

test('ids are decoded after the route is chosen: an encoded slash does not reach another route', async () => {
  assert.deepEqual(await call('GET', '/items/STAND%2D1').then((r) => [r.status, r.body.sku]), [200, 'STAND-1']);
  assert.deepEqual(await call('GET', '/purchase-orders/PO-1%2Freceipts').then((r) => [r.status, r.body.error]), [404, 'unknown_purchase_order']);
});

test('a purchase order and its receipt over HTTP, then the repeated notice gets 200', async () => {
  await call('POST', '/reset');
  const po = await call('POST', '/purchase-orders', { supplier: 'S', lines: [{ sku: 'TAPE-50', qty: 12 }] });
  assert.equal(po.status, 201);
  assert.equal((await call('GET', `/purchase-orders/${po.body.id}`)).body.status, 'open');
  const body = { notice: 'N-1', lines: [{ sku: 'TAPE-50', qty: 12 }] };
  assert.equal((await call('POST', `/purchase-orders/${po.body.id}/receipts`, body)).status, 201);
  assert.equal((await call('POST', `/purchase-orders/${po.body.id}/receipts`, body)).status, 200);
  assert.equal((await call('GET', '/items/TAPE-50')).body.onHand, 12);
});

test('a sales order and its shipments over HTTP', async () => {
  await call('POST', '/reset');
  const order = await call('POST', '/sales-orders', { sku: 'GLOVE-L', qty: 5 });
  assert.equal(order.status, 201);
  const shipped = await call('POST', `/sales-orders/${order.body.id}/shipments`, { qty: 2 });
  assert.equal(shipped.status, 201);
  assert.equal(shipped.body.shipment.qty, 2);
  assert.equal((await call('GET', `/sales-orders/${order.body.id}`)).body.remaining, 3);
});
