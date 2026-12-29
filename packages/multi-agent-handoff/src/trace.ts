import type { Run } from './orchestrator.ts';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// One self-contained page: the request, each hand-off in order, and the combined result with who wrote each line.
export function tracePage(run: Run): string {
  const rows = run.steps.map((s) => `<tr class="${s.status}"><td>${s.n}</td><td>${esc(s.agent)} (${esc(s.role)})</td><td>${esc(s.read.join(', ') || 'none')}</td><td>${esc(s.wrote ?? 'none')}</td><td><span class="pill ${s.status}">${s.status === 'ok' ? '&#10003;' : '&#10007;'} ${esc(s.status)}</span></td><td>${esc(s.note)}</td></tr>`).join('\n');
  const result = run.result ? `<ul>${run.result.map((r) => `<li><b>${esc(r.field)}</b> (from ${esc(r.by)}): ${esc(r.summary)}</li>`).join('')}</ul>` : `<p>No combined result: the run ${esc(run.status)}.${run.error ? ` ${esc(run.error)}` : ''}</p>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hand-off trace</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#0f172a;--line:#cbd5e1;--ok:#14532d;--okbg:#dcfce7;--bad:#7f1d1d;--badbg:#fee2e2}
@media(prefers-color-scheme:dark){:root{--bg:#0f172a;--fg:#f1f5f9;--line:#334155;--ok:#bbf7d0;--okbg:#14532d;--bad:#fecaca;--badbg:#7f1d1d}}
body{font-family:Roboto,Segoe UI,Helvetica,Arial,sans-serif;margin:2rem auto;max-width:64rem;padding:0 1rem;background:var(--bg);color:var(--fg);line-height:1.5}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid var(--line);padding:.5rem;text-align:left;vertical-align:top}
.pill{border-radius:999px;padding:.1rem .6rem;white-space:nowrap}.pill.ok{background:var(--okbg);color:var(--ok)}.pill.blocked,.pill.failed{background:var(--badbg);color:var(--bad)}
</style></head><body>
<h1>Hand-off trace</h1>
<p>AI-drafted page. The roles are plain stand-ins on made-up data; nothing was sent anywhere.</p>
<p><b>Request:</b> ${esc(run.request)}</p>
<table><thead><tr><th>Step</th><th>Role</th><th>Read</th><th>Wrote</th><th>Status</th><th>What happened</th></tr></thead><tbody>
${rows}
</tbody></table>
<h2>Combined Result</h2>
${result}
</body></html>
`;
}
