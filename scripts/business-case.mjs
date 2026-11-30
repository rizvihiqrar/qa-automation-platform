// The business case page (docs/program-management/business-case): compares three
// options on invented figures, moves one assumption at a time to see which changes
// the decision, and writes the tables.
//   node scripts/business-case.mjs [--write]
import { readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/business-case';
export const load = () => readJson(`${DIR}/case.json`);

export const base = (data) => Object.fromEntries(data.assumptions.map((a) => [a.id, a.base]));

// What one option is worth over the months, against leaving things as they are.
export function value(option, v) {
  if (!option.share) return { build: 0, monthly: 0, net: 0, payback: null };
  const saved = (v.resets * v.minutes * v.rate * v[option.share]) / 60;
  const monthly = saved - v[option.running];
  const build = v[option.build];
  // Payback in whole months; never, when a month costs as much as it saves.
  const payback = monthly > 0 ? Math.ceil(build / monthly - 1e-9) : null;
  return { build, monthly, net: monthly * v.months - build, payback };
}

// The option with the highest net. On a tie the one listed first, which costs less.
export function best(data, v) {
  return data.options.reduce((top, o) => (value(o, v).net > value(top, v).net + 1e-9 ? o : top));
}

// One assumption at a time, to its low and to its high, the rest left at base.
export function sensitivity(data) {
  const start = best(data, base(data)).id;
  return data.assumptions.flatMap((a) => ['low', 'high'].map((end) => {
    const v = { ...base(data), [a.id]: a[end] };
    const choice = best(data, v);
    return { id: a.id, name: a.name, end, to: a[end], choice, flips: choice.id !== start };
  }));
}

// The value between base and the far end at which the choice changes, by halving.
export function turningPoint(data, id, to) {
  const start = best(data, base(data)).id;
  let same = base(data)[id];
  let other = to;
  for (let i = 0; i < 60; i++) {
    const mid = (same + other) / 2;
    if (best(data, { ...base(data), [id]: mid }).id === start) same = mid;
    else other = mid;
  }
  return other;
}

// The choice just past a turning point: not always the one that wins at the far end.
export function after(data, id, to) {
  return best(data, { ...base(data), [id]: turningPoint(data, id, to) });
}

export function atTheStart(cash, more) {
  if (Math.round(more) === 0) return 'for the same cost at the start';
  return `for ${cash(Math.abs(more))} ${more > 0 ? 'more' : 'less'} at the start`;
}

export function problems(data = load()) {
  const out = [];
  const ids = data.assumptions.map((a) => a.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) out.push(`${id}: used twice`);
  for (const a of data.assumptions) {
    if (!([a.low, a.base, a.high].every(Number.isFinite) && a.low >= 0 && a.low <= a.base && a.base <= a.high)) out.push(`${a.id}: needs low, base and high in order, none below 0`);
    if (a.id.endsWith('_share') && a.high > 1) out.push(`${a.id}: a share cannot pass 1`);
  }
  for (const o of data.options) {
    if (!o.risk) out.push(`${o.id}: needs its risk`);
    // An option that removes a share of the work needs all three figures.
    for (const key of o.share || o.build || o.running ? ['build', 'running', 'share'] : []) {
      if (!ids.includes(o[key])) out.push(`${o.id}: ${key} names no assumption (${o[key]})`);
    }
  }
  for (const id of ['resets', 'minutes', 'rate', 'months']) if (!ids.includes(id)) out.push(`${id}: missing`);
  if (data.options.filter((o) => !o.share).length !== 1 || data.options[0]?.share) out.push('options: the first, and only that one, leaves things as they are');
  if (out.length) return out;
  const flips = sensitivity(data).filter((s) => s.flips).map((s) => `${s.id} ${s.end}`).sort().join(', ');
  const wanted = [...data.expected_flips].sort().join(', ');
  if (flips !== wanted) out.push(`decision changes on "${flips}", the page expects "${wanted}"`);
  return out;
}

export const money = (currency, n) => `${Math.round(n) < 0 ? '-' : ''}${currency} ${Math.abs(Math.round(n)).toLocaleString('en-CA')}`;
const shown = (id, n) => (id.endsWith('_share') ? `${Math.round(n * 100)}%` : n.toLocaleString('en-CA', { maximumFractionDigits: 1 }));

export function pages(data = load()) {
  const v = base(data);
  const cash = (n) => money(data.currency, n);
  const assumptions = table(['Assumption', 'Low', 'Base', 'High'], data.assumptions.map((a) => [a.name, shown(a.id, a.low), shown(a.id, a.base), shown(a.id, a.high)]));
  const options = table(['Option', 'Cost to start', 'Saved each month, after running cost', `Net over ${v.months} months`, 'Pays back in', 'Main risk'], data.options.map((o) => {
    const r = value(o, v);
    const payback = r.payback === null ? (o.share ? 'Never' : 'Nothing to pay back') : `${r.payback} ${r.payback === 1 ? 'month' : 'months'}`;
    return [`${o.id} ${o.name}`, cash(r.build), cash(r.monthly), cash(r.net), payback, o.risk];
  }));
  const choice = best(data, v);
  const second = data.options.filter((o) => o !== choice).reduce((top, o) => (value(o, v).net > value(top, v).net ? o : top));
  const gain = value(choice, v).net - value(second, v).net;
  const recommendation = `**Recommendation:** ${choice.id}, ${choice.name.toLowerCase()}. On the base figures it is worth ${cash(value(choice, v).net)} over ${v.months} months, ${cash(gain)} more than the next best (${second.id}), ${atTheStart(cash, value(choice, v).build - value(second, v).build)}.`;
  const rows = sensitivity(data);
  const grid = table(['Assumption', 'Moved to', ...data.options.slice(1).map((o) => `Net of ${o.id}`), 'Choice', 'Decision changes'], rows.map((s) => {
    const moved = { ...v, [s.id]: s.to };
    return [s.name, `${s.end} (${shown(s.id, s.to)})`, ...data.options.slice(1).map((o) => cash(value(o, moved).net)), s.choice.id, s.flips ? '**Yes**' : 'No'];
  }));
  const flips = rows.filter((s) => s.flips);
  const turning = flips.length
    ? table(['Assumption', 'Base', 'The choice changes past', 'To'], flips.map((s) => {
      const next = after(data, s.id, s.to);
      return [s.name, shown(s.id, v[s.id]), shown(s.id, turningPoint(data, s.id, s.to)), `${next.id} ${next.name}`];
    }))
    : 'No single assumption changes the decision inside its range.';
  const count = `**${flips.length} of ${rows.length}** single moves ${flips.length === 1 ? 'changes' : 'change'} the decision.`;
  return { [`${DIR}/README.md`]: { assumptions, options, recommendation, grid, count, turning } };
}

runCli(import.meta.url, { problems, pages });
