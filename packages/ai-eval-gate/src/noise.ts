// Run-to-run noise: the same prompt, answered again, does not always get the same answers.
//
//   node src/noise.ts
//
// noise/ holds extra runs of the baseline prompt. This measures how far they drift from the baseline run and from
// each other, and asks the question the gate rules depend on: would the gate have blocked a prompt that did not change?
import { fileURLToPath } from 'node:url';
import { loadNoiseRuns, loadQuestions, loadRuns, parseReply, type Question, type Run } from './data.ts';
import { gate, loadRules, newMisses, type Rules } from './gate.ts';
import { meanScore, score } from './score.ts';

export interface NoiseReport {
  runs: { name: string; category: number; severity: number }[];
  categorySpread: number; // best minus worst category score among the runs, in questions
  severitySpread: number;
  /** Questions where at least two runs gave a different category or severity. */
  flipped: { id: string; field: 'category' | 'severity'; answers: string[] }[];
  /** Each run gated as a candidate against the average of all the others: how many of these identical-prompt comparisons the gate blocks. */
  comparisons: number;
  falseAlarms: { base: string; candidate: string; why: string[] }[];
}

const answer = (run: Run, q: Question) => parseReply(run.answers.find((a) => a.id === q.id)?.reply ?? '');

export function measureNoise(runs: Run[], questions: Question[], rules: Rules): NoiseReport {
  const scores = runs.map((r) => score(r, questions));
  const spread = (pick: (s: (typeof scores)[number]) => number) => Math.max(...scores.map(pick)) - Math.min(...scores.map(pick));
  const flipped: NoiseReport['flipped'] = [];
  for (const q of questions) {
    for (const field of ['category', 'severity'] as const) {
      const seen = runs.map((r) => answer(r, q)?.[field] ?? 'bad reply');
      if (new Set(seen).size > 1) flipped.push({ id: q.id, field, answers: seen });
    }
  }
  const falseAlarms: NoiseReport['falseAlarms'] = [];
  let comparisons = 0;
  for (let j = 0; j < runs.length; j++) {
    const others = runs.filter((_, i) => i !== j);
    const ref = meanScore(others.map((r) => score(r, questions)), `the other ${others.length}`);
    comparisons += 1;
    const v = gate(ref, scores[j]!, rules, newMisses(others, runs[j]!, questions, 'security'));
    if (!v.pass) falseAlarms.push({ base: ref.run, candidate: runs[j]!.name, why: v.checks.filter((c) => !c.pass).map((c) => `${c.name} (${c.detail})`) });
  }
  return {
    runs: scores.map((s) => ({ name: s.run, category: s.category.right, severity: s.severity.right })),
    categorySpread: spread((s) => s.category.right),
    severitySpread: spread((s) => s.severity.right),
    flipped, comparisons, falseAlarms,
  };
}

/** The baseline run plus every noise run of the same prompt, or null when there are none (for instance right after a promotion, when the old noise belongs to the old prompt). */
export function noiseRuns(): Run[] | null {
  const base = loadRuns().find((r) => r.name === loadRules().baseline);
  const extra = base ? loadNoiseRuns().filter((r) => r.template === base.template) : [];
  return base && extra.length ? [base, ...extra] : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const runs = noiseRuns();
  if (!runs) throw new Error('no noise runs recorded yet (see README: record the baseline prompt again with --noise)');
  const r = measureNoise(runs, loadQuestions(), loadRules());
  for (const x of r.runs) console.log(`${x.name}: category ${x.category}/50, severity ${x.severity}/50`);
  console.log(`spread across ${r.runs.length} runs of the same prompt: category ${r.categorySpread}, severity ${r.severitySpread} questions`);
  console.log(`${r.flipped.length} answers changed between runs:`);
  for (const f of r.flipped) console.log(`  ${f.id} ${f.field}: ${f.answers.join(' / ')}`);
  console.log(`gate on identical prompts (each run against the average of the others): ${r.falseAlarms.length} of ${r.comparisons} blocked`);
  for (const a of r.falseAlarms) console.log(`  ${a.candidate} against ${a.base}: ${a.why.join('; ')}`);
}
