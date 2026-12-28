#!/usr/bin/env node
// import-docs <spec-file-or-folder> --out <folder> [--check]
// Writes one Markdown page per spec. With --check it writes nothing and exits 1 when the pages in
// --out are missing, extra or different from what the specs generate. Exit 2: could not run.
import { pathToFileURL } from 'node:url';
import { checkPages, generatePages, writePages } from './docs.ts';
import { SpecError } from './spec.ts';
import type { Io } from './cli.ts';

export const USAGE = 'Usage: import-docs <spec-file-or-folder> --out <folder> [--check]';

export function run(argv: string[], io: Io): number {
  let target = '';
  let out = '';
  let check = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (a === '--out') {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) { io.err(`--out needs a folder.\n${USAGE}`); return 2; }
      out = v;
      i += 1;
    } else if (a === '--check') check = true;
    else if (a.startsWith('--')) { io.err(`Unknown option ${a}.\n${USAGE}`); return 2; }
    else if (target === '') target = a;
    else { io.err(`Only one spec file or folder at a time.\n${USAGE}`); return 2; }
  }
  if (target === '' || out === '') { io.err(USAGE); return 2; }
  try {
    const pages = generatePages(target);
    if (check) {
      const problems = checkPages(pages, out);
      if (problems.length === 0) { io.out(`The ${pages.length} generated page${pages.length === 1 ? ' is' : 's are'} up to date.`); return 0; }
      io.err(`The generated pages are out of date with the specs:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
      return 1;
    }
    writePages(pages, out);
    io.out(`Wrote ${pages.length} page${pages.length === 1 ? '' : 's'} to ${out}.`);
    return 0;
  } catch (err) {
    if (err instanceof SpecError) io.err(`Spec problem:\n${err.problems.map((p) => `  - ${p}`).join('\n')}`);
    else io.err(`Unexpected problem: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = run(process.argv.slice(2), { out: (t) => console.log(t), err: (t) => console.error(t) });
}
