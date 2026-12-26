// What the eval set, the prompts and a recorded run look like, and the few helpers everything shares.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// AI_EVAL_GATE_DIR lets a test run the whole package from a throwaway copy.
export const PKG = process.env.AI_EVAL_GATE_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CATEGORIES = ['crash', 'data', 'ui', 'security', 'other'] as const;
export const SEVERITIES = ['blocker', 'major', 'minor'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Severity = (typeof SEVERITIES)[number];

export interface Question {
  id: string;
  report: string;
  category: Category;
  severity: Severity;
  tricky?: string;
}

/** One recorded answer: the exact text the model replied, kept as text so a badly formed reply counts against the prompt. */
export interface Answer {
  id: string;
  reply: string;
}

export interface Run {
  name: string;
  model: string;
  how: string;
  template: string; // sha256 of the prompt file the run answered
  prompts: Record<string, string>; // question id -> sha256 of the rendered prompt
  answers: Answer[];
}

export const sha256 = (text: string): string => crypto.createHash('sha256').update(text).digest('hex');
export const read = (rel: string): string => fs.readFileSync(path.join(PKG, rel), 'utf8').replace(/\r\n/g, '\n');
export const loadQuestions = (): Question[] => JSON.parse(read('eval/questions.json')) as Question[];
export const render = (template: string, q: Question): string => template.replace('{{report}}', () => q.report);

/** Every prompt file a run can answer: the live one and each proposed change. */
export function promptFiles(): { file: string; name: string; text: string }[] {
  const out = [{ file: 'feature/prompt.md', name: 'live', text: read('feature/prompt.md') }];
  for (const f of fs.readdirSync(path.join(PKG, 'candidates')).filter((x) => x.endsWith('.md')).sort()) {
    out.push({ file: `candidates/${f}`, name: f.replace(/\.md$/, ''), text: read(`candidates/${f}`) });
  }
  return out;
}

export const loadRuns = (): Run[] =>
  fs.readdirSync(path.join(PKG, 'runs')).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(read(`runs/${f}`)) as Run);

/** Extra runs of the baseline prompt, kept apart from runs/ so they never count as a second run for one prompt. They measure run-to-run noise. */
export const loadNoiseRuns = (): Run[] =>
  fs.existsSync(path.join(PKG, 'noise'))
    ? fs.readdirSync(path.join(PKG, 'noise')).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(read(`noise/${f}`)) as Run)
    : [];

/** The reply must be one JSON object with a known category and severity. Anything else is null. */
export function parseReply(reply: string): { category: Category; severity: Severity } | null {
  let o: unknown;
  try {
    o = JSON.parse(reply.trim());
  } catch {
    return null;
  }
  const r = o as Record<string, unknown>;
  if (!r || typeof r !== 'object') return null;
  const keys = Object.keys(r).sort().join();
  if (keys !== 'category,severity') return null;
  if (!(CATEGORIES as readonly unknown[]).includes(r.category) || !(SEVERITIES as readonly unknown[]).includes(r.severity)) return null;
  return { category: r.category as Category, severity: r.severity as Severity };
}
