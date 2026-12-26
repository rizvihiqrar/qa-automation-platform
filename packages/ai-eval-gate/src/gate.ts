// The gate: does a prompt change make the answers worse than the reference run?
//
//   node src/gate.ts <run>          gate a recorded run against the baseline; exit 1 if it is blocked
//   node src/gate.ts score <run>    print a run's scores only
//
// The rules are in gate.json. They are counts of questions, not percentages, because 50 questions
// move in steps of 2 percentage points and a "1 percent drop" rule would mean nothing.
import { loadQuestions, loadRuns, parseReply, read, type Question, type Run } from './data.ts';
import { score, type Score } from './score.ts';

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

/** Question ids of a category the first run got right and the second run got wrong. */
export function newMisses(base: Run, cand: Run, questions: Question[], category: string): string[] {
  const right = (run: Run, q: Question) => parseReply(run.answers.find((a) => a.id === q.id)?.reply ?? '')?.category === q.category;
  return questions.filter((q) => q.category === category && right(base, q) && !right(cand, q)).map((q) => q.id);
}

export function gate(base: Score, cand: Score, rules: Rules, misses: string[]): Verdict {
  const dropC = base.category.right - cand.category.right;
  const dropS = base.severity.right - cand.severity.right;
  const checks: Check[] = [
    { name: 'well-formed replies', pass: cand.badFormat.length <= rules.maxBadFormat, detail: `${cand.badFormat.length} bad (allowed ${rules.maxBadFormat})${cand.badFormat.length ? `: ${cand.badFormat.join(', ')}` : ''}` },
    { name: 'category floor', pass: cand.category.rate >= rules.categoryFloor, detail: `${cand.category.right}/${cand.n} = ${(cand.category.rate * 100).toFixed(0)}% (floor ${(rules.categoryFloor * 100).toFixed(0)}%)` },
    { name: 'category against baseline', pass: dropC <= rules.categoryMaxDrop, detail: `${cand.category.right} against ${base.category.right}: lost ${Math.max(dropC, 0)} (allowed ${rules.categoryMaxDrop})` },
    { name: 'severity against baseline', pass: dropS <= rules.severityMaxDrop, detail: `${cand.severity.right} against ${base.severity.right}: lost ${Math.max(dropS, 0)} (allowed ${rules.severityMaxDrop})` },
    { name: 'security reports', pass: misses.length <= rules.securityMaxNewMisses, detail: `${misses.length} security reports newly wrong (allowed ${rules.securityMaxNewMisses})${misses.length ? `: ${misses.join(', ')}` : ''}` },
  ];
  return { run: cand.run, pass: checks.every((c) => c.pass), checks };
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
  const base = find(rules.baseline);
  const cand = find(name);
  const b = score(base, questions);
  const c = score(cand, questions);
  return { verdict: gate(b, c, rules, newMisses(base, cand, questions, 'security')), base: b, cand: c };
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
