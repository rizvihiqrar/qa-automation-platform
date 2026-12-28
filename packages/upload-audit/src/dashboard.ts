// Builds the usage dashboard: one self-contained HTML page made from the CSV files the runner wrote.
// No network, no libraries: inline CSS, inline SVG and a small inline script that only adds filter buttons.
import fs from 'node:fs';
import path from 'node:path';
import { parseCsv, unguardFormula } from './csv.ts';
import { MANIFEST_FILE, type Manifest, type ManifestQuery } from './runner.ts';

export class DashboardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DashboardError';
  }
}

export const esc = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

export interface Table {
  query: ManifestQuery;
  columns: string[];
  rows: string[][];
}

export function readInput(dir: string): { manifest: Manifest; tables: Table[] } {
  const manifestPath = path.join(dir, MANIFEST_FILE);
  if (!fs.existsSync(manifestPath)) throw new DashboardError(`No ${MANIFEST_FILE} in ${dir}. Run the queries first: upload-audit run --db <file> --out ${dir}`);
  let manifest: Manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
  } catch {
    throw new DashboardError(`${manifestPath} is not valid JSON.`);
  }
  if (manifest === null || typeof manifest !== "object" || !Array.isArray(manifest.queries)) throw new DashboardError(`${manifestPath} has no list of queries.`);
  manifest.queries.forEach((q, i) => {
    const bad = typeof q !== "object" || q === null ? "is not an object" : typeof q.name !== "string" || !/^[a-z0-9-]+$/.test(q.name) ? "has no valid name" : typeof q.title !== "string" ? "has no title" : q.kind !== "problem" && q.kind !== "summary" ? "has a kind that is not problem or summary" : !Array.isArray(q.columns) || q.columns.some((c) => typeof c !== "string") ? "has no list of columns" : "";
    if (bad) throw new DashboardError(`${manifestPath}: query ${i + 1} ${bad}.`);
  });
  const tables = manifest.queries.map((query) => {
    const file = path.join(dir, `${query.name}.csv`);
    if (!/^[a-z0-9-]+$/.test(query.name) || !fs.existsSync(file)) throw new DashboardError(`The CSV for ${query.name} is missing in ${dir}.`);
    const { columns, rows } = parseCsv(fs.readFileSync(file, 'utf8'));
    if (columns.join(',') !== query.columns.join(',')) throw new DashboardError(`${query.name}.csv does not match ${MANIFEST_FILE} (different columns). Run the queries again.`);
    return { query, columns, rows: rows.map((r) => r.map(unguardFormula)) };
  });
  return { manifest, tables };
}

interface Day {
  day: string;
  lines: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The per-day bars as inline SVG. A day with no upload gets a hatched stub and its date in the list under the chart. */
export function chartSvg(days: Day[]): string {
  const width = 960;
  const height = 260;
  const left = 52;
  const right = 12;
  const top = 20;
  const bottom = 44;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const max = Math.max(1, ...days.map((d) => d.lines));
  const step = plotW / days.length;
  const barW = Math.max(2, step - 2);
  const y = (v: number): number => top + plotH - (v / max) * plotH;
  const parts: string[] = [];
  const empty = days.filter((d) => d.lines === 0);
  parts.push(`<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-labelledby="chart-title chart-desc" focusable="false">`);
  parts.push(`<title id="chart-title">Lines uploaded per working day</title>`);
  parts.push(`<desc id="chart-desc">${days.length} working days, the most lines in one day was ${max}, ${empty.length} ${empty.length === 1 ? 'day' : 'days'} with no upload.</desc>`);
  parts.push('<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="hatch-bg"/><line x1="0" y1="0" x2="0" y2="6" class="hatch-line"/></pattern></defs>');
  for (const tick of new Set([0, Math.round(max / 2), max])) {
    parts.push(`<line x1="${left}" x2="${width - right}" y1="${y(tick).toFixed(1)}" y2="${y(tick).toFixed(1)}" class="grid"/>`);
    parts.push(`<text x="${left - 6}" y="${(y(tick) + 4).toFixed(1)}" text-anchor="end" class="axis">${tick}</text>`);
  }
  let lastMonth = '';
  days.forEach((d, i) => {
    const x = left + i * step;
    const month = d.day.slice(0, 7);
    if (month !== lastMonth) {
      lastMonth = month;
      parts.push(`<text x="${x.toFixed(1)}" y="${height - 24}" class="axis">${MONTHS[Number(month.slice(5, 7)) - 1] ?? month} ${esc(d.day.slice(0, 4))}</text>`);
    }
    if (d.lines === 0) {
      parts.push(`<rect x="${x.toFixed(1)}" y="${y(max * 0.18).toFixed(1)}" width="${barW.toFixed(1)}" height="${(top + plotH - y(max * 0.18)).toFixed(1)}" fill="url(#hatch)" class="gap"><title>${esc(d.day)}: no upload</title></rect>`);
    } else {
      parts.push(`<rect x="${x.toFixed(1)}" y="${y(d.lines).toFixed(1)}" width="${barW.toFixed(1)}" height="${(top + plotH - y(d.lines)).toFixed(1)}" class="bar"><title>${esc(d.day)}: ${d.lines} ${d.lines === 1 ? 'line' : 'lines'}</title></rect>`);
    }
  });
  parts.push(`<text x="${left}" y="${height - 6}" class="axis">Solid bar: lines uploaded that day. Hatched bar: no upload that working day.</text>`);
  parts.push('</svg>');
  return parts.join('\n');
}

const CSS = `
:root{color-scheme:light dark;--bg:#ffffff;--fg:#1b1b1f;--muted:#4a4d57;--card:#f3f4f8;--line:#c9ccd6;--accent:#0b57d0;--bad:#b3261e;--ok:#146c2e;--focus:#0b57d0}
@media (prefers-color-scheme:dark){:root{--bg:#121316;--fg:#ececf1;--muted:#b4b7c4;--card:#1d1f26;--line:#3b3e4a;--accent:#8ab4f8;--bad:#f2b8b5;--ok:#7fd99a;--focus:#8ab4f8}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font-family:Roboto,"Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif;font-size:16px;line-height:1.5}
main{max-width:1040px;margin:0 auto;padding:16px}
h1{font-size:1.75rem;margin:.5rem 0}
h2{font-size:1.25rem;margin:2rem 0 .5rem}
p{margin:.4rem 0}
.muted{color:var(--muted)}
.skip{position:absolute;left:-999px;top:0;background:var(--bg);color:var(--fg);padding:12px 16px;border:2px solid var(--focus)}
.skip:focus{left:8px;top:8px;z-index:2}
a:focus-visible,button:focus-visible,[tabindex]:focus-visible,summary:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.status{padding:12px 16px;border:2px solid var(--line);border-radius:8px;background:var(--card);font-weight:600}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;padding:0;list-style:none;margin:0}
.card{border:2px solid var(--line);border-radius:8px;padding:12px 16px;background:var(--card)}
.card .count{font-size:2rem;font-weight:700;line-height:1.1}
.card .state{font-weight:600}
.card.flagged{border-style:solid;border-color:var(--bad)}
.card.flagged .state{color:var(--bad)}
.card.clear .state{color:var(--ok)}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.filters button{min-height:44px;min-width:44px;padding:8px 14px;border:2px solid var(--accent);border-radius:8px;background:transparent;color:var(--fg);font:inherit;cursor:pointer;transition:background-color .15s}
.filters button[aria-pressed="true"]{background:var(--accent);color:var(--bg);font-weight:700}
.filters button[aria-pressed="true"]::before{content:"\\2713\\00a0"}
.chart{border:2px solid var(--line);border-radius:8px;padding:8px;background:var(--card)}
.chart .axis{fill:var(--muted);font-size:12px}
.chart .grid{stroke:var(--line);stroke-width:1}
.chart .bar{fill:var(--accent)}
.chart .gap{stroke:var(--bad);stroke-width:2}
.chart .hatch-bg{fill:var(--card)}
.chart .hatch-line{stroke:var(--bad);stroke-width:3}
.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-size:.9rem}
th,td{padding:8px 12px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap}
th{background:var(--card)}
details{margin:12px 0}
summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:600}
section[hidden]{display:none}
footer{margin:2rem 0 1rem;color:var(--muted);font-size:.9rem}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
`;

const SCRIPT = `
(function () {
  var sections = Array.prototype.slice.call(document.querySelectorAll('section[data-problem]'));
  var host = document.getElementById('filters');
  var status = document.getElementById('status');
  if (!host || !status || sections.length === 0) return;
  var original = status.textContent;
  var buttons = [];
  function show(name) {
    sections.forEach(function (s) { s.hidden = name !== 'all' && s.id !== name; });
    buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-name') === name)); });
    if (name === 'all') { status.textContent = original; return; }
    var s = document.getElementById(name);
    status.textContent = 'Showing ' + s.getAttribute('data-title') + ': ' + s.getAttribute('data-count') + ' flagged.';
  }
  function add(name, label) {
    var b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('data-name', name);
    b.textContent = label;
    b.addEventListener('click', function () { show(name); });
    host.appendChild(b);
    buttons.push(b);
  }
  add('all', 'Show All');
  sections.forEach(function (s) { add(s.id, s.getAttribute('data-title') + ' (' + s.getAttribute('data-count') + ')'); });
  show('all');
})();
`;

function tableHtml(t: Table, label: string): string {
  const head = t.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join('');
  const body = t.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('\n');
  return `<div class="scroll" role="region" aria-label="${esc(label)}" tabindex="0"><table><thead><tr>${head}</tr></thead><tbody>\n${body}\n</tbody></table></div>`;
}

export function buildDashboard(manifest: Manifest, tables: Table[]): string {
  const problems = tables.filter((t) => t.query.kind === 'problem');
  const flagged = problems.filter((t) => t.rows.length > 0);
  const total = problems.reduce((n, t) => n + t.rows.length, 0);
  const usage = tables.find((t) => t.query.name === 'usage-by-day');
  const summary = `${tables.length} ${tables.length === 1 ? 'query' : 'queries'} run. ${total} ${total === 1 ? 'problem' : 'problems'} flagged in ${flagged.length} of ${problems.length} problem checks.`;
  const out: string[] = [];
  out.push('<!DOCTYPE html>', '<html lang="en">', '<head>', '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">', '<title>Upload Audit Dashboard</title>', `<style>${CSS}</style>`, '</head>', '<body>');
  out.push('<a class="skip" href="#main">Skip To Main Content</a>', '<main id="main">');
  out.push('<h1>Upload Audit Dashboard</h1>');
  out.push(`<p class="muted">${esc(manifest.company)} (made-up data)${manifest.periodStart ? `, ${esc(manifest.periodStart)} to ${esc(manifest.periodEnd)}` : ''}</p>`);
  out.push(`<p class="status" id="status" role="status">${esc(summary)}</p>`);
  out.push('<h2>Problems By Type</h2>', '<ul class="cards">');
  for (const t of problems) {
    const n = t.rows.length;
    out.push(`<li class="card ${n > 0 ? 'flagged' : 'clear'}"><span class="count">${n}</span> <span class="name">${esc(t.query.title)}</span><br><span class="state">${n > 0 ? 'Flagged' : 'None found'}</span></li>`);
  }
  out.push('</ul>');
  out.push('<h2>Uploads Per Day</h2>');
  if (usage) {
    const dayIdx = usage.columns.indexOf('day');
    const linesIdx = usage.columns.indexOf('lines');
    if (dayIdx === -1 || linesIdx === -1 || usage.rows.length === 0) {
      out.push('<p>The usage-by-day output has no days to draw.</p>');
    } else {
      const days: Day[] = usage.rows.map((r) => ({ day: r[dayIdx] as string, lines: Number(r[linesIdx]) || 0 }));
      const empty = days.filter((d) => d.lines === 0).map((d) => d.day);
      out.push(`<div class="chart">${chartSvg(days)}</div>`);
      out.push(`<p>${empty.length === 0 ? 'Every working day has an upload.' : `Working days with no upload (${empty.length}): ${esc(empty.join(', '))}.`}</p>`);
      out.push('<details><summary>Show The Numbers Behind The Chart</summary>', tableHtml(usage, 'Lines uploaded per working day'), '</details>');
    }
  } else {
    out.push('<p>No usage-by-day output was found, so there is no chart. Run that query to see it.</p>');
  }
  out.push('<h2>Flagged Rows</h2>', '<div class="filters" id="filters" role="group" aria-label="Filter flagged rows by problem type"></div>');
  if (flagged.length === 0) out.push('<p>Nothing was flagged.</p>');
  for (const t of flagged) {
    out.push(`<section id="${esc(t.query.name)}" data-problem="1" data-title="${esc(t.query.title)}" data-count="${t.rows.length}" aria-labelledby="h-${esc(t.query.name)}">`);
    out.push(`<h3 id="h-${esc(t.query.name)}">${esc(t.query.title)} (${t.rows.length})</h3>`);
    out.push(`<p><strong>Finds:</strong> ${esc(t.query.finds)}</p>`, `<p><strong>Why it matters:</strong> ${esc(t.query.why)}</p>`);
    out.push(tableHtml(t, `${t.query.title} rows`), '</section>');
  }
  for (const t of tables.filter((x) => x.query.kind === 'summary' && x.query.name !== 'usage-by-day')) {
    out.push(`<h2>${esc(t.query.title)}</h2>`, `<p>${esc(t.query.finds)}</p>`, tableHtml(t, t.query.title));
  }
  out.push('<footer>Made from the CSV files of <code>upload-audit run</code>. Read-only: nothing here changes the database.</footer>');
  out.push('</main>', `<script>${SCRIPT}</script>`, '</body>', '</html>');
  return `${out.join('\n')}\n`;
}

export function writeDashboard(inDir: string, outFile: string): { file: string; bytes: number } {
  const { manifest, tables } = readInput(inDir);
  const html = buildDashboard(manifest, tables);
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, html);
  return { file: outFile, bytes: Buffer.byteLength(html) };
}
