// The feedback synthesis page (docs/program-management/feedback-synthesis): an AI draft
// grouped forty invented tickets and reviews into themes; this checks every theme against
// the items it came from. A theme is wrong when its count is not what it claims, a quote
// is not in the text it cites, the cited item belongs to another theme, or too few of its
// items belong to it.
//   node scripts/feedback-synthesis.mjs [--write]
import { readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/feedback-synthesis';
export const load = () => readJson(`${DIR}/feedback.json`);

const percent = (n, of) => (of === 0 ? 0 : (100 * n) / of);
const shown = (n, of) => `${Math.round(percent(n, of))}%`;

// One row per theme: what the draft put in it, how much of that is right and what it left out.
export function stats(data) {
  return data.themes.map((t) => {
    const assigned = data.items.filter((i) => i.ai === t.id);
    const correct = assigned.filter((i) => i.checked === t.id);
    const belongs = data.items.filter((i) => i.checked === t.id);
    return {
      id: t.id,
      name: t.name,
      claimed: t.claimed_count,
      assigned: assigned.length,
      correct: correct.length,
      belongs: belongs.length,
      missed: belongs.filter((i) => i.ai !== t.id).map((i) => i.id),
    };
  });
}

// What a quote shows: found in its item, not found, or taken from an item that belongs elsewhere.
export function quoteChecks(data) {
  return data.themes.flatMap((t) => t.quotes.map((q) => {
    const item = data.items.find((i) => i.id === q.item);
    const found = Boolean(item) && item.text.includes(q.quote);
    const home = Boolean(item) && item.ai === t.id && item.checked === t.id;
    return { theme: t.id, item: q.item, quote: q.quote, found, home };
  }));
}

export function misgrouped(data) {
  return data.items.filter((i) => i.ai !== i.checked);
}

// The themes that fail a check, each with its reasons.
export function wrongThemes(data) {
  const quotes = quoteChecks(data);
  const out = [];
  for (const s of stats(data)) {
    const reasons = [];
    if (s.claimed !== s.assigned) reasons.push({ reason: 'count', text: `claims ${s.claimed} items but the draft put ${s.assigned} in it` });
    if (s.assigned > 0 && s.correct < data.min_precision * s.assigned) reasons.push({ reason: 'precision', text: `only ${s.correct} of the ${s.assigned} items in it belong to it (${shown(s.correct, s.assigned)}, under the ${Math.round(100 * data.min_precision)}% line)` });
    for (const q of quotes.filter((x) => x.theme === s.id)) {
      if (!q.found) reasons.push({ reason: 'quote', text: `the quote cited from ${q.item} is not in its text` });
      else if (!q.home) {
        const who = data.items.find((i) => i.id === q.item).ai !== s.id ? 'the draft put it in another theme' : 'the check puts it in another theme';
        reasons.push({ reason: 'quote-source', text: `the quote cited from ${q.item} comes from an item that does not belong to this theme: ${who}` });
      }
    }
    if (reasons.length) out.push({ theme: s.id, name: s.name, reasons });
  }
  return out;
}

const key = (w, r) => `${w.theme}:${r.reason}`;

export function problems(data = load()) {
  const out = [];
  const themes = new Set(data.themes.map((t) => t.id));
  if (themes.size !== data.themes.length) out.push('themes: two share an id');
  const ids = data.items.map((i) => i.id);
  if (new Set(ids).size !== ids.length) out.push('items: two share an id');
  for (const i of data.items) {
    if (!i.text?.trim()) out.push(`${i.id}: no text`);
    if (!themes.has(i.ai)) out.push(`${i.id}: the draft put it in unknown theme ${i.ai}`);
    if (!themes.has(i.checked)) out.push(`${i.id}: the check put it in unknown theme ${i.checked}`);
  }
  for (const t of data.themes) {
    if (!t.quotes.length) out.push(`${t.id}: a theme needs at least one quote`);
    for (const q of t.quotes) if (!ids.includes(q.item)) out.push(`${t.id}: the quote cites unknown item ${q.item}`);
  }
  if (out.length) return out;
  // The planted set: the check must find every planted error and nothing else.
  const found = wrongThemes(data).flatMap((w) => w.reasons.map((r) => key(w, r)));
  const planted = data.seeded.wrong_themes.map((w) => `${w.theme}:${w.reason}`);
  for (const f of planted) if (!found.includes(f)) out.push(`seeded: the check missed ${f}`);
  for (const f of found) if (!planted.includes(f)) out.push(`seeded: the check raised ${f}, which was not planted`);
  const mis = misgrouped(data).map((i) => i.id).sort().join(', ');
  const wanted = [...data.seeded.misgrouped].sort().join(', ');
  if (mis !== wanted) out.push(`seeded: items put in the wrong theme are ${mis || 'none'}, planted ${wanted}`);
  return out;
}

const REASONS = { count: 'Claims a count that is not what it holds', precision: 'Holds too many items that belong elsewhere', quote: 'Quotes words that are not in the item', 'quote-source': 'Quotes an item that belongs elsewhere' };

export function pages(data = load()) {
  const rows = stats(data);
  const wrong = wrongThemes(data);
  const right = data.items.length - misgrouped(data).length;
  const plantedThemes = data.seeded.wrong_themes.length;
  const planted = data.seeded.wrong_themes.map((w) => `${w.theme}:${w.reason}`);
  const extra = wrong.flatMap((w) => w.reasons.map((r) => key(w, r))).filter((k) => !planted.includes(k)).length;
  const summary = table(['', ''], [
    ['Tickets and reviews', data.items.length],
    ['Themes in the AI draft', data.themes.length],
    ['Items the draft put in the right theme', `${right} of ${data.items.length} (${shown(right, data.items.length)})`],
    ['Themes the check found wrong', `${wrong.length} of ${data.themes.length}`],
    ['Wrong themes planted in the draft', plantedThemes],
    ['Raised that were not planted', extra],
  ]);
  const themes = table(['Theme', 'Claims', 'In the draft', 'Right', 'Share right', 'Belong to it but put elsewhere', 'Verdict'], rows.map((s) => [
    s.name, s.claimed, s.assigned, s.correct, shown(s.correct, s.assigned), s.missed.length ? s.missed.join(', ') : 'None', wrong.some((w) => w.theme === s.id) ? '**Wrong**' : 'Holds',
  ]));
  const findings = table(['Theme', 'What is wrong', 'Detail'], wrong.flatMap((w) => w.reasons.map((r) => [w.name, REASONS[r.reason], r.text])));
  const quotes = table(['Theme', 'Item', 'Quote', 'In the item’s text', 'Item belongs to this theme'], quoteChecks(data).map((q) => [
    data.themes.find((t) => t.id === q.theme).name, q.item, `“${q.quote}”`, q.found ? 'Yes' : '**No**', q.home ? 'Yes' : '**No**',
  ]));
  const name = (id) => data.themes.find((t) => t.id === id).name;
  const mis = table(['Item', 'Text', 'The draft said', 'The check says'], misgrouped(data).map((i) => [i.id, i.text, name(i.ai), name(i.checked)]));
  const claims = table(['Theme', 'The draft’s claim'], data.themes.map((t) => [t.name, t.claim]));
  const items = table(['ID', 'Kind', 'Text', 'The draft', 'The check'], data.items.map((i) => [i.id, i.kind, i.text, name(i.ai), name(i.checked)]));
  return { [`${DIR}/README.md`]: { summary, claims, themes, findings, quotes, misgrouped: mis, items } };
}

runCli(import.meta.url, { problems, pages });
