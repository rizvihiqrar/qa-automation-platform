import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EX = path.join(ROOT, 'examples');
export const SOURCE = fs.readFileSync(path.join(EX, 'source.md'), 'utf8');
export const QUESTIONS = JSON.parse(fs.readFileSync(path.join(EX, 'questions.json'), 'utf8')) as { questions: { id: string; question: string; expect?: string[]; unanswerable?: boolean }[] };
export const BUDGET = JSON.parse(fs.readFileSync(path.join(EX, 'budget.json'), 'utf8'));
export const run = (name: string) => JSON.parse(fs.readFileSync(path.join(EX, 'runs', `${name}.json`), 'utf8'));
