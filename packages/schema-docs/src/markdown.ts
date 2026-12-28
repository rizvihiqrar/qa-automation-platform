// Writes the data dictionary as one Markdown file. The layout is fixed, headings are Title Case, and the file is LF only, so a checked-in copy compares byte for byte.
import { describeRelationship, diagramLines, kindLabel, keyLabels, NEEDS_DESCRIPTION, typeLabel, type DocTable, type Dictionary } from './dictionary.ts';
import { fence, mdCell, plural, visible } from './text.ts';

const row = (cells: string[]): string => `| ${cells.join(' | ')} |`;
const rule = (n: number): string => row(Array.from({ length: n }, () => '---'));
const describe = (d: string | null): string => (d === null ? NEEDS_DESCRIPTION : mdCell(d));

function tableSection(t: DocTable, d: Dictionary): string[] {
  const out: string[] = [`### ${mdCell(t.name)}`, ''];
  out.push(`- Description: ${describe(t.description)}`);
  out.push(`- Kind: ${kindLabel(t)}`);
  if (t.kind === 'table') out.push(`- Primary Key: ${t.primaryKey.length === 0 ? '(none)' : mdCell(t.primaryKey.join(', '))}`);
  const masked = t.columns.filter((c) => c.masked).map((c) => c.name);
  if (masked.length > 0) out.push(`- Masked In Samples: ${mdCell(masked.join(', '))}`);
  out.push('', '#### Columns', '');
  if (t.columns.length === 0) out.push('This table has no columns to show.');
  else {
    out.push(row(['Column', 'Type', 'Required', 'Default', 'Key', 'Description']), rule(6));
    for (const c of t.columns) out.push(row([mdCell(c.name), mdCell(typeLabel(c)), c.notNull ? 'Yes' : 'No', c.default === null ? '' : mdCell(c.default), mdCell(keyLabels(c, t.primaryKey.length).join(', ')), describe(c.description)]));
  }
  if (t.foreignKeys.length > 0) {
    out.push('', '#### Foreign Keys', '', row(['Columns', 'References', 'On Update', 'On Delete']), rule(4));
    for (const fk of t.foreignKeys) out.push(row([mdCell(fk.from.join(', ')), mdCell(`${fk.table} (${fk.to.length === 0 ? 'primary key' : fk.to.join(', ')})${fk.targetExists ? '' : ' (table is missing)'}`), mdCell(fk.onUpdate), mdCell(fk.onDelete)]));
  }
  if (t.indexes.length > 0) {
    out.push('', '#### Indexes', '', row(['Name', 'Kind', 'Unique', 'Columns', 'Partial']), rule(5));
    for (const ix of t.indexes) out.push(row([mdCell(ix.name), mdCell(ix.kind), ix.unique ? 'Yes' : 'No', mdCell(ix.columns.join(', ')), ix.partial ? 'Yes' : 'No']));
  }
  if (t.samples !== null) {
    out.push('', '#### Sample Rows', '');
    if (t.samples.rows.length === 0) out.push('No rows.');
    else {
      out.push(row(t.samples.columns.map(mdCell)), rule(t.samples.columns.length));
      const masked = t.samples.masked;
      for (const r of t.samples.rows) out.push(row(r.map((v, i) => (masked[i] === true ? '***' : v === null ? '*NULL*' : mdCell(v)))));
      out.push('', `The first ${plural(t.samples.rows.length, 'row')}. Text over ${d.maxCellLength} characters is cut and ends with an ellipsis. Masked columns show \\*\\*\\*.`);
    }
  }
  return out;
}

/** The whole dictionary as Markdown. */
export function renderMarkdown(d: Dictionary): string {
  const c = d.counts;
  const out: string[] = [`# Data Dictionary: ${mdCell(d.title)}`, '', '## Overview', ''];
  out.push(`- Tables: ${c.tables}`, `- Views: ${c.views}`, `- Columns: ${c.columns}`, `- Foreign Keys: ${c.foreignKeys}`, `- Indexes: ${c.indexes}`);
  out.push(`- Columns With A Description: ${c.documentedColumns} of ${c.columns}`);
  out.push(`- ${NEEDS_DESCRIPTION}: ${plural(c.undocumentedColumns, 'column')} and ${plural(c.undocumentedTables, 'table or view', 'tables or views')}`);
  out.push(`- Columns Masked In Samples: ${c.maskedColumns}`);
  out.push('', row(['Name', 'Kind', 'Columns', 'Description']), rule(4));
  for (const t of d.tables) out.push(row([mdCell(t.name), t.kind === 'view' ? 'View' : 'Table', String(t.columns.length), describe(t.description)]));
  out.push('', '## Relationships', '');
  if (d.relationships.length === 0) out.push('No foreign keys are declared.');
  else {
    out.push(`${plural(d.relationships.length, 'foreign key')}, each shown as the child columns pointing at the parent columns.`, '');
    for (const r of d.relationships) out.push(`- ${mdCell(describeRelationship(r))}`);
    const diagram = diagramLines(d.relationships).map(visible).join('\n');
    const f = fence(diagram);
    out.push('', 'The same relationships as a plain-text diagram, child to parent:', '', `${f}text`, diagram, f);
  }
  out.push('', '## Tables', '');
  if (d.tables.length === 0) out.push('The database has no tables or views.');
  d.tables.forEach((t, i) => {
    if (i > 0) out.push('');
    out.push(...tableSection(t, d));
  });
  return `${out.join('\n')}\n`;
}
