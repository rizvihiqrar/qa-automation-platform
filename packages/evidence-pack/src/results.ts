import type { CapturedRun } from './capture.ts';

// The results file has the shape of the Playwright JSON reporter, so the Release Gate (and anything
// else that reads that reporter) can use it without an adapter: stats.expected / unexpected / flaky / skipped.

export interface PlaywrightLikeReport {
  stats: { expected: number; unexpected: number; flaky: number; skipped: number };
  errors: never[];
  suites: { title: string; specs: { title: string; ok: boolean; tests: { status: 'expected' | 'unexpected'; results: { status: 'passed' | 'failed'; error?: { message: string } }[] }[] }[] }[];
}

export function toPlaywrightJson(runs: CapturedRun[], suite = 'evidence-pack'): PlaywrightLikeReport {
  const specs = runs.map((r) => {
    const ok = r.status === 'passed';
    const bad = r.steps.find((s) => s.status === 'failed');
    return {
      title: `${r.id} ${r.title}`,
      ok,
      tests: [{ status: (ok ? 'expected' : 'unexpected') as 'expected' | 'unexpected', results: [{ status: (ok ? 'passed' : 'failed') as 'passed' | 'failed', ...(bad?.error ? { error: { message: `Step ${bad.n} (${bad.title}): ${bad.error}` } } : {}) }] }],
    };
  });
  const passed = specs.filter((s) => s.ok).length;
  return { stats: { expected: passed, unexpected: specs.length - passed, flaky: 0, skipped: 0 }, errors: [], suites: [{ title: suite, specs }] };
}
