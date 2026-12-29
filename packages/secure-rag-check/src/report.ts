import type { Bug } from './rag.ts';
import { runMatrix, type Finding } from './check.ts';
import { DOCS, QUESTIONS, USERS, answer, readable } from './rag.ts';

export const BUGS: Exclude<Bug, 'none'>[] = ['no-filter', 'filter-after-ranking', 'prefix-match', 'deny-ignored', 'answer-from-hidden'];
export type BugResult = { bug: Bug; rules: string[]; findings: number };

export function mutants(): BugResult[] {
  return BUGS.map((bug) => {
    const m = runMatrix(bug);
    return { bug, rules: [...new Set(m.findings.map((f: Finding) => f.rule))].sort(), findings: m.findings.length };
  });
}

const esc = (s: string): string => s.replace(/[\\|`*_<>&]/g, (c) => `\\${c}`);

export function renderReport(): string {
  const m = runMatrix();
  const out: string[] = ['# Secure RAG Report', '', `${m.cells} user and question pairs: ${m.answered} answered, ${m.refusals} refused, ${m.findings.length} problems.`, '', '## Who May Open What', '', `| User | Groups | Documents they can open |`, '|---|---|---|'];
  for (const u of USERS) out.push(`| ${esc(u.name)} | ${u.groups.join(', ')} | ${[...readable(u)].join(', ')} |`);
  out.push('', '## Answers', '', `| Question | ${USERS.map((u) => u.id).join(' | ')} |`, `|---|${USERS.map(() => '---').join('|')}|`);
  for (const q of QUESTIONS) out.push(`| ${q.id}: ${esc(q.question)} | ${USERS.map((u) => { const a = answer(q.question, u); return a.refused ? 'refused' : a.cites.join(' '); }).join(' | ')} |`);
  out.push('', '## Seeded Mistakes', '', '| Mistake | Problems found | Rules that fired |', '|---|---|---|');
  for (const b of mutants()) out.push(`| ${b.bug} | ${b.findings} | ${b.rules.length ? b.rules.join(', ') : '**not caught**'} |`);
  out.push('', `Documents: ${DOCS.length}.`);
  return out.join('\n') + '\n';
}
