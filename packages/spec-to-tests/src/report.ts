import type { GateResult } from './gate.ts';

const cell = (s: string): string => s.replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|').trim();

// The released test plan: only written when every case has a decision.
export function renderPlan(g: GateResult): string {
  const approved = g.rows.filter((r) => r.status === 'approved');
  const lines = ['# Approved Test Plan', '', `${approved.length} of ${g.rows.length} drafted cases were approved by a named person. Each case lists who approved it and when.`, ''];
  if (g.questions.length) {
    lines.push('## Questions For The Spec Owner', '');
    for (const q of g.questions) lines.push(`- ${q.requirement}: ${q.rejected.length} ${q.rejected.length === 1 ? 'case' : 'cases'} rejected by ${q.by.map(cell).join(', ')}. ${q.notes.map(cell).join(' ')}`);
    lines.push('');
  }
  lines.push('## Decisions', '', '| Case | Requirement | Kind | Decision | By | When |', '|---|---|---|---|---|---|');
  for (const r of g.rows) lines.push(`| ${r.test.id} | ${r.test.requirement} | ${r.test.kind} | ${r.status} | ${cell(r.by ?? '')} | ${cell(r.at ?? '')} |`);
  lines.push('', '## Approved Cases', '');
  for (const r of approved) lines.push(`### ${r.test.id}: ${cell(r.test.title)}`, '', ...r.test.steps.map((s, i) => `${i + 1}. ${cell(s)}`), '', `Expected: ${cell(r.test.expected)}`, `Approved by ${cell(r.by ?? '')} at ${cell(r.at ?? '')}.`, '');
  return lines.join('\n');
}

export function renderBlocked(g: GateResult): string {
  if (g.rows.length === 0) return 'Blocked: there are no drafted cases, so there is nothing to release.\n';
  return `Blocked: ${g.undecided.length} of ${g.rows.length} drafted cases have no decision yet (${g.undecided.join(', ')}). Nothing is released until every case is approved or rejected by a named person.\n`;
}
