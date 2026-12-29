import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp, labelFor, QTY_MAX, VERSION } from '../app.mjs';

let base = '';
let server;
before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((resolve) => server.close(resolve)));

describe('labelFor', () => {
  test('joins the sku and the quantity', () => assert.equal(labelFor('AB-1234', 12), 'AB-1234 x12'));
  test('accepts the smallest and largest quantity', () => {
    assert.equal(labelFor('AB-1234', 1), 'AB-1234 x1');
    assert.equal(labelFor('AB-1234', QTY_MAX), `AB-1234 x${QTY_MAX}`);
  });
  test('refuses a quantity of 0 and one over the limit', () => {
    assert.throws(() => labelFor('AB-1234', 0), RangeError);
    assert.throws(() => labelFor('AB-1234', QTY_MAX + 1), RangeError);
  });
  test('refuses a quantity that is not a whole number', () => {
    for (const q of [1.5, NaN, '3', null]) assert.throws(() => labelFor('AB-1234', q), RangeError);
  });
  test('refuses a sku that is not two capital letters, a dash and four digits', () => {
    for (const s of ['ab-1234', 'AB1234', 'AB-123', 'AB-12345', 'ABC-1234', '', 'AB-1234 ']) assert.throws(() => labelFor(s, 1), RangeError, s);
  });
});

describe('routes', () => {
  test('GET /health is ok', async () => assert.deepEqual(await (await fetch(`${base}/health`)).json(), { status: 'ok' }));
  test('GET /version is the VERSION file', async () => assert.deepEqual(await (await fetch(`${base}/version`)).json(), { version: VERSION }));
  test('GET /labels/AB-1234?qty=3 makes a label', async () => assert.deepEqual(await (await fetch(`${base}/labels/AB-1234?qty=3`)).json(), { label: 'AB-1234 x3' }));
  test('the quantity defaults to 1', async () => assert.deepEqual(await (await fetch(`${base}/labels/AB-1234`)).json(), { label: 'AB-1234 x1' }));
  test('a bad sku or quantity is a 400', async () => {
    assert.equal((await fetch(`${base}/labels/nope`)).status, 400);
    assert.equal((await fetch(`${base}/labels/AB-1234?qty=0`)).status, 400);
    assert.equal((await fetch(`${base}/labels/AB-1234?qty=1000`)).status, 400);
  });
  test('a wrong method is 405 and an unknown path is 404', async () => {
    assert.equal((await fetch(`${base}/health`, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  });
});
