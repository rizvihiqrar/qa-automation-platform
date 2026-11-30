// The account review page (docs/program-management/account-review): applies three
// warning rules to invented account histories, counts which escalations a review
// would have seen coming, and writes the tables.
//   node scripts/account-review.mjs [--write]
import { readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/account-review';
export const load = () => readJson(`${DIR}/accounts.json`);

export const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

// The warnings one review raises for one account. Each compares only with the
// review before it, so a slow decline raises nothing.
export function signals(account, i, limits) {
  const out = [];
  const { users, tickets, high_days: high } = account;
  // Whole numbers, so that exactly 20 percent is not lost to rounding.
  if (i > 0 && users[i] < users[i - 1] && (users[i - 1] - users[i]) * 100 >= limits.usage_drop_percent * users[i - 1]) out.push('usage fell');
  if (i > 0 && tickets[i] >= limits.tickets_at_least && tickets[i] >= limits.tickets_times * tickets[i - 1]) out.push('tickets jumped');
  if (high[i] > limits.high_open_days) out.push('old high-priority ticket');
  return out;
}

export function results(data) {
  const out = { caught: [], missed: [], false_alarms: [], too_early: [], followed: [] };
  for (const a of data.accounts) {
    const flagged = data.reviews.filter((_, i) => signals(a, i, data.limits).length);
    // Seen coming: a flagged review before the escalation, no more than the window before.
    const before = (review, date) => days(review, date) > 0 && days(review, date) <= data.window_days;
    for (const e of a.escalations) out[flagged.some((r) => before(r, e.date)) ? 'caught' : 'missed'].push(`${a.id} ${e.date}`);
    for (const r of flagged) {
      const name = `${a.id} ${r}`;
      if (a.escalations.some((e) => before(r, e.date))) out.followed.push(name);
      else if (days(r, data.history_ends) < data.window_days) out.too_early.push(name);
      else out.false_alarms.push(name);
    }
  }
  return out;
}

const verb = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export const summary = (got) => {
  const total = got.caught.length + got.missed.length;
  const flagged = got.followed.length + got.false_alarms.length + got.too_early.length;
  return `**Result:** ${got.caught.length} of ${total} escalations had a warning at an earlier review, and ${got.missed.length} had none. Of ${verb(flagged, 'review', 'reviews')} with a warning, ${verb(got.followed.length, 'was', 'were')} followed by an escalation, ${verb(got.false_alarms.length, 'was', 'were')} not, and ${verb(got.too_early.length, 'is', 'are')} too recent to judge.`;
};

export const openAt = (account, date) => account.escalations.filter((e) => e.date <= date && (!e.closed || e.closed > date));

export function problems(data = load()) {
  const out = [];
  const n = data.reviews.length;
  data.reviews.forEach((r, i) => { if (i && days(data.reviews[i - 1], r) <= 0) out.push(`review ${r}: out of order`); });
  for (const a of data.accounts) {
    for (const field of ['users', 'tickets', 'high_days']) {
      if (a[field]?.length !== n || a[field].some((v) => !Number.isInteger(v) || v < 0)) out.push(`${a.id}: ${field} needs one whole number for each of the ${n} reviews`);
    }
    for (const e of a.escalations) {
      if (e.date < data.reviews[0] || e.date > data.history_ends) out.push(`${a.id}: escalation ${e.date} is outside the history`);
      if (e.closed && e.closed < e.date) out.push(`${a.id}: escalation ${e.date} closed before it opened`);
    }
  }
  if (out.length) return out;
  const got = results(data);
  for (const [kind, expected] of Object.entries(data.expected)) {
    const found = [...got[kind]].sort().join(', ');
    const wanted = [...expected].sort().join(', ');
    if (found !== wanted) out.push(`${kind}: the rules give "${found}", the answer key says "${wanted}"`);
  }
  const { worked } = data;
  const account = data.accounts.find((a) => a.id === worked.account);
  if (!account || !data.reviews.includes(worked.review)) return [...out, 'worked review: unknown account or review date'];
  for (const r of worked.risks) {
    if (!r.owner || !r.action) out.push(`risk "${r.risk}": needs an owner and an action`);
    if (!(r.due > worked.review)) out.push(`risk "${r.risk}": due date must be after the review`);
  }
  return out;
}

export function pages(data = load()) {
  const got = results(data);
  const limits = data.limits;
  const rules = table(['Warning', 'Raised when'], [
    ['usage fell', `Weekly users are down ${limits.usage_drop_percent}% or more since the review before`],
    ['tickets jumped', `${limits.tickets_at_least} or more tickets in the cycle, and at least ${limits.tickets_times} times the cycle before`],
    ['old high-priority ticket', `A high-priority ticket has been open more than ${limits.high_open_days} days`],
  ]);
  const account = data.accounts.find((a) => a.id === data.worked.account);
  const at = data.reviews.indexOf(data.worked.review);
  const trend = table(['Review', 'Weekly users', 'Tickets', 'Oldest high-priority ticket (days)', 'Warnings'],
    data.reviews.slice(0, at + 1).map((r, i) => [r, account.users[i], account.tickets[i], account.high_days[i], signals(account, i, limits).join(', ') || 'None']));
  const open = table(['Raised', 'Escalation', 'Days open'], openAt(account, data.worked.review).map((e) => [e.date, e.what, days(e.date, data.worked.review)]));
  const risks = table(['Risk', 'Owner', 'Action', 'Due'], data.worked.risks.map((r) => [r.risk, r.owner, r.action, r.due]));
  const changed = data.worked.changed;
  const warned = (a, e) => data.reviews.filter((r, i) => signals(a, i, limits).length && days(r, e.date) > 0 && days(r, e.date) <= data.window_days);
  const history = table(['Account', 'Escalation', 'What happened', 'Seen coming', 'First warning'], data.accounts.flatMap((a) => a.escalations.map((e) => {
    const first = warned(a, e)[0];
    return [a.id, e.date, e.what, first ? 'Yes' : 'No', first ? `${first}, ${days(first, e.date)} days before` : 'None'];
  })));
  const result = summary(got);
  const window = `An escalation counts as seen coming when a review dated before it, by ${data.window_days} days at most, raised a warning.`;
  return { [`${DIR}/README.md`]: { rules, trend, open, risks, changed, window, history, result } };
}

runCli(import.meta.url, { problems, pages });
