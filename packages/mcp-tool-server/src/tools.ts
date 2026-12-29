import { readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Schema } from './schema.ts';

export type ToolResult = { text: string; error?: boolean };
export type Tool = { name: string; description: string; inputSchema: Schema; run: (args: Record<string, unknown>) => ToolResult };

const FILES = resolve(import.meta.dirname, '..', 'data', 'files');
const ORDERS = JSON.parse(readFileSync(resolve(import.meta.dirname, '..', 'data', 'orders.json'), 'utf8')) as { id: string; customer: string; item: string; status: string; total: number }[];

export const STATUSES = ['packed', 'shipped', 'delivered', 'cancelled'];

export const TOOLS: Tool[] = [
  {
    name: 'read_file',
    description: 'Reads one text file from the shop notes folder, such as hours.txt or returns.txt.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'A file name in the notes folder', pattern: '^[a-z0-9][a-z0-9._-]*$', maxLength: 40 } }, required: ['path'], additionalProperties: false },
    run: ({ path }) => {
      // The pattern already rejects slashes and dots at the start. This second check keeps the file inside the folder even if the pattern is ever loosened.
      const target = resolve(FILES, String(path));
      if (!target.startsWith(FILES + sep)) return { text: 'That path is outside the notes folder.', error: true };
      // Only a name that is really in the folder is read, so a device name such as con or nul on Windows is never opened.
      const available = readdirSync(FILES);
      if (!available.includes(String(path))) return { text: `No file called ${String(path)}. Available files: ${available.join(', ')}.`, error: true };
      return { text: readFileSync(target, 'utf8') };
    },
  },
  {
    name: 'find_orders',
    description: 'Lists orders, optionally for one customer or one status. Returns at most the limit (default 5).',
    inputSchema: { type: 'object', properties: { customer: { type: 'string', pattern: '^c-\\d\\d$' }, status: { type: 'string', enum: STATUSES }, limit: { type: 'integer', minimum: 1, maximum: 10 } }, additionalProperties: false },
    run: ({ customer, status, limit }) => {
      const found = ORDERS.filter((o) => (customer === undefined || o.customer === customer) && (status === undefined || o.status === status));
      const shown = found.slice(0, typeof limit === 'number' ? limit : 5);
      return { text: JSON.stringify({ total: found.length, orders: shown }) };
    },
  },
  {
    name: 'order_status',
    description: 'Gives the status of one order by its id, such as o-1001.',
    inputSchema: { type: 'object', properties: { order_id: { type: 'string', pattern: '^o-\\d{4}$' } }, required: ['order_id'], additionalProperties: false },
    run: ({ order_id }) => {
      const o = ORDERS.find((x) => x.id === order_id);
      return o ? { text: `Order ${o.id} (${o.item}) is ${o.status}.` } : { text: `No order ${String(order_id)}. Order ids look like o-1001.`, error: true };
    },
  },
];
