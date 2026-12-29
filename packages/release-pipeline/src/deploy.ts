import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checksumOf, SEMVER, type Manifest } from './build.ts';
import type { Verdict } from './gate.ts';
import { type Context, distDir, listFiles, readJson, resultsDir, sha256, StageError, writeJson } from './util.ts';

export interface Current {
  version: string;
  previous: string | null;
}

export interface DeployResult {
  version: string;
  previous: string | null;
  kept: string[];
}

export const KEEP_RELEASES = 3;
export type Smoke = (releaseDir: string, version: string) => Promise<void>;

const compareVersions = (a: string, b: string): number => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

export function readCurrent(target: string): Current | null {
  const file = path.join(target, 'current.json');
  return fs.existsSync(file) ? readJson<Current>(file) : null;
}

// Written to a temporary name and renamed, so a reader never sees half a file.
function setCurrent(target: string, value: Current | null): void {
  const file = path.join(target, 'current.json');
  if (value === null) {
    fs.rmSync(file, { force: true });
    return;
  }
  writeJson(file + '.tmp', value);
  fs.renameSync(file + '.tmp', file);
}

export function releases(target: string): string[] {
  const dir = path.join(target, 'releases');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && SEMVER.test(e.name)).map((e) => e.name).sort(compareVersions);
}

// After a deploy: start the deployed service in this process and ask it two questions.
export const defaultSmoke: Smoke = async (releaseDir, version) => {
  const mod = (await import(pathToFileURL(path.join(releaseDir, 'app.mjs')).href + `?smoke=${Date.now()}`)) as { createApp: () => import('node:http').Server };
  const server = mod.createApp();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    const health = await fetch(`${base}/health`);
    if (health.status !== 200) throw new Error(`/health answered ${health.status}`);
    const reported = ((await (await fetch(`${base}/version`)).json()) as { version?: string }).version;
    if (reported !== version) throw new Error(`/version says ${reported ?? 'nothing'}, expected ${version}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
};

// Refuses to deploy unless the Release Gate said go for exactly this build.
export function requireGo(ctx: Context): { manifest: Manifest; verdict: Verdict } {
  const gateFile = path.join(resultsDir(ctx), 'gate.json');
  if (!fs.existsSync(gateFile)) throw new StageError('deploy refused: there is no Release Gate verdict (results/gate.json)');
  const verdict = readJson<Verdict>(gateFile);
  if (verdict.decision !== 'go') throw new StageError('deploy refused: the Release Gate said no-go');
  const dist = distDir(ctx);
  const manifest = readJson<Manifest>(path.join(dist, 'manifest.json'));
  const actual = listFiles(dist).filter((f) => f !== 'manifest.json').map((p) => ({ path: p, sha256: sha256(fs.readFileSync(path.join(dist, p))) }));
  if (verdict.checksum !== manifest.checksum || verdict.version !== manifest.version || checksumOf(actual) !== verdict.checksum) {
    throw new StageError('deploy refused: the build changed after the Release Gate decided');
  }
  return { manifest, verdict };
}

export async function deploy(ctx: Context, target: string, smoke: Smoke = defaultSmoke): Promise<DeployResult> {
  const { manifest } = requireGo(ctx);
  const version = manifest.version;
  const releasesDir = path.join(target, 'releases');
  const finalDir = path.join(releasesDir, version);
  if (fs.existsSync(finalDir)) throw new StageError(`deploy refused: ${version} is already deployed; a release is never overwritten, so raise VERSION`);
  const previous = readCurrent(target)?.version ?? null;

  fs.mkdirSync(releasesDir, { recursive: true });
  const tmp = path.join(releasesDir, `.${version}.tmp`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.cpSync(distDir(ctx), tmp, { recursive: true });
  fs.renameSync(tmp, finalDir);

  // The new release is tried out before "current" points at it, so a broken release is never live, even for a moment.
  try {
    await smoke(finalDir, version);
  } catch (err) {
    fs.rmSync(finalDir, { recursive: true, force: true });
    const why = err instanceof Error ? err.message : String(err);
    throw new StageError(`smoke test failed (${why}); ${previous === null ? 'nothing was live before, so nothing is live now' : `${previous} is still live`}`);
  }
  setCurrent(target, { version, previous });

  const all = releases(target);
  const keep = new Set([...all.slice(-KEEP_RELEASES), version, ...(previous ? [previous] : [])]);
  for (const v of all) if (!keep.has(v)) fs.rmSync(path.join(releasesDir, v), { recursive: true, force: true });
  return { version, previous, kept: releases(target) };
}

// Points "current" back at the release that was live before.
export function rollback(target: string): Current {
  const now = readCurrent(target);
  if (!now) throw new StageError('rollback: nothing is deployed');
  if (now.previous === null) throw new StageError(`rollback: ${now.version} has no earlier release to go back to`);
  if (!fs.existsSync(path.join(target, 'releases', now.previous))) throw new StageError(`rollback: release ${now.previous} is no longer on disk`);
  const back: Current = { version: now.previous, previous: null };
  setCurrent(target, back);
  return back;
}
