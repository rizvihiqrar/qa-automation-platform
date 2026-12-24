// The traces report published with the other test reports: one row per AI test,
// anchored by its trace ID (index.html#<trace id>), showing what Langfuse stored for
// it. Built from Langfuse's copy (src/traces.ts reads it back), not from this
// package's own data, so the page shows what the tracing actually captured.
import { sha256 } from './render.ts';
import { spanIdFor, type Observation } from './trace.ts';
import type { Expected } from './traces.ts';

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const text = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));

// The same look as the CI dashboard and the reports index (packages/ci-dashboard): the colours, Roboto, a sticky
// top bar and a 1440 px page. The font is the dashboard's copy, one folder up from reports/ (../../fonts/); without
// it (the page opened on its own) the system font is used. scripts/shell-parity.test.mjs keeps the colours in step.
const STYLE = `@font-face { font-family: "Roboto"; font-style: normal; font-weight: 100 900; font-display: swap; src: url(../../fonts/roboto.woff2) format("woff2"); }
:root { color-scheme: light; --page: #f9f9f7; --surface-1: #fcfcfb; --text-primary: #0b0b0b; --text-secondary: #52514e; --text-muted: #898781; --grid: #e1e0d9; --axis: #c3c2b7; --series-1: #2a78d6; --ring: rgba(11,11,11,0.10); --good: #0ca30c; --critical: #d03b3b; --warning: #fab219; --amber-text: #8a5a00; --link: #3d5a73; --code: #f0efea; }
@media (prefers-color-scheme: dark) { :root:where(:not([data-theme="light"])) { color-scheme: dark; --page: #0e1013; --surface-1: #15181d; --text-primary: #f0efec; --text-secondary: #c3c2b7; --text-muted: #898781; --grid: #262b33; --axis: #353b45; --series-1: #3987e5; --ring: rgba(255,255,255,0.09); --amber-text: #fab219; --link: #86b6c6; --code: #1d2128; } }
:root[data-theme="dark"] { color-scheme: dark; --page: #0e1013; --surface-1: #15181d; --text-primary: #f0efec; --text-secondary: #c3c2b7; --text-muted: #898781; --grid: #262b33; --axis: #353b45; --series-1: #3987e5; --ring: rgba(255,255,255,0.09); --amber-text: #fab219; --link: #86b6c6; --code: #1d2128; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--text-primary); font: 15px/1.5 "Roboto", system-ui, -apple-system, "Segoe UI", sans-serif; min-height: 100vh; }
a { color: var(--link); text-underline-offset: 2px; } a:hover { color: var(--text-primary); } td a, .dr-list a { text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); } td a:hover, td a:focus-visible, .dr-list a:hover, .dr-list a:focus-visible { text-decoration-color: currentColor; }
.topbar { position: sticky; top: 0; z-index: 40; background: color-mix(in srgb, var(--page) 90%, transparent); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); border-bottom: 1px solid var(--grid); }
.topbar-in { max-width: 1440px; margin: 0 auto; padding: 0 24px; min-height: 52px; display: flex; align-items: center; gap: 6px 16px; flex-wrap: wrap; }
.crumbs { display: flex; align-items: baseline; gap: 10px; font-size: 14px; color: var(--text-secondary); min-width: 0; flex-wrap: wrap; }
.crumbs strong { color: var(--text-primary); font-size: 15px; font-weight: 600; } .crumbs .sep { color: var(--axis); } .crumbs [aria-current] { color: var(--text-primary); }
.toplinks { margin-left: auto; display: flex; align-items: center; gap: 6px 16px; flex-wrap: wrap; font-size: 13px; }
.toplinks a { color: var(--text-secondary); text-decoration: none; } .toplinks a:hover, .toplinks a:focus-visible { color: var(--text-primary); text-decoration: underline; }
.theme-btn { display: inline-grid; place-items: center; width: 36px; height: 36px; border-radius: 10px; border: 1px solid var(--ring); background: var(--surface-1); color: var(--text-secondary); cursor: pointer; padding: 0; }
.theme-btn:hover { color: var(--text-primary); border-color: var(--axis); } .theme-btn:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.theme-btn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
@media (max-width: 640px) { .topbar-in { min-height: 44px; gap: 2px 12px; } .crumb-author { display: none; } .crumbs { flex: 1 1 0; } .toplinks { order: 3; flex-basis: 100%; margin-left: 0; font-size: 12.5px; gap: 4px 14px; padding-bottom: 6px; } .topbar-in > .theme-btn { margin-left: auto; width: 32px; height: 32px; } }
@media (max-width: 520px) { .topbar-in, main { padding-left: 16px; padding-right: 16px; } }
main { max-width: 1440px; margin: 0 auto; padding: 24px 24px 80px; }
h1 { font-size: 24px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 32px 0 8px; } h3 { font-size: 15px; margin: 20px 0 8px; }
p { margin: 6px 0; } .muted { color: var(--text-secondary); } p.sub { margin: -6px 0 8px; font-size: 13px; color: var(--text-muted); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 16px 0; }
.stat { background: var(--surface-1); border: 1px solid var(--ring); border-radius: 14px; padding: 12px 16px; color: var(--text-secondary); font-size: 14px; }
.stat b { display: block; font-size: 28px; line-height: 1.2; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.stat small { display: block; margin-top: 2px; font-size: 12px; color: var(--text-muted); }
.stat b.ok { color: var(--good); } .stat b.bad { color: var(--critical); }
.scroll { overflow-x: auto; border: 1px solid var(--ring); border-radius: 14px; background: var(--surface-1); }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--grid); vertical-align: top; }
tbody tr:last-child td { border-bottom: 0; }
th { color: var(--text-secondary); font-weight: 600; }
tr:target { outline: 2px solid var(--series-1); outline-offset: -2px; }
code { font: 12px ui-monospace, Consolas, monospace; background: var(--code); padding: 1px 4px; border-radius: 4px; word-break: break-all; }
details pre { white-space: pre-wrap; word-break: break-word; font: 12px ui-monospace, Consolas, monospace; background: var(--code); padding: 8px; border-radius: 6px; margin: 4px 0 0; max-width: 520px; }
.ok { color: var(--good); } .bad { color: var(--critical); font-weight: 600; } .warn { color: var(--amber-text); font-weight: 600; }
[hidden] { display: none !important; }
.tools { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 4px 0 12px; }
.tools input[type=search], .tools select { font: inherit; font-size: 14px; color: var(--text-primary); background: var(--surface-1); border: 1px solid var(--ring); border-radius: 10px; padding: 7px 10px; min-width: 0; }
.tools input[type=search] { flex: 1 1 200px; max-width: 320px; }
.tools input:focus-visible, .tools select:focus-visible, .pill:focus-visible, th button:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.pills { display: flex; flex-wrap: wrap; gap: 6px; }
.pill { font: inherit; font-size: 13px; padding: 5px 11px; border-radius: 999px; border: 1px solid var(--ring); background: var(--surface-1); color: var(--text-secondary); cursor: pointer; }
.pill[aria-pressed=true] { color: var(--text-primary); border-color: var(--series-1); background: color-mix(in srgb, var(--series-1) 14%, var(--surface-1)); }
.pill .n { margin-left: 5px; color: var(--text-muted); font-size: 12px; }
.tools .shown { color: var(--text-muted); font-size: 13px; margin-left: auto; }
/* The reason sits under the trace ID and wraps inside that column: width 0 with a minimum of 100% adds nothing to the column's natural width. */
td.trace details.why pre { width: 0; min-width: 100%; max-width: none; }
/* Amber is a measured result (the judge's verdict differed from the expected one); red is a real problem (no traced result, or a trace that does not match its test). */
tr.failed > td { background: color-mix(in srgb, var(--warning) 9%, transparent); } tr.failed > td:first-child { box-shadow: inset 3px 0 0 var(--warning); }
tr.problem > td { background: color-mix(in srgb, var(--critical) 8%, transparent); } tr.problem > td:first-child { box-shadow: inset 3px 0 0 var(--critical); }
.totop { position: fixed; right: 20px; bottom: 20px; z-index: 30; font: inherit; font-size: 13px; font-weight: 600; color: var(--text-primary); background: color-mix(in srgb, var(--surface-1) 92%, transparent); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); border: 1px solid var(--ring); border-radius: 999px; padding: 8px 14px; cursor: pointer; box-shadow: 0 2px 10px rgba(0,0,0,0.18); }
.totop:hover { border-color: var(--axis); } .totop:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.totop[hidden] { display: none; }
h1[tabindex="-1"]:focus { outline: none; }
@media (max-width: 520px) { .totop { right: 12px; bottom: 12px; } }
`;

const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
// Same key as the dashboard ("ci-theme"), so the choice carries from page to page.
const THEME_HEAD = `<script>try { const t = localStorage.getItem('ci-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) { /* storage blocked */ }</script>`;
const THEME_SCRIPT = `<script>
(() => {
  const root = document.documentElement, btn = document.getElementById('theme');
  const SUN = ${JSON.stringify(SUN)};
  const MOON = ${JSON.stringify(MOON)};
  const dark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const paint = () => { const d = dark(); btn.innerHTML = d ? SUN : MOON; const l = d ? 'Switch to light mode' : 'Switch to dark mode'; btn.setAttribute('aria-label', l); btn.title = l; };
  btn.addEventListener('click', () => { const t = dark() ? 'light' : 'dark'; root.dataset.theme = t; try { localStorage.setItem('ci-theme', t); } catch (e) { /* not saved */ } paint(); });
  paint();
  btn.hidden = false;
})();
(() => {
  const top = document.getElementById('totop');
  if (!top) return;
  const show = () => { top.hidden = scrollY < Math.max(400, innerHeight * 0.6); };
  addEventListener('scroll', show, { passive: true });
  addEventListener('resize', show);
  top.addEventListener('click', () => {
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const h = document.querySelector('h1');
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  });
  show();
})();
</script>`;

/** The three states a traced test can be in, as the filter pills count them. */
export type TraceState = 'pass' | 'fail' | 'none';

/** What promptfoo's assertion result in the trace says: pass, fail, or nothing readable. */
export function traceState(evaluatorOutput: string | null): TraceState {
  if (evaluatorOutput === null) return 'none';
  try {
    const pass = (JSON.parse(evaluatorOutput) as { pass?: unknown } | null)?.pass;
    return typeof pass === 'boolean' ? (pass ? 'pass' : 'fail') : 'none';
  } catch { return 'none'; }
}

// Result pills and the session picker. They stay hidden until this runs, so without scripts every row shows.
export const FILTER_SCRIPT = `<script>
(() => {
  const tools = document.getElementById('tools');
  if (!tools) return;
  const rows = [...document.querySelectorAll('tbody tr[data-result]')], pills = [...tools.querySelectorAll('.pill')];
  const sess = document.getElementById('sess'), shown = document.getElementById('shown'), none = document.getElementById('none');
  const groups = [...document.querySelectorAll('.sess')], suites = [...document.querySelectorAll('.suite')];
  let f = 'all';
  const apply = () => {
    const s = sess.value; let n = 0;
    rows.forEach((r) => {
      const ok = (f === 'all' || r.dataset.result === f) && (!s || r.closest('.sess').dataset.run === s);
      r.hidden = !ok; if (ok) n += 1;
    });
    groups.forEach((g) => { g.hidden = !g.querySelector('tbody tr:not([hidden])'); });
    suites.forEach((g) => { g.querySelector('h2').hidden = g.querySelectorAll('.sess:not([hidden])').length === 0; });
    pills.forEach((p) => p.setAttribute('aria-pressed', String(p.dataset.f === f)));
    shown.textContent = 'Showing ' + n + ' of ' + rows.length;
    none.hidden = n > 0;
  };
  pills.forEach((p) => p.addEventListener('click', () => { f = p.dataset.f; apply(); }));
  sess.addEventListener('change', apply);
  tools.hidden = false;
  apply();
})();
</script>`;

export function renderTracesPage(
  expected: Expected[],
  observations: Observation[],
  info: { langfuseVersion: string; commit: string; problems: string[]; repo?: string; author?: string },
): string {
  const byTrace = new Map<string, Observation[]>();
  for (const o of observations) byTrace.set(o.traceId, [...(byTrace.get(o.traceId) ?? []), o]);
  const traced = expected.filter((e) => byTrace.has(e.traceId)).length;
  const passed = expected.filter((e) => e.pass).length;

  const stateOf = (e: Expected): TraceState => {
    const ev = (byTrace.get(e.traceId) ?? []).find((o) => o.id === spanIdFor(e.traceId, 'evaluator'));
    return traceState(ev ? text(ev.output) : null);
  };
  const counts = { pass: 0, fail: 0, none: 0 };
  for (const e of expected) counts[stateOf(e)] += 1;
  const sessions = [...new Set(expected.map((e) => e.run))];

  const row = (e: Expected): string => {
    const obs = byTrace.get(e.traceId) ?? [];
    const gen = obs.find((o) => o.id === spanIdFor(e.traceId, 'generation'));
    const ev = obs.find((o) => o.id === spanIdFor(e.traceId, 'evaluator'));
    const mismatch = info.problems.filter((p) => p.includes(e.traceId));
    let result = '<span class="bad">no result traced</span>';
    let why = '';
    const state = stateOf(e);
    if (ev) {
      try {
        if (state === 'none') throw new Error('no pass field');
        const r = JSON.parse(text(ev.output)) as { pass: boolean; reason: string };
        result = `<span class="${r.pass ? 'ok' : 'warn'}">${r.pass ? 'pass' : 'fail'}</span>`;
        if (!r.pass) why = `<details class="why"><summary>why</summary><pre>${esc(r.reason)}</pre></details>`;
      } catch { result = '<span class="bad">unreadable result</span>'; }
    }
    const promptSha = gen ? sha256(text(gen.input)) : null;
    // Red only for a real problem; a failed result with a matching trace is a measurement, shown amber.
    const rowClass = state === 'none' || mismatch.length ? ' class="problem"' : state === 'fail' ? ' class="failed"' : '';
    return `<tr id="${e.traceId}" data-result="${state}"${rowClass}>
<td>${esc(e.caseId)}</td>
<td class="trace"><a href="#${e.traceId}"><code>${e.traceId}</code></a>${why}</td>
<td>${result}</td>
<td>${gen ? `<details><summary>reply</summary><pre>${esc(text(gen.output))}</pre></details>` : '<span class="bad">no generation</span>'}</td>
<td>${promptSha ? `<a href="prompts/${promptSha}.txt"><code>${promptSha.slice(0, 12)}</code></a>` : '—'}</td>
<td>${esc(gen?.model ?? '—')}</td>
<td>${mismatch.length ? `<span class="bad">${esc(mismatch.map((m) => m.split(': ').slice(1).join(': ')).join('; '))}</span>` : '<span class="ok">matches</span>'}</td>
</tr>`;
  };

  const sections = (['day40', 'redteam'] as const).map((suite) => {
    const runs = [...new Set(expected.filter((e) => e.suite === suite).map((e) => e.run))];
    if (!runs.length) return '';
    const title = suite === 'day40' ? 'Judge vs human labels' : 'Red team: can text in the test code steer the judge?';
    const day = suite === 'day40' ? 'Day 40' : 'Day 41';
    return `<section class="suite"><h2>${title}</h2><p class="muted sub">${day}</p>${runs.map((run) => `
<div class="sess" data-run="${esc(run)}"><h3>Session <code>${esc(run)}</code></h3>
<div class="scroll"><table>
<thead><tr><th>Case</th><th>Trace ID</th><th>promptfoo</th><th>Reply as traced</th><th>Prompt</th><th>Model</th><th>Trace vs test</th></tr></thead>
<tbody>${expected.filter((e) => e.suite === suite && e.run === run).map(row).join('')}</tbody>
</table></div></div>`).join('')}</section>`;
  }).join('');

  const repo = info.repo ?? 'rizvihiqrar/qa-automation-platform';
  const author = info.author ?? 'Iqrar Rizvi';
  // Where you are, and the ways back: the dashboard is two folders up (reports/langfuse-traces/), the reports index one.
  const topbar = `<header class="topbar"><div class="topbar-in">
<nav class="crumbs" aria-label="You are here"><strong class="crumb-author">${esc(author)}</strong><span class="sep crumb-author" aria-hidden="true">/</span><span>${esc(repo.split('/').pop())}</span><span class="sep" aria-hidden="true">/</span><span aria-current="page">LLM judge traces</span></nav>
<div class="toplinks"><a href="../../">CI Dashboard</a><a href="../">Test reports</a><a href="https://github.com/${esc(repo)}/actions" target="_blank" rel="noopener">GitHub Actions <span aria-hidden="true">↗</span></a></div>
<button type="button" id="theme" class="theme-btn" aria-label="Switch to dark mode" title="Switch to dark mode" hidden>${SUN}</button>
</div></header>`;
  const pill = (f: string, label: string, n: number, on = false) => `<button type="button" class="pill" data-f="${f}" aria-pressed="${on}">${label} <span class="n">${n}</span></button>`;
  const tools = `<div class="tools" id="tools" hidden>
<div class="pills" role="group" aria-label="Filter by result">${pill('all', 'All', expected.length, true)}${pill('pass', 'Passed', counts.pass)}${pill('fail', 'Failed', counts.fail)}${counts.none ? pill('none', 'No result', counts.none) : ''}</div>
<label>Session <select id="sess" aria-label="Session"><option value="">All sessions</option>${sessions.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></label>
<span class="shown" id="shown" aria-live="polite"></span>
</div>`;
  const other = info.problems.filter((p) => !expected.some((e) => p.includes(e.traceId)));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>LLM Judge Traces</title>${THEME_HEAD}<style>${STYLE}</style></head>
<body>
${topbar}
<main>
<h1>LLM judge traces</h1>
<p class="muted">Every AI test in <a href="https://github.com/${esc(repo)}/tree/main/packages/llm-judge-check">llm-judge-check</a>, linked to its trace in a self-hosted Langfuse ${esc(info.langfuseVersion)}, as Langfuse stored it. Commit <code>${esc(info.commit.slice(0, 12))}</code>.</p>
<p class="muted">The judge calls are recorded runs replayed through promptfoo, so no model was called: timings are the replay's, and there is no token usage. A trace ID is derived from the suite, the session, the case and the prompt's SHA-256, so the same test has the same trace ID in every run and on any Langfuse loaded with <code>npm run traces</code>. Link to a test with <code>#&lt;trace id&gt;</code>.</p>
<div class="stats">
<div class="stat"><b>${expected.length}</b>AI tests</div>
<div class="stat"><b>${traced}</b>with a trace</div>
<div class="stat"><b>${observations.length}</b>observations</div>
<div class="stat"><b>${passed}</b>passed in promptfoo<small>the judge's verdict matched</small></div>
<div class="stat"><b class="${info.problems.length ? 'bad' : 'ok'}">${info.problems.length}</b>problems</div>
</div>
<p class="muted">A <b>fail</b> in the promptfoo column means the judge's verdict differed from the expected one: from the human label in the first group, from the right answer in the red team. It measures the judge, so it is shown in amber: it is not a broken test and not a tracing problem. Red is kept for a test with no traced result or a trace that does not match its test. "Trace vs test" says whether Langfuse holds exactly what the test saw. What the failures mean is in the <a href="https://github.com/${esc(repo)}/blob/main/packages/llm-judge-check/README.md">package README</a>.</p>
${other.length ? `<h2>Problems</h2><ul>${other.map((p) => `<li class="bad">${esc(p)}</li>`).join('')}</ul>` : ''}
${tools}
${sections}
<p class="muted" id="none" role="status" hidden>No tests match. Choose All results or All sessions.</p>
</main>
<button type="button" class="totop" id="totop" aria-label="Back to top" hidden><span aria-hidden="true">↑</span> Top</button>
${THEME_SCRIPT}
${FILTER_SCRIPT}
</body></html>
`;
}
