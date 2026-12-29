import fs from 'node:fs';
import path from 'node:path';
import { checksumOf, type Manifest } from './build.ts';
import { type Context, distDir, listFiles, readJson, resultsDir, sha256, writeJson } from './util.ts';

export interface ScanFinding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const SCAN_RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'SC-1', title: 'No secret is inside the build' },
  { id: 'SC-2', title: 'No environment or key file is inside the build' },
  { id: 'SC-3', title: 'No test or source map is inside the build' },
  { id: 'SC-4', title: 'Every file matches the manifest' },
  { id: 'SC-5', title: 'The service imports only built-in modules' },
];

// Text that looks like a credential. Deliberately narrow: each pattern is a shape that is almost never anything else.
export const SECRET_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: 'AWS access key id', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'private key block', re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'hard-coded password', re: /\b(?:password|passwd|secret|api_?key|token)\b\s*[:=]\s*['"][^'"\s]{6,}['"]/i },
];

const KEY_FILE = /(^|\/)(\.env(\..*)?|id_(rsa|dsa|ecdsa|ed25519)|[^/]*\.(pem|key|p12|pfx))$/i;
const TEST_OR_MAP = /(\.test\.[a-z]+$|\.spec\.[a-z]+$|\.map$|(^|\/)test\/)/i;

export function scanDist(ctx: Context): ScanFinding[] {
  const dist = distDir(ctx);
  const files = listFiles(dist);
  const out: ScanFinding[] = [];
  const add = (id: string, bad: string[], good: string): void => {
    const rule = SCAN_RULES.find((r) => r.id === id)!;
    out.push({ id, title: rule.title, pass: bad.length === 0, detail: bad.length === 0 ? good : bad.join('; ') });
  };
  const text = (f: string): string => fs.readFileSync(path.join(dist, f), 'utf8');

  const secrets: string[] = [];
  for (const f of files) for (const p of SECRET_PATTERNS) if (p.re.test(text(f))) secrets.push(`${f}: ${p.name}`);
  add('SC-1', secrets, `${files.length} file${files.length === 1 ? '' : 's'} read, ${SECRET_PATTERNS.length} patterns`);
  add('SC-2', files.filter((f) => KEY_FILE.test(f)), 'none');
  add('SC-3', files.filter((f) => TEST_OR_MAP.test(f)), 'none');

  const problems: string[] = [];
  let manifest: Manifest | null = null;
  try {
    manifest = readJson<Manifest>(path.join(dist, 'manifest.json'));
  } catch {
    problems.push('manifest.json is missing or not JSON');
  }
  if (manifest) {
    const listed = new Map(manifest.files.map((f) => [f.path, f.sha256]));
    for (const f of files.filter((x) => x !== 'manifest.json')) {
      if (!listed.has(f)) problems.push(`${f} is not in the manifest`);
      else if (listed.get(f) !== sha256(fs.readFileSync(path.join(dist, f)))) problems.push(`${f} changed after the build`);
    }
    for (const f of listed.keys()) if (!files.includes(f)) problems.push(`${f} is in the manifest but missing`);
    if (checksumOf(manifest.files) !== manifest.checksum) problems.push('the manifest checksum does not match its file list');
  }
  add('SC-4', problems, `${manifest?.files.length ?? 0} files match`);

  const imports: string[] = [];
  for (const f of files.filter((x) => /\.(m?js)$/.test(x))) {
    for (const m of text(f).matchAll(/(?:^|[;\n])\s*import\s+(?:[^'"\n]*?\s+from\s+)?['"]([^'"]+)['"]/g)) {
      const spec = m[1]!;
      if (!spec.startsWith('node:') && !spec.startsWith('./') && !spec.startsWith('../')) imports.push(`${f}: ${spec}`);
    }
    for (const m of text(f).matchAll(/\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) if (!m[1]!.startsWith('node:') && !m[1]!.startsWith('./') && !m[1]!.startsWith('../')) imports.push(`${f}: ${m[1]}`);
  }
  add('SC-5', imports, 'built-in modules only');
  return out;
}

// Writes results/scan.json in the shape the Release Gate's check adapter reads: { passed, summary }.
export function scan(ctx: Context): ScanFinding[] {
  fs.rmSync(path.join(resultsDir(ctx), 'scan.json'), { force: true });
  const findings = scanDist(ctx);
  const failed = findings.filter((f) => !f.pass);
  writeJson(path.join(resultsDir(ctx), 'scan.json'), {
    passed: failed.length === 0,
    summary: failed.length === 0 ? `${findings.length} of ${findings.length} scan rules passed` : failed.map((f) => `${f.id} ${f.detail}`).join('; '),
    findings,
  });
  return findings;
}
