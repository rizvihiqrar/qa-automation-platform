import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Calendar, Task } from '../src/close.ts';
import { checkClose } from '../src/close.ts';
import type { Question } from '../src/health.ts';

export const PKG = fileURLToPath(new URL('..', import.meta.url));
export const CLI = path.join(PKG, 'src', 'cli.ts');
export const SAMPLE = path.join(PKG, 'examples', 'sample');
export const AS_OF = '2027-01-08';

export function tempDir(prefix = 'enablement-trackers-'): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

export const s = (name: string): string => path.join(SAMPLE, name);
export const readSample = (name: string): string => fs.readFileSync(s(name), 'utf8');

/** A small valid onboarding file as an object; override any top-level part. */
export function ob(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    company: 'Test Co',
    skills: [{ id: 'k1', name: 'Skill One' }, { id: 'k2', name: 'Skill Two' }],
    roles: [{
      id: 'r1', name: 'Role One', checkins: [1, 7, 30, 60, 90],
      steps: [{ id: 'A1', title: 'First', owner: 'Ann', due_day: 1 }, { id: 'A2', title: 'Second', owner: 'Ann', due_day: 5 }],
      targets: { k1: 2 },
    }],
    people: [{ id: 'p1', name: 'Pat', role: 'r1', steps: { A1: 'done' }, skills: { k1: 2 } }],
    ...over,
  };
}
export const role = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ ...((ob().roles as Record<string, unknown>[])[0] as Record<string, unknown>), ...over });
export const step = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'A1', title: 'First', owner: 'Ann', due_day: 1, ...over });
export const person = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'p1', name: 'Pat', role: 'r1', steps: {}, skills: {}, ...over });
export const j = (o: unknown): string => JSON.stringify(o);

export const cal = (over: Partial<Calendar> = {}): Calendar => ({ company: 'Test Co', closeStart: '2027-03-01', holidays: [], signoff: 'T9', ...over });
export const task = (id: string, over: Partial<Task> = {}): Task => ({ id, name: `Task ${id}`, owner: 'Ann', dueDay: 1, dependsOn: [], status: 'todo', ...over });
export const close = (tasks: Task[], over: Partial<Calendar> = {}, asOf = '2027-03-01') => checkClose(tasks, cal({ signoff: tasks[tasks.length - 1]?.id ?? 'T9', ...over }), asOf);
export const rules = (r: { findings: Array<{ rule: string; key: string }> }): string[] => r.findings.map((f) => `${f.rule}:${f.key}`);

export const questions = (n = 8): Question[] => Array.from({ length: n }, (_, i) => ({ id: `Q${i + 1}`, text: `Question ${i + 1}?`, meansIfNo: `Means ${i + 1}`, nextStep: `Step ${i + 1}` }));
export const qJson = (n = 8): string => j({ title: 'T', questions: questions(n).map((q) => ({ id: q.id, text: q.text, means_if_no: q.meansIfNo, next_step: q.nextStep })) });
export const aJson = (vals: string[], over: Record<string, unknown> = {}): string => j({ process: 'Proc', answered_by: 'Sam', answers: Object.fromEntries(vals.map((v, i) => [`Q${i + 1}`, v])), ...over });
