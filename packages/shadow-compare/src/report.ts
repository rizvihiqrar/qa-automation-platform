// The console table and the JSON report.
import type { Result } from './replay.ts';

const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const plain = (s: string): string => s.replace(/[\u0000-\u001f]/g, ' ');

export const COLUMNS = ['Request', 'Where', 'Old', 'New', 'Note'];
const WIDTHS = [34, 26, 40, 40, 80];

export function formatTable(result: Result): string {
  const lines: string[] = [];
  if (result.differences.length > 0) {
    const rows = result.differences.map((d) => [d.request, d.where, d.old, d.new, d.note].map((c, i) => cut(plain(c), WIDTHS[i] as number)));
    const width = COLUMNS.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] as string).length)));
    const line = (cells: string[]): string => cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(width[i] as number))).join('  ').trimEnd();
    lines.push(line(COLUMNS), line(width.map((w) => '-'.repeat(w))), ...rows.map(line), '');
  }
  lines.push(`Compared ${result.compared} of ${result.total} requests: ${result.identical} identical, ${result.different} different.`);
  if (result.compared === 0) lines.push('NOTHING WAS COMPARED: no request was sent, so this run proves nothing. Exit code 1.');
  else if (result.differences.length === 0) lines.push('No differences beyond the rules.');
  if (result.sampledOut > 0) lines.push(`Sampling left out ${result.sampledOut} requests.`);
  for (const s of result.skipped) lines.push(`Skipped ${cut(plain(s.request), 80)}: ${cut(plain(s.reason), 80)}.`);
  lines.push(`Differences: ${result.differences.length}. Noise ignored: ${result.noise}.`);
  for (const [kind, n] of Object.entries(result.byKind)) lines.push(`  ${kind}: ${n}`);
  return lines.join('\n');
}

export function toJson(result: Result, oldBase: string, newBase: string): unknown {
  return {
    old: oldBase,
    new: newBase,
    summary: {
      requests: result.total,
      compared: result.compared,
      identical: result.identical,
      different: result.different,
      differences: result.differences.length,
      noiseIgnored: result.noise,
      sampledOut: result.sampledOut,
      skipped: result.skipped.length,
      byKind: result.byKind,
    },
    skipped: result.skipped,
    differences: result.differences.map((d) => ({ request: d.request, method: d.method, path: d.path, where: d.where, kind: d.kind, old: d.old, new: d.new, note: d.note })),
  };
}
