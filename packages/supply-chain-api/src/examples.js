// The four worked examples, each a short story run against the real API over HTTP.
// The same code is used three ways:
//   test/examples.test.js   every example passes against the correct API
//   test/breaks.test.js     with one rule switched off, its example fails (and only its own)
//   src/walkthrough.js      prints each step as a sentence you can read aloud
//
// run(api, say) throws when the API does the wrong thing; say() narrates a step.

/** @typedef {{ status: number, body: any }} Reply */
/** @typedef {(method: string, path: string, body?: unknown) => Promise<Reply>} Api */
/** @typedef {(line: string) => void} Say */

/** @param {string} baseUrl @returns {Api} */
export function client(baseUrl) {
  return async (method, path, body) => {
    const res = await fetch(baseUrl + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
}

/** @param {boolean} ok @param {string} message */
function expect(ok, message) {
  if (!ok) throw new Error(message);
}

/** @param {Reply} reply @param {number} status @param {string} what */
function expectStatus(reply, status, what) {
  expect(reply.status === status, `${what}: expected ${status}, got ${reply.status} ${JSON.stringify(reply.body)}`);
}

/** @type {{ id: string, title: string, risk: string, run: (api: Api, say: Say) => Promise<void> }[]} */
export const EXAMPLES = [
  {
    id: 'over-receipt',
    title: 'Over-receipt',
    risk: 'More arrives than was ordered. Counted blindly, we pay for and count stock nobody ordered.',
    async run(api, say) {
      await api('POST', '/reset');
      const po = await api('POST', '/purchase-orders', { supplier: 'SUP-100 Example Fasteners', lines: [{ sku: 'BOLT-M8', qty: 20 }] });
      expectStatus(po, 201, 'create the purchase order');
      say(`We order 20 boxes of BOLT-M8 on ${po.body.id}. The shelf has 40.`);

      const first = await api('POST', `/purchase-orders/${po.body.id}/receipts`, { notice: 'ASN-5001', lines: [{ sku: 'BOLT-M8', qty: 21 }] });
      expectStatus(first, 201, 'receive 21 against 20 ordered (inside the 10% tolerance)');
      say('21 arrive. That is inside the 10% tolerance (up to 22), so it is accepted: suppliers round up to full cases.');

      const second = await api('POST', `/purchase-orders/${po.body.id}/receipts`, { notice: 'ASN-5002', lines: [{ sku: 'BOLT-M8', qty: 5 }] });
      expectStatus(second, 409, 'receive 5 more, 26 against 20 ordered');
      expect(second.body.error === 'over_receipt' && second.body.limit === 22, `expected over_receipt with limit 22, got ${JSON.stringify(second.body)}`);
      say('Then 5 more arrive: 26 against 20 ordered. The receipt is refused with over_receipt, limit 22.');

      const item = await api('GET', '/items/BOLT-M8');
      expect(item.body.onHand === 61, `on hand should be 40 + 21 = 61, got ${item.body.onHand}`);
      say('The shelf shows 61 (40 + 21): the refused 5 were never counted.');
    },
  },
  {
    id: 'duplicate-notice',
    title: 'Duplicate shipping notice',
    risk: 'A supplier system times out and sends the same advance shipping notice again. Counted twice, stock is overstated.',
    async run(api, say) {
      await api('POST', '/reset');
      const po = await api('POST', '/purchase-orders', { supplier: 'SUP-200 Example Safety Wear', lines: [{ sku: 'GLOVE-L', qty: 30 }] });
      expectStatus(po, 201, 'create the purchase order');
      say(`We order 30 pairs of GLOVE-L on ${po.body.id}. The shelf has 60. They come on three trucks.`);

      const notice = { notice: 'ASN-7001', lines: [{ sku: 'GLOVE-L', qty: 12 }] };
      const first = await api('POST', `/purchase-orders/${po.body.id}/receipts`, notice);
      expectStatus(first, 201, 'first copy of the notice');
      say('Truck 1: notice ASN-7001 says 12 pairs. Received: 201 Created.');

      const again = await api('POST', `/purchase-orders/${po.body.id}/receipts`, notice);
      expectStatus(again, 200, 'the same notice again');
      expect(again.body.duplicate === true && again.body.receipt.id === first.body.receipt.id, `expected the first receipt back, got ${JSON.stringify(again.body)}`);
      say('The supplier system retries and sends ASN-7001 again. Answer: 200 with the first receipt, marked duplicate. Nothing is added.');

      const item = await api('GET', '/items/GLOVE-L');
      expect(item.body.onHand === 72, `on hand should be 60 + 12 = 72, got ${item.body.onHand}`);
      say('The shelf shows 72, not 84. The over-receipt rule would not have saved us: 24 is still under the 30 ordered.');

      const changed = await api('POST', `/purchase-orders/${po.body.id}/receipts`, { notice: 'ASN-7001', lines: [{ sku: 'GLOVE-L', qty: 15 }] });
      expectStatus(changed, 409, 'same notice number, different quantity');
      expect(changed.body.error === 'notice_conflict', `expected notice_conflict, got ${JSON.stringify(changed.body)}`);
      say('Same notice number with a different quantity is not a retry: 409 notice_conflict, for a person to look at.');
    },
  },
  {
    id: 'last-unit',
    title: 'Two orders for the last unit',
    risk: 'Two buyers order the last unit at the same moment. If both are told yes, one of them gets a cancellation later.',
    async run(api, say) {
      await api('POST', '/reset');
      const before = await api('GET', '/items/STAND-1');
      expect(before.body.available === 1, `STAND-1 should start with 1 available, got ${before.body.available}`);
      say('STAND-1 has exactly 1 unit available.');

      const buyers = 20;
      const replies = await Promise.all(Array.from({ length: buyers }, () => api('POST', '/sales-orders', { sku: 'STAND-1', qty: 1 })));
      const won = replies.filter((r) => r.status === 201).length;
      const refused = replies.filter((r) => r.status === 409 && r.body.error === 'out_of_stock').length;
      say(`${buyers} buyers order it at the same moment: ${won} order accepted, ${refused} refused with out_of_stock.`);
      expect(won === 1 && refused === buyers - 1, `expected 1 accepted and ${buyers - 1} refused, got ${won} accepted and ${refused} refused`);

      const after = await api('GET', '/items/STAND-1');
      expect(after.body.reserved === 1 && after.body.available === 0, `expected reserved 1, available 0, got ${JSON.stringify(after.body)}`);
      say('Afterwards: 1 reserved, 0 available. Never below zero.');
    },
  },
  {
    id: 'partial-shipment',
    title: 'Partial shipment',
    risk: 'Only part of an order ships today. If the order closes, the rest is never shipped and its stock is sold to someone else.',
    async run(api, say) {
      await api('POST', '/reset');
      const order = await api('POST', '/sales-orders', { sku: 'WASHER-M8', qty: 10 });
      expectStatus(order, 201, 'place the order');
      say(`A customer orders 10 boxes of WASHER-M8 (${order.body.id}). The shelf has 25; 10 are now reserved.`);

      const part = await api('POST', `/sales-orders/${order.body.id}/shipments`, { qty: 6 });
      expectStatus(part, 201, 'ship 6 of 10');
      expect(part.body.order.status === 'partially_shipped' && part.body.order.remaining === 4,
        `after shipping 6 of 10 expected partially_shipped with 4 remaining, got ${part.body.order.status} with ${part.body.order.remaining}`);
      say('6 ship today. The order stays open: partially_shipped, 4 remaining.');

      const item = await api('GET', '/items/WASHER-M8');
      expect(item.body.onHand === 19 && item.body.reserved === 4 && item.body.available === 15,
        `expected on hand 19, reserved 4, available 15, got ${JSON.stringify(item.body)}`);
      say('The shelf: 19 on hand, 4 still reserved for this customer, 15 available to others.');

      const tooMany = await api('POST', `/sales-orders/${order.body.id}/shipments`, { qty: 5 });
      expectStatus(tooMany, 409, 'ship 5 when 4 remain');
      say('Trying to ship 5 more is refused: over_shipment, only 4 left.');

      const rest = await api('POST', `/sales-orders/${order.body.id}/shipments`, { qty: 4 });
      expectStatus(rest, 201, 'ship the last 4');
      expect(rest.body.order.status === 'shipped' && rest.body.order.remaining === 0, `expected shipped with 0 remaining, got ${JSON.stringify(rest.body.order)}`);
      const done = await api('GET', '/items/WASHER-M8');
      expect(done.body.onHand === 15 && done.body.reserved === 0, `expected on hand 15, reserved 0, got ${JSON.stringify(done.body)}`);
      say('The last 4 ship: the order is shipped, 15 on hand, nothing reserved.');
    },
  },
];
