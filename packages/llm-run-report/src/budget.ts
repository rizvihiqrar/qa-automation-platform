// The limits a run must stay inside. Every limit is optional; one that is left out is not checked.
// Money is whole microdollars (a millionth of a dollar), so the sums have no rounding error.
export type Budget = {
  max_latency_ms?: number; // any one question
  max_average_latency_ms?: number;
  max_tokens_out?: number; // any one answer
  max_question_cost_microdollars?: number; // any one question
  max_total_cost_microdollars?: number;
  max_cost_per_correct_microdollars?: number; // total cost divided by correct answers; a run with none correct is over
  max_flagged_answers?: number;
  min_correct?: number;
  pricing?: { input_per_1k: number; output_per_1k: number }; // microdollars per 1,000 tokens
};
export type Breach = { rule: string; limit: number; actual: number; ids: string[]; note?: string };
export type Row = { id: string; latency_ms: number; tokens_out: number; cost_microdollars: number; flagged: boolean; correct: boolean };

export class InputError extends Error {}

const LIMITS = ['max_latency_ms', 'max_average_latency_ms', 'max_tokens_out', 'max_question_cost_microdollars', 'max_total_cost_microdollars', 'max_cost_per_correct_microdollars', 'max_flagged_answers', 'min_correct'] as const;

export function parseBudget(value: unknown): Budget {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InputError('The budget must be a JSON object');
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (key === 'pricing') {
      const p = v as { input_per_1k?: unknown; output_per_1k?: unknown };
      for (const k of ['input_per_1k', 'output_per_1k'] as const) {
        if (typeof p?.[k] !== 'number' || !Number.isInteger(p[k]) || (p[k] as number) < 0) throw new InputError(`pricing.${k} must be a whole number of microdollars, 0 or more`);
      }
      out[key] = { input_per_1k: p.input_per_1k, output_per_1k: p.output_per_1k };
    } else if ((LIMITS as readonly string[]).includes(key)) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new InputError(`${key} must be a number, 0 or more`);
      out[key] = v;
    } else {
      throw new InputError(`Unknown budget setting ${key}. Use ${[...LIMITS, 'pricing'].join(', ')}.`);
    }
  }
  for (const k of ['max_question_cost_microdollars', 'max_total_cost_microdollars', 'max_cost_per_correct_microdollars']) {
    if (k in out && !('pricing' in out)) throw new InputError(`${k} needs a pricing setting, or every cost is 0 and the limit can never fail`);
  }
  return out as Budget;
}

// Whole microdollars, rounded; null when no answer is correct (the cost per right answer has no number).
export const costPerCorrect = (totalMicrodollars: number, correct: number): number | null => (correct > 0 ? Math.round(totalMicrodollars / correct) : null);

export const costOf = (tokensIn: number, tokensOut: number, pricing: Budget['pricing']): number =>
  pricing ? Math.round((tokensIn * pricing.input_per_1k + tokensOut * pricing.output_per_1k) / 1000) : 0;

// Every limit that the run is over. Exactly at a limit is inside it; one over is a breach.
export function checkBudget(rows: Row[], budget: Budget): Breach[] {
  const breaches: Breach[] = [];
  const over = (rule: string, limit: number | undefined, actual: number, ids: string[] = []) => {
    if (limit !== undefined && actual > limit) breaches.push({ rule, limit, actual, ids });
  };
  const slow = (limit: number | undefined, pick: (r: Row) => number) => (limit === undefined ? [] : rows.filter((r) => pick(r) > limit).map((r) => r.id));
  over('max_latency_ms', budget.max_latency_ms, Math.max(0, ...rows.map((r) => r.latency_ms)), slow(budget.max_latency_ms, (r) => r.latency_ms));
  over('max_average_latency_ms', budget.max_average_latency_ms, rows.length ? Math.round(rows.reduce((a, r) => a + r.latency_ms, 0) / rows.length) : 0);
  over('max_tokens_out', budget.max_tokens_out, Math.max(0, ...rows.map((r) => r.tokens_out)), slow(budget.max_tokens_out, (r) => r.tokens_out));
  over('max_question_cost_microdollars', budget.max_question_cost_microdollars, Math.max(0, ...rows.map((r) => r.cost_microdollars)), slow(budget.max_question_cost_microdollars, (r) => r.cost_microdollars));
  over('max_total_cost_microdollars', budget.max_total_cost_microdollars, rows.reduce((a, r) => a + r.cost_microdollars, 0));
  // Cost per correct answer: a cheap run that is often wrong costs more per right answer than a dearer run that is right.
  const totalCost = rows.reduce((a, r) => a + r.cost_microdollars, 0);
  const rightCount = rows.filter((r) => r.correct).length;
  if (budget.max_cost_per_correct_microdollars !== undefined) {
    const limit = budget.max_cost_per_correct_microdollars;
    if (rightCount === 0) breaches.push({ rule: 'max_cost_per_correct_microdollars', limit, actual: totalCost, ids: rows.map((r) => r.id), note: 'no answer is correct' });
    // Compared without rounding, so 400.4 against a limit of 400 is over. The figure shown is rounded up, so it always reads above the limit.
    else if (totalCost > limit * rightCount) breaches.push({ rule: 'max_cost_per_correct_microdollars', limit, actual: Math.ceil(totalCost / rightCount), ids: [] });
  }
  const flagged = rows.filter((r) => r.flagged);
  over('max_flagged_answers', budget.max_flagged_answers, flagged.length, flagged.map((r) => r.id));
  const correct = rows.filter((r) => r.correct).length;
  if (budget.min_correct !== undefined && correct < budget.min_correct) breaches.push({ rule: 'min_correct', limit: budget.min_correct, actual: correct, ids: rows.filter((r) => !r.correct).map((r) => r.id) });
  return breaches;
}
