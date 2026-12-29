#!/usr/bin/env node
// validation-pack: qualify a system against numbered requirements, or check the requirements against the scripts.
//   node src/cli.ts qualify --start-api --out <folder> [--requirements <file>] [--defect <name>]
//   node src/cli.ts qualify --api <url> --admin-email <e> --admin-password <p> --out <folder>
//   node src/cli.ts trace --requirements <file>            (no system needed: finds requirements with no script)
//   node src/cli.ts verify-trail --file <audit-trail.jsonl> [--head <hash>]
// Exit codes: 0 qualified (or clean), 1 not qualified (or findings), 2 bad input.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrail, verifyTrail } from './audit.ts';
import { DEFECTS } from './gateway.ts';
import type { Defect } from './gateway.ts';
import { qualify } from './runner.ts';
import { SCRIPTS } from './scripts.ts';
import { buildMatrix, InputError, parseRequirements, staticFindings } from './trace.ts';

const DEFAULT_REQUIREMENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'requirements.json');

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function parseArgs(argv: string[], known: string[], flags: string[] = []): Map<string, string> {
  const got = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 1) {
    const eq = (argv[i] ?? '').startsWith('--') ? (argv[i] ?? '').indexOf('=') : -1;
    const name = eq > 0 ? (argv[i] ?? '').slice(0, eq) : argv[i] ?? '';
    if (flags.includes(name)) { got.set(name, 'true'); continue; }
    if (!known.includes(name)) throw new InputError(`Unknown option ${name}. Use ${[...known, ...flags].join(', ')}.`);
    // `--name=value` lets a value start with dashes (a password can).
    const value = eq > 0 ? (argv[i] ?? '').slice(eq + 1) : argv[i + 1];
    if (value === undefined || (eq < 0 && value.startsWith('--'))) throw new InputError(`${name} needs a value`);
    got.set(name, value);
    if (eq < 0) i += 1;
  }
  return got;
}

function readJson(file: string): unknown {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { throw new InputError(`Cannot read ${file}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`); }
  try { return JSON.parse(text); } catch { throw new InputError(`${file} is not valid JSON`); }
}

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === 'qualify') {
      const got = parseArgs(rest, ['--out', '--requirements', '--defect', '--api', '--admin-email', '--admin-password'], ['--start-api']);
      const out = got.get('--out');
      if (!out) throw new InputError('--out is required');
      const defect = got.get('--defect');
      if (defect !== undefined && !(DEFECTS as readonly string[]).includes(defect)) throw new InputError(`--defect must be one of ${DEFECTS.join(', ')}`);
      const startApi = got.has('--start-api');
      if (startApi === got.has('--api')) throw new InputError('Use exactly one of --start-api and --api <url>');
      if (!startApi && !(got.has('--admin-email') && got.has('--admin-password'))) throw new InputError('--api needs --admin-email and --admin-password');
      const requirements = parseRequirements(readJson(got.get('--requirements') ?? DEFAULT_REQUIREMENTS));
      const q = await qualify({
        requirements, outDir: out, startApi, apiUrl: got.get('--api'), defect: defect as Defect | undefined,
        admin: startApi ? undefined : { email: got.get('--admin-email')!, password: got.get('--admin-password')! },
      });
      const steps = q.execution.scripts.flatMap((s) => s.steps);
      console.log(`${q.verdict}: ${q.rows.filter((r) => r.result === 'pass').length} of ${q.rows.length} requirements pass, ${steps.filter((s) => s.ok).length} of ${steps.length} steps pass`);
      for (const f of q.findings) console.log(`  ${f.message}`);
      console.log(`Evidence is in ${out}`);
      return q.verdict === 'Qualified' ? 0 : 1;
    }
    if (command === 'trace') {
      const got = parseArgs(rest, ['--requirements']);
      const doc = parseRequirements(readJson(got.get('--requirements') ?? DEFAULT_REQUIREMENTS));
      const findings = staticFindings(doc, SCRIPTS);
      for (const r of buildMatrix(doc, SCRIPTS)) console.log(`${r.id}  ${r.risk.padEnd(6)}  ${r.scripts.join(', ') || 'no script'}  (${plural(r.steps, 'step')}, ${plural(r.negatives, 'refusal check')})`);
      for (const f of findings) console.log(`  ${f.message}`);
      console.log(`${plural(doc.requirements.length, 'requirement')}, ${plural(findings.length, 'gap')}`);
      return findings.length ? 1 : 0;
    }
    if (command === 'verify-trail') {
      const got = parseArgs(rest, ['--file', '--head']);
      const file = got.get('--file');
      if (!file) throw new InputError('--file is required');
      let text: string;
      try { text = fs.readFileSync(file, 'utf8'); } catch (e) { throw new InputError(`Cannot read ${file}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`); }
      let entries;
      try { entries = parseTrail(text); } catch (e) { throw new InputError((e as Error).message); }
      const findings = verifyTrail(entries, got.get('--head'));
      for (const f of findings) console.log(f.message);
      console.log(`${entries.length} entries, ${findings.length} findings`);
      return findings.length ? 1 : 0;
    }
    throw new InputError('Use "qualify", "trace" or "verify-trail". Example: node src/cli.ts qualify --start-api --out output/run');
  } catch (e) {
    if (!(e instanceof InputError)) throw e;
    console.error(`validation-pack: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv.slice(2));
