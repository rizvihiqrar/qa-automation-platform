// Builds the made-up sample: a small database for Spokeline Cycle Works (a bike repair shop), its descriptions and settings, and a stale copy of its dictionary. Everything comes from a fixed seed. The documentation and schema problems in it are seeded on purpose.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeRng, type Rng } from './rng.ts';

export const SAMPLE_DB = 'spokeline.db';
export const SAMPLE_TITLE = 'Spokeline Cycle Works';
/** Every file the sample command writes, relative to its folder. */
export const SAMPLE_FILES = [SAMPLE_DB, 'descriptions.json', 'schema-docs.json', 'docs/data-dictionary.md', 'docs/data-dictionary.html', 'stale/data-dictionary.md'];
export const DEFAULT_SEED = 20261228;

const SCHEMA = [
  `CREATE TABLE customers (id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, email TEXT, phone TEXT, postal_code TEXT, joined_on TEXT NOT NULL DEFAULT '2024-01-01')`,
  `CREATE UNIQUE INDEX idx_customers_email ON customers (email)`,
  `CREATE TABLE bikes (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id), make TEXT NOT NULL, model TEXT, frame_size TEXT)`,
  `CREATE INDEX idx_bikes_customer ON bikes (customer_id)`,
  `CREATE TABLE mechanics (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, nickname TEXT, birthday TEXT, mentor_id INTEGER REFERENCES mechanics (id))`,
  `CREATE INDEX idx_mechanics_mentor ON mechanics (mentor_id)`,
  `CREATE TABLE parts (sku TEXT PRIMARY KEY, name TEXT NOT NULL, unit_cost REAL NOT NULL CHECK (unit_cost >= 0), bin_location TEXT, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE suppliers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, lead_days INTEGER NOT NULL DEFAULT 7)`,
  `CREATE TABLE part_suppliers (sku TEXT NOT NULL REFERENCES parts (sku), supplier_id INTEGER NOT NULL REFERENCES suppliers (id), price REAL, PRIMARY KEY (sku, supplier_id))`,
  `CREATE INDEX idx_part_suppliers_supplier ON part_suppliers (supplier_id)`,
  `CREATE TABLE repair_orders (id INTEGER PRIMARY KEY, bike_id INTEGER NOT NULL REFERENCES bikes (id), mechanic_id INTEGER REFERENCES mechanics (id), opened_on TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', odometer_km INTEGER, notes TEXT)`,
  `CREATE INDEX idx_repair_orders_mechanic ON repair_orders (mechanic_id)`,
  `CREATE TABLE order_lines (order_id INTEGER NOT NULL, line_no INTEGER NOT NULL, sku TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (order_id, line_no), FOREIGN KEY (order_id) REFERENCES repair_orders (id), FOREIGN KEY (sku) REFERENCES parts (sku))`,
  `CREATE INDEX idx_order_lines_sku ON order_lines (sku)`,
  `CREATE TABLE order_line_notes (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, line_no INTEGER NOT NULL, note TEXT NOT NULL, FOREIGN KEY (order_id, line_no) REFERENCES order_lines (order_id, line_no))`,
  `CREATE INDEX idx_order_line_notes_line ON order_line_notes (order_id, line_no)`,
  `CREATE TABLE audit_log (at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, note TEXT)`,
  `CREATE TABLE loyalty_cards (card_no TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id), tier_id INTEGER REFERENCES loyalty_tiers (id))`,
  `CREATE INDEX idx_loyalty_cards_customer ON loyalty_cards (customer_id)`,
  `CREATE INDEX idx_loyalty_cards_tier ON loyalty_cards (tier_id)`,
  `CREATE TABLE shop_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID, STRICT`,
  `CREATE VIEW open_orders AS SELECT o.id AS order_id, c.full_name AS customer, b.make AS bike_make, o.opened_on AS opened_on FROM repair_orders o JOIN bikes b ON b.id = o.bike_id JOIN customers c ON c.id = b.customer_id WHERE o.status = 'open'`,
];

const FIRST = ['Ada', 'Bram', 'Cleo', 'Dev', 'Elio', 'Faye', 'Gus', 'Hana', 'Ivo', 'Jun', 'Kit', 'Lena', 'Milo', 'Nia', 'Omar', 'Pia'];
const LAST = ['Ashby', 'Brook', 'Castell', 'Dunmore', 'Everly', 'Fenwick', 'Garrow', 'Holloway', 'Iverson', 'Jessop'];
const MAKES = ['Marlowe', 'Tern Valley', 'Quillon', 'Hartley', 'Brightspoke'];
const MODELS = ['Roadster', 'Trailhawk', 'Commuter 3', 'Gravel One', null];
const PARTS = ['Inner tube', 'Brake pad set', 'Chain', 'Cassette', 'Cable set', 'Saddle', 'Handlebar tape', 'Pedal pair', 'Spoke', 'Tyre', 'Bell', 'Light set'];
const NOTES = ['Wheel true, new tube fitted.', 'Customer reports a creak under load.', 'Rear brake rubbing; pads replaced and cable re-run. Customer asked for a call before any further work is done on the drivetrain.', null, 'Full service.', null];

export function buildSampleDatabase(db: DatabaseSync, seed: number): void {
  const rng: Rng = makeRng(seed);
  db.exec('PRAGMA foreign_keys = OFF'); // the sample has a foreign key to a table that does not exist, on purpose
  for (const stmt of SCHEMA) db.exec(stmt);
  const ins = (sql: string): ReturnType<DatabaseSync['prepare']> => db.prepare(sql);
  db.exec('BEGIN');
  const customer = ins('INSERT INTO customers (id, full_name, email, phone, postal_code, joined_on) VALUES (?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= 24; i += 1) {
    const f = rng.pick(FIRST);
    const l = rng.pick(LAST);
    customer.run(i, `${f} ${l}`, `${f.toLowerCase()}.${l.toLowerCase()}${i}@example.test`, `555-01${String(rng.int(0, 99)).padStart(2, '0')}`, `Z${rng.int(1, 9)}${rng.pick(['A', 'B', 'C'])} ${rng.int(1, 9)}${rng.pick(['X', 'Y'])}${rng.int(1, 9)}`, `2025-0${rng.int(1, 9)}-1${rng.int(0, 9)}`);
  }
  const mech = ins('INSERT INTO mechanics (id, name, nickname, birthday, mentor_id) VALUES (?, ?, ?, ?, ?)');
  const mechNames = ['Rowan Pike', 'Sasha Lund', 'Tomas Vale', 'Uma Reyes'];
  mechNames.forEach((n, i) => mech.run(i + 1, n, i === 0 ? null : n.split(' ')[0]?.toLowerCase() ?? null, `19${rng.int(80, 99)}-0${rng.int(1, 9)}-1${rng.int(0, 9)}`, i === 0 ? null : 1));
  const bike = ins('INSERT INTO bikes (id, customer_id, make, model, frame_size) VALUES (?, ?, ?, ?, ?)');
  for (let i = 1; i <= 30; i += 1) bike.run(i, rng.int(1, 24), rng.pick(MAKES), rng.pick(MODELS), rng.pick(['S', 'M', 'L', null]));
  const part = ins('INSERT INTO parts (sku, name, unit_cost, bin_location, active) VALUES (?, ?, ?, ?, ?)');
  PARTS.forEach((n, i) => part.run(`P-${String(100 + i)}`, n, Math.round(rng.int(150, 9000)) / 100, i % 3 === 0 ? null : `B${rng.int(1, 9)}`, i === 11 ? 0 : 1));
  const sup = ins('INSERT INTO suppliers (id, name, lead_days) VALUES (?, ?, ?)');
  ['Northgate Cycle Supply', 'Riverbend Components', 'Oakhill Wholesale'].forEach((n, i) => sup.run(i + 1, n, rng.int(2, 14)));
  const ps = ins('INSERT INTO part_suppliers (sku, supplier_id, price) VALUES (?, ?, ?)');
  for (let i = 0; i < PARTS.length; i += 1) for (const s of [1, 2 + (i % 2)]) ps.run(`P-${100 + i}`, s, Math.round(rng.int(100, 8000)) / 100);
  const order = ins('INSERT INTO repair_orders (id, bike_id, mechanic_id, opened_on, status, odometer_km, notes) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const line = ins('INSERT INTO order_lines (order_id, line_no, sku, qty) VALUES (?, ?, ?, ?)');
  const lineNote = ins('INSERT INTO order_line_notes (id, order_id, line_no, note) VALUES (?, ?, ?, ?)');
  let noteId = 1;
  for (let i = 1; i <= 40; i += 1) {
    order.run(i, rng.int(1, 30), rng.int(1, 4), `2026-1${rng.int(0, 2)}-${String(rng.int(10, 28))}`, rng.pick(['open', 'open', 'done', 'done', 'done', 'waiting']), rng.int(0, 3) === 0 ? null : rng.int(10, 9000), rng.pick(NOTES));
    const lines = rng.int(1, 3);
    for (let n = 1; n <= lines; n += 1) {
      line.run(i, n, `P-${100 + rng.int(0, PARTS.length - 1)}`, rng.int(1, 4));
      if (n === 1 && i % 5 === 0) { lineNote.run(noteId, i, n, 'Customer supplied this part.'); noteId += 1; }
    }
  }
  const audit = ins('INSERT INTO audit_log (at, actor, action, note) VALUES (?, ?, ?, ?)');
  for (let i = 0; i < 12; i += 1) audit.run(`2026-12-${String(10 + i)}T09:${String(rng.int(10, 59))}:00`, rng.pick(mechNames), rng.pick(['open order', 'close order', 'price change']), i % 4 === 0 ? 'Checked with the owner.' : null);
  const card = ins('INSERT INTO loyalty_cards (card_no, customer_id, tier_id) VALUES (?, ?, ?)');
  for (let i = 1; i <= 8; i += 1) card.run(`LC-${String(1000 + i)}`, i, rng.pick([1, 2, null]));
  const set = ins('INSERT INTO shop_settings (key, value) VALUES (?, ?)');
  for (const [k, v] of [['currency', 'CAD'], ['opening_hours', '09:00-18:00'], ['tax_rate', '0.13']] as const) set.run(k, v);
  db.exec('COMMIT');
}

/** The settings of the sample: email is masked everywhere, postal_code only in customers. Phone and birthday are left out on purpose. */
export const SAMPLE_CONFIG = { mask: ['email', 'customers.postal_code'], sample_rows: 3, max_cell_length: 40 };

const col = (o: Record<string, string>): Record<string, string> => o;

/** One line per table and column. Four columns and one table are left out, and one description names a column that no longer exists; all seeded. */
export const SAMPLE_DESCRIPTIONS: Record<string, { description?: string; columns?: Record<string, string> }> = {
  audit_log: { description: 'A running log of who changed what in the shop system.', columns: col({ at: 'When it happened, as a local date and time.', actor: 'The person who did it.', action: 'What they did, in a few words.' }) },
  bikes: { description: 'A bike a customer has brought to the shop.', columns: col({ id: 'The bike number.', customer_id: 'The customer who owns it.', make: 'The maker.', model: 'The model name, when known.', colour_code: 'The paint colour code.' }) },
  customers: { description: 'A person or household who uses the shop.', columns: col({ id: 'The customer number.', full_name: 'The name as it appears on the receipt.', email: 'The address used for repair-ready messages.', phone: 'The best number to call.', postal_code: 'The home postal code.', joined_on: 'The date the customer first came in.' }) },
  loyalty_cards: { columns: col({ card_no: 'The number printed on the card.', customer_id: 'The customer who holds it.', tier_id: 'The loyalty tier, when the card has one.' }) },
  mechanics: { description: 'A member of the repair team.', columns: col({ id: 'The mechanic number.', name: 'The full name.', birthday: 'The date of birth, used for the team calendar.', mentor_id: 'The mechanic who trains this one, if any.' }) },
  open_orders: { description: 'Repair orders that are still open, with the customer and bike.', columns: col({ order_id: 'The repair order number.', customer: 'The customer name.', bike_make: 'The maker of the bike.', opened_on: 'The date the order was opened.' }) },
  order_line_notes: { description: 'A free-text note about one line of a repair order.', columns: col({ id: 'The note number.', order_id: 'The repair order the line belongs to.', line_no: 'The line the note is about.', note: 'The note text.' }) },
  order_lines: { description: 'One part used on one repair order.', columns: col({ order_id: 'The repair order.', line_no: 'The line number within the order.', sku: 'The part used.', qty: 'How many were used.' }) },
  part_suppliers: { description: 'Which supplier sells which part, and at what price.', columns: col({ sku: 'The part.', supplier_id: 'The supplier.', price: 'The price per unit in dollars.' }) },
  parts: { description: 'A part the shop stocks.', columns: col({ sku: 'The stock code.', name: 'What the part is.', unit_cost: 'What the shop pays for one, in dollars.', active: '1 when the part is still sold, 0 when it is retired.' }) },
  repair_orders: { description: 'A job to repair one bike.', columns: col({ id: 'The repair order number.', bike_id: 'The bike being repaired.', mechanic_id: 'The mechanic assigned, if any.', opened_on: 'The date the order was opened.', status: 'open, waiting or done.', odometer_km: 'The distance the bike has gone, in kilometres, when the customer knows it.', notes: 'Anything the mechanic wants to remember.' }) },
  shop_settings: { description: 'A few shop-wide settings, one per key.', columns: col({ key: 'The name of the setting.', value: 'Its value, as text.' }) },
  suppliers: { description: 'A company the shop buys parts from.', columns: col({ id: 'The supplier number.', name: 'The company name.', lead_days: 'The usual days from order to delivery.' }) },
};

export interface SeededProblem {
  command: 'lint' | 'check';
  kind: 'problem' | 'boundary';
  rule: string;
  key: string;
  what: string;
}

/** What `schema-docs lint` and `schema-docs check --out stale` must report for the sample, and the lookalikes they must leave alone. */
export const SEEDED: SeededProblem[] = [
  { command: 'lint', kind: 'problem', rule: 'no-primary-key', key: 'audit_log', what: 'a log table with no primary key' },
  { command: 'lint', kind: 'problem', rule: 'foreign-key-without-index', key: 'repair_orders.bike_id', what: 'a foreign key whose column has no index' },
  { command: 'lint', kind: 'problem', rule: 'foreign-key-to-missing-table', key: 'loyalty_cards.tier_id', what: 'a foreign key to loyalty_tiers, which does not exist' },
  { command: 'lint', kind: 'problem', rule: 'undocumented-table', key: 'loyalty_cards', what: 'a table with no description' },
  { command: 'lint', kind: 'problem', rule: 'undocumented-column', key: 'audit_log.note', what: 'a column with no description' },
  { command: 'lint', kind: 'problem', rule: 'undocumented-column', key: 'bikes.frame_size', what: 'a column with no description' },
  { command: 'lint', kind: 'problem', rule: 'undocumented-column', key: 'mechanics.nickname', what: 'a column with no description' },
  { command: 'lint', kind: 'problem', rule: 'undocumented-column', key: 'parts.bin_location', what: 'a column with no description' },
  { command: 'lint', kind: 'problem', rule: 'unmasked-sensitive-column', key: 'customers.phone', what: 'a phone number the mask list forgot, so it shows in sample rows' },
  { command: 'lint', kind: 'problem', rule: 'unmasked-sensitive-column', key: 'mechanics.birthday', what: 'a date of birth the mask list forgot' },
  { command: 'lint', kind: 'problem', rule: 'stale-description', key: 'bikes.colour_code', what: 'a description for a column that was dropped' },
  { command: 'lint', kind: 'boundary', rule: 'foreign-key-without-index', key: 'order_lines.order_id', what: 'covered by the first column of the primary key, so it needs no index of its own' },
  { command: 'lint', kind: 'boundary', rule: 'foreign-key-without-index', key: 'order_line_notes.order_id,line_no', what: 'a two-column foreign key covered by a two-column index' },
  { command: 'lint', kind: 'boundary', rule: 'foreign-key-without-index', key: 'mechanics.mentor_id', what: 'a foreign key to its own table, indexed' },
  { command: 'lint', kind: 'boundary', rule: 'no-primary-key', key: 'part_suppliers', what: 'a composite primary key counts as a primary key' },
  { command: 'lint', kind: 'boundary', rule: 'no-primary-key', key: 'open_orders', what: 'a view has no primary key and is not asked for one' },
  { command: 'lint', kind: 'boundary', rule: 'unmasked-sensitive-column', key: 'customers.email', what: 'on the mask list, so not reported' },
  { command: 'lint', kind: 'boundary', rule: 'no-primary-key', key: 'shop_settings', what: 'a WITHOUT ROWID table always has a primary key' },
  { command: 'check', kind: 'problem', rule: 'table-added', key: 'loyalty_cards', what: 'a table in the database that the checked-in dictionary does not have' },
  { command: 'check', kind: 'problem', rule: 'column-renamed', key: 'repair_orders / Columns / odometer_km', what: 'the checked-in dictionary still calls this column odometer' },
  { command: 'check', kind: 'problem', rule: 'column-changed', key: 'parts / Columns / unit_cost', what: 'the checked-in dictionary says the type is TEXT; it is REAL' },
  { command: 'check', kind: 'problem', rule: 'index-removed', key: 'parts / Indexes / idx_parts_bin', what: 'the checked-in dictionary lists an index that was dropped' },
  { command: 'check', kind: 'problem', rule: 'description-now-missing', key: 'mechanics / Columns / nickname', what: 'the checked-in dictionary has a description that the descriptions file no longer has' },
];

/** The stale dictionary is the good one with five edits, so each kind of change the check reports has one example. Each edit must find its target, or the sample would silently stop being stale. */
export function makeStale(good: string): string {
  let text = good;
  const edit = (from: string | RegExp, to: string): void => {
    const next = text.replace(from, to);
    if (next === text) throw new Error(`The stale edit for ${String(from)} found nothing to change.`);
    text = next;
  };
  edit(/\n### loyalty_cards\n[\s\S]*?(?=\n### )/, '');
  edit('| odometer_km | INTEGER |', '| odometer | INTEGER |');
  edit('| unit_cost | REAL |', '| unit_cost | TEXT |');
  edit(/(#### Indexes\n\n\| Name \| Kind \| Unique \| Columns \| Partial \|\n\| --- \| --- \| --- \| --- \| --- \|\n)(\| sqlite_autoindex_parts_1)/, '$1| idx_parts_bin | index | No | bin_location | No |\n$2');
  edit(/(\| nickname \| TEXT \| No \|  \|  \| )Needs A Description \|/, '$1The name the team uses day to day. |');
  return text;
}

export function writeSample(folder: string, seed: number, render: (db: DatabaseSync) => { markdown: string; html: string }): { files: string[]; db: string } {
  fs.mkdirSync(path.join(folder, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'stale'), { recursive: true });
  const dbPath = path.join(folder, SAMPLE_DB);
  fs.rmSync(dbPath, { force: true });
  const db = new DatabaseSync(dbPath);
  let rendered: { markdown: string; html: string };
  try {
    buildSampleDatabase(db, seed);
    rendered = render(db);
  } finally {
    db.close();
  }
  const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;
  const files: Array<[string, string]> = [
    ['descriptions.json', json(SAMPLE_DESCRIPTIONS)],
    ['schema-docs.json', json(SAMPLE_CONFIG)],
    [path.join('docs', 'data-dictionary.md'), rendered.markdown],
    [path.join('docs', 'data-dictionary.html'), rendered.html],
    [path.join('stale', 'data-dictionary.md'), makeStale(rendered.markdown)],
  ];
  for (const [name, text] of files) fs.writeFileSync(path.join(folder, name), text);
  return { files: [SAMPLE_DB, ...files.map(([n]) => n.replaceAll('\\', '/'))], db: dbPath };
}
