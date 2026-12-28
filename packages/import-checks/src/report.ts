// The Row, Data and Problem table for the console and the JSON report.
import { RULES, type RuleName } from './messages.ts';
import type { Problem, Result } from './validate.ts';

export const DATA_WIDTH = 30;
export const DEFAULT_MAX_ERRORS = 200;

/** What shows in the Data column: control characters become spaces, long values end in an ellipsis, blank is (empty). */
export function showData(value: string): string {
  const flat = value.replace(/[\u0000-\u001f\u007f]/g, ' ');
  if (flat.trim() === '') return '(empty)';
  return flat.length > DATA_WIDTH ? `${flat.slice(0, DATA_WIDTH - 1)}\u2026` : flat;
}

export interface Summary {
  rows: number;
  errors: number;
  byRule: Record<string, number>;
}

export function summarize(result: Result): Summary {
  const counts = new Map<RuleName, number>();
  for (const e of result.errors) counts.set(e.rule, (counts.get(e.rule) ?? 0) + 1);
  const byRule = Object.fromEntries(RULES.filter((r) => counts.has(r)).map((r) => [r, counts.get(r) as number]));
  return { rows: result.rows, errors: result.errors.length, byRule };
}

export function formatTable(result: Result, specName: string, maxErrors = DEFAULT_MAX_ERRORS): string {
  const shown = result.errors.slice(0, maxErrors);
  const lines: string[] = [];
  if (shown.length) {
    const table = shown.map((e) => [String(e.row), showData(e.value), e.problem]);
    const head = ['Row', 'Data', 'Problem'];
    const w = [0, 1].map((i) => Math.max(head[i]?.length ?? 0, ...table.map((r) => (r[i] as string).length)));
    const pad = (cells: string[]): string => `${cells[0]?.padEnd(w[0] as number)}  ${cells[1]?.padEnd(w[1] as number)}  ${cells[2]}`;
    lines.push(pad(head), pad(['-'.repeat(w[0] as number), '-'.repeat(w[1] as number), '-------']), ...table.map(pad), '');
  }
  const s = summarize(result);
  lines.push(`Checked ${s.rows} row${s.rows === 1 ? '' : 's'} against "${specName}": ${s.errors} problem${s.errors === 1 ? '' : 's'}.`);
  for (const [rule, n] of Object.entries(s.byRule)) lines.push(`  ${rule}: ${n}`);
  if (result.errors.length > shown.length) {
    lines.push(`Showing the first ${shown.length} of ${result.errors.length} problems; ${result.errors.length - shown.length} hidden. Use --max-errors to see more.`);
  }
  return lines.join('\n');
}

export interface JsonReport {
  file: string;
  spec: string;
  rows: number;
  errors: Array<Pick<Problem, 'row' | 'column' | 'value' | 'rule' | 'problem'>>;
  summary: Summary;
}

export function toJson(result: Result, file: string, specName: string): JsonReport {
  return {
    file,
    spec: specName,
    rows: result.rows,
    errors: result.errors.map((e) => ({ row: e.row, column: e.column, value: e.value, rule: e.rule, problem: e.problem })),
    summary: summarize(result),
  };
}
