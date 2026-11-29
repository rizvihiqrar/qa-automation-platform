// Shared by the process documents under docs/ whose tables come from a JSON file:
// the tables sit between "<!-- gen:name -->" and "<!-- /gen:name -->", the
// document's script writes them with --write, and its test fails if the page and
// the data differ. Also the two checks every such document needs: a quoted
// sentence is still in the file it was quoted from, and a cited test still exists.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Line endings are normalised so a Windows checkout reads the same as CI.
export const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
export const readJson = (rel) => JSON.parse(read(rel));
export const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

export function replaceBlocks(md, blocks) {
  let out = md;
  for (const [name, body] of Object.entries(blocks)) {
    const open = `<!-- gen:${name} -->`;
    const close = `<!-- /gen:${name} -->`;
    const start = out.indexOf(open);
    const end = out.indexOf(close);
    if (start === -1 || end < start) throw new Error(`no ${open} ... ${close} in the page`);
    out = `${out.slice(0, start + open.length)}\n${body.trim()}\n${out.slice(end)}`;
  }
  return out;
}

export const table = (head, rows) => [
  `| ${head.join(' | ')} |`,
  `|${head.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${r.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ')} |`),
].join('\n');

// A problem, or null. `source` is { file, quote }.
export function quoteProblem(source, readFile = read) {
  if (!source?.file || !source?.quote) return 'needs a source file and a quote';
  let text;
  try { text = readFile(source.file); } catch { return `source file ${source.file} does not exist`; }
  return text.includes(source.quote) ? null : `"${source.quote}" is no longer in ${source.file}`;
}

// A problem, or null. `ref` is { file, title, expected_to_fail? }; the title must
// be on a test( line, so a mention in a comment does not count.
export function testProblem(ref, readFile = read) {
  let lines;
  try { lines = readFile(ref.file).split('\n'); } catch { return `test file ${ref.file} does not exist`; }
  const at = lines.findIndex((l) => /^\s*test(\.\w+)?\(/.test(l) && l.includes(ref.title));
  if (at === -1) return `no test titled "${ref.title}" in ${ref.file}`;
  if (/^\s*test\.(skip|fixme)\(/.test(lines[at])) return `test "${ref.title}" is skipped`;
  // test.fail() sits in the first lines of the body.
  const next = lines.slice(at + 1, at + 4);
  // The next test starts with a quoted title; test.fail(true, ...) does not.
  const stop = next.findIndex((l) => /^\s*test(\.\w+)?\(\s*['"`]/.test(l));
  const marked = /^\s*test\.fail\(/.test(lines[at]) || next.slice(0, stop === -1 ? undefined : stop).some((l) => /^\s*test\.fail\(/.test(l));
  if (marked !== Boolean(ref.expected_to_fail)) {
    return marked ? `test "${ref.title}" is expected to fail, so it proves a gap, not a behaviour` : `test "${ref.title}" is no longer expected to fail: the gap may be closed`;
  }
  return null;
}

// `node scripts/<doc>.mjs` checks; with --write it rewrites the generated blocks.
export function runCli(moduleUrl, { problems, pages }) {
  if (process.argv[1] !== fileURLToPath(moduleUrl)) return;
  const found = problems();
  if (found.length) {
    console.error(found.join('\n'));
    process.exitCode = 1;
    return;
  }
  for (const [rel, blocks] of Object.entries(pages())) {
    const now = read(rel);
    const next = replaceBlocks(now, blocks);
    if (next === now) continue;
    if (process.argv.includes('--write')) {
      fs.writeFileSync(path.join(ROOT, rel), next);
      console.log(`wrote ${rel}`);
    } else {
      console.error(`${rel} is out of date: run the same command with --write`);
      process.exitCode = 1;
    }
  }
}
