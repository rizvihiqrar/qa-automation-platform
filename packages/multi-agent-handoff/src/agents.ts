import { readFileSync } from 'node:fs';

export type Value = unknown;
export type Agent = { name: string; role: string; needs: string[]; writes: string; run: (read: (field: string) => Value, write: (field: string, value: Value) => void) => Value };
export type Item = { sku: string; name: string; stock: number; weekly_sales: number; price: number; supplier: string };
export type Inventory = { shop: string; budget: number; items: Item[] };
export type Shortage = Item & { need: number };
export type Order = { sku: string; name: string; qty: number; cost: number; supplier: string; partial: boolean };

export const INVENTORY = JSON.parse(readFileSync(new URL('../data/inventory.json', import.meta.url), 'utf8')) as Inventory;
export const SALE_MULTIPLIER = 1.5; // a weekend sale sells 1.5 times a normal week

// Four stand-ins for four assistants. Each one declares what it needs and the one field it writes, and does plain work on made-up data.
export const AGENTS: Agent[] = [
  { name: 'researcher', role: 'research', needs: ['request'], writes: 'stock', run: () => INVENTORY.items.map((i) => ({ ...i })) },
  {
    name: 'analyst',
    role: 'analysis',
    needs: ['stock'],
    writes: 'shortages',
    run: (read) => (read('stock') as Item[]).map((i) => ({ ...i, need: Math.ceil(i.weekly_sales * SALE_MULTIPLIER) - i.stock })).filter((i) => i.need > 0),
  },
  {
    name: 'planner',
    role: 'planning',
    needs: ['shortages'],
    writes: 'plan',
    run: (read) => {
      // The most urgent shortage first (need compared with normal weekly sales), inside the budget; the last order is cut down to what is left.
      let left = INVENTORY.budget;
      const orders: Order[] = [];
      for (const s of [...(read('shortages') as Shortage[])].sort((a, b) => b.need / b.weekly_sales - a.need / a.weekly_sales || a.sku.localeCompare(b.sku))) {
        const qty = Math.min(s.need, Math.floor(left / s.price));
        if (qty <= 0) continue;
        orders.push({ sku: s.sku, name: s.name, qty, cost: qty * s.price, supplier: s.supplier, partial: qty < s.need });
        left -= qty * s.price;
      }
      return orders;
    },
  },
  {
    name: 'executor',
    role: 'execution',
    needs: ['plan'],
    writes: 'drafts',
    // Draft purchase orders grouped by supplier. They are drafts: nothing is sent anywhere.
    run: (read) => {
      const by = new Map<string, Order[]>();
      for (const o of read('plan') as Order[]) by.set(o.supplier, [...(by.get(o.supplier) ?? []), o]);
      return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([supplier, lines]) => ({ supplier, status: 'draft', total: lines.reduce((s, l) => s + l.cost, 0), lines }));
    },
  },
];
