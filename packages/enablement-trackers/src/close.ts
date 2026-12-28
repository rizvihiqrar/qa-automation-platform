// A641 Month-end close checklist: tasks with an owner, a due business day, dependencies and a status.
// Finds circular and missing dependencies, a task due before what it waits for, missing owners and overdue tasks,
// and says in plain words which unfinished tasks hold up the final sign-off.
import { CsvError, parseCsv } from './csv.ts';
import { businessDayDate, businessDaysThrough, parseDay } from './dates.ts';
import { asArray, asId, asObject, asText, ID_PATTERN, InputError, MAX_TEXT, onlyKeys, own, parseJson, type Finding } from './validate.ts';

export type TaskStatus = 'todo' | 'doing' | 'done';
const STATUSES: readonly string[] = ['todo', 'doing', 'done'];
export const MAX_DUE_DAY = 60;
export const MAX_TASKS = 1000;
const REQUIRED = ['id', 'name', 'owner', 'due_day', 'depends_on', 'status'];

export interface Task {
  id: string;
  name: string;
  owner: string;
  dueDay: number;
  dependsOn: string[];
  status: TaskStatus;
}
export interface Calendar {
  company: string;
  closeStart: string;
  holidays: Array<{ date: string; name: string }>;
  signoff: string;
}

export function parseCalendar(text: string, label = 'the calendar file'): Calendar {
  const root = asObject(parseJson(text, label), label);
  onlyKeys(root, ['company', 'close_start', 'holidays', 'signoff'], label);
  const closeStart = asText(own(root, 'close_start'), `${label}: close_start`);
  if (parseDay(closeStart) === null) throw new InputError(`${label}: close_start "${closeStart}" is not a real YYYY-MM-DD date.`);
  const holidays = asArray(own(root, 'holidays') ?? [], `${label}: holidays`, 200).map((h, i) => {
    const o = asObject(h, `${label}: holiday ${i + 1}`);
    onlyKeys(o, ['date', 'name'], `${label}: holiday ${i + 1}`);
    const date = asText(own(o, 'date'), `${label}: holiday ${i + 1} date`);
    if (parseDay(date) === null) throw new InputError(`${label}: holiday ${i + 1} date "${date}" is not a real YYYY-MM-DD date.`);
    return { date, name: asText(own(o, 'name'), `${label}: holiday ${i + 1} name`) };
  });
  const seen = new Set<string>();
  for (const h of holidays) {
    if (seen.has(h.date)) throw new InputError(`${label}: the holiday date ${h.date} appears twice.`);
    seen.add(h.date);
  }
  return { company: asText(own(root, 'company'), `${label}: company`), closeStart, holidays, signoff: asId(own(root, 'signoff'), `${label}: signoff`) };
}

export function parseTasks(text: string, label = 'the tasks file'): Task[] {
  let parsed;
  try {
    parsed = parseCsv(text);
  } catch (e) {
    if (e instanceof CsvError) throw new InputError(`${label}: ${e.message}.`);
    throw e;
  }
  const index = new Map<string, number>();
  for (const [i, raw] of parsed.columns.entries()) {
    const name = raw.trim().toLowerCase();
    if (index.has(name)) throw new InputError(`${label}: the column "${name}" appears twice in the header.`);
    index.set(name, i);
  }
  const missing = REQUIRED.filter((c) => !index.has(c));
  if (missing.length > 0) throw new InputError(`${label}: missing ${missing.length === 1 ? 'column' : 'columns'} ${missing.map((m) => `"${m}"`).join(', ')}. The header has: ${parsed.columns.map((c) => c.trim()).join(', ')}.`);
  if (parsed.rows.length === 0) throw new InputError(`${label}: the file has a header and no tasks.`);
  if (parsed.rows.length > MAX_TASKS) throw new InputError(`${label}: ${parsed.rows.length} tasks; the limit is ${MAX_TASKS}.`);
  const seen = new Set<string>();
  return parsed.rows.map((cells, i): Task => {
    const n = i + 2;
    const get = (c: string): string => (cells[index.get(c) as number] ?? '').trim();
    const where = (c: string): string => `${label} row ${n}, column ${c}`;
    const id = get('id');
    if (!ID_PATTERN.test(id)) throw new InputError(`${where('id')}: "${id}" is not a valid id.`);
    if (seen.has(id)) throw new InputError(`${where('id')}: the task id "${id}" appears twice.`);
    seen.add(id);
    const name = get('name');
    if (name === '') throw new InputError(`${where('name')}: it is blank.`);
    for (const c of ['name', 'owner']) if (get(c).length > MAX_TEXT) throw new InputError(`${where(c)}: it is longer than ${MAX_TEXT} characters.`);
    const due = get('due_day');
    if (!/^\d{1,3}$/.test(due) || Number(due) < 1 || Number(due) > MAX_DUE_DAY) throw new InputError(`${where('due_day')}: "${due}" must be a whole business day number from 1 to ${MAX_DUE_DAY}.`);
    const status = get('status').toLowerCase();
    if (!STATUSES.includes(status)) throw new InputError(`${where('status')}: "${get('status')}" must be todo, doing or done.`);
    const deps = get('depends_on') === '' ? [] : [...new Set(get('depends_on').split(';').map((d) => d.trim()))];
    for (const d of deps) if (!ID_PATTERN.test(d)) throw new InputError(`${where('depends_on')}: "${d}" is not a valid task id (separate several with a semicolon).`);
    return { id, name, owner: get('owner'), dueDay: Number(due), dependsOn: deps, status: status as TaskStatus };
  });
}

export interface Blocking {
  signoff: Task;
  /** True when the sign-off task is done, so nothing blocks the close. */
  clear: boolean;
  /** Every unfinished task the sign-off waits for, directly or not, and the sign-off itself. Sorted by due day, then id. */
  blockers: Task[];
  /** Unfinished tasks that can start now: all their dependencies are done. */
  ready: Task[];
  /** The longest chain of unfinished tasks ending at the sign-off. Empty when it cannot be worked out (a circular dependency). */
  chain: Task[];
  cyclic: boolean;
  /** Dependencies named by an unfinished blocker that are not in the file. */
  missing: string[];
}
export interface CloseResult {
  calendar: Calendar;
  asOf: string;
  tasks: Task[];
  dueDates: Map<string, string>;
  findings: Finding[];
  blocking: Blocking;
  closeDay: number;
}

/** Strongly connected groups with more than one task, or one task that waits for itself. Iterative, so a long chain never overflows the stack. */
export function findCycles(tasks: readonly Task[]): string[][] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const indexOf = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  let counter = 0;
  for (const root of tasks) {
    if (indexOf.has(root.id)) continue;
    const work: Array<{ id: string; next: number }> = [{ id: root.id, next: 0 }];
    indexOf.set(root.id, counter);
    low.set(root.id, counter);
    counter += 1;
    stack.push(root.id);
    onStack.add(root.id);
    while (work.length > 0) {
      const top = work[work.length - 1] as { id: string; next: number };
      const deps = (byId.get(top.id) as Task).dependsOn.filter((d) => byId.has(d));
      if (top.next < deps.length) {
        const d = deps[top.next] as string;
        top.next += 1;
        if (!indexOf.has(d)) {
          indexOf.set(d, counter);
          low.set(d, counter);
          counter += 1;
          stack.push(d);
          onStack.add(d);
          work.push({ id: d, next: 0 });
        } else if (onStack.has(d)) low.set(top.id, Math.min(low.get(top.id) as number, indexOf.get(d) as number));
      } else {
        work.pop();
        const parent = work[work.length - 1];
        if (parent) low.set(parent.id, Math.min(low.get(parent.id) as number, low.get(top.id) as number));
        if (low.get(top.id) === indexOf.get(top.id)) {
          const group: string[] = [];
          for (;;) {
            const m = stack.pop() as string;
            onStack.delete(m);
            group.push(m);
            if (m === top.id) break;
          }
          const selfLoop = group.length === 1 && (byId.get(top.id) as Task).dependsOn.includes(top.id);
          if (group.length > 1 || selfLoop) cycles.push(group.sort());
        }
      }
    }
  }
  return cycles.sort((a, b) => (a[0] as string).localeCompare(b[0] as string));
}

const byDueThenId = (a: Task, b: Task): number => a.dueDay - b.dueDay || a.id.localeCompare(b.id);

export function whatBlocksTheClose(tasks: readonly Task[], signoffId: string): Blocking {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const signoff = byId.get(signoffId);
  if (!signoff) throw new InputError(`The sign-off task "${signoffId}" is not in the tasks file.`);
  if (signoff.status === 'done') return { signoff, clear: true, blockers: [], ready: [], chain: [], cyclic: false, missing: [] };
  const seen = new Set<string>([signoff.id]);
  const queue = [signoff];
  const missing = new Set<string>();
  for (let q = 0; q < queue.length; q += 1) {
    for (const d of (queue[q] as Task).dependsOn) {
      const dep = byId.get(d);
      if (!dep) { missing.add(d); continue; }
      if (dep.status !== 'done' && !seen.has(dep.id)) { seen.add(dep.id); queue.push(dep); }
    }
  }
  const blockers = queue.slice().sort(byDueThenId);
  const open = (t: Task): Task[] => t.dependsOn.map((d) => byId.get(d)).filter((d): d is Task => d !== undefined && d.status !== 'done');
  const ready = blockers.filter((t) => open(t).length === 0 && !t.dependsOn.some((d) => !byId.has(d)));
  const cyclic = findCycles(blockers).length > 0;
  const chain: Task[] = [];
  if (!cyclic) {
    const length = new Map<string, number>();
    const measure = (root: Task): void => {
      const stack: Task[] = [root];
      while (stack.length > 0) {
        const t = stack[stack.length - 1] as Task;
        const pending = open(t).filter((d) => !length.has(d.id));
        if (pending.length > 0) { stack.push(...pending); continue; }
        length.set(t.id, 1 + Math.max(0, ...open(t).map((d) => length.get(d.id) as number)));
        stack.pop();
      }
    };
    measure(signoff);
    let t: Task | undefined = signoff;
    while (t) {
      chain.unshift(t);
      const deps: Task[] = open(t);
      const best: number = Math.max(0, ...deps.map((d) => length.get(d.id) as number));
      t = deps.filter((d) => length.get(d.id) === best).sort((a, b) => a.id.localeCompare(b.id))[0];
    }
  }
  return { signoff, clear: false, blockers, ready, chain, cyclic, missing: [...missing].sort() };
}

export function checkClose(tasks: readonly Task[], calendar: Calendar, asOf: string): CloseResult {
  if (parseDay(asOf) === null) throw new InputError(`--as-of "${asOf}" is not a real YYYY-MM-DD date.`);
  const holidays = new Set(calendar.holidays.map((h) => h.date));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const dueDates = new Map<string, string>();
  for (const t of tasks) dueDates.set(t.id, businessDayDate(calendar.closeStart, t.dueDay, holidays));
  const findings: Finding[] = [];
  for (const t of tasks) {
    if (t.owner === '') findings.push({ rule: 'missing-owner', key: t.id, message: `Task ${t.id} "${t.name}" has no owner.` });
    for (const d of t.dependsOn) {
      const dep = byId.get(d);
      if (!dep) findings.push({ rule: 'missing-dependency', key: `${t.id} ${d}`, message: `Task ${t.id} waits for ${d}, which is not in the file.` });
      else if (t.dueDay < dep.dueDay) findings.push({ rule: 'due-before-dependency', key: `${t.id} ${d}`, message: `Task ${t.id} is due on business day ${t.dueDay}, before ${d}, which it waits for, is due on business day ${dep.dueDay}.` });
    }
  }
  for (const group of findCycles(tasks)) findings.push({ rule: 'circular-dependency', key: group.join(' '), message: group.length === 1 ? `Task ${group[0]} waits for itself.` : `Tasks ${group.join(', ')} wait for each other, so none of them can start.` });
  for (const t of tasks) {
    const due = dueDates.get(t.id) as string;
    if (t.status !== 'done' && due < asOf) findings.push({ rule: 'overdue', key: t.id, message: `Task ${t.id} "${t.name}" was due on business day ${t.dueDay} (${due}) and is ${t.status === 'doing' ? 'still in progress' : 'not started'} on ${asOf}.` });
  }
  return { calendar, asOf, tasks: [...tasks].sort(byDueThenId), dueDates, findings, blocking: whatBlocksTheClose(tasks, calendar.signoff), closeDay: businessDaysThrough(calendar.closeStart, asOf, holidays) };
}

/** The plain-words answer to "what blocks the close?", one sentence per line. */
export function blockingText(r: CloseResult): string[] {
  const b = r.blocking;
  const label = (t: Task): string => `${t.id} ${t.name} (${t.owner === '' ? 'no owner' : t.owner}, due business day ${t.dueDay}, ${r.dueDates.get(t.id)}, ${t.status})`;
  if (b.clear) return [`Nothing blocks the close: ${b.signoff.id} ${b.signoff.name} is done.`];
  const lines = [`${b.blockers.length === 1 ? '1 unfinished task holds' : `${b.blockers.length} unfinished tasks hold`} up the sign-off, ${b.signoff.id} ${b.signoff.name}.`];
  if (b.cyclic) lines.push('The chain cannot be worked out until the circular dependency is fixed.');
  else lines.push(b.chain.length === 1 ? `The sign-off is the only unfinished task: ${label(b.signoff)}.` : `The longest chain is ${b.chain.map(label).join(', then ')}.`);
  if (b.ready.length > 0) lines.push(`Can start now: ${b.ready.map((t) => t.id).join(', ')}.`);
  if (b.missing.length > 0) lines.push(`Waiting for tasks that are not in the file: ${b.missing.join(', ')}.`);
  return lines;
}
