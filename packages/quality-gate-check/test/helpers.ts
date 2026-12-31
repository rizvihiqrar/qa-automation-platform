import fs from 'node:fs';
import path from 'node:path';
import { evaluate, parseGate, parseReport, type Condition, type Finding } from '../src/gate.ts';
import { PKG } from '../src/paths.ts';

export const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const gateRaw = (): Obj => JSON.parse(read('data/quality-gate.json')) as Obj;
export const reportRaw = (): Obj => JSON.parse(read('data/scanner-report.json')) as Obj;
export const realGate = (): Condition[] => parseGate(read('data/quality-gate.json'));
export const realReport = (): Map<string, number> => parseReport(read('data/scanner-report.json'));

// The real gate with one edit, read back through the parser.
export function gateWith(edit: (raw: Obj) => void): Condition[] {
  const raw = structuredClone(gateRaw());
  edit(raw);
  return parseGate(JSON.stringify(raw));
}
// The real report with one measure changed.
export function reportWith(metric: string, value: number | string | null): Map<string, number> {
  const raw = structuredClone(reportRaw());
  const m = raw.component.measures.find((x: Obj) => x.metric === metric);
  if (value === null) raw.component.measures.splice(raw.component.measures.indexOf(m), 1);
  else m.period.value = String(value);
  return parseReport(JSON.stringify(raw));
}
export const byId = (findings: Finding[], id: string): Finding => findings.find((f) => f.id === id)!;
export const failedIds = (findings: Finding[]): string[] => findings.filter((f) => !f.pass).map((f) => f.id);
export const judge = (m: Map<string, number>): Finding[] => evaluate(realGate(), m);
