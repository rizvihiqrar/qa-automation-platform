// Invented starting data: three suppliers' worth of everyday warehouse items and one
// item with a single unit left, used by the "two orders for the last unit" example.
// No real company, product or price is meant.

/** @typedef {{ sku: string, name: string, onHand: number }} SeedItem */

/** @type {SeedItem[]} */
export const SEED_ITEMS = [
  { sku: 'BOLT-M8', name: 'Hex bolt M8 x 40, box of 100', onHand: 40 },
  { sku: 'WASHER-M8', name: 'Flat washer M8, box of 200', onHand: 25 },
  { sku: 'GLOVE-L', name: 'Work gloves, large, pair', onHand: 60 },
  { sku: 'TAPE-50', name: 'Packing tape 50 mm, roll', onHand: 0 },
  { sku: 'STAND-1', name: 'Display stand, floor model', onHand: 1 },
];

export const SUPPLIERS = ['SUP-100 Example Fasteners', 'SUP-200 Example Safety Wear', 'SUP-300 Example Packaging'];
