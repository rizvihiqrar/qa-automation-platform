#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkManifests, format, ManifestError, parseManifests } from './manifest.ts';

// k8s-check [--dir DIR] [--file FILE ...]   (default: the manifests folder next to the current folder)
// Exit 0: every rule passed. 1: a rule failed. 2: a file could not be read or parsed, or the options are wrong.
export function run(argv: string[], cwd: string): { code: number; out: string } {
  const files: string[] = [];
  let dir: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--dir' || arg === '--file') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { code: 2, out: `${arg} needs a name\n` };
      if (arg === '--dir') dir = path.resolve(cwd, value);
      else files.push(path.resolve(cwd, value));
      i += 1;
    } else return { code: 2, out: `unknown option ${arg}\nusage: k8s-check [--dir DIR] [--file FILE ...]\n` };
  }
  if (dir === null && files.length === 0) dir = path.resolve(cwd, 'manifests');
  try {
    if (dir !== null) {
      const found = fs.readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f)).sort();
      if (found.length === 0) return { code: 2, out: `no .yaml files in ${dir}\n` };
      files.push(...found.map((f) => path.join(dir!, f)));
    }
  } catch {
    return { code: 2, out: `cannot read the folder ${dir}\n` };
  }
  const resources = [];
  for (const f of files) {
    let text: string;
    try {
      text = fs.readFileSync(f, 'utf8');
    } catch {
      return { code: 2, out: `cannot read ${f}\n` };
    }
    try {
      resources.push(...parseManifests(text, path.basename(f)));
    } catch (e) {
      if (e instanceof ManifestError) return { code: 2, out: `${e.message}\n` };
      throw e;
    }
  }
  const findings = checkManifests(resources);
  return { code: findings.every((f) => f.pass) ? 0 : 1, out: format(findings) + '\n' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = run(process.argv.slice(2), process.cwd());
  process.stdout.write(result.out);
  process.exitCode = result.code;
}
