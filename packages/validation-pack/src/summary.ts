// The summary report: what was tested, on what, with what result, and the one-line conclusion. Markdown for the file, HTML for the page.
import type { Execution, Finding, Row, RequirementsDoc } from './trace.ts';
import { conclusion } from './trace.ts';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const mark = (r: string): string => (r === 'pass' ? '✓ pass' : r === 'fail' ? '✗ fail' : r === 'not run' ? '○ not run' : '○ not tested');
const cellMd = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function renderMarkdown(doc: RequirementsDoc, rows: readonly Row[], execution: Execution, findings: readonly Finding[]): string {
  const verdict = conclusion(findings);
  const steps = execution.scripts.flatMap((s) => s.steps);
  const lines = [
    `# Qualification summary: ${doc.system}`,
    '',
    'AI-drafted report. Every result below was recorded by the run itself; a person must read it and sign it before it counts as a record.',
    '',
    `**Conclusion: ${verdict}.** ${rows.filter((r) => r.result === 'pass').length} of ${rows.length} requirements pass; ${steps.filter((s) => s.ok).length} of ${steps.length} steps pass.`,
    '',
    '## What Was Tested',
    '',
    `- System: ${doc.system}, version ${doc.version}`,
    `- Interface: ${execution.api}`,
    `- Run: ${execution.started_at} to ${execution.finished_at}, on Node ${execution.node}`,
    `- Seeded fault for this run: ${execution.defect ?? 'none'}`,
    '',
    '## Traceability',
    '',
    '| Requirement | Risk | Scripts | Steps | Refusal checks | Result |',
    '| --- | --- | --- | ---: | ---: | --- |',
    ...rows.map((r) => `| ${r.id}: ${cellMd(r.text)} | ${r.risk} | ${r.scripts.join(', ') || 'none'} | ${r.steps} | ${r.negatives} | ${mark(r.result)} |`),
    '',
    '## Scripts',
    '',
    ...execution.scripts.flatMap((s) => [`### ${s.id} (${s.phase}): ${s.title} — ${s.ok ? '✓ pass' : '✗ fail'}`, '', ...s.steps.map((st) => `${st.n}. ${st.ok ? '✓' : '✗'} ${cellMd(st.text)}. Expected: ${cellMd(st.expected)}. Actual: ${cellMd(st.actual)}.`), '']),
    '## Deviations',
    '',
    ...(findings.length ? findings.map((f) => `- ${f.message}`) : ['None.']),
    '',
    '## Sign-off',
    '',
    'Prepared by (name, date):',
    '',
    'Reviewed by (name, date):',
    '',
    'Approved by (name, date):',
    '',
  ];
  return lines.join('\n');
}

export function renderHtml(doc: RequirementsDoc, rows: readonly Row[], execution: Execution, findings: readonly Finding[]): string {
  const verdict = conclusion(findings);
  const ok = verdict === 'Qualified';
  const steps = execution.scripts.flatMap((s) => s.steps);
  const pill = (r: string) => `<span class="pill ${r === 'pass' ? 'p-ok' : 'p-bad'}">${esc(mark(r))}</span>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Qualification summary: ${esc(doc.system)}</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#0f172a;--mute:#475569;--line:#cbd5e1;--ok:#14532d;--okbg:#dcfce7;--bad:#7f1d1d;--badbg:#fee2e2}
@media(prefers-color-scheme:dark){:root{--bg:#0f172a;--fg:#f1f5f9;--mute:#cbd5e1;--line:#334155;--ok:#bbf7d0;--okbg:#14532d;--bad:#fecaca;--badbg:#7f1d1d}}
body{font-family:Roboto,Segoe UI,Helvetica,Arial,sans-serif;margin:2rem auto;max-width:72rem;padding:0 1rem;background:var(--bg);color:var(--fg);line-height:1.5}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid var(--line);padding:.5rem;text-align:left;vertical-align:top}.n{text-align:right}
.pill{display:inline-block;border-radius:999px;padding:.1rem .6rem;font-weight:500;white-space:nowrap}.p-ok{background:var(--okbg);color:var(--ok)}.p-bad{background:var(--badbg);color:var(--bad)}
.banner{padding:.75rem 1rem;border-radius:8px;font-weight:500}.banner.p-ok{background:var(--okbg);color:var(--ok)}.banner.p-bad{background:var(--badbg);color:var(--bad)}
.mute{color:var(--mute)}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style></head><body>
<h1>Qualification summary: ${esc(doc.system)}</h1>
<p class="mute">AI-drafted report. Every result below was recorded by the run itself; a person must read it and sign it before it counts as a record.</p>
<div class="banner ${ok ? 'p-ok' : 'p-bad'}" role="status">${ok ? '&#10003; ' : '&#10007; '}${esc(verdict)}: ${rows.filter((r) => r.result === 'pass').length} of ${rows.length} requirements pass, ${steps.filter((s) => s.ok).length} of ${steps.length} steps pass</div>
<p>System ${esc(doc.system)}, version ${esc(doc.version)}. Interface ${esc(execution.api)}. Run ${esc(execution.started_at)} to ${esc(execution.finished_at)} on Node ${esc(execution.node)}. Seeded fault: ${esc(execution.defect ?? 'none')}.</p>
<h2>Traceability</h2>
<table><thead><tr><th>Requirement</th><th>Risk</th><th>Scripts</th><th class="n">Steps</th><th class="n">Refusal checks</th><th>Result</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${esc(r.id)}: ${esc(r.text)}</td><td>${esc(r.risk)}</td><td>${esc(r.scripts.join(', ') || 'none')}</td><td class="n">${r.steps}</td><td class="n">${r.negatives}</td><td>${pill(r.result)}</td></tr>`).join('\n')}
</tbody></table>
<h2>Scripts</h2>
${execution.scripts.map((s) => `<h3>${esc(s.id)} (${esc(s.phase)}): ${esc(s.title)} ${pill(s.ok ? 'pass' : 'fail')}</h3>
<ol>${s.steps.map((st) => `<li>${st.ok ? '&#10003;' : '&#10007;'} ${esc(st.text)}. Expected: ${esc(st.expected)}. Actual: ${esc(st.actual)}.</li>`).join('')}</ol>`).join('\n')}
<h2>Deviations</h2>
${findings.length ? `<ul>${findings.map((f) => `<li>${esc(f.message)}</li>`).join('')}</ul>` : '<p>None.</p>'}
<h2>Sign-off</h2>
<p>Prepared by (name, date):</p><p>Reviewed by (name, date):</p><p>Approved by (name, date):</p>
</body></html>
`;
}
