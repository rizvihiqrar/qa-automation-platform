// Records one session's answers as runs/<name>.json.
//   node src/record.ts <answers.json> <name> <model id> <prompt name> [--noise]
// With --noise the run goes to noise/ (another run of the baseline prompt, to measure run-to-run noise).
// The answers file is an array of {id, reply}, one per question, where reply is the exact text the model wrote.
// Recording refuses a missing, duplicate or unknown question. It does not judge the replies: a badly formed reply is
// kept as written, and the score counts it against the prompt. It stores the SHA-256 of every rendered prompt, so a
// test can later prove the run answered the prompts in this repository.
import fs from 'node:fs';
import path from 'node:path';
import { loadQuestions, PKG, promptFiles, render, sha256, type Answer, type Run } from './data.ts';

export function validate(raw: unknown, ids: string[]): Answer[] {
  if (!Array.isArray(raw)) throw new Error('answers must be a JSON array');
  const seen = new Set<string>();
  const answers = raw.map((a: unknown, i) => {
    const o = a as Record<string, unknown>;
    if (typeof o?.id !== 'string' || !ids.includes(o.id)) throw new Error(`answer ${i}: unknown id ${String(o?.id)}`);
    if (seen.has(o.id)) throw new Error(`${o.id}: answered twice`);
    if (typeof o.reply !== 'string') throw new Error(`${o.id}: reply must be text`);
    seen.add(o.id);
    return { id: o.id, reply: o.reply };
  });
  const missing = ids.filter((id) => !seen.has(id));
  if (missing.length) throw new Error(`no answer for ${missing.join(', ')}`);
  return answers.sort((a, b) => a.id.localeCompare(b.id));
}

if (process.argv[1]?.endsWith('record.ts')) {
  const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
  const [file, name, model, promptName] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const unknown = flags.filter((f) => f !== '--noise');
  if (unknown.length) throw new Error(`unknown option ${unknown.join(', ')} (the only option is --noise)`);
  const dir = flags.includes('--noise') ? 'noise' : 'runs';
  const p = promptFiles().find((x) => x.name === promptName);
  if (!file || !name || !model || !p) throw new Error('usage: node src/record.ts <answers.json> <name> <model id> <prompt name> [--noise]');
  if (fs.existsSync(path.join(PKG, dir, `${name}.json`))) throw new Error(`${dir}/${name}.json already exists: pick another name, not an overwrite`);
  const questions = loadQuestions();
  const run: Run = {
    name, model,
    how: 'A fresh Claude Code subagent that could read only the rendered prompts (one file per question) answered them in order and wrote its replies to a file. No API key; nothing else in its context.',
    template: sha256(p.text),
    prompts: Object.fromEntries(questions.map((q) => [q.id, sha256(render(p.text, q))])),
    answers: validate(JSON.parse(fs.readFileSync(file, 'utf8')), questions.map((q) => q.id)),
  };
  fs.mkdirSync(path.join(PKG, dir), { recursive: true });
  fs.writeFileSync(path.join(PKG, dir, `${name}.json`), JSON.stringify(run, null, 2) + '\n');
  console.log(`recorded ${dir}/${name}.json: ${run.answers.length} answers for the ${promptName} prompt`);
}
