import fs from 'node:fs';
import path from 'node:path';
import { type Context, distDir, listFiles, resultsDir, sha256, StageError, writeJson } from './util.ts';

export interface Manifest {
  name: string;
  version: string;
  files: Array<{ path: string; sha256: string }>;
  /** One hash over every file's path and hash, so any change to dist/ changes it. */
  checksum: string;
}

export const SHIPPED_FILES = ['app.mjs', 'VERSION'] as const;
export const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;

export function checksumOf(files: Manifest['files']): string {
  return sha256(files.map((f) => `${f.path}:${f.sha256}`).join('\n'));
}

// Copies only the files the service needs into dist/ and writes a manifest of their hashes.
export function build(ctx: Context): Manifest {
  const dist = distDir(ctx);
  fs.rmSync(dist, { recursive: true, force: true });
  fs.rmSync(resultsDir(ctx), { recursive: true, force: true }); // results of an earlier run must never count for this build
  fs.mkdirSync(dist, { recursive: true });
  for (const f of SHIPPED_FILES) {
    const from = path.join(ctx.serviceDir, f);
    if (!fs.existsSync(from)) throw new StageError(`build: ${f} is missing from ${ctx.serviceDir}`);
    fs.copyFileSync(from, path.join(dist, f));
  }
  const version = fs.readFileSync(path.join(dist, 'VERSION'), 'utf8').trim();
  if (!SEMVER.test(version)) throw new StageError(`build: VERSION "${version}" is not a version like 1.4.0`);
  const files = listFiles(dist).map((p) => ({ path: p, sha256: sha256(fs.readFileSync(path.join(dist, p))) }));
  const manifest: Manifest = { name: 'label-service', version, files, checksum: checksumOf(files) };
  writeJson(path.join(dist, 'manifest.json'), manifest);
  return manifest;
}
