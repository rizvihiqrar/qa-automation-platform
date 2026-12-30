import fs from 'node:fs';
import path from 'node:path';
import { checkAccess, parseAccessFile, type Finding, type Model } from '../src/access.ts';
import { PKG } from '../src/paths.ts';

export const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
export const TODAY = '2026-12-30';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const realRaw = (): Obj => JSON.parse(read('data/role-assignments.json')) as Obj;

// A copy of the real file with one change applied, read back through the parser.
export function changed(edit: (raw: Obj) => void): Model {
  const raw = structuredClone(realRaw());
  edit(raw);
  return parseAccessFile(JSON.stringify(raw));
}

export const real = (): Model => parseAccessFile(read('data/role-assignments.json'));
export const check = (m: Model, today = TODAY): Finding[] => checkAccess(m, today);
export const byId = (findings: Finding[], id: string): Finding => findings.find((f) => f.id === id)!;
export const failedIds = (m: Model, today = TODAY): string[] => check(m, today).filter((f) => !f.pass).map((f) => f.id);
