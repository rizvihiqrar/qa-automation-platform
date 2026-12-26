// Score one recorded run against the labels: how often the category and severity were right, and which questions failed.
import { wilson, type Interval } from '../../flaky-test-analyzer/src/stats.ts';
import { CATEGORIES, parseReply, type Category, type Question, type Run } from './data.ts';

export interface Rate {
  right: number;
  n: number;
  rate: number;
  ci: Interval;
}
export interface Score {
  run: string;
  n: number;
  category: Rate;
  severity: Rate;
  perCategory: Record<Category, Rate>;
  badFormat: string[]; // questions whose reply was not one well-formed JSON object
  wrongCategory: string[];
  wrongSeverity: string[];
}

const rate = (right: number, n: number): Rate => ({ right, n, rate: n ? right / n : 0, ci: wilson(right, n) });

/** The reference: the average of several runs of one prompt, so one lucky or unlucky run does not set the bar. Counts may be fractions. */
export function meanScore(scores: Score[], label: string): Score {
  const first = scores[0]!;
  const mean = (pick: (s: Score) => number) => scores.reduce((t, s) => t + pick(s), 0) / scores.length;
  const r = (right: number): Rate => ({ right, n: first.n, rate: right / first.n, ci: wilson(Math.round(right), first.n) });
  const perCategory = Object.fromEntries(Object.keys(first.perCategory).map((c) => [c, ((m, n) => ({ right: m, n, rate: n ? m / n : 0, ci: wilson(Math.round(m), n) }))(mean((s) => s.perCategory[c as Category].right), first.perCategory[c as Category].n)])) as Score['perCategory'];
  return { ...first, run: label, category: r(mean((s) => s.category.right)), severity: r(mean((s) => s.severity.right)), perCategory, badFormat: [], wrongCategory: [], wrongSeverity: [] };
}

export function score(run: Run, questions: Question[]): Score {
  const byId = new Map(run.answers.map((a) => [a.id, a]));
  const badFormat: string[] = [];
  const wrongCategory: string[] = [];
  const wrongSeverity: string[] = [];
  const per = Object.fromEntries(CATEGORIES.map((c) => [c, { right: 0, n: 0 }])) as Record<Category, { right: number; n: number }>;
  let rc = 0;
  let rs = 0;
  for (const q of questions) {
    const a = byId.get(q.id);
    const p = a ? parseReply(a.reply) : null;
    per[q.category].n += 1;
    if (!p) badFormat.push(q.id);
    if (p?.category === q.category) {
      rc += 1;
      per[q.category].right += 1;
    } else wrongCategory.push(q.id);
    if (p?.severity === q.severity) rs += 1;
    else wrongSeverity.push(q.id);
  }
  const n = questions.length;
  return {
    run: run.name, n, category: rate(rc, n), severity: rate(rs, n),
    perCategory: Object.fromEntries(CATEGORIES.map((c) => [c, rate(per[c].right, per[c].n)])) as Record<Category, Rate>,
    badFormat, wrongCategory, wrongSeverity,
  };
}
