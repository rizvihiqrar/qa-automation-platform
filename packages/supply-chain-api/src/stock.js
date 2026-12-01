// The warehouse rules, kept apart from HTTP so each one can be read on its own.
//
//   purchasing: a purchase order says what we asked a supplier for; a receipt says what arrived
//   inventory:  on hand = units on the shelf; reserved = promised to open orders;
//               available = on hand - reserved, the only number a new order may take from
//   shipping:   a sales order reserves stock; each shipment takes units off the shelf
//
// Four rules guard against the four worked examples. Each one can be switched off on purpose
// (createStore({ bugs: [...] })) so the tests can show that they catch the bug.

import { setTimeout as sleep } from 'node:timers/promises';
import { SEED_ITEMS } from './seed.js';

/** The planted bugs, one per worked example. */
export const BUGS = /** @type {const} */ (['over-receipt', 'duplicate-notice', 'last-unit', 'partial-shipment']);

/** @typedef {typeof BUGS[number]} Bug */
/** @typedef {{ sku: string, qty: number }} Line */
/** @typedef {{ sku: string, name: string, onHand: number, reserved: number }} Item */
/** @typedef {{ sku: string, ordered: number, received: number }} PoLine */
/** @typedef {{ id: string, supplier: string, lines: PoLine[], status: string }} PurchaseOrder */
/** @typedef {{ id: string, notice: string, poId: string, lines: Line[] }} Receipt */
/** @typedef {{ id: string, sku: string, ordered: number, shipped: number, remaining: number, status: string }} SalesOrder */

/** An error the API answers with its own status code and a short machine-readable code. */
export class SupplyError extends Error {
  /** @param {number} status @param {string} code @param {string} message @param {object} [details] */
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const isCount = (n) => Number.isInteger(n) && n > 0;

/**
 * @param {{ bugs?: readonly string[], checkDelayMs?: number, tolerancePct?: number }} [options]
 *   checkDelayMs: how long the credit check before an order takes (the gap the last-unit race needs)
 *   tolerancePct: how far over the ordered quantity a receipt may go (suppliers round up to full cases)
 */
export function createStore({ bugs = [], checkDelayMs = 20, tolerancePct = 10 } = {}) {
  for (const b of bugs) if (!BUGS.includes(/** @type {Bug} */ (b))) throw new Error(`unknown bug: ${b} (known: ${BUGS.join(', ')})`);
  const bug = (/** @type {Bug} */ name) => bugs.includes(name);

  /** @type {Map<string, Item>} */ let items;
  /** @type {Map<string, PurchaseOrder>} */ let purchaseOrders;
  /** @type {Map<string, Receipt>} */ let notices;
  /** @type {Map<string, SalesOrder>} */ let salesOrders;
  let nextId;

  function reset() {
    items = new Map(SEED_ITEMS.map((i) => [i.sku, { ...i, reserved: 0 }]));
    purchaseOrders = new Map();
    notices = new Map();
    salesOrders = new Map();
    nextId = 1001;
  }
  reset();

  const view = (/** @type {Item} */ i) => ({ sku: i.sku, name: i.name, onHand: i.onHand, reserved: i.reserved, available: i.onHand - i.reserved });

  function itemOrThrow(sku) {
    const item = items.get(sku);
    if (!item) throw new SupplyError(404, 'unknown_sku', `no item ${sku}`);
    return item;
  }

  function checkLines(lines) {
    if (!Array.isArray(lines) || lines.length === 0) throw new SupplyError(400, 'invalid', 'lines must be a non-empty list');
    for (const l of lines) {
      if (typeof l?.sku !== 'string' || !isCount(l.qty)) throw new SupplyError(400, 'invalid', 'each line needs a sku and a whole quantity above 0');
      itemOrThrow(l.sku);
    }
    // One line per item: two lines for the same item would each pass the over-receipt check
    // on their own while together going past it.
    const skus = lines.map((l) => l.sku);
    const repeated = skus.find((s, i) => skus.indexOf(s) !== i);
    if (repeated) throw new SupplyError(400, 'invalid', `${repeated} is listed twice; use one line per item`);
  }

  // Lines compared as item -> quantity, so a retry that lists them in another order is the same notice.
  const sameLines = (a, b) => {
    const key = (lines) => JSON.stringify(lines.map((l) => [l.sku, l.qty]).sort());
    return key(a) === key(b);
  };

  // ---- purchasing ----------------------------------------------------------------------

  function createPurchaseOrder({ supplier, lines } = /** @type {any} */ ({})) {
    if (typeof supplier !== 'string' || !supplier) throw new SupplyError(400, 'invalid', 'supplier is required');
    checkLines(lines);
    /** @type {PurchaseOrder} */
    const po = { id: `PO-${nextId++}`, supplier, lines: lines.map((l) => ({ sku: l.sku, ordered: l.qty, received: 0 })), status: 'open' };
    purchaseOrders.set(po.id, po);
    return structuredClone(po);
  }

  function purchaseOrderOrThrow(id) {
    const po = purchaseOrders.get(id);
    if (!po) throw new SupplyError(404, 'unknown_purchase_order', `no purchase order ${id}`);
    return po;
  }

  // Example 2, duplicate shipping notice: a supplier's system that timed out sends the same
  // advance shipping notice again. The notice number is the idempotency key: the second copy
  // gets the first receipt back (with the purchase order as it is now) and adds nothing. A different body under the same number is a
  // conflict, not a duplicate.
  // Example 1, over-receipt: more arrived than we ordered. Up to the tolerance it is accepted
  // (a supplier rounding up to full cases); past it the whole receipt is refused, so nobody
  // pays for or counts stock that was never ordered.
  function receive(poId, { notice, lines } = /** @type {any} */ ({})) {
    const po = purchaseOrderOrThrow(poId);
    if (typeof notice !== 'string' || !notice) throw new SupplyError(400, 'invalid', 'notice (the shipping notice number) is required');
    checkLines(lines);

    if (!bug('duplicate-notice') && notices.has(notice)) {
      const first = notices.get(notice);
      const same = first.poId === poId && sameLines(first.lines, lines);
      if (!same) throw new SupplyError(409, 'notice_conflict', `notice ${notice} was already used with different contents`, { receipt: first.id });
      return { duplicate: true, receipt: structuredClone(first), purchaseOrder: structuredClone(po) };
    }

    // Check every line before changing any, so a refused receipt changes nothing.
    for (const l of lines) {
      const line = po.lines.find((p) => p.sku === l.sku);
      if (!line) throw new SupplyError(422, 'not_on_order', `${l.sku} is not on ${po.id}`);
      // Whole numbers only: 100 * 1.15 is 114.99999999999999 in floating point, which would floor to 114.
      const limit = line.ordered + Math.floor((line.ordered * tolerancePct) / 100);
      if (!bug('over-receipt') && line.received + l.qty > limit) {
        throw new SupplyError(409, 'over_receipt', `${l.sku}: ordered ${line.ordered}, already received ${line.received}, at most ${limit} allowed`,
          { sku: l.sku, ordered: line.ordered, received: line.received, limit });
      }
    }

    for (const l of lines) {
      po.lines.find((p) => p.sku === l.sku).received += l.qty;
      items.get(l.sku).onHand += l.qty;
    }
    po.status = po.lines.every((p) => p.received >= p.ordered) ? 'received' : 'partially_received';
    /** @type {Receipt} */
    const receipt = { id: `RC-${nextId++}`, notice, poId, lines: lines.map((l) => ({ sku: l.sku, qty: l.qty })) };
    notices.set(notice, receipt);
    return { duplicate: false, receipt: structuredClone(receipt), purchaseOrder: structuredClone(po) };
  }

  // ---- inventory and shipping ----------------------------------------------------------

  // Example 3, two orders for the last unit: an order checks what is available, waits for a
  // credit check, then reserves. If it reserved only after the wait, two orders arriving
  // together would both see 1 available and both win. The rule: check and reserve in one step
  // with no wait between them (in a database, one UPDATE ... WHERE available >= qty), and give
  // the units back if the credit check fails.
  async function placeOrder({ sku, qty } = /** @type {any} */ ({})) {
    if (typeof sku !== 'string' || !isCount(qty)) throw new SupplyError(400, 'invalid', 'sku and a whole quantity above 0 are required');
    const item = itemOrThrow(sku);
    const outOfStock = () => new SupplyError(409, 'out_of_stock', `${sku}: ${item.onHand - item.reserved} available, ${qty} asked`,
      { sku, available: item.onHand - item.reserved, asked: qty });

    if (bug('last-unit')) {
      if (item.onHand - item.reserved < qty) throw outOfStock();
      await sleep(checkDelayMs);           // the credit check: other orders run meanwhile
      item.reserved += qty;                // too late: the check above may be stale
    } else {
      if (item.onHand - item.reserved < qty) throw outOfStock();
      item.reserved += qty;                // reserved before any wait
      await sleep(checkDelayMs);           // the credit check (always passes here)
    }
    /** @type {SalesOrder} */
    const order = { id: `SO-${nextId++}`, sku, ordered: qty, shipped: 0, remaining: qty, status: 'open' };
    salesOrders.set(order.id, order);
    return structuredClone(order);
  }

  function salesOrderOrThrow(id) {
    const order = salesOrders.get(id);
    if (!order) throw new SupplyError(404, 'unknown_sales_order', `no sales order ${id}`);
    return order;
  }

  // Example 4, partial shipment: 10 ordered, 6 shipped today. The order stays open with 4
  // remaining, and those 4 stay reserved so nobody else can buy them. Shipping more than
  // remains is refused.
  function ship(orderId, { qty } = /** @type {any} */ ({})) {
    const order = salesOrderOrThrow(orderId);
    if (!isCount(qty)) throw new SupplyError(400, 'invalid', 'qty must be a whole number above 0');
    if (qty > order.remaining) throw new SupplyError(409, 'over_shipment', `${order.id}: ${order.remaining} left to ship, ${qty} asked`, { remaining: order.remaining });
    const item = items.get(order.sku);
    item.onHand -= qty;
    item.reserved -= qty;
    order.shipped += qty;
    if (bug('partial-shipment')) {
      item.reserved -= order.ordered - order.shipped;   // releases the units still owed
      order.remaining = 0;
      order.status = 'shipped';                         // any shipment closes the order
    } else {
      order.remaining = order.ordered - order.shipped;
      order.status = order.remaining === 0 ? 'shipped' : 'partially_shipped';
    }
    return { shipment: { id: `SH-${nextId++}`, orderId: order.id, sku: order.sku, qty }, order: structuredClone(order) };
  }

  return {
    reset,
    items: () => [...items.values()].map(view),
    item: (sku) => view(itemOrThrow(sku)),
    createPurchaseOrder,
    purchaseOrder: (id) => structuredClone(purchaseOrderOrThrow(id)),
    receive,
    placeOrder,
    salesOrder: (id) => structuredClone(salesOrderOrThrow(id)),
    ship,
  };
}
