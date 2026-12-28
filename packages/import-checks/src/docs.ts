// Docs from specs: one Markdown page per spec, and a check that the pages on disk are the ones
// the specs would generate. Output is deterministic: no dates, a fixed order, LF line ends.
import fs from 'node:fs';
import path from 'node:path';
import { columnMessages, messages } from './messages.ts';
import { loadSpec, SpecError, type Column, type Spec } from './spec.ts';
import { loadLookups, validateText } from './validate.ts';

const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const base = (file: string): string => file.split(/[\\/]/).pop() ?? file;

const TYPE_WORDS: Record<Column['type'], string> = { text: 'Text', number: 'Number', integer: 'Whole number', date: 'Date' };

export function limitsOf(c: Column): string {
  const parts: string[] = [];
  if (c.maxLength !== undefined) parts.push(`Up to ${c.maxLength} characters`);
  if (c.min !== undefined) parts.push(`At least ${c.min}`);
  if (c.max !== undefined) parts.push(`At most ${c.max}`);
  if (c.type === 'date') parts.push(`Written as ${c.dateFormat}`);
  if (c.oneOf) parts.push(`One of ${c.oneOf.join(', ')}`);
  if (c.lookup) parts.push(`Must be listed in ${base(c.lookup.file)} (column ${c.lookup.column})`);
  if (c.notZero) parts.push('Not zero');
  if (c.unique) parts.push('No repeats in the file');
  return parts.length ? parts.join('; ') : 'None';
}

/** A value written the way a file would hold it: quoted when it holds the delimiter, a quote or a line break. */
export function field(value: string, sep: string): string {
  return value.includes(sep) || /["\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Checks the sample row with the real validator, so the page never promises a line that fails. */
function checkSample(spec: Spec, specFile: string, header: string, row: string, sep: string): void {
  const problems: string[] = [];
  for (const c of spec.columns) if (c.required && (c.example ?? '').trim() === '') problems.push(`Column "${c.name}" is required, so it needs an example for the sample line.`);
  if (problems.length === 0) {
    const lookups = loadLookups(spec, path.dirname(path.resolve(specFile)));
    for (const e of validateText(`${header}\n${row}`, spec, sep, lookups).errors) {
      problems.push(`The example for column "${e.column}" does not pass its own spec ("${e.value}"): ${e.problem}`);
    }
  }
  if (problems.length) throw new SpecError(problems);
}

export function pageFor(spec: Spec, specFile: string): string {
  const sep = spec.delimiter === 'comma' ? ',' : '\t';
  const header = spec.columns.map((c) => field(c.name, sep)).join(sep);
  const row = spec.columns.map((c) => field(c.example ?? '', sep)).join(sep);
  checkSample(spec, specFile, header, row, sep);
  const lines: string[] = [`# ${spec.name}`, ''];
  if (spec.description) lines.push(spec.description, '');
  lines.push(`This page is generated from \`${base(specFile)}\`. Do not edit it by hand: change the spec and run \`npm run docs\`.`, '');
  lines.push('## Columns', '', `The file has ${spec.columns.length} columns, in this order, with a header line first. Columns are separated by a ${spec.delimiter === 'comma' ? 'comma' : 'tab'}.`, '');
  lines.push('| Column | Required | Type | Limits and rules |', '|---|---|---|---|');
  for (const c of spec.columns) {
    const name = c.label ? `${c.name} (${c.label})` : c.name;
    lines.push(`| ${cell(name)} | ${c.required ? 'Yes' : 'No'} | ${TYPE_WORDS[c.type]} | ${cell(limitsOf(c))} |`);
  }
  const described = spec.columns.filter((c) => c.description);
  if (described.length) {
    lines.push('', '### Notes On Columns', '');
    for (const c of described) lines.push(`- **${c.name}**: ${c.description}`);
  }
  lines.push('', '## Sample Line', '', 'The header line, then one row that passes every rule:', '', '```text');
  lines.push(header, row, '```', '');
  lines.push('## Common Errors', '', 'These are the exact sentences the checker prints for each column.', '');
  lines.push('| Column | What the checker says |', '|---|---|');
  for (const c of spec.columns) for (const m of columnMessages(c)) lines.push(`| ${cell(c.name)} | ${cell(m.text)} |`);
  lines.push(`| Any row | ${cell(messages.columns(spec.columns.length, 'N'))} |`, '');
  lines.push(`In the row-width sentence, N is how many columns the row had.${spec.columns.some((c) => c.unique) ? ' In the repeat sentence, N is the row where the value first appeared.' : ''}`, '');
  return lines.join('\n');
}

export interface Page {
  file: string;
  content: string;
}

/** The specs named: one file, or every .yaml, .yml and .json file in a folder (sorted by name). */
export function specFiles(target: string): string[] {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new SpecError([`Cannot find ${target}.`]);
  }
  if (!stat.isDirectory()) return [target];
  const found = fs.readdirSync(target).filter((f) => /\.(ya?ml|json)$/i.test(f)).sort().map((f) => path.join(target, f));
  if (found.length === 0) throw new SpecError([`No spec files (.yaml, .yml or .json) in ${target}.`]);
  return found;
}

export function generatePages(target: string): Page[] {
  const pages = specFiles(target).map((file) => {
    let spec: Spec;
    try {
      spec = loadSpec(file);
    } catch (err) {
      if (err instanceof SpecError) throw new SpecError(err.problems.map((p) => `${base(file)}: ${p}`));
      throw err;
    }
    let content: string;
    try {
      content = pageFor(spec, file);
    } catch (err) {
      if (err instanceof SpecError) throw new SpecError(err.problems.map((p) => `${base(file)}: ${p}`));
      throw err;
    }
    return { file: `${path.basename(file).replace(/\.[^.]+$/, '')}.md`, content };
  });
  const names = new Set<string>();
  for (const p of pages) {
    if (names.has(p.file)) throw new SpecError([`Two specs would write the same page, ${p.file}.`]);
    names.add(p.file);
  }
  return pages;
}

export function writePages(pages: Page[], out: string): void {
  fs.mkdirSync(out, { recursive: true });
  for (const p of pages) fs.writeFileSync(path.join(out, p.file), p.content);
}

const normal = (s: string): string => s.replace(/\r\n/g, '\n');

/** Compares the pages on disk with the generated ones; returns one sentence per difference. */
export function checkPages(pages: Page[], out: string): string[] {
  const problems: string[] = [];
  const wanted = new Set(pages.map((p) => p.file));
  for (const p of pages) {
    const full = path.join(out, p.file);
    if (!fs.existsSync(full)) { problems.push(`${p.file} is missing. Run npm run docs.`); continue; }
    const have = normal(fs.readFileSync(full, 'utf8')).split('\n');
    const want = p.content.split('\n');
    const at = want.findIndex((l, i) => have[i] !== l);
    if (at >= 0 || have.length !== want.length) {
      const i = at >= 0 ? at : want.length;
      problems.push(`${p.file} is out of date. First difference on line ${i + 1}: expected "${want[i] ?? '(end of file)'}" but found "${have[i] ?? '(end of file)'}".`);
    }
  }
  if (fs.existsSync(out)) {
    for (const f of fs.readdirSync(out).filter((n) => n.endsWith('.md')).sort()) {
      if (!wanted.has(f)) problems.push(`${f} has no spec. Delete it, or add its spec.`);
    }
  }
  return problems;
}
