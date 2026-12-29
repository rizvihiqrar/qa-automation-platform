#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.ts';
import { deploy, rollback } from './deploy.ts';
import { decideRelease } from './gate.ts';
import { PKG } from './paths.ts';
import { formatPipeline, runPipeline } from './pipeline.ts';
import { runTests, testSummary } from './runTests.ts';
import { scan } from './scan.ts';
import { type Context, StageError } from './util.ts';
import { checkWorkflow, formatFindings } from './workflow.ts';

const COMMANDS = ['run', 'build', 'test', 'scan', 'gate', 'deploy', 'rollback', 'check-workflow'] as const;
const USAGE = `usage: release-pipeline <${COMMANDS.join('|')}> [--service DIR] [--work DIR] [--target DIR] [--workflow FILE]\n`;

// Exit 0: done (and, for run and gate, released or "go"). 1: the gate said no-go, a stage stopped, or a workflow rule failed. 2: bad input.
export async function main(argv: string[], cwd: string): Promise<{ code: number; out: string }> {
  const [command, ...rest] = argv;
  if (!command || !(COMMANDS as readonly string[]).includes(command)) return { code: 2, out: command ? `unknown command ${command}\n${USAGE}` : USAGE };
  const opts: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i]!;
    const value = rest[i + 1];
    if (!['--service', '--work', '--target', '--workflow'].includes(flag)) return { code: 2, out: `unknown option ${flag}\n${USAGE}` };
    if (value === undefined || value.startsWith('--')) return { code: 2, out: `${flag} needs a value\n` };
    opts[flag.slice(2)] = path.resolve(cwd, value);
  }
  const ctx: Context = { serviceDir: opts['service'] ?? path.join(PKG, 'service'), work: opts['work'] ?? path.join(cwd, 'work') };
  const target = opts['target'] ?? path.join(cwd, 'staging');
  try {
    switch (command) {
      case 'check-workflow': {
        const file = opts['workflow'] ?? path.join(PKG, 'workflow', 'release.yml');
        if (!fs.existsSync(file)) return { code: 2, out: `cannot read ${file}\n` };
        const findings = checkWorkflow(fs.readFileSync(file, 'utf8'));
        return { code: findings.every((f) => f.pass) ? 0 : 1, out: formatFindings(findings) + '\n' };
      }
      case 'run': {
        const r = await runPipeline(ctx, target);
        return { code: r.deployed ? 0 : 1, out: formatPipeline(r) + '\n' };
      }
      case 'build': {
        const m = build(ctx);
        return { code: 0, out: `built ${m.name} ${m.version}: ${m.files.length} files, checksum ${m.checksum.slice(0, 12)}\n` };
      }
      case 'test': {
        const r = await runTests(ctx);
        return { code: 0, out: `${r.stats.unexpected > 0 || r.errors.length > 0 ? 'FAIL' : 'PASS'} ${testSummary(r)}\n(the Release Gate decides; this step only records the results)\n` };
      }
      case 'scan': {
        const findings = scan(ctx);
        const bad = findings.filter((f) => !f.pass);
        return { code: 0, out: `${bad.length === 0 ? 'PASS' : 'FAIL'} ${findings.length - bad.length} of ${findings.length} scan rules passed${bad.map((f) => `\n  ${f.id} ${f.detail}`).join('')}\n(the Release Gate decides; this step only records the results)\n` };
      }
      case 'gate': {
        const v = await decideRelease(ctx);
        return { code: v.decision === 'go' ? 0 : 1, out: v.decision === 'go' ? `GO for ${v.version}\n` : `NO-GO for ${v.version}\n${v.reasons.map((x) => `- ${x}`).join('\n')}\n` };
      }
      case 'deploy': {
        const d = await deploy(ctx, target);
        return { code: 0, out: `deployed ${d.version}${d.previous ? ` (was ${d.previous})` : ''}; releases kept: ${d.kept.join(', ')}\n` };
      }
      default: {
        const back = rollback(target);
        return { code: 0, out: `rolled back: ${back.version} is live again\n` };
      }
    }
  } catch (err) {
    if (err instanceof StageError) return { code: command === 'gate' || command === 'deploy' || command === 'rollback' ? 1 : 2, out: `${err.message}\n` };
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await main(process.argv.slice(2), process.cwd());
  process.stdout.write(r.out);
  process.exitCode = r.code;
}
