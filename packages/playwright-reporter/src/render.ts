import type { Analysis } from './analyze.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ms = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${n} ms`);
const WORDS = { pass: 'Pass', flaky: 'Pass with flaky tests', fail: 'Fail' } as const;

export function renderHtml(a: Analysis, title = 'Playwright Run Report'): string {
  const t = a.totals;
  const failures = a.failures
    .map(
      (g) => `<section class="card"><h3>${esc(g.example)}</h3><p>${g.count} ${g.count === 1 ? 'test' : 'tests'} with this cause. ${esc(g.hint)}</p><ul>${g.tests.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`,
    )
    .join('');
  const flaky = a.flaky
    .map((f) => `<tr><td>${esc(f.id)}</td><td>${esc(f.signature)}</td><td>Flaky in ${f.flakyRuns} of ${f.runsSeen} ${f.runsSeen === 1 ? 'run' : 'runs'}</td></tr>`)
    .join('');
  const slow = a.slowest.map((s) => `<tr><td>${esc(s.id)}</td><td>${ms(s.duration)}</td><td>${s.slow ? 'Slow' : 'Fine'}</td></tr>`).join('');
  const trend = a.trend
    ? `<p>Since the run at ${esc(a.trend.previousAt)}: ${a.trend.failedDelta === 0 ? 'the same number of failures' : `${a.trend.failedDelta > 0 ? '+' : ''}${a.trend.failedDelta} failures`}, run time ${a.trend.durationPercent > 0 ? '+' : ''}${a.trend.durationPercent}%. Newly failing: ${a.trend.newlyFailing.length ? a.trend.newlyFailing.map(esc).join(', ') : 'none'}. Fixed: ${a.trend.fixed.length ? a.trend.fixed.map(esc).join(', ') : 'none'}.</p>`
    : '<p>This is the first run in the history, so there is nothing to compare with.</p>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark;--bg:#fff;--fg:#1a1a1a;--line:#d6d6d6;--ok:#146c2e;--warn:#8a5a00;--bad:#b3261e}@media(prefers-color-scheme:dark){:root{--bg:#161616;--fg:#eee;--line:#3a3a3a;--ok:#6fdc8c;--warn:#f0b84a;--bad:#ff8a80}}
body{font-family:Roboto,system-ui,sans-serif;background:var(--bg);color:var(--fg);margin:0 auto;max-width:56rem;padding:1.5rem}h1{margin:0 0 .5rem}.v{font-size:1.25rem;font-weight:700}.v.pass{color:var(--ok)}.v.flaky{color:var(--warn)}.v.fail{color:var(--bad)}
.tot{display:flex;flex-wrap:wrap;gap:.5rem;margin:1rem 0}.tot div{border:1px solid var(--line);border-radius:6px;padding:.5rem .75rem}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:.4rem;text-align:left}.card{border:1px solid var(--line);border-radius:6px;padding:.5rem 1rem;margin:.5rem 0}</style></head><body>
<h1>${esc(title)}</h1><p class="v ${a.verdict}" role="status">Verdict: ${WORDS[a.verdict]}</p>${a.incomplete ? `<p>The run ended with status ${esc(a.incomplete)} before every test finished, so it is counted as a fail even though no test failed.</p>` : ''}
<div class="tot"><div>Total ${t.total}</div><div>Passed ${t.passed}</div><div>Failed ${t.failed}</div><div>Flaky ${t.flaky}</div><div>Skipped ${t.skipped}</div><div>Time ${ms(t.durationMs)}</div></div>
<h2>Failures By Cause</h2>${failures || '<p>No failures.</p>'}
<h2>Passed Only On A Retry</h2>${flaky ? `<table><thead><tr><th>Test</th><th>First failure</th><th>History</th></tr></thead><tbody>${flaky}</tbody></table>` : '<p>No flaky tests.</p>'}
<h2>Slowest Tests</h2><table><thead><tr><th>Test</th><th>Time</th><th>Speed</th></tr></thead><tbody>${slow}</tbody></table>
<h2>Since The Last Run</h2>${trend}</body></html>`;
}
