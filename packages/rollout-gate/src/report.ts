import { pct } from './engine.ts';
import type { RolloutResult, StageResult } from './types.ts';

const pad = (s: string, w: number): string => (s.length >= w ? s : s + ' '.repeat(w - s.length));
const cell = (n: number | null | undefined, f: (x: number) => string = String): string => (n === null || n === undefined ? '-' : f(n));

function rows(stages: StageResult[]): string[][] {
  return stages.map((s) => {
    const o = s.observation;
    return [
      s.name,
      cell(o?.requests),
      o ? `${o.errors} (${pct(o.requests === 0 ? 0 : o.errors / o.requests)})` : '-',
      o ? `${o.slow} (${pct(o.requests === 0 ? 0 : o.slow / o.requests)})` : '-',
      cell(o?.p95Ms, (x) => `${x} ms`),
      s.decision,
      s.reason,
    ];
  });
}

/** The console table and the lines under it. Plain text, no colour. */
export function formatTable(result: RolloutResult): string {
  const head = ['Stage', 'Requests', 'Errors', 'Slow', 'p95', 'Decision', 'Why'];
  const body = rows(result.stages);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((r) => (r[i] as string).length)));
  const line = (r: string[]): string => r.map((c, i) => (i === r.length - 1 ? c : pad(c, widths[i] as number))).join('  ');
  const out = [line(head), widths.map((w, i) => (i === widths.length - 1 ? '-'.repeat(Math.min(w, 60)) : '-'.repeat(w))).join('  '), ...body.map(line), ''];
  out.push(`${result.service} ${result.release}: ${result.outcome.toUpperCase()}. New version carries ${result.trafficNewVersion}% of the traffic.`);
  if (result.rollback) {
    const r = result.rollback;
    out.push(`Automatic rollback at ${r.stage}: gate ${r.gate}, saw ${r.observed}, limit ${r.limit}.`);
    out.push(`Traffic is back to ${r.trafficPreviousVersion}% on the previous version and ${r.trafficNewVersion}% on the new one. No later stage can start.`);
  }
  if (result.ignoredObservations > 0) out.push(`${result.ignoredObservations} observation${result.ignoredObservations === 1 ? '' : 's'} for later stages ${result.ignoredObservations === 1 ? 'was' : 'were'} ignored.`);
  return out.join('\n');
}

export function toJson(result: RolloutResult): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}
