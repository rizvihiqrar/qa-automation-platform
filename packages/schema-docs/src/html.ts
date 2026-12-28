// Writes the data dictionary as one self-contained page: no script, no network, no web address. Light and dark follow the reader's setting; nothing relies on colour alone.
import { describeRelationship, diagramLines, kindLabel, keyLabels, NEEDS_DESCRIPTION, typeLabel, type DocTable, type Dictionary } from './dictionary.ts';
import { htmlEscape as h, plural, visible } from './text.ts';

const CSS = `
:root{color-scheme:light dark;--bg:#f8fafc;--fg:#0f172a;--muted:#475569;--card:#ffffff;--line:#94a3b8;--accent:#1d4ed8;--flag-bg:#fef3c7;--flag-fg:#78350f}
@media (prefers-color-scheme:dark){:root{--bg:#0f172a;--fg:#f1f5f9;--muted:#cbd5e1;--card:#1e293b;--line:#64748b;--accent:#7dd3fc;--flag-bg:#451a03;--flag-fg:#fde68a}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 "Segoe UI",Helvetica,Arial,sans-serif}
main{max-width:1100px;margin:0 auto;padding:16px}
h1{font-size:1.75rem;margin:16px 0 8px}h2{font-size:1.35rem;margin:32px 0 8px}h3{font-size:1.15rem;margin:0 0 8px;overflow-wrap:anywhere}h4{font-size:1rem;margin:16px 0 4px}
a{color:var(--accent);text-decoration:underline}
a:focus-visible,[tabindex]:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.status{padding:12px 16px;border:2px solid var(--line);border-radius:8px;background:var(--card)}
nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
nav a{display:inline-flex;align-items:center;min-height:44px;min-width:44px;padding:0 14px;border:1px solid var(--line);border-radius:8px;background:var(--card)}
section.table{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:16px;margin:16px 0}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
th{background:var(--bg)}
.flag{display:inline-block;padding:2px 8px;border:2px dashed var(--flag-fg);border-radius:6px;background:var(--flag-bg);color:var(--flag-fg);font-weight:600}
.null{font-style:italic;color:var(--muted)}
pre{overflow-x:auto;padding:12px;border:1px solid var(--line);border-radius:8px;background:var(--bg)}
code{font-family:Consolas,Menlo,"DejaVu Sans Mono",monospace}
ul.facts{padding-left:20px}
@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
`.trim();

const flag = (): string => `<span class="flag">${NEEDS_DESCRIPTION}</span>`;
const desc = (d: string | null): string => (d === null ? flag() : h(d));

function grid(label: string, head: string[], rows: string[][]): string {
  const th = head.map((x) => `<th scope="col">${h(x)}</th>`).join('');
  const body = rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('\n');
  return `<div class="scroll" role="region" aria-label="${h(label)}" tabindex="0"><table><thead><tr>${th}</tr></thead><tbody>\n${body}\n</tbody></table></div>`;
}

function tableSection(t: DocTable, i: number, d: Dictionary): string {
  const out: string[] = [`<section class="table" id="t${i}" aria-labelledby="t${i}-h">`, `<h3 id="t${i}-h">${h(t.name)}</h3>`];
  out.push('<ul class="facts">', `<li>Description: ${desc(t.description)}</li>`, `<li>Kind: ${h(kindLabel(t))}</li>`);
  if (t.kind === 'table') out.push(`<li>Primary Key: ${t.primaryKey.length === 0 ? '(none)' : h(t.primaryKey.join(', '))}</li>`);
  const masked = t.columns.filter((c) => c.masked).map((c) => c.name);
  if (masked.length > 0) out.push(`<li>Masked In Samples: ${h(masked.join(', '))}</li>`);
  out.push('</ul>', '<h4>Columns</h4>');
  if (t.columns.length === 0) out.push('<p>This table has no columns to show.</p>');
  else out.push(grid(`Columns of ${t.name}`, ['Column', 'Type', 'Required', 'Default', 'Key', 'Description'], t.columns.map((c) => [h(c.name), h(typeLabel(c)), c.notNull ? 'Yes' : 'No', c.default === null ? '' : h(c.default), h(keyLabels(c, t.primaryKey.length).join(', ')), desc(c.description)])));
  if (t.foreignKeys.length > 0) out.push('<h4>Foreign Keys</h4>', grid(`Foreign keys of ${t.name}`, ['Columns', 'References', 'On Update', 'On Delete'], t.foreignKeys.map((fk) => [h(fk.from.join(', ')), h(`${fk.table} (${fk.to.length === 0 ? 'primary key' : fk.to.join(', ')})${fk.targetExists ? '' : ' (table is missing)'}`), h(fk.onUpdate), h(fk.onDelete)])));
  if (t.indexes.length > 0) out.push('<h4>Indexes</h4>', grid(`Indexes of ${t.name}`, ['Name', 'Kind', 'Unique', 'Columns', 'Partial'], t.indexes.map((ix) => [h(ix.name), h(ix.kind), ix.unique ? 'Yes' : 'No', h(ix.columns.join(', ')), ix.partial ? 'Yes' : 'No'])));
  if (t.samples !== null) {
    out.push('<h4>Sample Rows</h4>');
    if (t.samples.rows.length === 0) out.push('<p>No rows.</p>');
    else out.push(grid(`Sample rows of ${t.name}`, t.samples.columns, t.samples.rows.map((r) => r.map((v) => (v === null ? '<span class="null">NULL</span>' : h(v))))), `<p>The first ${plural(t.samples.rows.length, 'row')}. Text over ${d.maxCellLength} characters is cut and ends with an ellipsis. Masked columns show ***.</p>`);
  }
  out.push('</section>');
  return out.join('\n');
}

/** The whole dictionary as one HTML page. */
export function renderHtml(d: Dictionary): string {
  const c = d.counts;
  const out: string[] = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">',
    `<title>Data Dictionary: ${h(d.title)}</title>`,
    `<style>\n${CSS}\n</style>`,
    '</head>',
    '<body>',
    '<main>',
    `<h1>Data Dictionary: ${h(d.title)}</h1>`,
    `<p class="status" role="status">${plural(c.tables, 'table')}, ${plural(c.views, 'view')}, ${plural(c.columns, 'column')}, ${plural(c.foreignKeys, 'foreign key')} and ${plural(c.indexes, 'index', 'indexes')}. ${c.documentedColumns} of ${c.columns} columns have a description. ${NEEDS_DESCRIPTION}: ${plural(c.undocumentedColumns, 'column')} and ${plural(c.undocumentedTables, 'table or view', 'tables or views')}.</p>`,
    '<h2>Overview</h2>',
  ];
  out.push(grid('Tables and views', ['Name', 'Kind', 'Columns', 'Description'], d.tables.map((t, i) => [`<a href="#t${i}">${h(t.name)}</a>`, t.kind === 'view' ? 'View' : 'Table', String(t.columns.length), desc(t.description)])));
  out.push('<h2>Relationships</h2>');
  if (d.relationships.length === 0) out.push('<p>No foreign keys are declared.</p>');
  else out.push(`<p>${plural(d.relationships.length, 'foreign key')}, each shown as the child columns pointing at the parent columns.</p>`, '<ul>', ...d.relationships.map((r) => `<li>${h(describeRelationship(r))}</li>`), '</ul>', '<p>The same relationships as a plain-text diagram, child to parent:</p>', `<pre tabindex="0" role="region" aria-label="Relationship diagram"><code>${h(diagramLines(d.relationships).map(visible).join('\n'))}</code></pre>`);
  out.push('<h2>Tables</h2>');
  if (d.tables.length === 0) out.push('<p>The database has no tables or views.</p>');
  else out.push('<nav aria-label="Jump to a table"><ul>', ...d.tables.map((t, i) => `<li><a href="#t${i}">${h(t.name)}</a></li>`), '</ul></nav>');
  d.tables.forEach((t, i) => out.push(tableSection(t, i, d)));
  out.push('</main>', '</body>', '</html>');
  return `${out.join('\n')}\n`;
}
