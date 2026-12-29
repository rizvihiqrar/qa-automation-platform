// Turns one run into rows, totals, a budget result and three files: results.json, results.csv and report.html.
import { InputError, checkBudget, costOf, costPerCorrect } from './budget.ts';
import type { Breach, Budget, Row } from './budget.ts';
import { judge } from './judge.ts';
import type { Flag, Question } from './judge.ts';
import type { Run } from './stub.ts';

export type Verdict = 'correct' | 'wrong' | 'unsupported' | 'wrong and unsupported';
export type Line = Row & { question: string; answer: string; verdict: Verdict; missing: string[]; flags: Flag[]; tokens_in: number };
export type Report = {
  model: string;
  questions: number;
  correct: number;
  flagged: number;
  average_latency_ms: number;
  max_latency_ms: number;
  total_cost_microdollars: number;
  cost_per_correct_microdollars: number | null;
  budget_passed: boolean;
  breaches: Breach[];
  lines: Line[];
};

export function parseQuestions(value: unknown): Question[] {
  const list = (value as { questions?: unknown })?.questions;
  if (!Array.isArray(list) || !list.length) throw new InputError('The question file needs a non-empty "questions" list');
  const seen = new Set<string>();
  return list.map((q: unknown, i) => {
    const x = q as Partial<Question>;
    if (typeof x?.id !== 'string' || !x.id || typeof x.question !== 'string' || !x.question) throw new InputError(`Question ${i + 1} needs an id and a question`);
    if (seen.has(x.id)) throw new InputError(`Question id ${x.id} is used twice`);
    seen.add(x.id);
    if (x.unanswerable !== undefined && typeof x.unanswerable !== 'boolean') throw new InputError(`Question ${x.id}: unanswerable must be true or false`);
    const expect = x.expect;
    if (!x.unanswerable && (!Array.isArray(expect) || !expect.length || expect.some((e) => typeof e !== 'string' || !e.trim()))) throw new InputError(`Question ${x.id} needs an "expect" list of phrases, or "unanswerable": true`);
    return x.unanswerable ? { id: x.id, question: x.question, unanswerable: true } : { id: x.id, question: x.question, expect: expect as string[] };
  });
}

export function parseRun(value: unknown, questions: Question[]): Run {
  const run = value as Partial<Run>;
  if (typeof run?.model !== 'string' || !run.model || !Array.isArray(run.answers)) throw new InputError('The run file needs a "model" name and an "answers" list');
  const byId = new Map<string, Run['answers'][number]>();
  for (const a of run.answers) {
    if (typeof a?.id !== 'string' || typeof a.answer !== 'string') throw new InputError('Every answer needs an id and an answer text');
    for (const k of ['latency_ms', 'tokens_in', 'tokens_out'] as const) {
      if (!Number.isInteger(a[k]) || a[k] < 0) throw new InputError(`Answer ${a.id}: ${k} must be a whole number, 0 or more`);
    }
    if (byId.has(a.id)) throw new InputError(`Answer ${a.id} appears twice in the run`);
    byId.set(a.id, a);
  }
  for (const id of byId.keys()) if (!questions.some((q) => q.id === id)) throw new InputError(`The run has an answer for ${id}, which is not a question in the set`);
  for (const q of questions) if (!byId.has(q.id)) throw new InputError(`The run has no answer for ${q.id}`);
  return { model: run.model, answers: questions.map((q) => byId.get(q.id)!) };
}

export function buildReport(run: Run, questions: Question[], source: string, budget: Budget): Report {
  const lines: Line[] = questions.map((q, i) => {
    const a = run.answers[i]!;
    const j = judge(q, a.answer, source);
    const flagged = j.flags.length > 0;
    const wrong = q.unanswerable ? !j.refused : j.missing.length > 0;
    const verdict: Verdict = wrong && flagged ? 'wrong and unsupported' : wrong ? 'wrong' : flagged ? 'unsupported' : 'correct';
    return { id: q.id, question: q.question, answer: a.answer, verdict, missing: j.missing, flags: j.flags, flagged, correct: verdict === 'correct', latency_ms: a.latency_ms, tokens_in: a.tokens_in, tokens_out: a.tokens_out, cost_microdollars: costOf(a.tokens_in, a.tokens_out, budget.pricing) };
  });
  const breaches = checkBudget(lines, budget);
  const totalCost = lines.reduce((a, l) => a + l.cost_microdollars, 0);
  const correct = lines.filter((l) => l.correct).length;
  return {
    model: run.model,
    questions: lines.length,
    correct,
    flagged: lines.filter((l) => l.flagged).length,
    average_latency_ms: Math.round(lines.reduce((a, l) => a + l.latency_ms, 0) / lines.length),
    max_latency_ms: Math.max(...lines.map((l) => l.latency_ms)),
    total_cost_microdollars: totalCost,
    cost_per_correct_microdollars: costPerCorrect(totalCost, correct),
    budget_passed: breaches.length === 0,
    breaches,
    lines,
  };
}

export const dollars = (microdollars: number): string => `$${(microdollars / 1e6).toFixed(4)}`;
// Per-answer sums are small, so the cost per correct answer shows six decimals.
export const dollarsFine = (microdollars: number): string => `$${(microdollars / 1e6).toFixed(6)}`;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// A spreadsheet runs a cell that starts with = + - or @ as a formula, so such a cell gets a quote in front of it.
const cell = (s: string | number): string => {
  const t = String(s);
  const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(r: Report): string {
  const head = 'id,question,verdict,latency_ms,tokens_in,tokens_out,cost_microdollars,flags,answer';
  const rows = r.lines.map((l) => [l.id, l.question, l.verdict, l.latency_ms, l.tokens_in, l.tokens_out, l.cost_microdollars, l.flags.map((f) => `${f.reason}: ${f.detail}`).join('; '), l.answer].map(cell).join(','));
  return `${[head, ...rows].join('\n')}\n`;
}

export function toHtml(r: Report): string {
  const state = r.budget_passed ? 'Within budget' : `Over budget: ${r.breaches.length} ${r.breaches.length === 1 ? 'limit' : 'limits'}`;
  const rows = r.lines.map((l) => `<tr class="${l.correct ? 'ok' : 'bad'}"><td>${esc(l.id)}</td><td>${esc(l.question)}</td><td>${esc(l.answer)}${l.flags.length ? `<ul class="flags">${l.flags.map((f) => `<li><b>${esc(f.reason)}</b>: ${esc(f.detail)}</li>`).join('')}</ul>` : ''}${l.missing.length ? `<p class="flags">Missing: ${esc(l.missing.join(', '))}</p>` : ''}</td><td><span class="pill ${l.correct ? 'p-ok' : 'p-bad'}">${l.correct ? '&#10003; ' : '&#10007; '}${esc(l.verdict)}</span></td><td class="n">${l.latency_ms}</td><td class="n">${l.tokens_in} / ${l.tokens_out}</td><td class="n">${dollars(l.cost_microdollars)}</td></tr>`).join('\n');
  const breaches = r.breaches.length ? `<ul>${r.breaches.map((b) => `<li><b>${esc(b.rule)}</b>: ${b.note ? esc(b.note) : b.actual} against a limit of ${b.limit}${b.ids.length ? ` (${esc(b.ids.join(', '))})` : ''}</li>`).join('')}</ul>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LLM run report: ${esc(r.model)}</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#0f172a;--mute:#475569;--line:#cbd5e1;--ok:#14532d;--okbg:#dcfce7;--bad:#7f1d1d;--badbg:#fee2e2}
@media(prefers-color-scheme:dark){:root{--bg:#0f172a;--fg:#f1f5f9;--mute:#cbd5e1;--line:#334155;--ok:#bbf7d0;--okbg:#14532d;--bad:#fecaca;--badbg:#7f1d1d}}
body{font-family:Roboto,Segoe UI,Helvetica,Arial,sans-serif;margin:2rem auto;max-width:72rem;padding:0 1rem;background:var(--bg);color:var(--fg);line-height:1.5}
h1{font-size:1.6rem}.cards{display:flex;flex-wrap:wrap;gap:.75rem;margin:1rem 0}.card{border:1px solid var(--line);border-radius:8px;padding:.75rem 1rem;min-width:9rem}.card b{display:block;font-size:1.4rem}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid var(--line);padding:.5rem;text-align:left;vertical-align:top}.n{text-align:right;white-space:nowrap}
.pill{display:inline-block;border-radius:999px;padding:.1rem .6rem;font-weight:500;white-space:nowrap}.p-ok{background:var(--okbg);color:var(--ok)}.p-bad{background:var(--badbg);color:var(--bad)}
.flags{color:var(--mute);margin:.25rem 0 0;font-size:.9rem}.banner{padding:.75rem 1rem;border-radius:8px;font-weight:500}.banner.p-ok{background:var(--okbg);color:var(--ok)}.banner.p-bad{background:var(--badbg);color:var(--bad)}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style></head><body>
<h1>LLM run report: ${esc(r.model)}</h1>
<p>AI-drafted report. Every number is worked out from the run file; nothing here was asked of a live model.</p>
<div class="banner ${r.budget_passed ? 'p-ok' : 'p-bad'}" role="status">${r.budget_passed ? '&#10003; ' : '&#10007; '}${esc(state)}${breaches}</div>
<div class="cards">
<div class="card"><b>${r.correct} of ${r.questions}</b>correct</div>
<div class="card"><b>${r.flagged}</b>answers with an unsupported statement</div>
<div class="card"><b>${r.average_latency_ms} ms</b>average, slowest ${r.max_latency_ms} ms</div>
<div class="card"><b>${dollars(r.total_cost_microdollars)}</b>total cost</div>
<div class="card"><b>${r.cost_per_correct_microdollars === null ? 'none correct' : dollarsFine(r.cost_per_correct_microdollars)}</b>per correct answer</div>
</div>
<table><thead><tr><th>Id</th><th>Question</th><th>Answer</th><th>Verdict</th><th>Latency (ms)</th><th>Tokens in / out</th><th>Cost</th></tr></thead><tbody>
${rows}
</tbody></table>
</body></html>
`;
}
