// The process redesign page (docs/program-management/process-redesign): tests each
// claimed root cause against invented refund tickets, models the redesign on the
// same tickets and writes the tables.
//   node scripts/process-redesign.mjs [--write]
import { readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/process-redesign';
export const load = () => readJson(`${DIR}/refunds.json`);

export const FIELDS = ['wait_details', 'agent', 'wait_approval', 'wait_payment'];
export const hours = (t) => FIELDS.reduce((sum, f) => sum + t[f], 0);

export function median(list) {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// A cause is confirmed when its part of all the hours reaches the limit.
export function shares(data) {
  const total = data.tickets.reduce((sum, t) => sum + hours(t), 0);
  return data.causes.map((c) => {
    const mine = data.tickets.reduce((sum, t) => sum + t[c.field], 0);
    const percent = total ? (100 * mine) / total : 0;
    const touched = data.tickets.filter((t) => t[c.field] > 0).length;
    return { ...c, hours: mine, percent, touched, verdict: percent >= data.confirm_at_percent ? 'confirmed' : 'rejected' };
  });
}

// What one ticket would have taken with the named changes made. Only the wait a
// change removes goes; nothing else is assumed to get faster.
export function redesigned(data, ticket, ids = data.changes.map((c) => c.id)) {
  const t = { ...ticket };
  if (ids.includes('N1')) t.wait_details = 0;
  if (ids.includes('N2') && t.amount < data.small_refund_below) t.wait_approval = 0;
  if (ids.includes('N3')) t.wait_payment = Math.min(t.wait_payment, data.daily_payment_wait_hours);
  return t;
}

export const medianHours = (data, ids) => median(data.tickets.map((t) => hours(redesigned(data, t, ids))));

export function problems(data = load()) {
  const out = [];
  if (!data.tickets.length) return ['no tickets'];
  const ids = data.tickets.map((t) => t.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) out.push(`${id}: used twice`);
  for (const t of data.tickets) {
    for (const f of ['amount', ...FIELDS]) if (!(Number.isFinite(t[f]) && t[f] >= 0)) out.push(`${t.id}: ${f} must be a number, 0 or more`);
  }
  for (const key of ['confirm_at_percent', 'small_refund_below', 'daily_payment_wait_hours']) {
    if (!(Number.isFinite(data[key]) && data[key] >= 0)) out.push(`${key}: must be a number, 0 or more`);
  }
  if (out.length) return out;
  for (const s of shares(data)) {
    if (!FIELDS.includes(s.field)) out.push(`${s.id}: unknown field ${s.field}`);
    else if (s.verdict !== s.expected) out.push(`${s.id}: the tickets say ${s.verdict}, the page expects ${s.expected}`);
    const fixes = data.changes.filter((c) => c.cause === s.id);
    if (s.verdict === 'confirmed' && !fixes.length) out.push(`${s.id}: confirmed, so it needs a change`);
    if (s.verdict === 'rejected' && fixes.length) out.push(`${s.id}: rejected, so no change may be built on it`);
  }
  for (const c of data.changes) {
    if (!c.owner || !c.watch) out.push(`${c.id}: needs an owner and something to watch`);
    if (!data.causes.some((x) => x.id === c.cause)) out.push(`${c.id}: unknown cause ${c.cause}`);
  }
  const { outcome, retire } = data;
  if (!outcome.owner || !(outcome.target_hours > 0)) out.push('outcome: needs an owner and a target');
  if (!(outcome.review > data.reviewed)) out.push('outcome: the review date must be after the page was written');
  if (!retire?.length) out.push('retire: say when the process should be retired');
  return out;
}

export function pages(data = load()) {
  const round = (n) => Math.round(n * 10) / 10;
  const causes = table(['Cause', 'Claim', 'Tickets touched', 'Hours', 'Share of all hours', 'Verdict'],
    shares(data).map((s) => [s.id, s.claim, `${s.touched} of ${data.tickets.length}`, round(s.hours), `${s.percent.toFixed(1)}%`, s.verdict]));
  const rule = `A cause is confirmed when its hours are at least ${data.confirm_at_percent}% of all the hours in the sample of ${data.tickets.length} tickets.`;
  const changes = table(['Change', 'Answers', 'What changes', 'Owner', 'What to watch'], data.changes.map((c) => [c.id, c.cause, c.change, c.owner, c.watch]));
  const limits = `The small refund limit is ${data.small_refund_below}: a refund of exactly ${data.small_refund_below} still goes to a supervisor. A daily payment run is modelled as at most ${data.daily_payment_wait_hours} hours of waiting.`;
  const before = medianHours(data, []);
  const all = data.changes.map((c) => c.id);
  const model = table(['Version', 'Median hours from request to payment'], [
    ['Today', round(before)],
    ...all.map((id) => [`Only ${id}`, round(medianHours(data, [id]))]),
    ['All changes', round(medianHours(data, all))],
  ]);
  const after = medianHours(data, all);
  const { outcome } = data;
  const result = `**Modelled result:** the median falls from ${round(before)} to ${round(after)} hours on the same tickets. The target of ${outcome.target_hours} hours ${after <= outcome.target_hours ? 'is met' : 'is not met'} in the model.`;
  const measure = table(['Outcome measure', 'Owner', 'Target', 'First review'], [[outcome.metric, outcome.owner, `${outcome.target_hours} hours or less`, outcome.review]]);
  const retire = data.retire.map((r) => `- ${r}`).join('\n');
  return { [`${DIR}/README.md`]: { rule, causes, changes, limits, model, result, measure, retire } };
}

runCli(import.meta.url, { problems, pages });
