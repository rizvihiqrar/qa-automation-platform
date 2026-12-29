import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CapturedRun } from './capture.ts';
import { renderEvidenceHtml, stepFile, type ReportMeta } from './html.ts';
import { toPlaywrightJson } from './results.ts';

export interface ManifestFile { path: string; bytes: number; sha256: string }
export interface Manifest {
  subject: string;
  release: string;
  generatedAt: string;
  summary: { scenarios: number; passed: number; failed: number; screenshots: number };
  files: ManifestFile[];
}

export const sha256 = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');

/** Writes the pack: evidence.html, results.json, the screenshots, then manifest.json last. Returns the manifest. */
export function writePack(dir: string, runs: CapturedRun[], meta: ReportMeta): Manifest {
  fs.mkdirSync(dir, { recursive: true });
  // A rebuild into the same folder must not leave files from the earlier pack behind: they would not be in the new manifest.
  for (const old of ['steps', 'results.json', 'evidence.html', 'manifest.json']) fs.rmSync(path.join(dir, old), { recursive: true, force: true });
  const files: ManifestFile[] = [];
  const put = (rel: string, data: Uint8Array | string): void => {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, data);
    files.push({ path: rel, bytes: typeof data === 'string' ? Buffer.byteLength(data) : data.length, sha256: sha256(data) });
  };
  let screenshots = 0;
  for (const run of runs) for (const step of run.steps) if (step.png) { put(stepFile(run, step), step.png); screenshots += 1; }
  put('results.json', `${JSON.stringify(toPlaywrightJson(runs), null, 2)}\n`);
  put('evidence.html', renderEvidenceHtml(runs, meta));
  files.sort((a, b) => a.path.localeCompare(b.path));
  const passed = runs.filter((r) => r.status === 'passed').length;
  const manifest: Manifest = { subject: meta.subject, release: meta.release, generatedAt: meta.generatedAt, summary: { scenarios: runs.length, passed, failed: runs.length - passed, screenshots }, files };
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function walk(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).split(path.sep).join('/')]));
}

export interface VerifyResult { ok: boolean; problems: string[]; manifestSha256?: string }

const inside = (dir: string, rel: string): boolean => { const r = path.relative(dir, path.resolve(dir, rel)); return rel !== '' && !path.isAbsolute(rel) && r !== '' && !r.startsWith('..') && !path.isAbsolute(r); };

/**
 * Checks a pack folder against its manifest: every listed file present and unchanged, and no file that is not listed.
 * The manifest cannot vouch for itself, so a caller who kept the manifest's own SHA-256 (printed by build) can pass it as
 * `expectedManifestSha256`, and a manifest that was rewritten along with the files is reported.
 */
export function verifyPack(dir: string, expectedManifestSha256?: string): VerifyResult {
  const problems: string[] = [];
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return { ok: false, problems: ['manifest.json is missing'] };
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifestSha256 = sha256(manifestBytes);
  if (expectedManifestSha256 !== undefined && manifestSha256 !== expectedManifestSha256.toLowerCase()) problems.push('manifest.json: does not match the SHA-256 you kept');
  let manifest: Manifest;
  try { manifest = JSON.parse(manifestBytes.toString('utf8')) as Manifest; } catch { return { ok: false, problems: [...problems, 'manifest.json is not valid JSON'], manifestSha256 }; }
  if (!Array.isArray(manifest.files)) return { ok: false, problems: [...problems, 'manifest.json has no file list'], manifestSha256 };
  const listed = new Set<string>();
  for (const f of manifest.files) {
    if (typeof f.path !== 'string' || !inside(dir, f.path)) { problems.push(`${String(f.path)}: a path outside the pack folder`); continue; }
    listed.add(f.path);
    const full = path.join(dir, f.path);
    if (!fs.existsSync(full)) { problems.push(`${f.path}: missing`); continue; }
    const data = fs.readFileSync(full);
    if (data.length !== f.bytes || sha256(data) !== f.sha256) problems.push(`${f.path}: changed since the pack was made`);
  }
  for (const rel of walk(dir)) if (rel !== 'manifest.json' && !listed.has(rel)) problems.push(`${rel}: not in the manifest`);
  return { ok: problems.length === 0, problems, manifestSha256 };
}
