import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseConfig } from '../src/config.ts';
import type { Config, Gates, Observation, Stage } from '../src/types.ts';

export const PKG = fileURLToPath(new URL('..', import.meta.url));
export const CLI = path.join(PKG, 'src', 'cli.ts');
export const DEMO = path.join(PKG, 'src', 'demo.ts');
export const EXAMPLES = path.join(PKG, 'examples');
export const SCENARIOS = path.join(EXAMPLES, 'seeded-scenarios.json');

export const gatesOf = (g: Partial<Gates> = {}): Gates => ({ maxErrorRate: 0.02, maxSlowShare: 0.05, maxP95Ms: 800, minRequests: 100, holdMargin: 0, custom: [], ...g });

export const stageOf = (g: Partial<Gates> = {}, name = '25%', percent = 25): Stage => ({ name, percent, gates: gatesOf(g) });

export const obs = (o: Partial<Observation> = {}): Observation => ({ stage: '25%', requests: 1000, errors: 0, slow: 0, p95Ms: 400, extras: {}, ...o });

/** Four stages 5, 25, 50, 100 with the same gates on each. */
export function configOf(g: Partial<Gates> = {}, percents = [5, 25, 50, 100]): Config {
  return { service: 'Test Service', release: '1.0.0', stages: percents.map((p) => ({ name: `${p}%`, percent: p, gates: gatesOf(g) })) };
}

/** A clean observation for a stage name. */
export const clean = (stage: string, o: Partial<Observation> = {}): Observation => obs({ stage, requests: 1000, errors: 1, slow: 5, p95Ms: 400, ...o });

export const rawConfig = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  service: 'Test Service',
  release: '1.0.0',
  defaults: { maxErrorRate: 0.02, minRequests: 100 },
  stages: [{ percent: 5 }, { percent: 25 }, { percent: 100 }],
  ...over,
});

export const parsed = (over: Record<string, unknown> = {}): Config => parseConfig(rawConfig(over));

export function tempDir(prefix = 'rollout-gate-'): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

export function writeIn(dir: string, name: string, content: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}
