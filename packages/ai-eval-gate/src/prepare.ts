// Writes one file per question, each holding the exact prompt the model must answer, into work/<prompt>/.
//   node src/prepare.ts <live|reworded|trimmed>
// A Claude Code subagent reads those files, answers each as the prompt asks, and writes its answers to a JSON file for record.ts.
import fs from 'node:fs';
import path from 'node:path';
import { loadQuestions, PKG, promptFiles, render } from './data.ts';

const name = process.argv[2];
const p = promptFiles().find((x) => x.name === name);
if (!name || !p) throw new Error(`which prompt? one of: ${promptFiles().map((x) => x.name).join(', ')}`);
const dir = path.join(PKG, 'work', name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
for (const q of loadQuestions()) fs.writeFileSync(path.join(dir, `${q.id}.txt`), render(p.text, q));
console.log(`wrote ${loadQuestions().length} prompts to ${dir}`);
