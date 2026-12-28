// Builds the made-up company's database from a fixed seed, so every run gives the same file.
// With problems on, a counted set of faults is seeded on purpose and listed; with problems off the data is clean.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { addDays, clock, daysBetween, isWeekend, pad } from './dates.ts';
import { makeRng, type Rng } from './rng.ts';
import { SCHEMA } from './schema.ts';

export const COMPANY = 'Tasklane Field Services';
export const PERIOD_START = '2026-01-05';
export const PERIOD_END = '2026-04-10';
export const DEFAULT_SEED = 2026;
/** Stat holidays inside the period: no work and no upload, and not a gap. */
export const NON_WORKING_DAYS: ReadonlyArray<readonly [string, string]> = [
  ['2026-02-16', 'Family Day'],
  ['2026-04-03', 'Good Friday'],
];
/** Working days with no upload when problems are on. */
export const GAP_DAYS: readonly string[] = ['2026-01-22', '2026-02-26', '2026-03-19'];
/** Parts whose cost runs 25 percent high from the first to the last of these days (all of March) when problems are on. */
export const DRIFT_PARTS: readonly string[] = ['CAP-45', 'REF-R4'];
export const DRIFT_FROM = '2026-03-02';
export const DRIFT_TO = '2026-03-31';
export const DRIFT_FACTOR = 1.25;

export interface SeededProblem {
  query: string;
  key: string;
  what: string;
}

export interface GenerateOptions {
  seed?: number;
  /** Seed the faults (default true). False builds a clean database. */
  problems?: boolean;
}

export const PARTS: ReadonlyArray<readonly [string, string, number]> = [
  ['AF-16', 'Air filter, 16 by 25', 1450],
  ['CAP-45', 'Run capacitor, 45 uF', 2800],
  ['CON-30', 'Contactor, 30 A', 3600],
  ['BLW-MT', 'Blower motor', 21500],
  ['TST-24', 'Thermostat, 24 V', 6900],
  ['REF-R4', 'Refrigerant, 1 lb', 4200],
  ['PMP-CD', 'Condensate pump', 7800],
  ['IGN-HS', 'Hot surface igniter', 5400],
  ['BLT-V', 'Drive belt', 1900],
  ['LAB-HR', 'Labour, one hour', 9500],
];

const CUSTOMERS: ReadonlyArray<readonly [string, string]> = [
  ['Birchwood Dental Office', 'Northfield'], ['Copper Kettle Cafe', 'Eastbrook'], ['Dunmore Bakery', 'Northfield'],
  ['Elm Street Pharmacy', 'Westhaven'], ['Fernhill Daycare', 'Eastbrook'], ['Granite Fitness Studio', 'Southgate'],
  ['Harbourview Offices', 'Westhaven'], ['Ironwood Hardware', 'Northfield'], ['Juniper Veterinary Clinic', 'Southgate'],
  ['Kestrel Print Shop', 'Eastbrook'], ['Lantern Books', 'Westhaven'], ['Marigold Seniors Residence', 'Southgate'],
  ['Nettle and Thorne Florist', 'Northfield'], ['Oakridge Community Hall', 'Eastbrook'], ['Pinecrest Medical Clinic', 'Westhaven'],
  ['Quarry Lane Brewery', 'Southgate'], ['Rowan Optical', 'Northfield'], ['Saltmarsh Seafood Market', 'Eastbrook'],
  ['Thistle Tailors', 'Westhaven'], ['Upland Credit Union Branch', 'Southgate'], ['Valleyview Church Hall', 'Northfield'],
  ['Willowbend Apartments', 'Eastbrook'], ['Yarrow Yoga', 'Westhaven'], ['Zephyr Laundromat', 'Southgate'],
];

const JOBS = ['Furnace tune-up', 'No-heat call', 'Cooling check', 'Thermostat swap', 'Duct inspection', 'Filter service', 'Compressor noise', 'Seasonal start-up'];

const SEED_SALT = 0x5eed;
const DAY_START = 9 * 3600;
const DAY_END = 16 * 3600 + 3599;

/** Monday to Friday between the start and end of the period, minus the stat holidays. */
export function workingDays(): string[] {
  const holidays = new Set(NON_WORKING_DAYS.map(([d]) => d));
  const out: string[] = [];
  for (let d = PERIOD_START; d <= PERIOD_END; d = addDays(d, 1)) if (!isWeekend(d) && !holidays.has(d)) out.push(d);
  return out;
}

interface OrderModel {
  id: string;
  customerId: string;
  workDate: string;
  description: string;
  status: 'open' | 'closed';
  closedAt: string | null;
  longRunning: boolean;
}

interface LineModel {
  id: number;
  day: string;
  orderId: string;
  part: string;
  qty: number;
  amount: number;
  cost: number;
  enteredAt: string;
}

interface Pending {
  query: string;
  what: string;
  key: () => string;
}

const unitPrice = (baseline: number): number => Math.round(baseline * 1.4);

function buildBase(rng: Rng, days: string[]): { orders: OrderModel[]; lines: LineModel[]; uploadMeta: Map<string, { at: string; by: string }> } {
  const orders: OrderModel[] = [];
  const lines: LineModel[] = [];
  const uploadMeta = new Map<string, { at: string; by: string }>();
  const lastThree = new Set(days.slice(-3));
  let orderNo = 1000;
  days.forEach((day) => {
    const count = rng.int(3, 6);
    for (let i = 0; i < count; i += 1) {
      orderNo += 1;
      const longRunning = orderNo % 20 === 7;
      const open = longRunning || lastThree.has(day);
      const customer = rng.int(0, CUSTOMERS.length - 1);
      const order: OrderModel = {
        id: `WO-${orderNo}`,
        customerId: `C-${pad(customer + 1, 3)}`,
        workDate: day,
        description: rng.pick(JOBS),
        status: open ? 'open' : 'closed',
        closedAt: open ? null : `${addDays(day, 1)} 09:00:00`,
        longRunning,
      };
      orders.push(order);
      const partCount = rng.int(1, 3);
      const used = new Set<string>();
      while (used.size < partCount) used.add(rng.pick(PARTS)[0]);
      for (const code of used) {
        const baseline = (PARTS.find((p) => p[0] === code) as readonly [string, string, number])[2];
        const qty = code === 'LAB-HR' ? rng.int(1, 6) : rng.int(1, 4);
        const noise = (rng.next() - 0.5) * 0.06;
        lines.push({
          id: 0,
          day,
          orderId: order.id,
          part: code,
          qty,
          amount: unitPrice(baseline) * qty,
          cost: Math.round(baseline * qty * (1 + noise)),
          enteredAt: `${day} ${clock(rng.int(DAY_START, DAY_END))}`,
        });
      }
    }
    uploadMeta.set(day, { at: `${day} 18:${pad(rng.int(0, 29))}:${pad(rng.int(0, 59))}`, by: rng.pick(['dispatch-a', 'dispatch-b', 'night-batch']) });
  });
  return { orders, lines, uploadMeta };
}

function takeSome<T>(rng: Rng, pool: T[], n: number): T[] {
  const left = [...pool];
  const out: T[] = [];
  while (out.length < n && left.length > 0) out.push(left.splice(rng.int(0, left.length - 1), 1)[0] as T);
  return out;
}

export function generate(dbPath: string, options: GenerateOptions = {}): SeededProblem[] {
  const seed = options.seed ?? DEFAULT_SEED;
  const problems = options.problems ?? true;
  const days = workingDays();
  const rng = makeRng(seed);
  const { orders, lines: baseLines, uploadMeta } = buildBase(rng, days);
  let lines = baseLines;
  const pending: Pending[] = [];

  if (problems) {
    const mut = makeRng((seed ^ SEED_SALT) >>> 0);
    const gaps = new Set(GAP_DAYS);
    // Upload gaps: those days' lines never arrived.
    lines = lines.filter((l) => !gaps.has(l.day));
    for (const day of GAP_DAYS) pending.push({ query: 'upload-gaps', what: 'a working day with no upload (the lines for that day never arrived)', key: () => day });
    const uploadDays = days.filter((d) => !gaps.has(d));
    const drift = new Set(DRIFT_PARTS);
    const plainParts = PARTS.map((p) => p[0]).filter((c) => !drift.has(c));
    const earlyLines = lines.filter((l) => !drift.has(l.part) && l.day <= '2026-02-27');

    // Cost drift: two parts cost 25 percent more from the start of March.
    for (const l of lines) if (drift.has(l.part) && l.day >= DRIFT_FROM && l.day <= DRIFT_TO) l.cost = Math.round(l.cost * DRIFT_FACTOR);
    for (const part of DRIFT_PARTS) pending.push({ query: 'cost-drift', what: `${part} costs about 25 percent over its baseline for all of March`, key: () => `${part} 2026-03` });

    // Duplicate lines: two copied into the next upload, two copied inside the same upload.
    const dupPicks = takeSome(mut, earlyLines.filter((l) => uploadDays.indexOf(l.day) < uploadDays.length - 1), 4);
    const copies: LineModel[] = [];
    dupPicks.forEach((orig, i) => {
      const copy: LineModel = { ...orig, id: 0, day: i < 2 ? uploadDays[uploadDays.indexOf(orig.day) + 1] as string : orig.day };
      copies.push(copy);
      pending.push({ query: 'duplicate-lines', what: i < 2 ? 'the same line sent again in the next upload' : 'the same line twice in one upload', key: () => [orig.id, copy.id].sort((a, b) => a - b).join(',') });
    });

    // Late entries: lines for long-running open orders typed in 8 to 20 days after the work date.
    const longOrders = takeSome(mut, orders.filter((o) => o.longRunning && o.workDate <= '2026-02-27' && lines.some((l) => l.orderId === o.id)), 5);
    const added: LineModel[] = [];
    for (const order of longOrders) {
      const target = addDays(order.workDate, mut.int(8, 20));
      const entryDay = uploadDays.find((d) => d >= target) as string;
      const have = new Set(lines.filter((l) => l.orderId === order.id).map((l) => l.part));
      const part = mut.pick(plainParts.filter((c) => !have.has(c)));
      const baseline = (PARTS.find((p) => p[0] === part) as readonly [string, string, number])[2];
      const line: LineModel = { id: 0, day: entryDay, orderId: order.id, part, qty: 1, amount: unitPrice(baseline), cost: baseline, enteredAt: `${entryDay} ${clock(mut.int(13 * 3600, 15 * 3600))}` };
      added.push(line);
      pending.push({ query: 'late-entries', what: `a line entered ${daysBetween(order.workDate, entryDay)} days after the work date`, key: () => String(line.id) });
    }

    // Charges on closed orders: a part added a working day after the order was closed.
    const closedPool = orders.filter((o) => {
      if (o.status !== 'closed' || o.workDate > '2026-02-27' || !lines.some((l) => l.orderId === o.id)) return false;
      const entryDay = uploadDays.find((d) => d > (o.closedAt as string).slice(0, 10));
      return entryDay !== undefined && daysBetween(o.workDate, entryDay) <= 5;
    });
    for (const order of takeSome(mut, closedPool, 4)) {
      const entryDay = uploadDays.find((d) => d > (order.closedAt as string).slice(0, 10)) as string;
      const have = new Set(lines.filter((l) => l.orderId === order.id).map((l) => l.part));
      const part = mut.pick(plainParts.filter((c) => !have.has(c)));
      const baseline = (PARTS.find((p) => p[0] === part) as readonly [string, string, number])[2];
      const line: LineModel = { id: 0, day: entryDay, orderId: order.id, part, qty: 1, amount: unitPrice(baseline), cost: baseline, enteredAt: `${entryDay} ${clock(mut.int(10 * 3600, 11 * 3600))}` };
      added.push(line);
      pending.push({ query: 'closed-order-charges', what: 'a line entered after its work order was closed', key: () => String(line.id) });
    }
    lines = [...lines, ...copies, ...added];
  }

  // Ids follow the upload day, then the time the line was entered; a copy keeps its place after the original.
  lines.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.enteredAt < b.enteredAt ? -1 : a.enteredAt > b.enteredAt ? 1 : 0));
  lines.forEach((l, i) => { l.id = i + 1; });

  const uploadDays = [...new Set(lines.map((l) => l.day))].sort();
  const counts = new Map<string, number>();
  for (const l of lines) counts.set(l.day, (counts.get(l.day) ?? 0) + 1);
  const declared = new Map(uploadDays.map((d) => [d, counts.get(d) as number]));
  if (problems) {
    const mut = makeRng((seed ^ SEED_SALT ^ 0xabc) >>> 0);
    const febDays = uploadDays.filter((d) => d >= '2026-02-02' && d <= '2026-02-27');
    const [first, second] = takeSome(mut, febDays, 2) as [string, string];
    declared.set(first, (declared.get(first) as number) + 2);
    declared.set(second, Math.max(0, (declared.get(second) as number) - 1));
    for (const [day, what] of [[first, 'the file says 2 more rows than it holds'], [second, 'the file says 1 row fewer than it holds']] as const) {
      pending.push({ query: 'row-count-mismatch', what, key: () => `lines-${day.replaceAll('-', '')}.csv` });
    }
  }

  fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  for (const suffix of ['', '-journal', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(SCHEMA);
    db.exec('BEGIN');
    const meta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    meta.run('company', COMPANY);
    meta.run('period_start', PERIOD_START);
    meta.run('period_end', PERIOD_END);
    meta.run('seed', String(seed));
    const cust = db.prepare('INSERT INTO customers (id, name, city) VALUES (?, ?, ?)');
    CUSTOMERS.forEach(([name, city], i) => cust.run(`C-${pad(i + 1, 3)}`, name, city));
    const cat = db.prepare('INSERT INTO catalogue (part_code, description, baseline_cost_cents) VALUES (?, ?, ?)');
    for (const [code, desc, cents] of PARTS) cat.run(code, desc, cents);
    const hol = db.prepare('INSERT INTO non_working_days (day, reason) VALUES (?, ?)');
    for (const [day, reason] of NON_WORKING_DAYS) hol.run(day, reason);
    const ord = db.prepare('INSERT INTO work_orders (id, customer_id, work_date, description, status, closed_at) VALUES (?, ?, ?, ?, ?, ?)');
    for (const o of orders) ord.run(o.id, o.customerId, o.workDate, o.description, o.status, o.closedAt);
    const up = db.prepare('INSERT INTO uploads (id, file_name, uploaded_at, rows, uploaded_by) VALUES (?, ?, ?, ?, ?)');
    const uploadId = new Map<string, number>();
    uploadDays.forEach((day, i) => {
      uploadId.set(day, i + 1);
      const m = uploadMeta.get(day) as { at: string; by: string };
      up.run(i + 1, `lines-${day.replaceAll('-', '')}.csv`, m.at, declared.get(day) as number, m.by);
    });
    const ins = db.prepare('INSERT INTO upload_lines (id, upload_id, work_order_id, part_code, qty, amount_cents, cost_cents, entered_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const l of lines) ins.run(l.id, uploadId.get(l.day) as number, l.orderId, l.part, l.qty, l.amount, l.cost, l.enteredAt);
    db.exec('COMMIT');
  } finally {
    db.close();
  }
  return pending
    .map((p) => ({ query: p.query, key: p.key(), what: p.what }))
    .sort((a, b) => (a.query < b.query ? -1 : a.query > b.query ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
