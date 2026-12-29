import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseTrail, verifyTrail } from '../src/audit.ts';
import type { Defect } from '../src/gateway.ts';
import { qualify } from '../src/runner.ts';
import type { Qualification } from '../src/runner.ts';
import { SCRIPTS } from '../src/scripts.ts';
import { parseRequirements } from '../src/trace.ts';
import { FAULTS, REQUIREMENTS, ROOT, tmp } from './helpers.ts';

// Each run starts its own practice API on its own port and takes about 15 seconds, so they all run at the same time.
const requirements = parseRequirements(REQUIREMENTS);
const DEFECTS = FAULTS;
const dirs = { clean: '', again: '', cut: '' };
let clean: Qualification; let again: Qualification; let cut: Qualification;
const faulty: Record<string, Qualification> = {};
const cli: Record<string, { code: number | null; out: string }> = {};

const runCli = (args: string[]) => new Promise<{ code: number | null; out: string }>((resolve) => {
  const child = spawn(process.execPath, [path.join(ROOT, 'src', 'cli.ts'), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => resolve({ code, out }));
});

before(async () => {
  dirs.clean = tmp(); dirs.again = tmp(); dirs.cut = tmp();
  const withoutOq05 = SCRIPTS.filter((s) => s.id !== 'OQ-05');
  const names = Object.keys(DEFECTS);
  const [a, b, c, ...rest] = await Promise.all([
    qualify({ requirements, startApi: true, outDir: dirs.clean }),
    qualify({ requirements, startApi: true, outDir: dirs.again }),
    qualify({ requirements, startApi: true, outDir: dirs.cut, scripts: withoutOq05 }),
    ...names.map((d) => qualify({ requirements, startApi: true, outDir: tmp(), defect: d as Defect })),
  ]);
  clean = a; again = b; cut = c;
  names.forEach((d, i) => { faulty[d] = rest[i]!; });
  const [cleanCli, faultyCli] = await Promise.all([runCli(['qualify', '--start-api', '--out', tmp()]), runCli(['qualify', '--start-api', '--out', tmp(), '--defect', 'weak-chain'])]);
  cli.clean = cleanCli; cli.faulty = faultyCli;
});

test('the practice API with a correct gateway is Qualified: all 11 requirements and every step pass', () => {
  assert.equal(clean.verdict, 'Qualified');
  assert.deepEqual(clean.findings, []);
  assert.equal(clean.rows.filter((r) => r.result === 'pass').length, 11);
  const steps = clean.execution.scripts.flatMap((s) => s.steps);
  assert.equal(steps.length, SCRIPTS.flatMap((s) => s.steps).length);
  assert.ok(steps.every((s) => s.ok), steps.filter((s) => !s.ok).map((s) => `${s.text}: ${s.actual}`).join('; '));
});

test('each seeded fault is caught by the scripts that should catch it, and by no others', () => {
  for (const [defect, expected] of Object.entries(DEFECTS)) {
    const q = faulty[defect]!;
    assert.equal(q.verdict, 'Not qualified', defect);
    assert.deepEqual([...new Set(q.findings.filter((f) => f.kind === 'failed').map((f) => f.id))], expected, defect);
    assert.equal(q.execution.defect, defect);
  }
});

test('a failure is a deviation that names the step, what was expected and what happened', () => {
  const f = faulty['skip-audit-on-cancel']!.findings[0]!;
  assert.match(f.message, /^OQ-06 step 2 failed: Approve a cancellation and read the last trail line\. Expected: a line for the cancellation too\. Actual: lines \d+ to \d+; last to /);
});

test('removing a script leaves its requirement with no proof, so the run is Not qualified although every step that ran passed', () => {
  assert.equal(cut.verdict, 'Not qualified');
  assert.deepEqual(cut.findings.map((f) => [f.kind, f.id]), [['no-script', 'URS-05']]);
  assert.ok(cut.execution.scripts.every((s) => s.ok));
  assert.equal(cut.rows.find((r) => r.id === 'URS-05')!.result, 'not tested');
});

test('the evidence files are written: execution, trace, summary in markdown and HTML, and the audit trail', () => {
  assert.deepEqual(fs.readdirSync(dirs.clean).sort(), ['audit-trail.jsonl', 'execution.json', 'summary.html', 'summary.md', 'trace.json']);
  assert.match(fs.readFileSync(path.join(dirs.clean, 'summary.md'), 'utf8'), /\*\*Conclusion: Qualified\.\*\* 11 of 11 requirements pass; 34 of 34 steps pass\./);
  assert.match(fs.readFileSync(path.join(dirs.clean, 'summary.html'), 'utf8'), /&#10003; Qualified/);
});

test('the same run twice writes the same evidence: the trail, the results and the clock', () => {
  const norm = (d: string) => fs.readFileSync(path.join(d, 'execution.json'), 'utf8');
  assert.equal(norm(dirs.clean), norm(dirs.again));
  assert.equal(fs.readFileSync(path.join(dirs.clean, 'audit-trail.jsonl'), 'utf8'), fs.readFileSync(path.join(dirs.again, 'audit-trail.jsonl'), 'utf8'));
  assert.equal(clean.execution.started_at, '2026-12-28T09:00:00.000Z');
});

test('the trail the run leaves behind verifies, and any change to the file after the run is found', () => {
  const text = fs.readFileSync(path.join(dirs.clean, 'audit-trail.jsonl'), 'utf8');
  const entries = parseTrail(text);
  assert.ok(entries.length >= 10);
  assert.deepEqual(verifyTrail(entries), []);
  assert.ok(verifyTrail(parseTrail(text.replace('Stock checked', 'Stock chec'))).some((f) => f.kind === 'edited'));
  const lines = text.trim().split('\n');
  assert.ok(verifyTrail(parseTrail(lines.filter((_, i) => i !== 3).join('\n'))).some((f) => f.kind === 'link-broken'));
});

test('the trail holds refused attempts as well as done ones, and no password', () => {
  const text = fs.readFileSync(path.join(dirs.clean, 'audit-trail.jsonl'), 'utf8');
  const outcomes = new Set(parseTrail(text).map((e) => e.outcome));
  assert.deepEqual([...outcomes].sort(), ['done', 'refused']);
  assert.ok(!text.includes('Qualify-Pack-2026'));
  assert.ok(!text.includes('wrong-password-1'));
});

test('the command line exits 0 for a qualified run and 1 for a faulty one, and says which', () => {
  assert.equal(cli.clean!.code, 0, cli.clean!.out);
  assert.match(cli.clean!.out, /Qualified: 11 of 11 requirements pass, 34 of 34 steps pass/);
  assert.equal(cli.faulty!.code, 1);
  assert.match(cli.faulty!.out, /Not qualified: /);
  assert.match(cli.faulty!.out, /OQ-07 step \d failed/);
});
