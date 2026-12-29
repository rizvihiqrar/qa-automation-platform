import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measure, summarize, STRATEGIES } from './measure.ts';
import { VARIANTS } from './pages.ts';
import { renderMarkdown } from './report.ts';

const args = process.argv.slice(2);
const known = new Set(['--out']);
for (const a of args) if (a.startsWith('--') && !known.has(a)) {
  console.error(`Unknown option ${a}`);
  process.exit(2);
}
const oi = args.indexOf('--out');
const out = oi >= 0 ? args[oi + 1] : undefined;
if (oi >= 0 && (!out || out.startsWith('--'))) {
  console.error('--out needs a folder');
  process.exit(2);
}

const cells = measure();
const summary = summarize(cells);
const md = renderMarkdown(cells, summary, VARIANTS, STRATEGIES);
console.log(md);
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'report.md'), md);
  writeFileSync(join(out, 'results.json'), JSON.stringify({ summary, cells }, null, 2) + '\n');
}
