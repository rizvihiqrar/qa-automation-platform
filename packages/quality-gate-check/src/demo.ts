import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.ts';
import { PKG } from './paths.ts';

// The real gate and report, then a flawed report, then a gate that was loosened to make the numbers pass.
export function demoText(): string {
  const out: string[] = [];
  out.push('$ quality-gate', run([], PKG).out.trimEnd(), '');
  out.push('$ quality-gate --report examples/scanner-report.flawed.json', run(['--report', 'examples/scanner-report.flawed.json'], PKG).out.split('\n').filter((l) => !l.startsWith('PASS GP')).join('\n').trimEnd(), '');
  out.push('$ quality-gate --gate examples/quality-gate.loosened.json', run(['--gate', 'examples/quality-gate.loosened.json'], PKG).out.split('\n').filter((l) => !l.startsWith('PASS')).join('\n').trimEnd());
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(demoText());
