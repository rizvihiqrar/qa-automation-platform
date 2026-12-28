// Seven rules about the shape of a schema and its documentation. Every finding has a rule and a key, so a finding can be matched, counted and listed.
import type { Descriptions } from './config.ts';
import type { DocTable, Dictionary } from './dictionary.ts';
import type { Metadata, TableInfo } from './meta.ts';
import { byName, foldName } from './text.ts';

export const RULES = ['no-primary-key', 'foreign-key-without-index', 'foreign-key-to-missing-table', 'undocumented-table', 'undocumented-column', 'unmasked-sensitive-column', 'stale-description'] as const;
export type Rule = (typeof RULES)[number];

export interface Finding {
  rule: Rule;
  /** The table, or table.column, or table.col1,col2 for a foreign key. */
  key: string;
  table: string;
  column: string | null;
  message: string;
}

/** Words that mean personal data when they stand alone in a column name: customer_email, phoneNumber, DOB. */
export const SENSITIVE_WORDS: readonly string[] = ['email', 'phone', 'mobile', 'telephone', 'birth', 'birthday', 'birthdate', 'dob', 'ssn', 'sin', 'passport'];

/** Splits a column name into lower-case words at underscores, spaces, hyphens, dots and camelCase changes. */
export function nameWords(name: string): string[] {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter((w) => w !== '').map((w) => w.toLowerCase());
}

export const looksSensitive = (column: string): boolean => nameWords(column).some((w) => SENSITIVE_WORDS.includes(w));

/** True when some index, or the primary key, starts with exactly these columns (in any order). */
function covered(t: TableInfo, cols: string[]): boolean {
  const want = new Set(cols.map((c) => c.toLowerCase()));
  const prefixMatches = (list: string[]): boolean => list.length >= cols.length && list.slice(0, cols.length).every((c) => want.has(c.toLowerCase())) && new Set(list.slice(0, cols.length).map((c) => c.toLowerCase())).size === want.size;
  const pk = t.columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
  return prefixMatches(pk) || t.indexes.some((ix) => !ix.partial && prefixMatches(ix.columns));
}

export function lint(meta: Metadata, dict: Dictionary, descriptions: Descriptions): Finding[] {
  const out: Finding[] = [];
  const docs = new Map<string, DocTable>(dict.tables.map((t) => [t.name, t]));
  for (const t of meta.tables) {
    const doc = docs.get(t.name) as DocTable;
    if (t.kind === 'table' && !t.columns.some((c) => c.pk > 0)) out.push({ rule: 'no-primary-key', key: t.name, table: t.name, column: null, message: `${t.name} has no primary key, so its rows cannot be told apart or safely updated.` });
    for (const fk of t.foreignKeys) {
      const key = `${t.name}.${fk.from.join(',')}`;
      if (!fk.targetExists) out.push({ rule: 'foreign-key-to-missing-table', key, table: t.name, column: fk.from.join(','), message: `${t.name} (${fk.from.join(', ')}) points at ${fk.table}, which is not in the database.` });
      if (!covered(t, fk.from)) out.push({ rule: 'foreign-key-without-index', key, table: t.name, column: fk.from.join(','), message: `${t.name} (${fk.from.join(', ')}) is a foreign key with no index starting with it, so deletes and joins on the parent scan the whole table.` });
    }
    if (doc.description === null) out.push({ rule: 'undocumented-table', key: t.name, table: t.name, column: null, message: `${t.name} has no description.` });
    for (const c of doc.columns) {
      if (c.description === null) out.push({ rule: 'undocumented-column', key: `${t.name}.${c.name}`, table: t.name, column: c.name, message: `${t.name}.${c.name} has no description.` });
      if (!c.masked && looksSensitive(c.name)) out.push({ rule: 'unmasked-sensitive-column', key: `${t.name}.${c.name}`, table: t.name, column: c.name, message: `${t.name}.${c.name} looks like personal data but is not on the mask list, so its values show in sample rows.` });
    }
  }
  const tables = new Map(meta.tables.map((t) => [foldName(t.name), t]));
  for (const [table, info] of descriptions) {
    const t = tables.get(foldName(table));
    if (t === undefined) { out.push({ rule: 'stale-description', key: table, table, column: null, message: `The descriptions file describes ${table}, which is not in the database.` }); continue; }
    const have = new Set(t.columns.map((c) => foldName(c.name)));
    for (const col of info.columns.keys()) if (!have.has(foldName(col))) out.push({ rule: 'stale-description', key: `${table}.${col}`, table, column: col, message: `The descriptions file describes ${table}.${col}, which is not in the database.` });
  }
  return out.sort((a, b) => RULES.indexOf(a.rule) - RULES.indexOf(b.rule) || byName(a.key, b.key));
}
