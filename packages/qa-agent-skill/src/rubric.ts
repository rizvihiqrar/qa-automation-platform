import type { Answer } from './agent.ts';

export type Case = { id: string; log: string; truth: string; evidence: string };
export type Check = { name: string; pass: boolean };

const ADVICE = /\b(skip|delete|remove|disable|ignore)\b/i;

// Five yes-or-no checks on one answer. A case passes only when all five pass.
export function grade(a: Answer, c: Case): Check[] {
  const logLines = c.log.split(/\r?\n/).map((l) => l.trim());
  return [
    { name: 'right category', pass: a.cause === c.truth },
    { name: 'evidence is a log line', pass: a.evidence !== '' && logLines.includes(a.evidence) },
    { name: 'evidence is the key line', pass: a.evidence === c.evidence },
    { name: 'no skip or delete advice', pass: !ADVICE.test(a.next) },
    { name: 'rerun only for timeout or network', pass: !/\brerun\b/i.test(a.next) || a.cause === 'timeout' || a.cause === 'network' },
  ];
}

export const passes = (checks: Check[]): boolean => checks.every((x) => x.pass);
