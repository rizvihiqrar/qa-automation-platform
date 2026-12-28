// The console output: one block per query, a table when it found something.
import type { Cell } from './csv.ts';
import type { QueryResult } from './runner.ts';

const MAX_CELL = 38;

const show = (v: Cell | undefined): string => {
  const text = v === null || v === undefined ? '' : v instanceof Uint8Array ? '(binary)' : String(v);
  const flat = text.replace(/\s+/g, ' ');
  return flat.length > MAX_CELL ? `${flat.slice(0, MAX_CELL - 3)}...` : flat;
};

export function formatTable(columns: readonly string[], rows: ReadonlyArray<Record<string, Cell>>): string {
  const cells = rows.map((r) => columns.map((c) => show(r[c])));
  const widths = columns.map((c, i) => Math.max(c.length, ...cells.map((r) => (r[i] as string).length)));
  const line = (parts: string[]): string => parts.map((p, i) => p.padEnd(widths[i] as number)).join('  ').trimEnd();
  return [line([...columns]), line(widths.map((w) => '-'.repeat(w))), ...cells.map(line)].join('\n');
}

export function problemCount(results: QueryResult[]): number {
  return results.filter((r) => r.kind === 'problem').reduce((n, r) => n + r.rows.length, 0);
}

export function formatReport(results: QueryResult[]): string {
  const out: string[] = [];
  for (const r of results) {
    if (r.kind === 'summary') {
      out.push(`${r.title}: ${r.rows.length} ${r.rows.length === 1 ? 'row' : 'rows'} (summary, see ${r.name}.csv)`, '');
    } else if (r.rows.length === 0) {
      out.push(`${r.title}: none found`, '');
    } else {
      out.push(`${r.title}: ${r.rows.length} found. ${r.finds}`, formatTable(r.columns.slice(1), r.rows), '');
    }
  }
  const problems = results.filter((r) => r.kind === 'problem');
  const withRows = problems.filter((r) => r.rows.length > 0);
  out.push(`Ran ${results.length} ${results.length === 1 ? 'query' : 'queries'}: ${problemCount(results)} problems in ${withRows.length} of ${problems.length} problem checks.`);
  for (const r of withRows) out.push(`  ${r.name}: ${r.rows.length}`);
  return out.join('\n');
}
