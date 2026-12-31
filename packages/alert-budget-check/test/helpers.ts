import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkConfig, loadModel, runbookChecker, type Finding, type Model } from '../src/alerts.ts';
import { PKG } from '../src/paths.ts';

export const DATA = path.join(PKG, 'data');
export const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const FILES = ['resources.json', 'alert-rules.json', 'action-groups.json', 'budgets.json'] as const;
export type Files = Record<(typeof FILES)[number], Obj>;

// A copy of the real folder (runbooks included) with an edit applied to the parsed files, read back through the loader.
export function changedDir(edit: (files: Files) => void): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alert-check-'));
  fs.cpSync(DATA, dir, { recursive: true });
  const files = {} as Files;
  for (const f of FILES) files[f] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Obj;
  edit(files);
  for (const f of FILES) fs.writeFileSync(path.join(dir, f), JSON.stringify(files[f]));
  return dir;
}

export const findingsFor = (dir: string): Finding[] => checkConfig(loadModel(dir), runbookChecker(dir));
export const changed = (edit: (files: Files) => void): Finding[] => findingsFor(changedDir(edit));
export const real = (): Model => loadModel(DATA);
export const byId = (findings: Finding[], id: string): Finding => findings.find((f) => f.id === id)!;
export const failedIds = (findings: Finding[]): string[] => findings.filter((f) => !f.pass).map((f) => f.id);
