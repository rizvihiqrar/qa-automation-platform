// The docs-up-to-date check: compares the checked-in dictionary with a fresh one and says which table, column, index or description differs. The only thing it ignores is the line ending.
import { NEEDS_DESCRIPTION } from './dictionary.ts';
import { visible } from './text.ts';

export interface Difference {
  /** Stable text that names the difference: "orders / Columns / odometer", or just "loyalty_cards" for a table. */
  key: string;
  kind: 'added' | 'removed' | 'changed' | 'renamed';
  table: string | null;
  section: string;
  name: string | null;
  /** One readable line. */
  summary: string;
  hint: string | null;
}

/** Drops the carriage return of every CRLF pair. This is the only difference the check forgives. */
export function normalizeLineEndings(bytes: Buffer): Buffer {
  const out = Buffer.allocUnsafe(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x0d && bytes[i + 1] === 0x0a) continue;
    out[n] = bytes[i] as number;
    n += 1;
  }
  return out.subarray(0, n);
}

export const sameBytes = (a: Buffer, b: Buffer): boolean => normalizeLineEndings(a).equals(normalizeLineEndings(b));

interface Block {
  table: string | null;
  section: string;
  lines: string[];
}

/** Splits the Markdown into blocks: one per heading, with the table name when the heading is under a table. Fenced code is kept whole. */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let table: string | null = null;
  let current: Block = { table: null, section: 'Title', lines: [] };
  blocks.push(current);
  let fenceMark: string | null = null;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (fenceMark !== null) {
      current.lines.push(line);
      if (line === fenceMark) fenceMark = null;
      continue;
    }
    const open = /^(`{3,})text$/.exec(line);
    if (open !== null) { fenceMark = open[1] as string; current.lines.push(line); continue; }
    const h2 = /^## (.+)$/.exec(line);
    const h3 = /^### (.+)$/.exec(line);
    const h4 = /^#### (.+)$/.exec(line);
    if (h2 !== null) { table = null; current = { table: null, section: h2[1] as string, lines: [] }; blocks.push(current); }
    else if (h3 !== null) { table = h3[1] as string; current = { table, section: 'Details', lines: [] }; blocks.push(current); }
    else if (h4 !== null) { current = { table, section: h4[1] as string, lines: [] }; blocks.push(current); }
    else if (line.trim() !== '') current.lines.push(line);
  }
  return blocks;
}

/** Splits one Markdown table row into its cells, honouring backslash-escaped pipes. */
export function splitRow(line: string): string[] {
  const body = line.replace(/^\|\s?/, '').replace(/\s?\|$/, '');
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i] as string;
    if (ch === '\\' && i + 1 < body.length) { cell += ch + (body[i + 1] as string); i += 1; }
    else if (ch === '|') { cells.push(cell.trim()); cell = ''; }
    else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

const short = (s: string, n = 70): string => {
  const v = visible(s);
  return v.length > n ? `${v.slice(0, n - 1)}\u2026` : v;
};

const where = (table: string | null, section: string): string => (table === null ? section : `${table} / ${section}`);

function rowDifferences(table: string, section: string, saved: string[], fresh: string[]): Difference[] {
  const out: Difference[] = [];
  const head = (lines: string[]): string[] => splitRow(lines[0] ?? '');
  const sh = head(saved);
  const fh = head(fresh);
  if (sh.join('|') !== fh.join('|')) out.push({ key: `${table} / ${section} / header`, kind: 'changed', table, section, name: null, summary: `${where(table, section)}: the column headings changed (${short(sh.join(', '))} -> ${short(fh.join(', '))})`, hint: null });
  const keyed = (lines: string[]): Map<string, string[]> => {
    const m = new Map<string, string[]>();
    for (const l of lines.slice(2)) {
      const cells = splitRow(l);
      let k = cells[0] as string;
      for (let n = 2; m.has(k); n += 1) k = `${cells[0]} #${n}`;
      m.set(k, cells);
    }
    return m;
  };
  const sm = keyed(saved);
  const fm = keyed(fresh);
  const removed = [...sm.keys()].filter((k) => !fm.has(k));
  const added = [...fm.keys()].filter((k) => !sm.has(k));
  const noun = section === 'Columns' ? 'column' : section === 'Indexes' ? 'index' : 'foreign key';
  const renamed = new Set<string>();
  for (const r of removed) {
    const rest = (sm.get(r) as string[]).slice(1).join('|');
    const match = added.find((a) => !renamed.has(a) && (fm.get(a) as string[]).slice(1).join('|') === rest);
    if (match !== undefined && section === 'Columns') {
      renamed.add(match);
      renamed.add(r);
      out.push({ key: `${table} / ${section} / ${match}`, kind: 'renamed', table, section, name: match, summary: `${where(table, section)}: ${noun} ${short(r)} was renamed ${short(match)}`, hint: null });
    }
  }
  for (const k of removed) if (!renamed.has(k)) out.push({ key: `${table} / ${section} / ${k}`, kind: 'removed', table, section, name: k, summary: `${where(table, section)}: ${noun} ${short(k)} is in the checked-in file but not in the database`, hint: null });
  for (const k of added) if (!renamed.has(k)) out.push({ key: `${table} / ${section} / ${k}`, kind: 'added', table, section, name: k, summary: `${where(table, section)}: ${noun} ${short(k)} is in the database but not in the checked-in file`, hint: null });
  for (const [k, cells] of fm) {
    const old = sm.get(k);
    if (old === undefined || old.join('|') === cells.join('|')) continue;
    const parts: string[] = [];
    let hint: string | null = null;
    cells.forEach((c, i) => {
      const o = old[i] ?? '';
      if (o === c) return;
      parts.push(`${fh[i] ?? `cell ${i + 1}`}: ${short(o) || '(blank)'} -> ${short(c) || '(blank)'}`);
      if (fh[i] === 'Description' && c === NEEDS_DESCRIPTION) hint = 'description now missing';
      if (fh[i] === 'Description' && o === NEEDS_DESCRIPTION) hint = 'description added';
    });
    out.push({ key: `${table} / ${section} / ${k}`, kind: 'changed', table, section, name: k, summary: `${where(table, section)}: ${noun} ${short(k)} changed (${parts.join('; ')})`, hint });
  }
  return out;
}

function bulletDifferences(table: string, saved: string[], fresh: string[]): Difference[] {
  const out: Difference[] = [];
  const parse = (lines: string[]): Map<string, string> => new Map(lines.map((l) => { const m = /^- ([^:]+): (.*)$/.exec(l); return [m === null ? l : (m[1] as string), m === null ? l : (m[2] as string)] as const; }));
  const s = parse(saved);
  const f = parse(fresh);
  for (const [k, v] of f) {
    const o = s.get(k);
    if (o === v) continue;
    out.push({ key: `${table} / Details / ${k}`, kind: o === undefined ? 'added' : 'changed', table, section: 'Details', name: k, summary: o === undefined ? `${table}: ${k} is new (${short(v)})` : `${table}: ${k} changed (${short(o)} -> ${short(v)})`, hint: k === 'Description' && v === NEEDS_DESCRIPTION ? 'description now missing' : k === 'Description' && o === NEEDS_DESCRIPTION ? 'description added' : null });
  }
  for (const k of s.keys()) if (!f.has(k)) out.push({ key: `${table} / Details / ${k}`, kind: 'removed', table, section: 'Details', name: k, summary: `${table}: ${k} is no longer listed`, hint: null });
  return out;
}

const ROW_SECTIONS = ['Columns', 'Foreign Keys', 'Indexes'];

const sameLines = (a: string[], b: string[]): boolean => a.length === b.length && a.every((l, i) => l === b[i]);

/** Compares two dictionaries (already read as text) and lists what differs, table by table. Empty when they match. */
export function compareDictionaries(savedText: string, freshText: string): Difference[] {
  const saved = parseBlocks(savedText);
  const fresh = parseBlocks(freshText);
  const tableNames = (b: Block[]): string[] => [...new Set(b.filter((x) => x.table !== null).map((x) => x.table as string))];
  const st = tableNames(saved);
  const ft = tableNames(fresh);
  const out: Difference[] = [];
  const find = (b: Block[], table: string | null, section: string): Block | undefined => b.find((x) => x.table === table && x.section === section);
  for (const section of [...new Set([...fresh, ...saved].filter((b) => b.table === null).map((b) => b.section))]) {
    const a = find(saved, null, section);
    const b = find(fresh, null, section);
    if (a === undefined || b === undefined) out.push({ key: section, kind: a === undefined ? 'added' : 'removed', table: null, section, name: null, summary: `${section}: the section is ${a === undefined ? 'missing from the checked-in file' : 'not in the fresh dictionary'}`, hint: null });
    else if (!sameLines(a.lines, b.lines)) out.push({ key: section, kind: 'changed', table: null, section, name: null, summary: `${section} changed (${section === 'Title' ? 'the title' : 'counts, tables or relationships'} no longer match the database)`, hint: null });
  }
  for (const t of ft) if (!st.includes(t)) out.push({ key: t, kind: 'added', table: t, section: 'Tables', name: t, summary: `table ${short(t)} is in the database but not in the checked-in file`, hint: null });
  for (const t of st) if (!ft.includes(t)) out.push({ key: t, kind: 'removed', table: t, section: 'Tables', name: t, summary: `table ${short(t)} is in the checked-in file but not in the database`, hint: null });
  for (const t of ft.filter((x) => st.includes(x))) {
    const sections = [...new Set([...fresh, ...saved].filter((b) => b.table === t).map((b) => b.section))];
    for (const section of sections) {
      const a = find(saved, t, section);
      const b = find(fresh, t, section);
      const present = a ?? b;
      if ((a === undefined || b === undefined) && ROW_SECTIONS.includes(section) && present?.lines[0]?.startsWith('| ') === true) {
        const empty = present.lines.slice(0, 2);
        out.push(...rowDifferences(t, section, a?.lines ?? empty, b?.lines ?? empty));
        continue;
      }
      if (a === undefined || b === undefined) { out.push({ key: `${t} / ${section}`, kind: a === undefined ? 'added' : 'removed', table: t, section, name: null, summary: `${t} / ${section}: the section is ${a === undefined ? 'missing from the checked-in file' : 'not in the database'}`, hint: null }); continue; }
      if (sameLines(a.lines, b.lines)) continue;
      if (section === 'Details') out.push(...bulletDifferences(t, a.lines, b.lines));
      else if (section === 'Sample Rows') out.push({ key: `${t} / Sample Rows`, kind: 'changed', table: t, section, name: null, summary: `${t} / Sample Rows: the first rows of the table are not what the checked-in file shows`, hint: null });
      else if (a.lines[0]?.startsWith('| ') === true && b.lines[0]?.startsWith('| ') === true) out.push(...rowDifferences(t, section, a.lines, b.lines));
      else out.push({ key: `${t} / ${section}`, kind: 'changed', table: t, section, name: null, summary: `${t} / ${section}: the text changed`, hint: null });
    }
  }
  return out;
}

/** The first line at which two texts differ, counting from 1; 0 when they do not. */
export function firstDifferentLine(a: string, b: string): number {
  const x = a.replace(/\r\n/g, '\n').split('\n');
  const y = b.replace(/\r\n/g, '\n').split('\n');
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i += 1) if (x[i] !== y[i]) return i + 1;
  return x.length === y.length ? 0 : n + 1;
}

export function formatDifference(d: Difference): string {
  return `  ${d.summary}${d.hint === null ? '' : ` [${d.hint}]`}`;
}
