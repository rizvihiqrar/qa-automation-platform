import type { CapturedRun, CapturedStep } from './capture.ts';

export interface ReportMeta {
  /** What was tested, in a few words. */
  subject: string;
  /** Release or build label. */
  release: string;
  /** Browser name and version. */
  browser: string;
  /** Passed in, so the same input always makes the same file. */
  generatedAt: string;
}

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** File-name-safe form of a step title: lower case, words joined by single hyphens, at most 40 characters. */
export function slug(title: string): string {
  const s = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return s || 'step';
}

export const stepFile = (run: CapturedRun, step: CapturedStep): string => `steps/${slug(run.id)}/${String(step.n).padStart(2, '0')}-${slug(step.title)}.png`;

const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const LABEL: Record<CapturedStep['status'], string> = { passed: '✔ Passed', failed: '✖ Failed', 'not-run': '– Not run' };

export function renderEvidenceHtml(runs: CapturedRun[], meta: ReportMeta): string {
  const failed = runs.filter((r) => r.status === 'failed').length;
  const verdict = failed === 0 ? `✔ All ${runs.length} scenarios passed` : `✖ ${failed} of ${runs.length} scenarios failed`;
  const rows = runs.map((r) => `<tr><td><a href="#${esc(slug(r.id))}">${esc(r.title)}</a></td><td>${r.status === 'passed' ? '✔ Passed' : '✖ Failed'}</td><td>${r.steps.filter((s) => s.status === 'passed').length} of ${r.steps.length} steps</td></tr>`).join('\n');
  const sections = runs.map((r) => {
    const steps = r.steps.map((s) => {
      const img = s.png ? `<img alt="Screenshot after step ${s.n}: ${esc(s.title)}" src="data:image/png;base64,${b64(s.png)}">` : '<p class="none">No screenshot: an earlier step failed.</p>';
      const err = s.error ? `<p class="err">${esc(s.error)}</p>` : '';
      return `<figure class="${s.status}"><figcaption><strong>Step ${s.n}. ${esc(s.title)}</strong> <span class="tag">${LABEL[s.status]}</span>${err}</figcaption>${img}</figure>`;
    }).join('\n');
    return `<section id="${esc(slug(r.id))}"><h2>${esc(r.title)} <span class="tag">${r.status === 'passed' ? '✔ Passed' : '✖ Failed'}</span></h2>\n${steps}</section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Test Evidence: ${esc(meta.subject)} ${esc(meta.release)}</title>
<style>
  :root { color-scheme: light dark; --bg: #f8fafc; --fg: #0f172a; --line: #94a3b8; --bad: #991b1b; --good: #166534; }
  @media (prefers-color-scheme: dark) { :root { --bg: #0f172a; --fg: #f1f5f9; --line: #64748b; --bad: #fca5a5; --good: #86efac; } }
  body { font: 16px/1.5 Roboto, Arial, sans-serif; margin: 0 auto; padding: 24px; max-width: 960px; background: var(--bg); color: var(--fg); }
  table { border-collapse: collapse; width: 100%; } td, th { border: 1px solid var(--line); padding: 8px; text-align: left; }
  figure { margin: 16px 0; border: 1px solid var(--line); border-radius: 8px; padding: 12px; } figure.failed { border-width: 3px; border-style: double; }
  img { max-width: 100%; height: auto; border: 1px solid var(--line); } .tag { font-weight: 700; } .err { color: var(--bad); margin: 4px 0; } .none { font-style: italic; }
  .verdict { font-size: 22px; font-weight: 700; } a { color: inherit; }
</style></head><body>
<h1>Test Evidence: ${esc(meta.subject)}</h1>
<p>Release ${esc(meta.release)} · ${esc(meta.browser)} · made ${esc(meta.generatedAt)}</p>
<p class="verdict" role="status">${verdict}</p>
<table><thead><tr><th>Scenario</th><th>Result</th><th>Steps</th></tr></thead><tbody>
${rows}
</tbody></table>
${sections}
<p>Made by evidence-pack. The file manifest.json next to this report lists the SHA-256 of every file in the pack.</p>
</body></html>
`;
}
