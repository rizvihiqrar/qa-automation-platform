#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PKG } from './paths.ts';
import { checkGate, evaluate, GateFileError, parseGate, parseReport, render, type Finding } from './gate.ts';

// quality-gate [--gate FILE] [--report FILE] [--advisory]
// Checks the gate against the proposal (GP-1 to GP-9), then the saved report against the gate (QG-1 to QG-9).
// Default files: data/quality-gate.json and data/scanner-report.json, found inside this package wherever the command runs from
// (the workflow runs it from the repository root). A file named with --gate or --report is read from the current folder.
// Exit 0: everything passed. 1: a check failed. 2: a file could not be read, or the options are wrong.
// --advisory prints the failures but exits 0, for the first weeks before the gate is enforced.
export function run(argv: string[], cwd: string): { code: number; out: string } {
  let gate = 'data/quality-gate.json';
  let report = 'data/scanner-report.json';
  let gateGiven = false;
  let reportGiven = false;
  let advisory = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--advisory') advisory = true;
    else if (arg === '--gate' || arg === '--report') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { code: 2, out: `${arg} needs a value\n` };
      if (arg === '--gate') { gate = value; gateGiven = true; } else { report = value; reportGiven = true; }
      i += 1;
    } else return { code: 2, out: `unknown option ${arg}\nusage: quality-gate [--gate FILE] [--report FILE] [--advisory]\n` };
  }
  const read = (f: string, given: boolean): string => {
    try {
      return fs.readFileSync(given ? path.resolve(cwd, f) : path.join(PKG, f), 'utf8');
    } catch {
      throw new GateFileError(`cannot read ${f}${given ? '' : ' (a default file, looked for in the package folder)'}`);
    }
  };
  try {
    const conditions = parseGate(read(gate, gateGiven), path.basename(gate));
    const measures = parseReport(read(report, reportGiven), path.basename(report));
    const findings: Finding[] = [...checkGate(conditions), ...evaluate(conditions, measures)];
    const ok = findings.every((f) => f.pass);
    return { code: ok || advisory ? 0 : 1, out: render(findings) + '\n' + (advisory && !ok ? 'advisory mode: failures are reported, the exit code stays 0\n' : '') };
  } catch (e) {
    if (e instanceof GateFileError) return { code: 2, out: `${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = run(process.argv.slice(2), process.cwd());
  process.stdout.write(result.out);
  process.exitCode = result.code;
}
