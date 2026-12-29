import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { benchmark } from './benchmark.ts';
import { InputError, lintSkill, parseSkill } from './skill.ts';
import { evalTrigger, type TriggerCase } from './trigger.ts';
import type { Case } from './rubric.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p: string): string => readFileSync(root + p, 'utf8');

export function run(command: string, skillPath = 'skill/SKILL.md'): { out: string; code: number } {
  const skill = parseSkill(read(skillPath));
  const lines: string[] = [];
  let code = 0;
  if (command === 'lint' || command === 'all') {
    const f = lintSkill(skill);
    lines.push(`Lint: ${f.length === 0 ? 'clean' : `${f.length} finding(s)`}`);
    for (const x of f) lines.push(`  [${x.rule}] ${x.message}`);
    if (f.length > 0) code = 1;
  }
  if (command === 'trigger' || command === 'all') {
    const r = evalTrigger(JSON.parse(read('evals/trigger.json')) as TriggerCase[], skill);
    lines.push(`Trigger: ${r.correct} of ${r.total} prompts right (missed ${r.falseNegative}, fired by mistake ${r.falsePositive})`);
    for (const w of r.wrong) lines.push(`  ${w.should ? 'missed' : 'fired by mistake'} (score ${w.score}): ${w.prompt}`);
  }
  if (command === 'bench' || command === 'all') {
    const b = benchmark(JSON.parse(read('evals/cases.json')) as Case[], skill);
    lines.push(`Benchmark: with the skill ${b.withPass} of ${b.total}, without it ${b.withoutPass} of ${b.total}`);
    for (const c of b.cases.filter((x) => !x.withPass)) lines.push(`  ${c.id} failed: ${c.withChecks.filter((k) => !k.pass).map((k) => k.name).join(', ')}`);
  }
  if (!['lint', 'trigger', 'bench', 'all'].includes(command)) throw new InputError('Use one of: lint, trigger, bench, all');
  return { out: lines.join('\n'), code };
}

if (import.meta.main) {
  try {
    const r = run(process.argv[2] ?? 'all', process.argv[3]);
    console.log(r.out);
    process.exitCode = r.code;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(e.message);
      process.exitCode = 2;
    } else throw e;
  }
}
