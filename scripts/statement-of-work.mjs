// The statement of work page (docs/program-management/statement-of-work): the scope-change
// test. Every piece of work in an invented log must be in a deliverable or under an approved
// change request, and every change request must show its cost, its schedule impact and an
// approval from someone allowed to give it.
//   node scripts/statement-of-work.mjs [--write]
import { readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/statement-of-work';
export const load = () => readJson(`${DIR}/change-log.json`);

const money = (data, n) => `${data.currency} ${n.toLocaleString('en-US')}`;
const DAY = 24 * 60 * 60 * 1000;
const date = (text) => Date.parse(`${text}T00:00:00Z`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

// The date `days` working days after `from` (Monday to Friday).
export function addWorkdays(from, days) {
  let at = date(from);
  for (let left = days; left > 0; ) {
    at += DAY;
    const weekday = new Date(at).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return iso(at);
}

// What is wrong with one change request on its own: a missing figure or approval, or an
// approval above what the approver may give. Null when it is sound.
export function changeProblem(data, cr) {
  const missing = [];
  if (!Number.isFinite(cr.cost)) missing.push('cost');
  if (!Number.isFinite(cr.days)) missing.push('schedule impact');
  if (cr.status === 'approved' && !(cr.approved_by && cr.approved_on)) missing.push('approval');
  if (missing.length) return { kind: 'incomplete', ref: cr.id, text: `${cr.id}: shows no ${missing.join(' or ')}` };
  if (cr.status !== 'approved') return null;
  const who = data.authority.find((a) => a.role === cr.approved_by);
  if (!who) return { kind: 'above-authority', ref: cr.id, text: `${cr.id}: approved by ${cr.approved_by}, who is not on the list of approvers` };
  if (cr.cost > who.max_cost || cr.days > who.max_days) {
    return { kind: 'above-authority', ref: cr.id, text: `${cr.id}: approved by the ${who.role}, who may approve up to ${money(data, who.max_cost)} and ${who.max_days} days; this is ${money(data, cr.cost)} and ${cr.days} days` };
  }
  return null;
}

// Every finding of the scope-change test, in the order of the log, then the change requests.
export function review(data) {
  const found = [];
  const byId = new Map(data.change_requests.map((c) => [c.id, c]));
  for (const w of data.work) {
    if (!w.deliverable && !w.cr) {
      found.push({ kind: 'out-of-scope', ref: w.id, text: `${w.id} (${w.date}): "${w.what}" is in no deliverable and under no change request` });
      continue;
    }
    const cr = w.cr && byId.get(w.cr);
    if (!cr) continue;
    if (cr.status !== 'approved') {
      found.push({ kind: 'not-approved', ref: w.id, text: `${w.id} (${w.date}): "${w.what}" is under ${cr.id}, which is ${cr.status}, not approved` });
    } else if (cr.approved_on && w.date < cr.approved_on) {
      const early = Math.round((date(cr.approved_on) - date(w.date)) / DAY);
      found.push({ kind: 'before-approval', ref: w.id, text: `${w.id} (${w.date}): "${w.what}" started ${early} day${early === 1 ? '' : 's'} before ${cr.id} was approved on ${cr.approved_on}` });
    }
  }
  for (const cr of data.change_requests) {
    const problem = changeProblem(data, cr);
    if (problem) found.push(problem);
  }
  return found;
}

// The contract after the change requests that stand: approved, complete and within authority.
export function revised(data) {
  const standing = data.change_requests.filter((c) => c.status === 'approved' && !changeProblem(data, c));
  const baseDays = data.deliverables.reduce((n, d) => n + d.days, 0);
  const addedDays = standing.reduce((n, c) => n + c.days, 0);
  const addedCost = standing.reduce((n, c) => n + c.cost, 0);
  return {
    standing: standing.map((c) => c.id),
    base_cost: baseDays * data.day_rate,
    base_days: baseDays,
    cost: baseDays * data.day_rate + addedCost,
    days: baseDays + addedDays,
    end: addWorkdays(data.end, addedDays),
    added_cost: addedCost,
    added_days: addedDays,
  };
}

const sameFindings = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const key = (f) => `${f.kind} ${f.ref}`;

export function problems(data = load()) {
  const out = [];
  const deliverables = new Set(data.deliverables.map((d) => d.id));
  const requests = new Set(data.change_requests.map((c) => c.id));
  if (!(data.start < data.end)) out.push('dates: the work starts before it ends');
  if (new Set(data.work.map((w) => w.id)).size !== data.work.length) out.push('work: two entries share an id');
  if (requests.size !== data.change_requests.length) out.push('change requests: two share an id');
  for (const w of data.work) {
    if (w.deliverable && w.cr) out.push(`${w.id}: in a deliverable and under a change request, not both`);
    if (w.deliverable && !deliverables.has(w.deliverable)) out.push(`${w.id}: unknown deliverable ${w.deliverable}`);
    if (w.cr && !requests.has(w.cr)) out.push(`${w.id}: unknown change request ${w.cr}`);
    if (!(w.date >= data.start && w.date <= data.end)) out.push(`${w.id}: dated outside the contract period`);
  }
  for (const c of data.change_requests) {
    if (c.status === 'approved' && c.approved_on && c.approved_on < c.raised) out.push(`${c.id}: approved before it was raised`);
    if (c.status === 'pending' && (c.approved_by || c.approved_on)) out.push(`${c.id}: pending, so it has no approval yet`);
  }
  if (out.length) return out;
  // The seeded set: the test must find every planted mistake and nothing else.
  const found = review(data).map(key);
  const planted = data.seeded.map(key);
  for (const f of planted) if (!found.includes(f)) out.push(`seeded: the test missed ${f}`);
  for (const f of found) if (!planted.includes(f)) out.push(`seeded: the test raised ${f}, which was not planted`);
  return out;
}

const KINDS = {
  'out-of-scope': 'In no deliverable and under no change request',
  'not-approved': 'Under a change request that is not approved',
  'before-approval': 'Started before the approval',
  'above-authority': 'Approved above the approver’s limit',
  incomplete: 'Missing a cost, a schedule impact or an approval',
};

export function pages(data = load()) {
  const found = review(data);
  const total = revised(data);
  const deliverables = table(['ID', 'Deliverable', 'Days', 'Price'], [
    ...data.deliverables.map((d) => [d.id, d.name, d.days, money(data, d.days * data.day_rate)]),
    ['', '**Contract total**', `**${total.base_days}**`, `**${money(data, total.base_cost)}**`],
  ]);
  const authority = table(['Approver', 'Up to (cost)', 'Up to (working days)'], data.authority.map((a) => [a.role, money(data, a.max_cost), a.max_days]));
  const requests = table(['ID', 'Change', 'Raised', 'Cost', 'Days', 'Status', 'Approved by', 'On'], data.change_requests.map((c) => [
    c.id, c.title, c.raised, Number.isFinite(c.cost) ? money(data, c.cost) : '**None shown**', Number.isFinite(c.days) ? c.days : '**None shown**',
    c.status === 'approved' ? 'Approved' : 'Pending', c.approved_by ?? '–', c.approved_on ?? '–',
  ]));
  const log = table(['ID', 'Date', 'Work', 'In'], data.work.map((w) => [w.id, w.date, w.what, w.deliverable ?? w.cr]));
  const findings = table(['#', 'Finding', 'What the test saw'], found.map((f, i) => [i + 1, KINDS[f.kind], f.text]));
  const planted = data.seeded.length;
  const caught = data.seeded.filter((s) => found.some((f) => key(f) === key(s))).length;
  const summary = table(['', ''], [
    ['Work entries in the log', data.work.length],
    ['Change requests', data.change_requests.length],
    ['Mistakes planted in the log and the change requests', planted],
    ['Caught by the scope-change test', `${caught} of ${planted}`],
    ['Raised that were not planted', found.filter((f) => !data.seeded.some((s) => key(s) === key(f))).length],
  ]);
  const standing = total.standing.length ? total.standing.join(', ') : 'none';
  const revisedText = `**Contract after the change requests that stand** (${standing}): ${money(data, total.cost)} and ${total.days} days, ending ${total.end}. That is ${money(data, total.added_cost)} and ${total.added_days} working days on top of the original ${money(data, total.base_cost)}, ending ${data.end}. A change request with a finding does not count until it is put right.`;
  return { [`${DIR}/README.md`]: { summary, deliverables, authority, requests, log, findings, revised: revisedText } };
}

runCli(import.meta.url, { problems, pages });
