import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkProjects, loadProjects, type Finding } from '../src/projects.ts';
import { PKG } from '../src/paths.ts';

export const PROJECTS = path.join(PKG, 'projects');
export const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
export const findingsFor = (dir: string): Finding[] => checkProjects(loadProjects(dir), dir);
export const byId = (findings: Finding[], id: string): Finding => findings.find((f) => f.id === id)!;
export const failedIds = (findings: Finding[]): string[] => findings.filter((f) => !f.pass).map((f) => f.id);

// A copy of the six real projects, placed two folders below a temporary root so the relative links still reach the real packages
// (../../../ from a project folder is the packages folder). Then one edit is applied to a file, and the folder is checked.
export function changed(edit: (dirOf: (project: string) => string) => void): Finding[] {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  const dir = path.join(root, 'azure-architecture', 'projects');
  fs.cpSync(PROJECTS, dir, { recursive: true });
  fs.writeFileSync(path.join(root, 'azure-architecture', 'README.md'), '# copy\n');
  for (const p of ['access-review-check', 'kubernetes-starter', 'alert-budget-check']) {
    fs.mkdirSync(path.join(root, p), { recursive: true });
    fs.writeFileSync(path.join(root, p, 'README.md'), '# stand-in\n');
  }
  edit((project) => path.join(dir, project));
  return findingsFor(dir);
}
export const edit = (file: string, fn: (text: string) => string): void => {
  fs.writeFileSync(file, fn(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')));
};
