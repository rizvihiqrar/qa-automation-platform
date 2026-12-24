// Renders the metrics as one self-contained HTML page: inline SVG charts, no
// external scripts or fonts, light and dark themes, tooltips and a table view.

import { esc } from './escape.js';
import { TOP_BUTTON, TOP_SCRIPT } from './shell.js';

export { esc };
const fmtSec = (s) => (s === null ? '—' : s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`);
const fmtPct = (p) => (p === null ? '—' : `${p}%`);
export const day = (iso) => (iso ? iso.slice(0, 10) : '—');
// The date the page was made, with the zone named: the workflows run in UTC, which can already be tomorrow in North America.
export const utcDay = (iso) => (/^\d{4}-\d\d-\d\d/.test(iso ?? '') ? `${iso.slice(0, 10)} UTC` : '—');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// A time for people, not the raw ISO text: "Dec 22, 2026 · 18:11 UTC". Anything that is not a date is shown as it is.
export const stamp = (iso) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso ?? '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]} · ${m[4]}:${m[5]} UTC` : String(iso ?? 'unknown');
};

// Shared by the dashboard and the reports page (src/reports.js).
// The same Roboto the portfolio site uses (variable font, SIL Open Font License, fonts/OFL-Roboto.txt),
// shipped beside the page so it stays self-contained. fontBase is where fonts/ sits relative to the page.
export const pageStyle = (fontBase = 'fonts/') => `@font-face { font-family: "Roboto"; font-style: normal; font-weight: 100 900; font-display: swap; src: url(${fontBase}roboto.woff2) format("woff2"); }
.viz-root {
  color-scheme: light;
  --page: #f9f9f7; --surface-1: #fcfcfb; --text-primary: #0b0b0b; --text-secondary: #52514e; --text-muted: #898781;
  --grid: #e1e0d9; --axis: #c3c2b7; --series-1: #2a78d6; --meter-track: #cde2fb; --ring: rgba(11,11,11,0.10);
  --good: #0ca30c; --warning: #fab219; --critical: #d03b3b; --amber-text: #8a5a00; --link: #3d5a73;
}
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) .viz-root {
    color-scheme: dark;
    --page: #0e1013; --surface-1: #15181d; --text-primary: #f0efec; --text-secondary: #c3c2b7; --text-muted: #898781;
    --grid: #262b33; --axis: #353b45; --series-1: #3987e5; --meter-track: #184f95; --ring: rgba(255,255,255,0.09); --amber-text: #fab219; --link: #86b6c6;
  }
}
:root[data-theme="dark"] .viz-root {
  color-scheme: dark;
  --page: #0e1013; --surface-1: #15181d; --text-primary: #f0efec; --text-secondary: #c3c2b7; --text-muted: #898781;
  --grid: #262b33; --axis: #353b45; --series-1: #3987e5; --meter-track: #184f95; --ring: rgba(255,255,255,0.09); --amber-text: #fab219; --link: #86b6c6;
}
* { box-sizing: border-box; }
body { margin: 0; }
.viz-root { background: var(--page); color: var(--text-primary); font-family: "Roboto", system-ui, -apple-system, "Segoe UI", sans-serif; min-height: 100vh; padding: 0 0 80px; }
.wrap { max-width: 1440px; margin: 0 auto; padding: 24px 24px 0; }
a { color: var(--link); text-underline-offset: 2px; }
a:hover { color: var(--text-primary); }
td a, .dr-list a { text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); } td a:hover, td a:focus-visible, .dr-list a:hover, .dr-list a:focus-visible { text-decoration-color: currentColor; }
@media (max-width: 520px) { .wrap, .topbar-in { padding-left: 16px; padding-right: 16px; } }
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
.p90m { color: var(--text-muted); font-size: 12px; white-space: nowrap; }
@media (max-width: 640px) { .p90m { display: none; } }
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
th.num, td.num { text-align: right; }
td.num { font-variant-numeric: tabular-nums; }
@media (min-width: 721px) { th.num + th:not(.num), td.num + td:not(.num) { padding-left: 24px; } } /* a number column never touches the next text column */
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
.dots { position: relative; display: flex; flex-wrap: wrap; gap: 4px; margin: 0 0 10px; }
.dots i { cursor: pointer; }
.dots:focus-visible { outline: 2px solid var(--series-1); outline-offset: 4px; border-radius: 6px; }
.dots i.cur { box-shadow: 0 0 0 2px var(--surface-1), 0 0 0 4px var(--text-muted); }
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
.totop { position: fixed; right: 20px; bottom: 20px; z-index: 30; font: inherit; font-size: 13px; font-weight: 600; color: var(--text-primary); background: color-mix(in srgb, var(--surface-1) 92%, transparent); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); border: 1px solid var(--ring); border-radius: 999px; padding: 8px 14px; cursor: pointer; box-shadow: 0 2px 10px rgba(0,0,0,0.18); }
.totop:hover { border-color: var(--axis); } .totop:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.totop[hidden] { display: none; }
h1[tabindex="-1"]:focus { outline: none; }
@media (max-width: 520px) { .totop { right: 12px; bottom: 12px; } }
.none { color: var(--text-muted); font-size: 14px; margin: 10px 0; }
.linkcards { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-bottom: 16px; }
.linkcard { display: block; background: var(--surface-1); border-radius: 12px; box-shadow: 0 0 0 1px var(--ring); padding: 12px 16px; color: var(--text-primary); text-decoration: none; }
.linkcard:hover, .linkcard:focus-visible { box-shadow: 0 0 0 1px var(--series-1); }
.linkcard strong { display: block; font-size: 15px; font-weight: 600; color: var(--link); }
.linkcard span { color: var(--text-secondary); font-size: 14px; }
tr.noreport > td { color: var(--text-muted); }
.topbar { position: sticky; top: 0; z-index: 40; background: color-mix(in srgb, var(--page) 90%, transparent); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); border-bottom: 1px solid var(--grid); }
.topbar-in { max-width: 1440px; margin: 0 auto; padding: 0 24px; min-height: 52px; display: flex; align-items: center; gap: 6px 16px; flex-wrap: wrap; }
.crumbs { display: flex; align-items: baseline; gap: 10px; font-size: 14px; color: var(--text-secondary); min-width: 0; flex-wrap: wrap; }
.crumbs strong { color: var(--text-primary); font-size: 15px; font-weight: 600; }
.crumbs .sep { color: var(--axis); }
.crumbs [aria-current] { color: var(--text-primary); }
.toplinks { margin-left: auto; display: flex; align-items: center; gap: 6px 16px; flex-wrap: wrap; font-size: 13px; }
.toplinks a { color: var(--text-secondary); text-decoration: none; }
.toplinks a:hover, .toplinks a:focus-visible { color: var(--text-primary); text-decoration: underline; }
@media (max-width: 640px) {
  .topbar-in { min-height: 44px; gap: 2px 12px; }
  .crumb-author, .sum-opt { display: none; }
  .crumbs { flex: 1 1 0; }
  .toplinks { order: 3; flex-basis: 100%; margin-left: 0; font-size: 12.5px; gap: 4px 14px; padding-bottom: 6px; }
  .topbar-in > .theme-btn { margin-left: auto; width: 32px; height: 32px; }
}
.sumbar { max-height: 0; opacity: 0; overflow: hidden; visibility: hidden; border-top: 1px solid transparent; transition: max-height 0.2s ease, opacity 0.2s ease, visibility 0s linear 0.2s; }
.sumbar.on { max-height: 80px; opacity: 1; visibility: visible; border-top-color: var(--grid); transition: max-height 0.2s ease, opacity 0.2s ease; }
@media (prefers-reduced-motion: reduce) { .sumbar, .sumbar.on { transition: none; } }
.sumbar .topbar-in { min-height: 38px; font-size: 13px; color: var(--text-secondary); gap: 4px 18px; padding-top: 4px; padding-bottom: 4px; }
.sumbar strong { color: var(--text-primary); font-weight: 600; }
.sdot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; background: var(--good); }
.sdot.warning { background: var(--warning); } .sdot.critical { background: var(--critical); }
#packages, #minutes, #bars .bar-row, #pkgs tbody tr, #runs tbody tr { scroll-margin-top: calc(var(--bar-h, 96px) + 16px); }
.attn { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; margin: 0 0 16px; padding: 10px 14px; border-radius: 12px; background: var(--surface-1); box-shadow: 0 0 0 1px var(--ring); }
.attn .lead { font-size: 13px; font-weight: 600; color: var(--text-secondary); margin-right: 4px; }
.attn button { font: inherit; font-size: 13px; padding: 5px 11px; border-radius: 999px; border: 1px solid var(--ring); background: var(--surface-1); color: var(--text-primary); cursor: pointer; }
.attn button.critical { border-color: color-mix(in srgb, var(--critical) 60%, var(--ring)); background: color-mix(in srgb, var(--critical) 10%, var(--surface-1)); }
.attn button.warning { border-color: color-mix(in srgb, var(--warning) 60%, var(--ring)); background: color-mix(in srgb, var(--warning) 12%, var(--surface-1)); }
.attn button[data-n="0"] { color: var(--text-muted); background: none; }
.attn button[aria-pressed=true] { outline: 2px solid var(--series-1); outline-offset: 1px; }
.attn button:focus-visible, .more:focus-visible, .fonly input:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.bar-tools { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 0 0 8px; font-size: 13px; color: var(--text-secondary); }
.bar-tools input[type=search] { flex: 1 1 200px; max-width: 280px; font: inherit; font-size: 14px; color: var(--text-primary); background: var(--surface-1); border: 1px solid var(--ring); border-radius: 10px; padding: 7px 10px; min-width: 0; }
.bar-tools input:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.bar-tools .sortr { margin-left: auto; display: inline-flex; align-items: center; gap: 8px 12px; flex-wrap: wrap; }
@media (max-width: 720px) { .bar-tools .sortr { margin-left: 0; } }
#barnote { margin: 0 0 10px; font-size: 13px; color: var(--text-muted); }
.bar-tools label { display: inline-flex; align-items: center; gap: 6px; }
.bar-tools select { font: inherit; font-size: 14px; color: var(--text-primary); background: var(--surface-1); border: 1px solid var(--ring); border-radius: 10px; padding: 6px 10px; }
.bar-tools select:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
.more { font: inherit; font-size: 13px; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--ring); background: var(--surface-1); color: var(--text-primary); cursor: pointer; }
.more:hover { border-color: var(--axis); }
.pkmore { margin: 10px 0 0; }
.fonly { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-secondary); margin: 8px 0; }
.info::before { content: 'i'; display: inline-grid; place-items: center; width: 14px; height: 14px; margin-right: 5px; border-radius: 50%; border: 1px solid var(--text-muted); color: var(--text-muted); font-size: 10px; font-style: italic; font-weight: 700; vertical-align: 1px; }
.how .info { margin-right: 14px; white-space: nowrap; }
.namebtn { font: inherit; color: inherit; background: none; border: 0; padding: 0; text-align: left; cursor: pointer; text-decoration: underline dotted var(--text-muted); text-underline-offset: 3px; overflow-wrap: anywhere; }
.namebtn:hover { text-decoration-style: solid; }
.namebtn:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; border-radius: 4px; }
dialog.drawer { margin: 0 0 0 auto; height: 100%; max-height: none; width: min(380px, 100%); border: 0; padding: 18px 20px; background: var(--surface-1); color: var(--text-primary); box-shadow: -8px 0 24px rgba(0,0,0,0.25); overflow-y: auto; }
dialog.drawer::backdrop { background: rgba(0,0,0,0.35); }
.dr-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.dr-head h2 { font-size: 18px; margin: 0; overflow-wrap: anywhere; }
.dr-list { display: grid; grid-template-columns: auto 1fr; gap: 8px 18px; margin: 0 0 14px; font-size: 14px; }
.dr-list dt { color: var(--text-secondary); } .dr-list dd { margin: 0; font-variant-numeric: tabular-nums; }
.dr-spark { margin: 0 0 12px; }
.dr-spark svg { width: 100%; height: 56px; display: block; overflow: visible; }
.dr-spark .sp-line { fill: none; stroke: var(--series-1); stroke-width: 1.8; stroke-linejoin: round; stroke-linecap: round; }
.dr-spark .sp-last { fill: var(--series-1); }
.dr-spark .sp-fail { fill: var(--critical); stroke: var(--surface-1); stroke-width: 1.5; }
.dr-actions { margin: 14px 0 0; }
.dr-list a { color: var(--link); }
#pkgs tbody tr.rowlink { cursor: pointer; }
.dr-note { color: var(--text-secondary); font-size: 13.5px; margin: 0 0 8px; }
footer { color: var(--text-muted); font-size: 13px; margin-top: 24px; }`;
export const PAGE_STYLE = pageStyle();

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
const TOP = 8;
function barChart({ title, subtitle, rows, pills }) {
  const max = niceMax(Math.max(...rows.map((r) => r.value ?? 0), 1));
  return `
  <figure class="card wide">
    <figcaption><h2>${esc(title)}</h2><p class="sub">${esc(subtitle)}</p></figcaption>
    <div class="bar-tools" id="bar-tools" hidden>
      <input type="search" id="bq" placeholder="Search packages..." aria-label="Search the bars" autocomplete="off">
      <div class="pills" role="group" aria-label="Filter the bars">${pills.map(([k, label, n]) => `<button type="button" class="pill" data-bf="${k}" aria-pressed="${k === 'all'}">${esc(label)}<span class="n">${n}</span></button>`).join('')}</div>
      <span class="sortr"><label>Sort by <select id="barsel" aria-label="Sort the bars"><option value="med">Slowest median</option><option value="p90">Highest p90</option><option value="gap">Highest p90 spread</option><option value="var">Most variable</option></select></label>
      <button type="button" class="more" id="barmore" aria-expanded="false"${rows.length <= TOP ? ' hidden' : ''}>Show all ${rows.length}</button></span>
    </div>
    <p id="barnote" aria-live="polite">Bar length is the median job time.</p>
    <p class="none" id="barnone" hidden>No packages match. Clear the search or choose All.</p>
    <div class="plot bars" id="bars" role="list" aria-label="${esc(title)}">
      ${rows.map((r) => `<div class="bar-row" role="listitem" tabindex="0" data-name="${esc(r.name)}" data-group="${r.group}"${r.wide ? ' data-wide="1"' : ''} data-value="${esc(fmtSec(r.value))}" data-p90="${esc(fmtSec(r.p90))}" data-m-med="${r.value ?? -1}" data-m-p90="${r.p90 ?? -1}" data-m-gap="${r.gap ?? -1}" data-m-var="${r.ratio ?? -1}" data-t-med="${esc(fmtSec(r.value))}" data-t-p90="${esc(fmtSec(r.p90))}" data-t-gap="${r.gap === null ? '—' : '+' + esc(fmtSec(r.gap))}" data-t-var="${r.ratio === null ? '—' : r.ratio + 'x'}">
        <span class="cat">${esc(r.name)}</span>
        <span class="track"><span class="bar" style="width:${(((r.value ?? 0) / max) * 78).toFixed(1)}%"></span><span class="value">${esc(fmtSec(r.value))}</span><span class="p90m">(p90 ${esc(fmtSec(r.p90))})</span></span>
      </div>`).join('')}
    </div>
  </figure>`;
}

// The status says how a package is now; the pass rate and last failure keep the
// history. A single failure used to read "Has failures" for the whole window, long
// after the package had passed run after run.
// A run's result in colour, an icon and words (never colour alone): green passed, red failed, yellow for a run that
// passed with some jobs failing, or that ended some other way (cancelled, timed out).
export function runResult(t) {
  const some = t.conclusion === 'success' && t.jobPassPct !== null && t.jobPassPct < 100;
  const [cls, icon, label] = t.conclusion === 'success' ? (some ? ['warning', '!', 'success, some jobs failed'] : ['good', '✓', 'success'])
    : t.conclusion === 'failure' ? ['critical', '✕', 'failure'] : ['warning', '!', t.conclusion ?? 'unknown'];
  return `<span class="status ${cls}"><span class="icon" aria-hidden="true">${icon}</span>${esc(label)}</span>`;
}

export function statusOf(p) {
  if (p.latest === 'failure') return { cls: 'critical', icon: '✕', label: 'Failing' };
  if (p.flaky > 0) return { cls: 'warning', icon: '!', label: `Flaky (${p.flaky})` };
  if (p.passRate !== null && p.passRate < 100) return { cls: 'good', icon: '✓', label: 'Recovered' };
  return { cls: 'good', icon: '✓', label: 'Stable' };
}

// author: the name in the breadcrumb. The build passes the portfolio owner's name; by default it is the repository owner, so a page for someone else's repository never names the wrong person.
export function renderHtml(metrics, { repo, generatedAt, reportsHref = null, tracesHref = null, monitoringHtml = '', author = repo.split('/')[0] }) {
  const { overall, packages, trend } = metrics;
  const pctClass = (v) => (v === null ? 'warning' : v >= 100 ? 'good' : v >= 90 ? 'warning' : 'critical');
  const minPts = trend.map((t) => ({ y: t.minutes, label: `#${t.number}`, event: t.event, pass: fmtPct(t.jobPassPct), date: day(t.createdAt), note: t.conclusion === 'success' ? '' : ` · ${t.conclusion}` }));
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
  const banner = `<p class="banner ${health.cls}" role="status"><span class="icon" aria-hidden="true">${health.icon}</span><span><strong>${health.label}:</strong> ${failing > 0 ? `${failing} package${failing === 1 ? '' : 's'} failing now (${esc(failingNames.slice(0, 3).join(', '))}${failingNames.length > 3 ? ` and ${failingNames.length - 3} more` : ''})` : lastRun && lastRun.conclusion !== 'success' ? `no package failed its latest run, but the latest run (#${lastRun.number}) ${word(lastRun.conclusion)}` : 'every package passed its latest run'}; ${passed}/${trend.length} ${esc(overall.branch)} runs passed${failedRuns.length ? ` (${esc(failedRuns.map((t) => `#${t.number} ${t.event} ${word(t.conclusion).replace(/^was /, '')}`).join(', '))}${failing === 0 && lastRun?.conclusion === 'success' ? ', since recovered' : ''})` : ''}; ${flaky} flaky · ${overall.jobs} CI jobs${overall.distinctPackages != null ? ` across ${overall.distinctPackages} packages` : ''} · Updated ${esc(utcDay(generatedAt))}</span></p>`;
  const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const dots = trend.map((t) => `<i class="${t.conclusion !== 'success' ? 'critical' : t.jobPassPct !== null && t.jobPassPct < 100 ? 'warning' : ''}" title="Run #${t.number} · ${esc(fmtPct(t.jobPassPct))} of jobs passed" data-run="#${t.number}" data-event="${esc(t.event)}" data-pct="${esc(fmtPct(t.jobPassPct))}" data-min="${t.minutes ?? '—'} min" data-date="${esc(day(t.createdAt))}"></i>`).join('');
  const passCard = `<section class="card passcard" aria-labelledby="pass-h">
    <h2 id="pass-h">Job pass rate</h2><p class="sub">Share of package jobs that passed in the latest run${lastRun ? ` (#${lastRun.number})` : ''}. One dot per run, oldest first.</p>
    <div class="pr-big ${pctClass(lastRun?.jobPassPct ?? null)}">${esc(fmtPct(lastRun?.jobPassPct ?? null))}</div>
    <div class="dots" id="dots" tabindex="0" role="img" aria-label="One dot per run, oldest first: ${passed} green, ${trend.length - passed} not">${dots}</div>
    <p class="dots-key"><span><i></i> passed</span><span><i class="warning"></i> some jobs failed</span><span><i class="critical"></i> run failed</span></p>
    <p class="pr-facts">${overall.jobs} active jobs · ${failing} failing now · ${flaky} flaky</p>
    ${lastRun ? `<div class="pr-latest"><b>Latest run (#${lastRun.number})</b>${esc(lastRun.event)}, ${esc(lastRun.conclusion)}; ${esc(fmtPct(lastRun.jobPassPct))} of jobs passed in ${lastRun.minutes ?? '—'} min</div>` : ''}
  </section>`;
  // Each tile: [label, value, colour, badge, tooltip]. Colour is never the only signal: the badge says it in words.
  const FAILING_TIP = `Packages whose latest run on ${overall.branch} failed. A run that failed earlier and has since passed does not count here; it shows as a red mark on Run duration and in the run list.`;
  const FLAKY_TIP = 'Failed, then passed on a re-run or on the same commit, on any branch.';
  const P90_TIP = '90% of runs finish faster than this.';
  const tiles = [
    [`CI runs on ${overall.branch}`, String(overall.runs), '', `Last ${overall.runs} commits`, ''],
    ['Runs fully green', fmtPct(overall.runPassRate), pctClass(overall.runPassRate), `${passed === trend.length ? '✓ ' : ''}${passed}/${trend.length} passing`, ''],
    ['Median run time', overall.medianRunMinutes === null ? '—' : `${overall.medianRunMinutes} min`, slowAll.length ? 'warning' : 'good', slowAll.length ? `! ${slowAll.length} slow run${slowAll.length === 1 ? '' : 's'} (over 2x median)` : '✓ No slow runs', ''],
    ['Failing now', String(failing), failing ? 'critical' : 'good', failing ? `✕ ${failing} failing` : '✓ Stable', FAILING_TIP],
    ['Flaky job results', String(flaky), flaky ? 'warning' : 'good', flaky ? `! ${flaky} flaky` : '✓ No flakiness', FLAKY_TIP],
  ];
  // Top bar: where you are, the links that used to sit in the intro, and the theme button. Under it a
  // compact summary that slides in once the tiles have scrolled away, so the health is always in view.
  const topbar = `<header class="topbar">
  <div class="topbar-in">
    <nav class="crumbs" aria-label="You are here"><strong class="crumb-author">${esc(author)}</strong><span class="sep crumb-author" aria-hidden="true">/</span><span>${esc(repo.split('/').pop())}</span><span class="sep" aria-hidden="true">/</span><span aria-current="page">CI Dashboard</span></nav>
    <div class="toplinks">${reportsHref ? `<a href="${esc(reportsHref)}">Test reports <span aria-hidden="true">↗</span></a>` : ''}${tracesHref ? `<a href="${esc(tracesHref)}">Langfuse traces <span aria-hidden="true">↗</span></a>` : ''}<a href="https://github.com/${esc(repo)}/actions" target="_blank" rel="noopener">GitHub Actions <span aria-hidden="true">↗</span></a></div>
    <button type="button" id="theme" class="theme-btn" aria-label="Switch to dark mode" title="Switch to dark mode" hidden>${SUN}</button>
  </div>
  <div class="sumbar" id="sumbar" aria-hidden="true"><div class="topbar-in"><span><span class="sdot ${health.cls}"></span><strong>${health.label}</strong></span><span class="sum-opt">${overall.runs} runs</span><span>${esc(fmtPct(overall.runPassRate))} green</span><span class="sum-opt">${overall.medianRunMinutes === null ? '—' : `${overall.medianRunMinutes} min`} median</span><span>${failing} failing</span><span>${flaky} flaky</span></div></div>
</header>`;
  const groupOf = (p) => (p.latest === 'failure' ? 'failing' : p.flaky > 0 ? 'flaky' : p.passRate !== null && p.passRate < 100 ? 'recovered' : 'stable');
  const slowNames = new Set([...packages].sort((a, b) => (b.medianSeconds ?? 0) - (a.medianSeconds ?? 0)).slice(0, 5).map((p) => p.name));
  // A wide p90: the slowest 1 run in 10 takes more than twice the median, so the time is hard to predict.
  const isWide = (p) => p.p90Seconds !== null && p.medianSeconds > 0 && p.p90Seconds > 2 * p.medianSeconds;
  const counts = { all: packages.length, slowest: slowNames.size, failing: 0, flaky: 0, recovered: 0, wide: packages.filter(isWide).length };
  for (const p of packages) { const g = groupOf(p); if (counts[g] !== undefined) counts[g] += 1; }
  const needs = counts.failing + counts.flaky + counts.recovered + counts.wide;
  const attn = `<div class="attn" id="attn" role="group" aria-label="Needs attention" hidden><span class="lead">${needs ? 'Needs attention' : 'Nothing needs attention'}</span>${[
    ['failing', 'failing now', 'critical'], ['flaky', 'flaky', 'warning'], ['recovered', 'recovered', ''], ['wide', 'with a wide p90', ''],
  ].map(([k, l, c]) => `<button type="button" class="${counts[k] ? c : ''}" data-f="${k}" data-n="${counts[k]}" aria-pressed="false">${counts[k]} ${l}</button>`).join('')}</div>`;
  const info = (label, tip) => `<span class="tip info" tabindex="0" data-tip="${esc(tip)}">${esc(label)}</span>`;
  const toolbar = `<div class="tools" id="tools" hidden>
      <input type="search" id="q" placeholder="Search packages" aria-label="Search packages" autocomplete="off">
      <div class="pills" role="group" aria-label="Filter by status">${['all', 'slowest', 'failing', 'flaky', 'recovered', 'wide'].map((k) => `<button type="button" class="pill" data-f="${k}" aria-pressed="${k === 'all'}">${k === 'wide' ? 'Wide p90' : k[0].toUpperCase() + k.slice(1)}<span class="n">${counts[k]}</span></button>`).join('')}</div>
      <label class="sortsel">Sort by <select id="sortsel" aria-label="Sort packages"><option value="">Default</option><option value="0">Package</option><option value="1">Pass rate</option><option value="3">Median</option><option value="4">p90</option><option value="5">Status</option></select></label>
      <span class="shown" id="shown" aria-live="polite"></span>
    </div>
    <p class="none" id="none" hidden>No packages match. Clear the search or choose All.</p>`;
  const byDuration = [...packages].sort((a, b) => (b.medianSeconds ?? 0) - (a.medianSeconds ?? 0))
    .map((p) => ({ name: p.name, group: groupOf(p), wide: isWide(p), value: p.medianSeconds, p90: p.p90Seconds, gap: p.p90Seconds !== null && p.medianSeconds !== null ? p.p90Seconds - p.medianSeconds : null, ratio: p.p90Seconds !== null && p.medianSeconds > 0 ? Math.round((p.p90Seconds / p.medianSeconds) * 10) / 10 : null }));
  // Data for the tooltip script; "<" is escaped so the JSON can't close the script tag.
  const chartData = JSON.stringify({
    minutes: { points: minPts, unit: 'min' },
    repo,
    pkgs: Object.fromEntries(packages.map((p) => [p.name, { h: p.history ?? [], lf: p.lastFailureRun ?? null }])),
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
${topbar}
<div class="wrap">
  <div class="titlebar"><h1>CI Dashboard</h1></div>
  ${banner}
  <p class="lede">Results of the last ${overall.runs} CI runs on <code>${esc(overall.branch)}</code> of <strong>${esc(repo)}</strong>, across ${overall.distinctPackages != null ? `${overall.jobs} CI jobs from ${overall.distinctPackages} package${overall.distinctPackages === 1 ? '' : 's'}` : `${overall.jobs} CI jobs`}${overall.otherRuns ? `; ${overall.otherRuns} runs on other branches were checked for flaky jobs only` : ''}. Generated ${esc(utcDay(generatedAt))}.</p>

  <section class="tiles" aria-label="Summary">
    ${tiles.map(([l, v, c, b, tip]) => `<div class="tile ${c}"><div class="label">${tip ? `<span class="tip" tabindex="0" data-tip="${esc(tip)}">${esc(l)}</span>` : esc(l)}</div><div class="value">${esc(v)}</div><span class="badge">${esc(b)}</span></div>`).join('')}
  </section>

  ${attn}

  <section class="charts top">
    ${lineChart({ id: 'minutes', title: 'Run duration', subtitle: `Wall-clock minutes per CI run (${minPts[0]?.label ?? ''} to ${minPts.at(-1)?.label ?? ''}); the dashed line is the median`, points: minPts, yMax: niceMax(Math.max(...minPts.map((p) => p.y ?? 0), median ?? 0, 1)), format: (v) => `${Math.round(v * 10) / 10} min`, wide: true, median, slow, fails })}
    ${passCard}
  </section>

  ${barChart({ title: 'Median job time by package', pills: [['all', 'All', packages.length], ['slow', 'Slowest > 1m', packages.filter((p) => p.medianSeconds > 60).length], ['fast', 'Fastest < 30s', packages.filter((p) => p.medianSeconds !== null && p.medianSeconds < 30).length], ['recovered', 'Recovered', counts.recovered], ['wide', 'Wide p90', counts.wide]], subtitle: byDuration.length > TOP ? `Slowest first, ${TOP} at a time with Show all for the rest; click a bar for the package details` : 'Slowest first; hover or focus a bar for the 90th percentile', rows: byDuration })}

  ${monitoringHtml}

  <section class="card wide" id="packages">
    <h2>Packages</h2>
    <p class="sub">Pass rate over the last ${overall.runs} runs on <code>${esc(overall.branch)}</code>; a failure on a feature branch does not count. Status is how a package stands now.</p>
    <p class="how">${info('p90', P90_TIP)}${info('Flaky', FLAKY_TIP)}${info('Recovered', `Failed earlier in these ${overall.runs} runs and has passed since.`)}${info('Failing', `Its latest run on ${overall.branch} failed.`)}${info('Wide p90', 'The slowest 1 run in 10 takes more than twice the median, so the time is hard to predict.')}</p>
    ${toolbar}
    <div class="table-wrap">
    <table class="stack" id="pkgs">
      <thead><tr><th data-sort="text">Package</th><th data-sort="num">Pass rate</th><th class="num" data-sort="num">Results</th><th class="num" data-sort="num">Median</th><th class="num" data-sort="num"><span class="tip" tabindex="0" data-tip="${P90_TIP}">p90</span></th><th data-sort="text">Status</th><th data-sort="num">Last failure</th></tr></thead>
      <tbody>
      ${packages.map((p) => {
        const s = statusOf(p);
        return `<tr data-name="${esc(p.name)}" data-group="${groupOf(p)}"${slowNames.has(p.name) ? ' data-slow="1"' : ''}${isWide(p) ? ' data-wide="1"' : ''}><td data-v="${esc(p.name)}">${esc(p.name)}</td><td data-label="Pass rate" data-v="${p.passRate ?? -1}"><span class="meter" aria-hidden="true"><span style="width:${p.passRate ?? 0}%"></span></span>${esc(fmtPct(p.passRate))}</td><td class="num" data-label="Results" data-v="${p.results}">${p.results}</td><td class="num" data-label="Median" data-v="${p.medianSeconds ?? -1}">${esc(fmtSec(p.medianSeconds))}</td><td class="num" data-label="p90" data-v="${p.p90Seconds ?? -1}">${esc(fmtSec(p.p90Seconds))}</td><td data-label="Status" data-v="${esc(s.label)}"><span class="status ${s.cls}"><span class="icon" aria-hidden="true">${s.icon}</span>${esc(s.label)}</span></td><td data-label="Last failure" data-v="${p.lastFailure ? Date.parse(p.lastFailure) || 0 : 0}">${esc(day(p.lastFailure))}</td></tr>`;
      }).join('')}
      </tbody>
    </table>
    </div>
    <p class="pkmore"><button type="button" class="more" id="pkmore" aria-expanded="false" hidden></button></p>
    <details>
      <summary>Show run-by-run data <span class="count">${trend.length} runs</span></summary>
      <label class="fonly" id="fonlyl" title="Every run that did not pass, cancelled ones included" hidden><input type="checkbox" id="fonly"> Failures only <span class="count">${failedRuns.length}</span></label>
      <div class="table-wrap"><table class="stack" id="runs">
        <thead><tr><th data-sort="num">Run</th><th data-sort="num">Date</th><th data-sort="text">Trigger</th><th data-sort="text">Result</th><th class="num" data-sort="num">Jobs passed</th><th class="num" data-sort="num">Minutes</th></tr></thead>
        <tbody>${trend.map((t) => `<tr id="run-${t.number}"><td data-v="${t.number}">#${t.number}</td><td data-label="Date" data-v="${Date.parse(t.createdAt) || 0}">${esc(day(t.createdAt))}</td><td data-label="Trigger" data-v="${esc(t.event)}">${esc(t.event)}</td><td data-label="Result" data-v="${esc(t.conclusion)}">${runResult(t)}</td><td class="num" data-label="Jobs passed" data-v="${t.jobPassPct ?? -1}">${esc(fmtPct(t.jobPassPct))}</td><td class="num" data-label="Minutes" data-v="${t.minutes ?? -1}">${t.minutes ?? '—'}</td></tr>`).join('')}</tbody>
      </table></div>
    </details>
  </section>

  <footer>Built from the GitHub Actions API by packages/ci-dashboard.</footer>
</div>
<dialog class="drawer" id="drawer" aria-labelledby="dr-h">
  <div class="dr-head"><h2 id="dr-h"></h2><button type="button" class="more" id="dr-x">Close</button></div>
  <dl class="dr-list" id="dr-list"></dl>
  <div class="dr-spark" id="dr-spark"></div>
  <div id="dr-notes"></div>
  <p class="dr-actions"><button type="button" class="more" id="dr-show">Show in the table</button></p>
</dialog>
${TOP_BUTTON}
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
  const topbar = document.querySelector('.topbar'), sumbar = document.getElementById('sumbar'), tilesEl = document.querySelector('.tiles');
  const navH = () => topbar.querySelector('.topbar-in').offsetHeight;
  // The bar is taller on a phone, where it wraps: the offset follows its real height, and a jump to a row stops below it.
  let watcher = null;
  function watchTiles() {
    root.style.setProperty('--bar-h', navH() + 44 + 'px');
    if (!sumbar || !tilesEl || !('IntersectionObserver' in window)) return;
    if (watcher) watcher.disconnect();
    // The tiles are above the screen (not merely below it): then their numbers are repeated in the bar.
    watcher = new IntersectionObserver(([e]) => {
      const on = !e.isIntersecting && e.boundingClientRect.bottom < 0;
      sumbar.classList.toggle('on', on);
      sumbar.setAttribute('aria-hidden', String(!on));
    }, { rootMargin: '-' + navH() + 'px 0px 0px 0px' });
    watcher.observe(tilesEl);
  }
  watchTiles();
  if ('ResizeObserver' in window) new ResizeObserver(watchTiles).observe(topbar.querySelector('.topbar-in'));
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

  // The pass-rate strip: hover, focus or arrow keys show the run; a click opens it in the run-by-run table.
  const dotsBox = document.getElementById('dots');
  if (dotsBox) {
    const ds = [...dotsBox.querySelectorAll('i')];
    let cur = ds.length - 1;
    const showDot = (i) => {
      cur = Math.max(0, Math.min(ds.length - 1, i));
      ds.forEach((x, k) => x.classList.toggle('cur', k === cur && document.activeElement === dotsBox));
      const d = ds[cur];
      show(dotsBox, d.offsetLeft + d.offsetWidth / 2, d.offsetTop, 'Run ' + d.dataset.run + ' · ' + d.dataset.event, d.dataset.pct + ' of jobs passed · ' + d.dataset.min + ' · ' + d.dataset.date);
    };
    const hideDot = () => { hide(); ds.forEach((x) => x.classList.remove('cur')); };
    ds.forEach((d, i) => {
      d.removeAttribute('title'); // the floating tooltip replaces the plain one
      d.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') showDot(i); }); // a tap goes straight to the run
      d.addEventListener('click', () => openRun(d.dataset.run));
    });
    dotsBox.addEventListener('pointerleave', hideDot);
    dotsBox.addEventListener('focus', () => showDot(cur));
    dotsBox.addEventListener('blur', hideDot);
    dotsBox.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { showDot(cur - 1); e.preventDefault(); }
      if (e.key === 'ArrowRight') { showDot(cur + 1); e.preventDefault(); }
      if (e.key === 'Enter') { openRun(ds[cur].dataset.run); e.preventDefault(); }
    });
  }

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
      show(plot, xv * scale, hit.y.baseVal.value * scale, value, 'Run ' + p.label + ' · ' + p.event + ' · ' + p.pass + ' of jobs passed · ' + p.date + (p.note || ''));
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
  const PAGE = 12, attnBox = document.getElementById('attn'), more = document.getElementById('pkmore');
  let filter = 'all', expanded = false, ready = false;
  const STATUSES = ['all', 'slowest', 'failing', 'flaky', 'recovered', 'wide'];
  const SORTKEYS = ['package', 'pass', 'results', 'median', 'p90', 'status', 'lastfailure'];
  // The view lives in the address, so a link shows what you were looking at: ?status=recovered&q=api&sort=-p90&bars=var&failures=1&pkg=api
  function save() {
    if (!ready) return;
    // Only the keys this page owns are rewritten; a tag such as utm_source on the link stays.
    const p = new URLSearchParams(location.search);
    ['status', 'q', 'sort', 'bars', 'barq', 'barf', 'failures', 'pkg'].forEach((k) => p.delete(k));
    if (filter !== 'all') p.set('status', filter);
    if (q.value.trim()) p.set('q', q.value.trim());
    const th = [...pkgs.tHead.rows[0].cells].find((c) => c.hasAttribute('aria-sort'));
    if (th) p.set('sort', (th.getAttribute('aria-sort') === 'descending' ? '-' : '') + SORTKEYS[th.cellIndex]);
    if (barsel.value !== 'med') p.set('bars', barsel.value);
    if (bq.value.trim()) p.set('barq', bq.value.trim());
    if (barFilter !== 'all') p.set('barf', barFilter);
    if (fonly.checked) p.set('failures', '1');
    if (drawer.open) p.set('pkg', drawer.dataset.name);
    const s = p.toString();
    try { history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash); } catch (e) { /* a page opened some other way cannot change its address */ }
  }
  const pkgRows = () => [...pkgs.tBodies[0].rows];
  pkgRows().forEach((r, i) => { r.dataset.i = i; });
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  // Twelve rows at a time: the rest wait behind one button, so the table never runs off the screen.
  function apply() {
    const term = q.value.trim().toLowerCase();
    let n = 0, vis = 0;
    for (const r of pkgRows()) {
      const ok = (!term || r.dataset.name.toLowerCase().includes(term)) && (filter === 'all' || (filter === 'slowest' ? r.dataset.slow === '1' : filter === 'wide' ? r.dataset.wide === '1' : r.dataset.group === filter));
      if (ok) n++;
      r.hidden = !ok || (!expanded && n > PAGE);
      if (!r.hidden) vis++;
    }
    shown.textContent = vis + ' of ' + pkgRows().length + ' shown';
    none.hidden = n > 0;
    more.hidden = n <= PAGE;
    more.textContent = expanded ? 'Show first ' + PAGE : 'Show all ' + n;
    more.setAttribute('aria-expanded', String(expanded));
    save();
  }
  function setFilter(f) {
    filter = f; expanded = false;
    document.querySelectorAll('.pill, #attn button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.f === f)));
    apply();
  }
  tools.hidden = false; attnBox.hidden = false;
  q.addEventListener('input', () => { expanded = false; apply(); });
  more.addEventListener('click', () => { expanded = !expanded; apply(); });
  tools.querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => setFilter(b.dataset.f)));
  // A pill in the Needs attention strip filters the table below; pressing it again clears the filter.
  attnBox.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    setFilter(filter === b.dataset.f ? 'all' : b.dataset.f);
    document.getElementById('packages').scrollIntoView({ block: 'start', behavior: smooth() });
  }));
  function sortBy(table, col, dir) {
    const th = table.tHead.rows[0].cells[col], num = th.dataset.sort === 'num';
    const body = table.tBodies[0], rows = [...body.rows];
    rows.sort((a, b) => {
      const x = a.cells[col].dataset.v ?? a.cells[col].textContent, y = b.cells[col].dataset.v ?? b.cells[col].textContent;
      return (num ? Number(x) - Number(y) : x.localeCompare(y)) * (dir === 'ascending' ? 1 : -1);
    });
    rows.forEach((r) => body.append(r));
    if (table === pkgs) apply();
    if (table === pkgs) sel.value = [0, 1, 3, 4, 5].includes(col) && dir === (th.dataset.sort === 'num' ? 'descending' : 'ascending') ? String(col) : '';
    [...table.tHead.rows[0].cells].forEach((c) => { if (c === th) c.setAttribute('aria-sort', dir); else c.removeAttribute('aria-sort'); });
    if (table === pkgs) save();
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
      apply();
      return;
    }
    const col = Number(e.target.value);
    sortBy(pkgs, col, pkgs.tHead.rows[0].cells[col].dataset.sort === 'num' ? 'descending' : 'ascending');
  });
  apply();

  // Run-by-run: Failures only hides every run that passed.
  const fonly = document.getElementById('fonly');
  const applyRuns = () => { [...runs.tBodies[0].rows].forEach((r) => { r.hidden = fonly.checked && r.cells[3].dataset.v === 'success'; }); save(); };
  fonly.addEventListener('change', applyRuns);
  document.getElementById('fonlyl').hidden = false;

  // Median job time by package: search, filter pills and a sort menu act together; the top 8 of what matches show first.
  const bars = [...document.querySelectorAll('#bars .bar-row')], barsel = document.getElementById('barsel'), barmore = document.getElementById('barmore');
  const bq = document.getElementById('bq'), barnone = document.getElementById('barnone'), barPills = [...document.querySelectorAll('#bar-tools .pill')];
  const BARFILTERS = ['all', 'slow', 'fast', 'recovered', 'wide'];
  const NOTES = { med: 'Bar length is the median job time.', p90: 'Bar length is the 90th percentile: 9 runs in 10 finish faster.', gap: 'Bar length is p90 minus median: how much slower the slow runs are.', var: 'Bar length is p90 divided by median: 1.0x means steady.' };
  let allBars = false, barFilter = 'all';
  function setBarFilter(f) { barFilter = f; barPills.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.bf === f))); }
  const barOk = (r, term) => {
    if (term && !r.dataset.name.toLowerCase().includes(term)) return false;
    const med = Number(r.dataset.mMed);
    return barFilter === 'all' || (barFilter === 'slow' ? med > 60 : barFilter === 'fast' ? med >= 0 && med < 30 : barFilter === 'recovered' ? r.dataset.group === 'recovered' : r.dataset.wide === '1');
  };
  function paintBars() {
    const m = barsel.value, key = m[0].toUpperCase() + m.slice(1), val = (r) => Number(r.dataset['m' + key]);
    const term = bq.value.trim().toLowerCase();
    const match = bars.filter((r) => barOk(r, term)).sort((a, b) => val(b) - val(a));
    const max = Math.max(...match.map(val), 1);
    const body = document.getElementById('bars');
    const f0 = barFilter;
    barPills.forEach((b) => { barFilter = b.dataset.bf; b.querySelector('.n').textContent = bars.filter((r) => barOk(r, term)).length; });
    barFilter = f0;
    bars.forEach((r) => { if (!match.includes(r)) r.hidden = true; });
    match.forEach((r, i) => {
      body.append(r);
      r.querySelector('.bar').style.width = (Math.max(val(r), 0) / max * 78).toFixed(1) + '%';
      r.querySelector('.value').textContent = r.dataset['t' + key];
      r.querySelector('.p90m').textContent = m === 'p90' ? '(median ' + r.dataset.tMed + ')' : '(p90 ' + r.dataset.tP90 + ')';
      r.hidden = !allBars && i >= ${TOP};
    });
    document.getElementById('barnote').textContent = NOTES[m];
    barnone.hidden = match.length > 0;
    barmore.hidden = match.length <= ${TOP};
    barmore.textContent = allBars ? 'Show the top ${TOP}' : 'Show all ' + match.length;
    barmore.setAttribute('aria-expanded', String(allBars));
    save();
  }
  barsel.addEventListener('change', paintBars);
  bq.addEventListener('input', () => { allBars = false; paintBars(); });
  barPills.forEach((b) => b.addEventListener('click', () => { setBarFilter(b.dataset.bf); allBars = false; paintBars(); }));
  barmore.addEventListener('click', () => { allBars = !allBars; paintBars(); });
  paintBars();
  document.getElementById('bar-tools').hidden = false;

  // Cross-highlight: a point on Run duration to its run row, and Show in the table to a package row.
  function flash(el) {
    document.querySelectorAll('tr.hl, .bar-row.hl').forEach((x) => x.classList.remove('hl'));
    el.classList.add('hl');
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  // A point on Run duration, or a dot on the pass-rate strip, opens that run in the run-by-run table.
  function openRun(label) {
    const tr = document.getElementById('run-' + String(label).replace('#', ''));
    if (!tr) return;
    tr.closest('details').open = true;
    if (tr.hidden) { fonly.checked = false; applyRuns(); }
    flash(tr);
  }
  document.querySelectorAll('#minutes .hit').forEach((hit) => {
    const pts = data.minutes.points;
    const pick = (i) => openRun(pts[i].label);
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

  // A package name opens a small panel with its numbers. It is a native dialog, so Escape closes it and focus stays inside.
  const drawer = document.getElementById('drawer'), drList = document.getElementById('dr-list'), drNotes = document.getElementById('dr-notes'), drSpark = document.getElementById('dr-spark');
  let opener = null;
  // Job time over the recent runs; a failed run is a red dot.
  function sparkline(h) {
    drSpark.replaceChildren();
    const pts = h.filter((x) => x.seconds !== null);
    if (pts.length < 2) return;
    const NS = 'http://www.w3.org/2000/svg', W = 320, H = 56, P = 6, max = Math.max(...pts.map((x) => x.seconds), 1);
    const X = (i) => P + (i * (W - 2 * P)) / (pts.length - 1), Y = (v) => H - P - (v / max) * (H - 2 * P);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Job time over the last ' + pts.length + ' runs');
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('class', 'sp-line');
    line.setAttribute('points', pts.map((x, i) => X(i).toFixed(1) + ',' + Y(x.seconds).toFixed(1)).join(' '));
    svg.append(line);
    pts.forEach((x, i) => {
      if (x.passed && i !== pts.length - 1) return;
      const c = document.createElementNS(NS, 'circle'), t = document.createElementNS(NS, 'title');
      c.setAttribute('cx', X(i).toFixed(1)); c.setAttribute('cy', Y(x.seconds).toFixed(1)); c.setAttribute('r', x.passed ? 3 : 3.5);
      c.setAttribute('class', x.passed ? 'sp-last' : 'sp-fail');
      t.textContent = 'Run #' + x.run + (x.passed ? '' : ' failed') + ': ' + x.seconds + ' s';
      c.append(t); svg.append(c);
    });
    const cap = document.createElement('p');
    cap.className = 'dr-note';
    cap.textContent = 'Job time over the last ' + pts.length + ' runs with a recorded time; a red dot is a failed run.';
    drSpark.append(svg, cap);
  }
  function openDrawer(name, from) {
    const r = pkgRows().find((x) => x.dataset.name === name);
    if (!r) return;
    const c = r.cells;
    document.getElementById('dr-h').textContent = name;
    drList.replaceChildren();
    let lastDd = null;
    [['Status', c[5].dataset.v], ['Pass rate', c[1].textContent], ['Results', c[2].textContent], ['Median job time', c[3].textContent], ['p90', c[4].textContent], ['Last failure', c[6].textContent]].forEach(([k, v]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = k; dd.textContent = v;
      drList.append(dt, dd);
      if (k === 'Last failure') lastDd = dd;
    });
    const info = data.pkgs[name] || { h: [], lf: null };
    if (info.lf && lastDd) {
      const a = document.createElement('a'), dd = lastDd;
      a.href = 'https://github.com/' + encodeURI(data.repo) + '/actions/runs/' + Number(info.lf.id);
      a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Run #' + Number(info.lf.number) + ' \u2197';
      dd.append(' · ', a);
    }
    sparkline(info.h);
    drNotes.replaceChildren();
    const notes = [];
    if (r.dataset.wide === '1') notes.push('Wide p90: the slowest 1 run in 10 takes more than twice the median.');
    if (r.dataset.group === 'recovered') notes.push('Failed earlier in these runs and has passed since.');
    if (r.dataset.group === 'flaky') notes.push('Failed, then passed on a re-run or on the same commit.');
    if (r.dataset.group === 'failing') notes.push('Its latest run on main failed.');
    notes.forEach((t) => { const p = document.createElement('p'); p.className = 'dr-note'; p.textContent = t; drNotes.append(p); });
    drawer.dataset.name = name;
    opener = from || r.cells[0].querySelector('.namebtn');
    if (!drawer.open) drawer.showModal();
    save();
  }
  pkgRows().forEach((r) => {
    const cell = r.cells[0], b = document.createElement('button');
    b.type = 'button'; b.className = 'namebtn'; b.textContent = r.dataset.name;
    b.title = 'Show the details of ' + r.dataset.name;
    cell.replaceChildren(b);
    b.addEventListener('click', () => openDrawer(r.dataset.name, b));
    r.classList.add('rowlink');
    r.addEventListener('click', (e) => { if (!e.target.closest('.namebtn')) openDrawer(r.dataset.name, b); });
  });
  // A bar opens the same panel as a table row.
  bars.forEach((row) => {
    row.addEventListener('click', () => openDrawer(row.dataset.name, row));
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { openDrawer(row.dataset.name, row); e.preventDefault(); } });
  });
  document.getElementById('dr-show').addEventListener('click', () => {
    const name = drawer.dataset.name;
    opener = null; // the row is about to be highlighted: focus must not pull the page back to the bar
    drawer.close();
    q.value = ''; setFilter('all'); expanded = true; apply();
    const tr = pkgRows().find((x) => x.dataset.name === name);
    if (tr) flash(tr);
  });
  document.getElementById('dr-x').addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', (e) => { if (e.target !== drawer) return; const b = drawer.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) drawer.close(); });
  drawer.addEventListener('close', () => { save(); if (opener && opener.isConnected) opener.focus(); opener = null; });

  // Open the view the address describes. Anything it does not recognize is ignored, then the address is rewritten to what is on screen.
  const params = new URLSearchParams(location.search);
  const st = params.get('status');
  if (STATUSES.includes(st)) setFilter(st);
  if (params.get('q')) { q.value = params.get('q').slice(0, 80); apply(); }
  const so = params.get('sort') || '', soDesc = so.startsWith('-'), soCol = SORTKEYS.indexOf(soDesc ? so.slice(1) : so);
  if (soCol >= 0) sortBy(pkgs, soCol, soDesc ? 'descending' : 'ascending');
  const bs = params.get('bars'), bf = params.get('barf');
  if (Object.hasOwn(NOTES, bs ?? '')) barsel.value = bs;
  if (BARFILTERS.includes(bf)) setBarFilter(bf);
  if (params.get('barq')) bq.value = params.get('barq').slice(0, 80);
  paintBars();
  if (params.get('failures') === '1') { fonly.checked = true; runs.closest('details').open = true; applyRuns(); }
  ready = true;
  if (params.get('pkg')) openDrawer(params.get('pkg'));
  save();
})();
</script>
<script>${TOP_SCRIPT}</script>
</body>
</html>
`;
}
