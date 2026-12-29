import { firstLine, hintFor, signatureOf } from './signature.ts';

export type Attempt = { status: string; duration: number; error?: string };
export type TestRecord = {
  id: string;
  title: string;
  file: string;
  project: string;
  outcome: 'passed' | 'failed' | 'flaky' | 'skipped';
  duration: number; // the total of every attempt, in milliseconds
  attempts: Attempt[];
};
export type HistoryEntry = { at: string; total: number; failed: number; flaky: number; durationMs: number; tests: Record<string, string> };
export type Options = { slowMs?: number; slowest?: number; keepRuns?: number; runStatus?: string };

export type FailureGroup = { signature: string; example: string; hint: string; count: number; tests: string[] };
export type FlakyTest = { id: string; signature: string; hint: string; failedAttempts: number; flakyRuns: number; runsSeen: number };
export type Trend = {
  previousAt: string;
  failedDelta: number;
  durationPercent: number;
  newlyFailing: string[];
  fixed: string[];
};
export type Analysis = {
  totals: { total: number; passed: number; failed: number; flaky: number; skipped: number; durationMs: number };
  verdict: 'pass' | 'flaky' | 'fail';
  failures: FailureGroup[];
  flaky: FlakyTest[];
  slowest: Array<{ id: string; duration: number; slow: boolean }>;
  trend: Trend | null;
  incomplete: string | null; // the status of a run that ended before its tests finished, otherwise null
};

const lastError = (t: TestRecord): string => {
  for (let i = t.attempts.length - 1; i >= 0; i--) {
    const e = t.attempts[i]!.error;
    if (e) return e;
  }
  return '';
};
const firstError = (t: TestRecord): string => t.attempts.find((a) => a.error)?.error ?? '';

export function analyze(tests: TestRecord[], history: HistoryEntry[] = [], options: Options = {}): Analysis {
  const slowMs = options.slowMs ?? 1000;
  const sorted = [...tests].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const count = (o: TestRecord['outcome']) => sorted.filter((t) => t.outcome === o).length;
  const totals = {
    total: sorted.length,
    passed: count('passed'),
    failed: count('failed'),
    flaky: count('flaky'),
    skipped: count('skipped'),
    durationMs: sorted.reduce((s, t) => s + t.duration, 0),
  };

  const groups = new Map<string, FailureGroup>();
  for (const t of sorted.filter((x) => x.outcome === 'failed')) {
    const message = lastError(t);
    const signature = signatureOf(message) || 'no error message';
    const g = groups.get(signature) ?? { signature, example: firstLine(message).replace(/^Error:\s*/, '') || 'no error message', hint: hintFor(message), count: 0, tests: [] };
    g.count++;
    g.tests.push(t.id);
    groups.set(signature, g);
  }
  const failures = [...groups.values()].sort((a, b) => b.count - a.count || (a.signature < b.signature ? -1 : 1));

  const flaky: FlakyTest[] = sorted
    .filter((t) => t.outcome === 'flaky')
    .map((t) => {
      const message = firstError(t);
      const seen = history.filter((h) => t.id in h.tests);
      return {
        id: t.id,
        signature: signatureOf(message) || 'no error message',
        hint: hintFor(message),
        failedAttempts: t.attempts.filter((a) => a.error).length,
        flakyRuns: seen.filter((h) => h.tests[t.id] === 'flaky').length + 1,
        runsSeen: seen.length + 1,
      };
    });

  const slowest = [...sorted]
    .filter((t) => t.outcome !== 'skipped')
    .sort((a, b) => b.duration - a.duration || (a.id < b.id ? -1 : 1))
    .slice(0, options.slowest ?? 5)
    .map((t) => ({ id: t.id, duration: t.duration, slow: t.duration > slowMs }));

  let trend: Trend | null = null;
  const prev = history[history.length - 1];
  if (prev) {
    const now: Record<string, string> = Object.fromEntries(sorted.map((t) => [t.id, t.outcome]));
    trend = {
      previousAt: prev.at,
      failedDelta: totals.failed - prev.failed,
      durationPercent: prev.durationMs === 0 ? 0 : Math.round(((totals.durationMs - prev.durationMs) / prev.durationMs) * 100),
      newlyFailing: Object.keys(now).filter((id) => now[id] === 'failed' && prev.tests[id] !== 'failed'),
      fixed: Object.keys(now).filter((id) => now[id] !== 'failed' && prev.tests[id] === 'failed'),
    };
  }

  // A run that ended badly (a setup error, a global timeout, an interrupt) can have no failed test.
  const incomplete = options.runStatus && options.runStatus !== 'passed' && totals.failed === 0 && totals.flaky === 0 ? options.runStatus : null;
  const verdict = totals.failed > 0 || incomplete ? 'fail' : totals.flaky > 0 ? 'flaky' : 'pass';
  return { totals, verdict, failures, flaky, slowest, trend, incomplete };
}

export function nextHistory(history: HistoryEntry[], tests: TestRecord[], at: string, keepRuns = 20): HistoryEntry[] {
  const a = analyze(tests);
  const entry: HistoryEntry = {
    at,
    total: a.totals.total,
    failed: a.totals.failed,
    flaky: a.totals.flaky,
    durationMs: a.totals.durationMs,
    tests: Object.fromEntries(tests.map((t) => [t.id, t.outcome])),
  };
  return [...history, entry].slice(-keepRuns);
}
