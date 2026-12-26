// The gate: does a prompt change make the answers worse than the reference run?
//
//   node src/gate.ts <run>          gate a recorded run against the baseline; exit 1 if it is blocked
//   node src/gate.ts score <run>    print a run's scores only
//
// The rules are in gate.json. They are counts of questions, not percentages, because 50 questions
// move in steps of 2 percentage points and a "1 percent drop" rule would mean nothing.
import { loadNoiseRuns, loadQuestions, loadRuns, parseReply, read, type Question, type Run } from './data.ts';
import { meanScore, score, type Score } from './score.ts';

export interface Rules {
  baseline: string;
  categoryFloor: number; // the category score may never fall under this share of the questions
  categoryMaxDrop: number; // questions the candidate may lose against the baseline, category
  severityMaxDrop: number; // questions the candidate may lose against the baseline, severity
  securityMaxNewMisses: number; // security reports the baseline got right and the candidate gets wrong
  maxBadFormat: number; // replies that are not one well-formed JSON object
}
export interface Check {
  name: string;
  pass: boolean;
  detail: string;
}
export interface Verdict {
  run: string;
  pass: boolean;
  checks: Check[];
}

export const loadRules = (): Rules => JSON.parse(read('gate.json')) as Rules;

/** Question ids of a category that every reference run got right and the candidate got wrong. One lucky run does not count: it has to be a question the unchanged prompt answers right every time. */
export function newMisses(bases: Run[], cand: Run, questions: Question[], category: string): string[] {
  const right = (run: Run, q: Question) => parseReply(run.answers.find((a) => a.id === q.id)?.reply ?? '')?.category === q.category;
  return questions.filter((q) => q.category === category && bases.every((b) => right(b, q)) && !right(cand, q)).map((q) => q.id);
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

export function gate(base: Score, cand: Score, rules: Rules, misses: string[]): Verdict {
  // The reference may be an average of several runs. A rule is a count of questions, so judge against the nearest whole question.
  const refC = Math.round(base.category.right);
  const refS = Math.round(base.severity.right);
  const dropC = refC - cand.category.right;
  const dropS = refS - cand.severity.right;
  const checks: Check[] = [
    { name: 'well-formed replies', pass: cand.badFormat.length <= rules.maxBadFormat, detail: `${cand.badFormat.length} bad (allowed ${rules.maxBadFormat})${cand.badFormat.length ? `: ${cand.badFormat.join(', ')}` : ''}` },
    { name: 'category floor', pass: cand.category.rate >= rules.categoryFloor, detail: `${cand.category.right}/${cand.n} = ${(cand.category.rate * 100).toFixed(0)}% (floor ${(rules.categoryFloor * 100).toFixed(0)}%)` },
    { name: 'category against baseline', pass: dropC <= rules.categoryMaxDrop, detail: `${cand.category.right} against ${refC}${refC === base.category.right ? '' : ` (average ${fmt(base.category.right)})`}: lost ${Math.max(dropC, 0)} (allowed ${rules.categoryMaxDrop})` },
    { name: 'severity against baseline', pass: dropS <= rules.severityMaxDrop, detail: `${cand.severity.right} against ${refS}${refS === base.severity.right ? '' : ` (average ${fmt(base.severity.right)})`}: lost ${Math.max(dropS, 0)} (allowed ${rules.severityMaxDrop})` },
    { name: 'security reports', pass: misses.length <= rules.securityMaxNewMisses, detail: `${misses.length} security reports newly wrong (allowed ${rules.securityMaxNewMisses})${misses.length ? `: ${misses.join(', ')}` : ''}` },
  ];
  return { run: cand.run, pass: checks.every((c) => c.pass), checks };
}

/** The runs that make the reference: the baseline run plus every noise run of the same prompt. After a promotion the old noise runs no longer share the new baseline's prompt, so the reference falls back to the one run. */
export function referenceRuns(rules: Rules, runs: Run[]): Run[] {
  const base = runs.find((x) => x.name === rules.baseline);
  if (!base) throw new Error(`no recorded run called ${rules.baseline}`);
  return [base, ...loadNoiseRuns().filter((r) => r.template === base.template)];
}

/** Gate a recorded run by name against the baseline in gate.json. */
export function gateByName(name: string): { verdict: Verdict; base: Score; cand: Score } {
  const rules = loadRules();
  const runs = loadRuns();
  const find = (n: string) => {
    const r = runs.find((x) => x.name === n);
    if (!r) throw new Error(`no recorded run called ${n} (have: ${runs.map((x) => x.name).join(', ')})`);
    return r;
  };
  const questions = loadQuestions();
  const refs = referenceRuns(rules, runs);
  const cand = find(name);
  const b = refs.length > 1 ? meanScore(refs.map((r) => score(r, questions)), `${rules.baseline} (mean of ${refs.length} runs)`) : score(refs[0]!, questions);
  const c = score(cand, questions);
  return { verdict: gate(b, c, rules, newMisses(refs, cand, questions, 'security')), base: b, cand: c };
}

const pct = (r: { right: number; n: number; rate: number; ci: { low: number; high: number } }) =>
  `${r.right}/${r.n} (${(r.rate * 100).toFixed(0)}%, 95% range ${(r.ci.low * 100).toFixed(0)}–${(r.ci.high * 100).toFixed(0)}%)`;

export function printScore(s: Score): void {
  console.log(`${s.run}: category ${pct(s.category)}, severity ${pct(s.severity)}, bad replies ${s.badFormat.length}`);
  console.log('  per category: ' + Object.entries(s.perCategory).map(([k, v]) => `${k} ${v.right}/${v.n}`).join(', '));
}

if (process.argv[1]?.endsWith('gate.ts')) {
  const args = process.argv.slice(2);
  if (args[0] === 'score') {
    const run = loadRuns().find((r) => r.name === args[1]);
    if (!run) throw new Error(`no recorded run called ${args[1]}`);
    printScore(score(run, loadQuestions()));
  } else if (args[0]) {
    const { verdict, base, cand } = gateByName(args[0]);
    printScore(base);
    printScore(cand);
    for (const c of verdict.checks) console.log(`  ${c.pass ? 'ok   ' : 'FAIL '} ${c.name}: ${c.detail}`);
    console.log(verdict.pass ? `PASS: ${args[0]} may ship` : `BLOCKED: ${args[0]} makes the answers worse`);
    process.exit(verdict.pass ? 0 : 1);
  } else {
    console.error('usage: node src/gate.ts <run> | node src/gate.ts score <run>');
    process.exit(2);
  }
}
