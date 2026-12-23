// Renders the metrics as one self-contained HTML page: inline SVG charts, no
// external scripts or fonts, light and dark themes, tooltips and a table view.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSec = (s) => (s === null ? '—' : s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`);
const fmtPct = (p) => (p === null ? '—' : `${p}%`);
export const day = (iso) => (iso ? iso.slice(0, 10) : '—');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// A time for people, not the raw ISO text: "Dec 22, 2026 · 18:11 UTC". Anything that is not a date is shown as it is.
export const stamp = (iso) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso ?? '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]} · ${m[4]}:${m[5]} UTC` : String(iso ?? 'unknown');
};

// Shared by the dashboard and the reports page (src/reports.js).
export const PAGE_STYLE = `.viz-root {
  color-scheme: light;
  --page: #f9f9f7; --surface-1: #fcfcfb; --text-primary: #0b0b0b; --text-secondary: #52514e; --text-muted: #898781;
  --grid: #e1e0d9; --axis: #c3c2b7; --series-1: #2a78d6; --meter-track: #cde2fb; --ring: rgba(11,11,11,0.10);
  --good: #0ca30c; --warning: #fab219; --critical: #d03b3b; --amber-text: #8a5a00;
}
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) .viz-root {
    color-scheme: dark;
    --page: #0e1013; --surface-1: #15181d; --text-primary: #f0efec; --text-secondary: #c3c2b7; --text-muted: #898781;
    --grid: #262b33; --axis: #353b45; --series-1: #3987e5; --meter-track: #184f95; --ring: rgba(255,255,255,0.09); --amber-text: #fab219;
  }
}
:root[data-theme="dark"] .viz-root {
  color-scheme: dark;
  --page: #0e1013; --surface-1: #15181d; --text-primary: #f0efec; --text-secondary: #c3c2b7; --text-muted: #898781;
  --grid: #262b33; --axis: #353b45; --series-1: #3987e5; --meter-track: #184f95; --ring: rgba(255,255,255,0.09); --amber-text: #fab219;
}
* { box-sizing: border-box; }
body { margin: 0; }
.viz-root { background: var(--page); color: var(--text-primary); font-family: system-ui, -apple-system, "Segoe UI", sans-serif; min-height: 100vh; padding: 24px 16px 48px; }
.wrap { max-width: 1500px; margin: 0 auto; }
h1 { font-size: 24px; margin: 0 0 4px; }
.lede { color: var(--text-secondary); margin: 0 0 24px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile, .card { background: var(--surface-1); border-radius: 12px; box-shadow: 0 0 0 1px var(--ring); padding: 16px; }
.tile .label { color: var(--text-secondary); font-size: 14px; }
.tile .value { font-size: 32px; font-weight: 600; margin-top: 4px; }
.charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; margin-bottom: 16px; }
.card { margin: 0; min-width: 0; }
.card.wide { margin-bottom: 16px; }
figcaption h2, .card h2 { font-size: 16px; margin: 0; }
.sub { color: var(--text-secondary); font-size: 13px; margin: 2px 0 8px; }
.plot { position: relative; }
svg { width: 100%; height: auto; display: block; overflow: visible; }
.grid { stroke: var(--grid); stroke-width: 1; }
.axis { stroke: var(--axis); stroke-width: 1; }
.tick, .cat { fill: var(--text-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.cat { fill: var(--text-secondary); }
.series { fill: none; stroke: var(--series-1); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.dot { fill: var(--series-1); stroke: var(--surface-1); stroke-width: 2; }
.end-label, .value { fill: var(--text-primary); font-size: 12px; font-variant-numeric: tabular-nums; }
.crosshair { stroke: var(--text-muted); stroke-width: 1; }
.hit { fill: transparent; cursor: crosshair; }
.hit:focus { outline: none; }
.plot:focus-within { outline: 2px solid var(--series-1); outline-offset: 4px; border-radius: 6px; }
.bars { display: grid; gap: 6px; }
@media (min-width: 1180px) { .bars { display: block; columns: 2; column-gap: 32px; } .bars .bar-row { break-inside: avoid; margin-bottom: 6px; } }
.bar-row { display: grid; grid-template-columns: minmax(110px, 200px) 1fr; align-items: center; gap: 12px; padding: 2px 0; border-radius: 4px; }
.bar-row .cat { color: var(--text-secondary); font-size: 13px; text-align: right; overflow-wrap: anywhere; }
.track { display: flex; align-items: center; gap: 6px; min-width: 0; border-left: 1px solid var(--axis); }
.bar { display: block; height: 18px; min-width: 2px; background: var(--series-1); border-radius: 0 4px 4px 0; }
.bar-row .value { color: var(--text-primary); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.bar-row:hover .bar, .bar-row:focus .bar { opacity: 0.8; }
.bar-row:focus { outline: 2px solid var(--series-1); outline-offset: 2px; }
.bar-row:focus .cat, .bar-row:hover .cat { color: var(--text-primary); }
.tooltip { position: absolute; pointer-events: none; background: var(--surface-1); color: var(--text-primary); box-shadow: 0 0 0 1px var(--ring), 0 4px 12px rgba(0,0,0,0.12); border-radius: 8px; padding: 6px 10px; font-size: 13px; white-space: nowrap; transform: translate(-50%, calc(-100% - 10px)); z-index: 2; }
.tooltip strong { display: block; font-size: 15px; font-variant-numeric: tabular-nums; }
.tooltip .muted { color: var(--text-secondary); }
.tooltip .key { display: inline-block; width: 12px; height: 2px; background: var(--series-1); vertical-align: middle; margin-right: 6px; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--grid); }
th { color: var(--text-secondary); font-weight: 600; }
td.num { text-align: right; font-variant-numeric: tabular-nums; }
.meter { display: inline-block; width: 64px; height: 6px; border-radius: 3px; background: var(--meter-track); vertical-align: middle; margin-right: 8px; overflow: hidden; }
.meter span { display: block; height: 100%; background: var(--series-1); }
.status { white-space: nowrap; }
.status .icon { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; color: #fff; font-size: 11px; font-weight: 700; margin-right: 6px; }
.status.good .icon { background: var(--good); } .status.warning .icon { background: var(--warning); color: #0b0b0b; } .status.critical .icon { background: var(--critical); }
svg.spark { width: 160px; height: 28px; }
.spark path { fill: none; stroke: var(--series-1); stroke-width: 1.5; stroke-linejoin: round; }
.spark circle { fill: var(--series-1); }
.spark .miss { fill: var(--critical); }
.stale { display: block; white-space: normal; margin: 8px 0; font-size: 14px; }
details { margin-top: 8px; } summary { cursor: pointer; color: var(--text-secondary); font-size: 13px; }
.titlebar { display: flex; align-items: center; gap: 12px; margin: 0 0 6px; }
.titlebar h1 { margin: 0; }
.theme-btn { display: inline-grid; place-items: center; width: 36px; height: 36px; border-radius: 10px; border: 1px solid var(--ring); background: var(--surface-1); color: var(--text-secondary); cursor: pointer; padding: 0; }
.theme-btn:hover { color: var(--text-primary); border-color: var(--axis); }
.theme-btn:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.theme-btn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; overflow: visible; }
.banner { display: flex; gap: 10px; align-items: baseline; border: 1px solid var(--ring); border-radius: 10px; padding: 10px 14px; margin: 0 0 16px; font-size: 14px; background: var(--surface-1); }
.banner .icon { flex: none; display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; color: #fff; font-size: 11px; font-weight: 700; transform: translateY(2px); }
.banner.good { border-color: color-mix(in srgb, var(--good) 45%, var(--ring)); background: color-mix(in srgb, var(--good) 8%, var(--surface-1)); } .banner.good .icon { background: var(--good); }
.banner.warning { border-color: color-mix(in srgb, var(--warning) 55%, var(--ring)); background: color-mix(in srgb, var(--warning) 9%, var(--surface-1)); } .banner.warning .icon { background: var(--warning); color: #0b0b0b; }
.banner.critical { border-color: color-mix(in srgb, var(--critical) 55%, var(--ring)); background: color-mix(in srgb, var(--critical) 9%, var(--surface-1)); } .banner.critical .icon { background: var(--critical); }
.tile.good { box-shadow: 0 0 0 1px color-mix(in srgb, var(--good) 45%, var(--ring)); }
.tile.warning { box-shadow: 0 0 0 1px color-mix(in srgb, var(--warning) 60%, var(--ring)); }
.tile.critical { box-shadow: 0 0 0 1px color-mix(in srgb, var(--critical) 60%, var(--ring)); }
.badge { display: inline-flex; align-items: center; gap: 5px; margin-top: 8px; font-size: 12px; line-height: 1; padding: 5px 9px; border-radius: 999px; border: 1px solid var(--ring); color: var(--text-secondary); }
.tile.good .badge { border-color: color-mix(in srgb, var(--good) 50%, var(--ring)); background: color-mix(in srgb, var(--good) 12%, var(--surface-1)); color: var(--text-primary); }
.tile.warning .badge { border-color: color-mix(in srgb, var(--warning) 60%, var(--ring)); background: color-mix(in srgb, var(--warning) 14%, var(--surface-1)); color: var(--text-primary); }
.tile.critical .badge { border-color: color-mix(in srgb, var(--critical) 60%, var(--ring)); background: color-mix(in srgb, var(--critical) 12%, var(--surface-1)); color: var(--text-primary); }
.tip { cursor: help; border-bottom: 1px dotted var(--text-muted); position: relative; }
.tip:hover::after, .tip:focus::after { content: attr(data-tip); position: absolute; left: 0; top: calc(100% + 6px); z-index: 5; width: max-content; max-width: 240px; white-space: normal; font-weight: 400; font-size: 12.5px; line-height: 1.35; text-align: left; color: var(--text-primary); background: var(--surface-1); box-shadow: 0 0 0 1px var(--axis); border-radius: 8px; padding: 6px 10px; }
th.num .tip:hover::after, th.num .tip:focus::after { left: auto; right: 0; }
.how { color: var(--text-secondary); font-size: 13px; margin: 6px 0 10px; }
.charts.top { grid-template-columns: minmax(0, 2fr) minmax(260px, 1fr); }
@media (max-width: 760px) { .charts.top { grid-template-columns: minmax(0, 1fr); } }
.median-line { stroke: var(--text-muted); stroke-width: 1; stroke-dasharray: 5 4; }
.median-lbl { fill: var(--text-muted); font-size: 12px; paint-order: stroke; stroke: var(--surface-1); stroke-width: 4px; stroke-linejoin: round; }
.slow-ring { fill: none; stroke: var(--warning); stroke-width: 2; }
.fail-mark circle { fill: var(--critical); stroke: var(--surface-1); stroke-width: 2; }
.fail-lbl { fill: var(--critical); font-size: 12px; font-weight: 600; paint-order: stroke; stroke: var(--surface-1); stroke-width: 4px; stroke-linejoin: round; }
.slow-lbl { fill: var(--amber-text); font-size: 12px; font-weight: 600; paint-order: stroke; stroke: var(--surface-1); stroke-width: 4px; stroke-linejoin: round; }
.passcard .pr-big { font-size: 44px; font-weight: 700; line-height: 1.05; font-variant-numeric: tabular-nums; margin: 6px 0 10px; }
.passcard .pr-big.good { color: var(--good); } .passcard .pr-big.warning { color: var(--amber-text); } .passcard .pr-big.critical { color: var(--critical); }
.dots { display: flex; flex-wrap: wrap; gap: 4px; margin: 0 0 10px; }
.dots i { width: 10px; height: 10px; border-radius: 50%; background: var(--good); }
.dots i.warning { background: var(--warning); } .dots i.critical { background: var(--critical); }
.dots-key { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0 0 10px; font-size: 12px; color: var(--text-muted); }
.dots-key i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--good); margin-right: 5px; }
.dots-key i.warning { background: var(--warning); } .dots-key i.critical { background: var(--critical); }
.pr-facts { color: var(--text-secondary); font-size: 13.5px; margin: 0 0 12px; }
.pr-latest { border-top: 1px solid var(--grid); padding-top: 10px; font-size: 13.5px; }
.pr-latest b { display: block; font-size: 14px; margin-bottom: 2px; }
.count { display: inline-block; margin-left: 6px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--ring); font-size: 12px; color: var(--text-secondary); }
@media (max-width: 720px) {
  table.stack thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  table.stack, table.stack tbody { display: block; }
  table.stack tr { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 14px; padding: 10px 0; border-bottom: 1px solid var(--grid); }
  table.stack td { display: block; border: 0; padding: 0; text-align: left; overflow-wrap: anywhere; min-width: 0; }
  table.stack td.num { text-align: left; }
  table.stack td::before { content: attr(data-label); display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); }
  table.stack td:first-child { grid-column: 1 / -1; font-weight: 600; }
  table.stack td:first-child::before { display: none; }
  table.stack svg.spark { width: 100%; max-width: 160px; }
}
.tools { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 4px 0 12px; }
.tools input[type=search], .tools select { font: inherit; font-size: 14px; color: var(--text-primary); background: var(--surface-1); border: 1px solid var(--ring); border-radius: 10px; padding: 7px 10px; min-width: 0; }
.tools input[type=search] { flex: 1 1 200px; max-width: 320px; }
.tools input:focus-visible, .tools select:focus-visible, .pill:focus-visible, th button:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.pills { display: flex; flex-wrap: wrap; gap: 6px; }
.pill { font: inherit; font-size: 13px; padding: 5px 11px; border-radius: 999px; border: 1px solid var(--ring); background: var(--surface-1); color: var(--text-secondary); cursor: pointer; }
.pill[aria-pressed=true] { color: var(--text-primary); border-color: var(--series-1); background: color-mix(in srgb, var(--series-1) 14%, var(--surface-1)); }
.pill .n { margin-left: 5px; color: var(--text-muted); font-size: 12px; }
.tools .shown { color: var(--text-muted); font-size: 13px; margin-left: auto; }
[hidden] { display: none !important; }
.sortsel { display: none; }
@media (max-width: 720px) { .sortsel { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-secondary); } .tools .shown { margin-left: 0; } }
th button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-transform: inherit; letter-spacing: inherit; }
th button::after { content: ' \\2195'; color: var(--text-muted); font-size: 11px; }
th[aria-sort=ascending] button::after { content: ' \\2191'; color: var(--text-primary); }
th[aria-sort=descending] button::after { content: ' \\2193'; color: var(--text-primary); }
tr.hl > td { background: color-mix(in srgb, var(--series-1) 14%, transparent); }
.bar-row.hl .bar { outline: 2px solid var(--series-1); }
.bar-row[data-name] { cursor: pointer; }
.hit { cursor: pointer; }
.none { color: var(--text-muted); font-size: 14px; margin: 10px 0; }
footer { color: var(--text-muted); font-size: 13px; margin-top: 24px; }`;

// Round an axis maximum up to a clean number.
export function niceMax(v) {
  if (!v || v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((m) => m >= v);
}

function lineChart({ id, title, subtitle, points, yMax, format, wide = false, median = null, slow = [], fails = [] }) {
  // A viewBox close to the card's real width keeps SVG text near 12px on desktop.
  const W = wide ? 720 : 500, H = 240, L = 44, R = 60, T = 26, B = 28;
  const n = points.length;
  const x = (i) => (n <= 1 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (n - 1));
  const y = (v) => T + (H - T - B) * (1 - v / yMax);
  const ticks = [0, yMax / 2, yMax];
  const valid = points.map((p, i) => ({ ...p, i })).filter((p) => p.y !== null);
  const path = valid.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const last = valid.at(-1);
  return `
  <figure class="card" id="${id}">
    <figcaption><h2>${esc(title)}</h2><p class="sub">${esc(subtitle)}</p></figcaption>
    <div class="plot" data-chart="${id}">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
        ${ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${esc(format(t))}</text>`).join('')}
        <line class="axis" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}"/>
        ${median !== null ? `<line class="median-line" x1="${L}" x2="${W - R}" y1="${y(median)}" y2="${y(median)}"/><text class="median-lbl" x="${L + 4}" y="${y(median) - 5}">${esc(format(median))} median</text>` : ''}
        ${path ? `<path class="series" d="${path}"/>` : ''}
        ${slow.map((o) => { const right = x(o.i) > W - R - 190; return `<circle class="slow-ring" cx="${x(o.i)}" cy="${y(o.y)}" r="7"><title>${esc(o.text)}</title></circle><text class="slow-lbl" x="${right ? x(o.i) - 12 : x(o.i) + 12}" y="${y(o.y) + 4}" text-anchor="${right ? 'end' : 'start'}">${esc(o.text)}</text>`; }).join('')}
        ${fails.map((o) => { const right = x(o.i) > W - R - 150; return `<g class="fail-mark"><circle cx="${x(o.i)}" cy="${y(o.y)}" r="6"><title>${esc(o.text)}</title></circle><text class="fail-lbl" x="${right ? x(o.i) - 11 : x(o.i) + 11}" y="${y(o.y) - 8}" text-anchor="${right ? 'end' : 'start'}">${esc(o.text)}</text></g>`; }).join('')}
        ${last ? `<circle class="dot" cx="${x(last.i)}" cy="${y(last.y)}" r="4"/><text class="end-label" x="${x(last.i) + 10}" y="${y(last.y) + 4}">${esc(format(last.y))}</text>` : ''}
        <line class="crosshair" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
        <text class="tick" x="${L}" y="${H - 8}">${esc(points[0]?.label ?? '')}</text>
        <text class="tick" x="${W - R}" y="${H - 8}" text-anchor="end">${esc(points.at(-1)?.label ?? '')}</text>
        <rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" tabindex="0" aria-label="${esc(title)}: use arrow keys to read values"/>
      </svg>
    </div>
  </figure>`;
}

// Horizontal bars as HTML rather than SVG, so labels stay at the page's text size
// at any width (a scaled SVG made them huge on desktop and tiny on phones).
function barChart({ title, subtitle, rows }) {
  const max = niceMax(Math.max(...rows.map((r) => r.value ?? 0), 1));
  return `
  <figure class="card wide">
    <figcaption><h2>${esc(title)}</h2><p class="sub">${esc(subtitle)}</p></figcaption>
    <div class="plot bars" role="list" aria-label="${esc(title)}">
      ${rows.map((r) => `<div class="bar-row" role="listitem" tabindex="0" data-name="${esc(r.name)}" data-value="${esc(fmtSec(r.value))}" data-p90="${esc(fmtSec(r.p90))}">
        <span class="cat">${esc(r.name)}</span>
        <span class="track"><span class="bar" style="width:${(((r.value ?? 0) / max) * 100).toFixed(1)}%"></span><span class="value">${esc(fmtSec(r.value))}</span></span>
      </div>`).join('')}
    </div>
  </figure>`;
}

// The status says how a package is now; the pass rate and last failure keep the
// history. A single failure used to read "Has failures" for the whole window, long
// after the package had passed run after run.
export function statusOf(p) {
  if (p.latest === 'failure') return { cls: 'critical', icon: '✕', label: 'Failing' };
  if (p.flaky > 0) return { cls: 'warning', icon: '!', label: `Flaky (${p.flaky})` };
  if (p.passRate !== null && p.passRate < 100) return { cls: 'good', icon: '✓', label: 'Recovered' };
  return { cls: 'good', icon: '✓', label: 'Stable' };
}

export function renderHtml(metrics, { repo, generatedAt, reportsHref = null, tracesHref = null, monitoringHtml = '' }) {
  const { overall, packages, trend } = metrics;
  const pctClass = (v) => (v === null ? 'warning' : v >= 100 ? 'good' : v >= 90 ? 'warning' : 'critical');
  const minPts = trend.map((t) => ({ y: t.minutes, label: `#${t.number}`, date: day(t.createdAt), note: t.conclusion === 'success' ? '' : ` · ${t.conclusion}` }));
  // A run that took more than twice the median is marked. The page says how long it took, never why: it does not know.
  const median = overall.medianRunMinutes;
  const word = (c) => ({ failure: 'failed', cancelled: 'was cancelled', timed_out: 'timed out', skipped: 'was skipped' }[c] ?? (c ? `ended as ${c}` : 'is still running'));
  const failIdx = new Set(trend.map((t, i) => (t.conclusion !== 'success' ? i : -1)).filter((i) => i >= 0));
  const slowAll = median ? minPts.map((p, i) => ({ ...p, i })).filter((p) => p.y !== null && p.y > 2 * median).sort((a, b) => b.y - a.y) : [];
  const slow = slowAll.filter((p) => !failIdx.has(p.i)).slice(0, 3)
    .map((p) => ({ ...p, text: `Run ${p.label}: ${Math.round(p.y * 10) / 10} min, ${Math.round((p.y / median) * 10) / 10}x the median` }));
  // A failed run that was also slow gets one label, not two on top of each other; one with no timing sits on the axis.
  const fails = minPts.map((p, i) => ({ ...p, i })).filter((p) => failIdx.has(p.i)).map((p) => ({ ...p, y: p.y ?? 0, text: `Run ${p.label} ${word(trend[p.i].conclusion).replace(/^was /, '')}${median && p.y > 2 * median ? `, ${Math.round((p.y / median) * 10) / 10}x the median` : ''}` }));
  const passed = trend.filter((t) => t.conclusion === 'success').length;
  const failedRuns = trend.filter((t) => t.conclusion !== 'success');
  const failingNames = packages.filter((p) => p.latest === 'failure').map((p) => p.name);
  const flaky = overall.flakyJobs;
  const failing = overall.failingNow ?? 0;
  const lastRun = trend.at(-1) ?? null;
  const health = failing > 0 ? { cls: 'critical', icon: '✕', label: 'Needs attention' } : flaky > 0 || (lastRun && lastRun.conclusion !== 'success') ? { cls: 'warning', icon: '!', label: 'Watch' } : { cls: 'good', icon: '✓', label: 'Healthy' };
  const banner = `<p class="banner ${health.cls}" role="status"><span class="icon" aria-hidden="true">${health.icon}</span><span><strong>${health.label}:</strong> ${failing > 0 ? `${failing} package${failing === 1 ? '' : 's'} failing now (${esc(failingNames.slice(0, 3).join(', '))}${failingNames.length > 3 ? ` and ${failingNames.length - 3} more` : ''})` : lastRun && lastRun.conclusion !== 'success' ? `no package failed its latest run, but the latest run (#${lastRun.number}) ${word(lastRun.conclusion)}` : 'every package passed its latest run'}; ${passed}/${trend.length} ${esc(overall.branch)} runs passed${failedRuns.length ? ` (${esc(failedRuns.map((t) => `#${t.number} ${t.event} ${word(t.conclusion).replace(/^was /, '')}`).join(', '))}${failing === 0 && lastRun?.conclusion === 'success' ? ', since recovered' : ''})` : ''}; ${flaky} flaky · ${overall.jobs} CI jobs${overall.distinctPackages != null ? ` across ${overall.distinctPackages} packages` : ''} · Updated ${esc(day(generatedAt))}</span></p>`;
  const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const dots = trend.map((t) => `<i class="${t.conclusion !== 'success' ? 'critical' : t.jobPassPct !== null && t.jobPassPct < 100 ? 'warning' : ''}" title="Run #${t.number} · ${esc(fmtPct(t.jobPassPct))} of jobs passed"></i>`).join('');
  const passCard = `<section class="card passcard" aria-labelledby="pass-h">
    <h2 id="pass-h">Job pass rate</h2><p class="sub">Share of package jobs that passed in the latest run${lastRun ? ` (#${lastRun.number})` : ''}. One dot per run, oldest first.</p>
    <div class="pr-big ${pctClass(lastRun?.jobPassPct ?? null)}">${esc(fmtPct(lastRun?.jobPassPct ?? null))}</div>
    <div class="dots" role="img" aria-label="One dot per run, oldest first: ${passed} green, ${trend.length - passed} not">${dots}</div>
    <p class="dots-key"><span><i></i> passed</span><span><i class="warning"></i> some jobs failed</span><span><i class="critical"></i> run failed</span></p>
    <p class="pr-facts">${overall.jobs} active jobs · ${failing} failing now · ${flaky} flaky</p>
    ${lastRun ? `<div class="pr-latest"><b>Latest run (#${lastRun.number})</b>${esc(lastRun.event)}, ${esc(lastRun.conclusion)}; ${esc(fmtPct(lastRun.jobPassPct))} of jobs passed in ${lastRun.minutes ?? '—'} min</div>` : ''}
  </section>`;
  // Each tile: [label, value, colour, badge, tooltip]. Colour is never the only signal: the badge says it in words.
  const FAILING_TIP = `Packages whose latest run on ${overall.branch} failed. A run that failed earlier and has since passed does not count here; it shows as a red mark on Run duration and in the run list.`;
  const FLAKY_TIP = 'Failed once, then passed on the same commit.';
  const tiles = [
    [`CI runs on ${overall.branch}`, String(overall.runs), '', `Last ${overall.runs} commits`, ''],
    ['Runs fully green', fmtPct(overall.runPassRate), pctClass(overall.runPassRate), `${passed === trend.length ? '✓ ' : ''}${passed}/${trend.length} passing`, ''],
    ['Median run time', overall.medianRunMinutes === null ? '—' : `${overall.medianRunMinutes} min`, slowAll.length ? 'warning' : 'good', slowAll.length ? `! ${slowAll.length} slow run${slowAll.length === 1 ? '' : 's'} (over 2x median)` : '✓ No slow runs', ''],
    ['Failing now', String(failing), failing ? 'critical' : 'good', failing ? `✕ ${failing} failing` : '✓ Stable', FAILING_TIP],
    ['Flaky job results', String(flaky), flaky ? 'warning' : 'good', flaky ? `! ${flaky} flaky` : '✓ No flakiness', FLAKY_TIP],
  ];
  const groupOf = (p) => (p.latest === 'failure' ? 'failing' : p.flaky > 0 ? 'flaky' : p.passRate !== null && p.passRate < 100 ? 'recovered' : 'stable');
  const slowNames = new Set([...packages].sort((a, b) => (b.medianSeconds ?? 0) - (a.medianSeconds ?? 0)).slice(0, 5).map((p) => p.name));
  const counts = { all: packages.length, slowest: slowNames.size, failing: 0, flaky: 0, recovered: 0 };
  for (const p of packages) { const g = groupOf(p); if (counts[g] !== undefined) counts[g] += 1; }
  const toolbar = `<div class="tools" id="tools" hidden>
      <input type="search" id="q" placeholder="Search packages" aria-label="Search packages" autocomplete="off">
      <div class="pills" role="group" aria-label="Filter by status">${['all', 'slowest', 'failing', 'flaky', 'recovered'].map((k) => `<button type="button" class="pill" data-f="${k}" aria-pressed="${k === 'all'}">${k[0].toUpperCase() + k.slice(1)}<span class="n">${counts[k]}</span></button>`).join('')}</div>
      <label class="sortsel">Sort by <select id="sortsel" aria-label="Sort packages"><option value="">Default</option><option value="0">Package</option><option value="1">Pass rate</option><option value="3">Median</option><option value="4">p90</option><option value="5">Status</option></select></label>
      <span class="shown" id="shown" aria-live="polite"></span>
    </div>
    <p class="none" id="none" hidden>No packages match. Clear the search or choose All.</p>`;
  const byDuration = [...packages].sort((a, b) => (b.medianSeconds ?? 0) - (a.medianSeconds ?? 0))
    .map((p) => ({ name: p.name, value: p.medianSeconds, p90: p.p90Seconds }));
  // Data for the tooltip script; "<" is escaped so the JSON can't close the script tag.
  const chartData = JSON.stringify({
    minutes: { points: minPts, unit: 'min' },
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CI Dashboard</title>
<script>try { const t = localStorage.getItem('ci-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) { /* storage blocked */ }</script>
<style>
${PAGE_STYLE}
</style>
</head>
<body>
<div class="viz-root">
<div class="wrap">
  <div class="titlebar"><h1>CI Dashboard</h1><button type="button" id="theme" class="theme-btn" aria-label="Switch to dark mode" title="Switch to dark mode" hidden>${SUN}</button></div>
  ${banner}
  <p class="lede">Results of the last ${overall.runs} CI runs on <code>${esc(overall.branch)}</code> of <strong>${esc(repo)}</strong>, across ${overall.distinctPackages != null ? `${overall.jobs} CI jobs from ${overall.distinctPackages} package${overall.distinctPackages === 1 ? '' : 's'}` : `${overall.jobs} CI jobs`}${overall.otherRuns ? `; ${overall.otherRuns} runs on other branches were checked for flaky jobs only` : ''}. Generated ${esc(day(generatedAt))}.${reportsHref ? ` <a href="${esc(reportsHref)}">Test reports from the latest run</a>.` : ''}${tracesHref ? ` <a href="${esc(tracesHref)}">Every AI test with its Langfuse trace</a>.` : ''}</p>

  <section class="tiles" aria-label="Summary">
    ${tiles.map(([l, v, c, b, tip]) => `<div class="tile ${c}"><div class="label">${tip ? `<span class="tip" tabindex="0" data-tip="${esc(tip)}">${esc(l)}</span>` : esc(l)}</div><div class="value">${esc(v)}</div><span class="badge">${esc(b)}</span></div>`).join('')}
  </section>

  <section class="charts top">
    ${lineChart({ id: 'minutes', title: 'Run duration', subtitle: `Wall-clock minutes per CI run (${minPts[0]?.label ?? ''} to ${minPts.at(-1)?.label ?? ''}); the dashed line is the median`, points: minPts, yMax: niceMax(Math.max(...minPts.map((p) => p.y ?? 0), median ?? 0, 1)), format: (v) => `${Math.round(v * 10) / 10} min`, wide: true, median, slow, fails })}
    ${passCard}
  </section>

  ${barChart({ title: 'Median job time by package', subtitle: 'Slowest first; hover or focus a bar for the 90th percentile', rows: byDuration })}

  ${monitoringHtml}

  <section class="card wide">
    <h2>Packages</h2>
    <p class="sub">Pass rate over the analyzed runs on <code>${esc(overall.branch)}</code>, where a failure means something is broken (a failure on a feature branch is usually a change still in progress). Flaky counts jobs on any branch that failed then passed on a re-run, or failed and passed on the same commit. Status is the package now: <strong>Failing</strong> if its latest run on <code>${esc(overall.branch)}</code> failed, <strong>Flaky</strong> if it failed and passed on the same commit, <strong>Recovered</strong> if it failed earlier in the window and has passed since, otherwise <strong>Stable</strong>.</p>
    <p class="how"><strong>How to read this:</strong> p90 means 90% of runs finish faster than this. Flaky means failed once, then passed on the same commit.</p>
    ${toolbar}
    <div class="table-wrap">
    <table class="stack" id="pkgs">
      <thead><tr><th data-sort="text">Package</th><th data-sort="num">Pass rate</th><th class="num" data-sort="num">Results</th><th class="num" data-sort="num">Median</th><th class="num" data-sort="num"><span class="tip" tabindex="0" data-tip="90% of runs finish faster than this.">p90</span></th><th data-sort="text">Status</th><th data-sort="num">Last failure</th></tr></thead>
      <tbody>
      ${packages.map((p) => {
        const s = statusOf(p);
        return `<tr data-name="${esc(p.name)}" data-group="${groupOf(p)}"${slowNames.has(p.name) ? ' data-slow="1"' : ''}><td data-v="${esc(p.name)}">${esc(p.name)}</td><td data-label="Pass rate" data-v="${p.passRate ?? -1}"><span class="meter" aria-hidden="true"><span style="width:${p.passRate ?? 0}%"></span></span>${esc(fmtPct(p.passRate))}</td><td class="num" data-label="Results" data-v="${p.results}">${p.results}</td><td class="num" data-label="Median" data-v="${p.medianSeconds ?? -1}">${esc(fmtSec(p.medianSeconds))}</td><td class="num" data-label="p90" data-v="${p.p90Seconds ?? -1}">${esc(fmtSec(p.p90Seconds))}</td><td data-label="Status" data-v="${esc(s.label)}"><span class="status ${s.cls}"><span class="icon" aria-hidden="true">${s.icon}</span>${esc(s.label)}</span></td><td data-label="Last failure" data-v="${p.lastFailure ? Date.parse(p.lastFailure) || 0 : 0}">${esc(day(p.lastFailure))}</td></tr>`;
      }).join('')}
      </tbody>
    </table>
    </div>
    <details>
      <summary>Show run-by-run data <span class="count">${trend.length} runs</span></summary>
      <div class="table-wrap"><table class="stack" id="runs">
        <thead><tr><th data-sort="num">Run</th><th data-sort="num">Date</th><th data-sort="text">Trigger</th><th data-sort="text">Result</th><th class="num" data-sort="num">Jobs passed</th><th class="num" data-sort="num">Minutes</th></tr></thead>
        <tbody>${trend.map((t) => `<tr id="run-${t.number}"><td data-v="${t.number}">#${t.number}</td><td data-label="Date" data-v="${Date.parse(t.createdAt) || 0}">${esc(day(t.createdAt))}</td><td data-label="Trigger" data-v="${esc(t.event)}">${esc(t.event)}</td><td data-label="Result" data-v="${esc(t.conclusion)}">${esc(t.conclusion)}</td><td class="num" data-label="Jobs passed" data-v="${t.jobPassPct ?? -1}">${esc(fmtPct(t.jobPassPct))}</td><td class="num" data-label="Minutes" data-v="${t.minutes ?? -1}">${t.minutes ?? '—'}</td></tr>`).join('')}</tbody>
      </table></div>
    </details>
  </section>

  <footer>Built from the GitHub Actions API by packages/ci-dashboard.</footer>
</div>
</div>
<script>
(() => {
  const root = document.documentElement, btn = document.getElementById('theme');
  const SUN = ${JSON.stringify(SUN)};
  const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
  const dark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const paint = () => { const d = dark(); btn.innerHTML = d ? SUN : MOON; const l = d ? 'Switch to light mode' : 'Switch to dark mode'; btn.setAttribute('aria-label', l); btn.title = l; };
  try { const t = localStorage.getItem('ci-theme'); if (t) root.dataset.theme = t; } catch (e) { /* storage blocked: follow the system */ }
  btn.addEventListener('click', () => { const t = dark() ? 'light' : 'dark'; root.dataset.theme = t; try { localStorage.setItem('ci-theme', t); } catch (e) { /* not saved */ } paint(); });
  paint();
  btn.hidden = false;
  const data = ${chartData};
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;

  function show(plot, left, top, value, caption) {
    tip.replaceChildren();
    const strong = document.createElement('strong');
    const key = document.createElement('span');
    key.className = 'key';
    strong.append(key, document.createTextNode(value));
    const cap = document.createElement('span');
    cap.className = 'muted';
    cap.textContent = caption;
    tip.append(strong, cap);
    plot.append(tip);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    tip.hidden = false;
  }
  const hide = () => { tip.hidden = true; };

  document.querySelectorAll('.plot[data-chart]').forEach((plot) => {
    const { points, unit } = data[plot.dataset.chart];
    const svg = plot.querySelector('svg');
    const hit = svg.querySelector('.hit');
    const cross = svg.querySelector('.crosshair');
    const vb = svg.viewBox.baseVal;
    const x0 = hit.x.baseVal.value, w = hit.width.baseVal.value;
    let current = points.length - 1;

    function at(i) {
      current = Math.max(0, Math.min(points.length - 1, i));
      const p = points[current];
      const xv = points.length <= 1 ? x0 + w / 2 : x0 + (current * w) / (points.length - 1);
      cross.setAttribute('x1', xv); cross.setAttribute('x2', xv); cross.setAttribute('visibility', 'visible');
      const scale = svg.clientWidth / vb.width;
      const value = p.y === null ? 'no data' : (Math.round(p.y * 10) / 10) + (unit === 'min' ? ' min' : '%');
      show(plot, xv * scale, hit.y.baseVal.value * scale, value, 'Run ' + p.label + ' · ' + p.date + (p.note || ''));
    }
    hit.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const xv = ((e.clientX - r.left) / r.width) * vb.width;
      at(points.length <= 1 ? 0 : Math.round(((xv - x0) / w) * (points.length - 1)));
    });
    hit.addEventListener('pointerleave', () => { hide(); cross.setAttribute('visibility', 'hidden'); });
    hit.addEventListener('focus', () => at(current));
    hit.addEventListener('blur', () => { hide(); cross.setAttribute('visibility', 'hidden'); });
    hit.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { at(current - 1); e.preventDefault(); }
      if (e.key === 'ArrowRight') { at(current + 1); e.preventDefault(); }
    });
  });

  // Search, filter pills and sortable columns
  const pkgs = document.getElementById('pkgs'), runs = document.getElementById('runs');
  const q = document.getElementById('q'), tools = document.getElementById('tools'), none = document.getElementById('none'), shown = document.getElementById('shown');
  const sel = document.getElementById('sortsel');
  let filter = 'all';
  const pkgRows = () => [...pkgs.tBodies[0].rows];
  pkgRows().forEach((r, i) => { r.dataset.i = i; });
  function apply() {
    const term = q.value.trim().toLowerCase();
    let n = 0;
    for (const r of pkgRows()) {
      const ok = (!term || r.dataset.name.toLowerCase().includes(term)) && (filter === 'all' || (filter === 'slowest' ? r.dataset.slow === '1' : r.dataset.group === filter));
      r.hidden = !ok; if (ok) n++;
    }
    shown.textContent = n + ' of ' + pkgRows().length + ' shown';
    none.hidden = n > 0;
  }
  tools.hidden = false;
  q.addEventListener('input', apply);
  tools.querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.f;
    tools.querySelectorAll('.pill').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    apply();
  }));
  function sortBy(table, col, dir) {
    const th = table.tHead.rows[0].cells[col], num = th.dataset.sort === 'num';
    const body = table.tBodies[0], rows = [...body.rows];
    rows.sort((a, b) => {
      const x = a.cells[col].dataset.v ?? a.cells[col].textContent, y = b.cells[col].dataset.v ?? b.cells[col].textContent;
      return (num ? Number(x) - Number(y) : x.localeCompare(y)) * (dir === 'ascending' ? 1 : -1);
    });
    rows.forEach((r) => body.append(r));
    if (table === pkgs) sel.value = [0, 1, 3, 4, 5].includes(col) && dir === (th.dataset.sort === 'num' ? 'descending' : 'ascending') ? String(col) : '';
    [...table.tHead.rows[0].cells].forEach((c) => { if (c === th) c.setAttribute('aria-sort', dir); else c.removeAttribute('aria-sort'); });
  }
  [pkgs, runs].forEach((t) => [...t.tHead.rows[0].cells].forEach((th, col) => {
    if (!th.dataset.sort) return;
    const b = document.createElement('button');
    b.type = 'button';
    const tip = th.querySelector('.tip');
    if (tip) { b.title = tip.dataset.tip; b.textContent = tip.textContent; } else b.append(...th.childNodes);
    th.replaceChildren();
    th.append(b);
    b.addEventListener('click', () => {
      const cur = th.getAttribute('aria-sort');
      sortBy(t, col, cur === 'descending' ? 'ascending' : cur === 'ascending' ? 'descending' : (th.dataset.sort === 'num' ? 'descending' : 'ascending'));
    });
  }));
  sel.addEventListener('change', (e) => {
    if (e.target.value === '') {
      const body = pkgs.tBodies[0];
      pkgRows().sort((a, b) => a.dataset.i - b.dataset.i).forEach((r) => body.append(r));
      [...pkgs.tHead.rows[0].cells].forEach((c) => c.removeAttribute('aria-sort'));
      return;
    }
    const col = Number(e.target.value);
    sortBy(pkgs, col, pkgs.tHead.rows[0].cells[col].dataset.sort === 'num' ? 'descending' : 'ascending');
  });
  apply();

  // Cross-highlight: a bar jumps to its package row, a point on Run duration to its run row.
  function flash(el) {
    document.querySelectorAll('tr.hl, .bar-row.hl').forEach((x) => x.classList.remove('hl'));
    el.classList.add('hl');
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  document.querySelectorAll('.bar-row').forEach((row) => {
    const go = () => {
      q.value = ''; filter = 'all';
      tools.querySelectorAll('.pill').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.f === 'all')));
      apply();
      const tr = pkgRows().find((r) => r.dataset.name === row.dataset.name);
      if (tr) { flash(tr); row.classList.add('hl'); }
    };
    row.addEventListener('click', go);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
  document.querySelectorAll('#minutes .hit').forEach((hit) => {
    const pts = data.minutes.points;
    const pick = (i) => {
      const tr = document.getElementById('run-' + String(pts[i].label).replace('#', ''));
      if (!tr) return;
      tr.closest('details').open = true;
      flash(tr);
    };
    hit.addEventListener('click', (e) => {
      const r = hit.getBoundingClientRect();
      pick(pts.length <= 1 ? 0 : Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)));
    });
    hit.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const c = hit.ownerSVGElement.querySelector('.crosshair');
      const xv = Number(c.getAttribute('x1')), x0 = hit.x.baseVal.value, w = hit.width.baseVal.value;
      pick(pts.length <= 1 ? 0 : Math.round(((xv - x0) / w) * (pts.length - 1)));
    });
  });

  document.querySelectorAll('.bar-row').forEach((row) => {
    const plot = row.closest('.plot');
    const place = () => {
      const bar = row.querySelector('.bar').getBoundingClientRect();
      const box = plot.getBoundingClientRect();
      show(plot, bar.right - box.left, bar.top - box.top, row.dataset.value + ' median', row.dataset.name + ' · p90 ' + row.dataset.p90);
    };
    row.addEventListener('pointerenter', place);
    row.addEventListener('focus', place);
    row.addEventListener('pointerleave', hide);
    row.addEventListener('blur', hide);
  });
})();
</script>
</body>
</html>
`;
}
