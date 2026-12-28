// Joins what the catalogue says with the descriptions, the mask list and the sample rows into one plain model. The Markdown, the page and the JSON are all drawn from it.
import type { DatabaseSync } from 'node:sqlite';
import { findColumn, findTable, maskMatcher, type Config, type Descriptions } from './config.ts';
import { readSamples, type Column, type ForeignKey, type IndexInfo, type Metadata, type Samples, type TableInfo } from './meta.ts';
import { byName } from './text.ts';

export const NEEDS_DESCRIPTION = 'Needs A Description';

export interface DocColumn extends Column {
  description: string | null;
  masked: boolean;
  isForeignKey: boolean;
}

export interface DocTable {
  name: string;
  kind: 'table' | 'view';
  withoutRowid: boolean;
  strict: boolean;
  description: string | null;
  columns: DocColumn[];
  primaryKey: string[];
  foreignKeys: ForeignKey[];
  indexes: IndexInfo[];
  samples: Samples | null;
}

export interface Relationship {
  from: string;
  fromColumns: string[];
  to: string;
  toColumns: string[];
  targetExists: boolean;
  onDelete: string;
}

export interface Counts {
  tables: number;
  views: number;
  columns: number;
  foreignKeys: number;
  indexes: number;
  documentedColumns: number;
  undocumentedColumns: number;
  undocumentedTables: number;
  maskedColumns: number;
}

export interface Dictionary {
  title: string;
  sampleRows: number;
  maxCellLength: number;
  tables: DocTable[];
  relationships: Relationship[];
  counts: Counts;
}

export interface BuildOptions {
  title: string;
  config: Config;
  descriptions: Descriptions;
  /** When given, sample rows are read from this database; when null, the dictionary has no samples. */
  db: DatabaseSync | null;
}

export function buildDictionary(meta: Metadata, opts: BuildOptions): Dictionary {
  const { config, descriptions } = opts;
  const tables: DocTable[] = meta.tables.map((t) => docTable(t, opts));
  const relationships: Relationship[] = [];
  for (const t of meta.tables) {
    for (const fk of t.foreignKeys) relationships.push({ from: t.name, fromColumns: fk.from, to: fk.table, toColumns: fk.to, targetExists: fk.targetExists, onDelete: fk.onDelete });
  }
  relationships.sort((a, b) => byName(a.from, b.from) || byName(a.to, b.to) || byName(a.fromColumns.join(','), b.fromColumns.join(',')));
  const allColumns = tables.flatMap((t) => t.columns);
  const counts: Counts = {
    tables: tables.filter((t) => t.kind === 'table').length,
    views: tables.filter((t) => t.kind === 'view').length,
    columns: allColumns.length,
    foreignKeys: relationships.length,
    indexes: tables.reduce((n, t) => n + t.indexes.length, 0),
    documentedColumns: allColumns.filter((c) => c.description !== null).length,
    undocumentedColumns: allColumns.filter((c) => c.description === null).length,
    undocumentedTables: tables.filter((t) => t.description === null).length,
    maskedColumns: allColumns.filter((c) => c.masked).length,
  };
  return { title: opts.title, sampleRows: opts.db === null ? 0 : config.sampleRows, maxCellLength: config.maxCellLength, tables, relationships, counts };
}

function docTable(t: TableInfo, opts: BuildOptions): DocTable {
  const info = findTable(opts.descriptions, t.name);
  const isMasked = maskMatcher(opts.config, t.name);
  const fkColumns = new Set(t.foreignKeys.flatMap((fk) => fk.from));
  const columns: DocColumn[] = t.columns.map((c) => {
    const masked = isMasked(c.name);
    return { ...c, default: masked && c.default !== null ? '***' : c.default, description: info === undefined ? null : (findColumn(info, c.name) ?? null), masked, isForeignKey: fkColumns.has(c.name) };
  });
  const limit = opts.config.maxCellLength;
  const samples = opts.db !== null && opts.config.sampleRows > 0 ? readSamples(opts.db, t, opts.config.sampleRows, isMasked, limit) : null;
  return {
    name: t.name,
    kind: t.kind,
    withoutRowid: t.withoutRowid,
    strict: t.strict,
    description: info?.description ?? null,
    columns,
    primaryKey: t.columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name),
    foreignKeys: t.foreignKeys,
    indexes: t.indexes,
    samples,
  };
}

/** The plain-text diagram: one line per pair of tables, such as "orders -> customers". */
export function diagramLines(rels: Relationship[]): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const r of rels) {
    const line = `${r.from} -> ${r.to}${r.targetExists ? '' : ' (table is missing)'}`;
    if (!seen.has(line)) { seen.add(line); lines.push(line); }
  }
  return lines;
}

export const describeRelationship = (r: Relationship): string => `${r.from} (${r.fromColumns.join(', ')}) -> ${r.to} (${r.toColumns.length === 0 ? 'primary key' : r.toColumns.join(', ')})${r.targetExists ? '' : ' (table is missing)'}`;

export function keyLabels(c: DocColumn, pkSize: number): string[] {
  const out: string[] = [];
  if (c.pk > 0) out.push(pkSize > 1 ? `Primary Key (${c.pk} of ${pkSize})` : 'Primary Key');
  if (c.isForeignKey) out.push('Foreign Key');
  if (c.generated) out.push('Generated');
  return out;
}

export const typeLabel = (c: Column): string => (c.type === '' ? '(none)' : c.type);
export const kindLabel = (t: DocTable): string => `${t.kind === 'view' ? 'View' : 'Table'}${t.withoutRowid ? ', Without Rowid' : ''}${t.strict ? ', Strict' : ''}`;
