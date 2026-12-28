// The console tables and the JSON report.
import type { CloseResult } from './close.ts';
import { blockingText } from './close.ts';
import type { HealthResult } from './health.ts';
import { FLAG_AT } from './health.ts';
import type { OnboardingResult } from './onboarding.ts';
import { plural, type Finding } from './validate.ts';

const flat = (s: string): string => s.replace(/\s+/g, ' ');

/** A table with a header and a rule. Nothing is cut: every cell is shown in full and the columns grow to fit. */
export function formatTable(columns: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const cells = rows.map((r) => r.map((c) => flat(c)));
  const widths = columns.map((c) => c.length);
  for (const r of cells) for (const [i, cell] of r.entries()) if (cell.length > (widths[i] as number)) widths[i] = cell.length;
  const line = (parts: readonly string[]): string => parts.map((p, i) => p.padEnd(widths[i] as number)).join('  ').trimEnd();
  return [line(columns), line(widths.map((w) => '-'.repeat(w))), ...cells.map(line)].join('\n');
}

const findingTable = (findings: readonly Finding[]): string => formatTable(['rule', 'where', 'why'], findings.map((f) => [f.rule, f.key, f.message]));

export function formatOnboarding(r: OnboardingResult): string {
  const lines: string[] = [];
  lines.push(r.findings.length === 0 ? 'FINDINGS: none' : `FINDINGS: ${r.findings.length}`);
  if (r.findings.length > 0) lines.push(findingTable(r.findings));
  lines.push('', 'PROGRESS', formatTable(['person', 'role', 'steps done', 'skill gaps'], r.progress.map((p) => [`${p.person.id} ${p.person.name}`, p.role.id, `${p.done} of ${p.total} (${p.percent}%)`, p.gaps.length === 0 ? 'none' : p.gaps.map((g) => `${g.skill} ${g.level}/${g.target}`).join(', ')])));
  lines.push('', `Onboarding: ${plural(r.data.roles.length, 'role')}, ${plural(r.data.people.length, 'person', 'people')}, ${plural(r.stepCount, 'step')}, ${plural(r.findings.length, 'finding')}.`);
  return lines.join('\n');
}

export function formatClose(r: CloseResult): string {
  const lines: string[] = [];
  lines.push(r.findings.length === 0 ? 'FINDINGS: none' : `FINDINGS: ${r.findings.length}`);
  if (r.findings.length > 0) lines.push(findingTable(r.findings));
  lines.push('', 'WHAT BLOCKS THE CLOSE', ...blockingText(r));
  const done = r.tasks.filter((t) => t.status === 'done').length;
  lines.push('', `Close as of ${r.asOf} (business day ${r.closeDay}): ${plural(r.tasks.length, 'task')}, ${done} done, ${plural(r.findings.length, 'finding')}.`);
  return lines.join('\n');
}

export function formatHealth(r: HealthResult): string {
  const lines: string[] = [];
  lines.push(formatTable(['question', 'answer', 'points', 'text'], r.items.map((i) => [i.question.id, i.answer, String(i.points), i.question.text])));
  const nos = r.items.filter((i) => i.answer === 'no');
  if (nos.length > 0) lines.push('', 'WHAT EACH NO MEANS', formatTable(['question', 'means', 'next step'], nos.map((i) => [i.question.id, i.question.meansIfNo, i.question.nextStep])));
  lines.push('', `Health check, ${r.process}: ${r.score} of ${r.max}, ${plural(r.noCount, 'no answer')}, ${r.flagged ? `FLAGGED (${FLAG_AT} or more no answers)` : 'not flagged'}.`);
  return lines.join('\n');
}

export function problemCount(parts: { onboarding?: OnboardingResult; close?: CloseResult; health?: HealthResult }): number {
  return (parts.onboarding?.findings.length ?? 0) + (parts.close?.findings.length ?? 0) + (parts.health?.findings.length ?? 0);
}

export function formatAll(parts: { onboarding: OnboardingResult; close: CloseResult; health: HealthResult }): string {
  return [
    'ONBOARDING', formatOnboarding(parts.onboarding), '', 'MONTH-END CLOSE', formatClose(parts.close), '', 'PROCESS HEALTH', formatHealth(parts.health), '',
    `Total: ${plural(problemCount(parts), 'problem')} found.`,
  ].join('\n');
}

const findingJson = (f: Finding): Record<string, string> => ({ rule: f.rule, key: f.key, message: f.message });

export function onboardingReport(r: OnboardingResult): Record<string, unknown> {
  return {
    summary: { roles: r.data.roles.length, people: r.data.people.length, steps: r.stepCount, findings: r.findings.length },
    findings: r.findings.map(findingJson),
    people: r.progress.map((p) => ({ id: p.person.id, name: p.person.name, role: p.role.id, steps_total: p.total, steps_done: p.done, steps_doing: p.doing, percent_done: p.percent, gaps: p.gaps.map((g) => ({ skill: g.skill, level: g.level, target: g.target, rated: g.rated })) })),
    check_in_plan: r.checkinPlan.map((c) => ({ role: c.role, day: c.day, planned: c.planned })),
  };
}

export function closeReport(r: CloseResult): Record<string, unknown> {
  const b = r.blocking;
  const t = (x: { id: string; name: string; owner: string; dueDay: number; status: string }): Record<string, unknown> => ({ id: x.id, name: x.name, owner: x.owner, due_day: x.dueDay, due_date: r.dueDates.get(x.id), status: x.status });
  return {
    as_of: r.asOf, business_day_of_close: r.closeDay,
    summary: { tasks: r.tasks.length, done: r.tasks.filter((x) => x.status === 'done').length, findings: r.findings.length },
    findings: r.findings.map(findingJson),
    blocking: { signoff: b.signoff.id, clear: b.clear, blockers: b.blockers.map((x) => x.id), ready: b.ready.map((x) => x.id), chain: b.chain.map(t), circular: b.cyclic, missing_dependencies: b.missing, in_words: blockingText(r) },
    tasks: r.tasks.map(t),
  };
}

export function healthReport(r: HealthResult): Record<string, unknown> {
  return {
    process: r.process, answered_by: r.answeredBy, score: r.score, max_score: r.max, no_count: r.noCount, sometimes_count: r.sometimesCount, flagged: r.flagged, flag_at: FLAG_AT,
    findings: r.findings.map(findingJson),
    questions: r.items.map((i) => ({ id: i.question.id, text: i.question.text, answer: i.answer, points: i.points, ...(i.answer === 'no' ? { means: i.question.meansIfNo, next_step: i.question.nextStep } : {}) })),
  };
}
