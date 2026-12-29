import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Manifest } from './build.ts';
import { PKG } from './paths.ts';
import { type Context, distDir, readJson, resultsDir, StageError, writeJson } from './util.ts';

interface Adapted {
  name: string;
  kind: string;
  passed: boolean;
  detail: string;
  counts?: { passed: number; failed: number; flaky: number };
}
interface Outcome {
  decision: 'go' | 'no-go';
  reasons: string[];
  checks: Array<{ name: string; status: string; detail: string }>;
}
interface Policy {
  requiredChecks: string[];
  maxFailedTests: number;
  maxFlakyTests: number;
}

// The real Release Gate from ../release-gate, not a copy of its rules.
async function releaseGate(): Promise<{ adapters: { fromPlaywright: (n: string, r: unknown) => Adapted; fromCheck: (n: string, r: unknown) => Adapted }; gate: { decide: (p: Policy, r: Adapted[]) => Outcome; formatMarkdown: (o: Outcome, v: { version?: string }) => string } }> {
  const base = path.resolve(PKG, '../release-gate/src');
  return {
    adapters: (await import(pathToFileURL(path.join(base, 'adapters.js')).href)) as never,
    gate: (await import(pathToFileURL(path.join(base, 'gate.js')).href)) as never,
  };
}

export interface Verdict {
  decision: 'go' | 'no-go';
  version: string;
  /** The manifest checksum the verdict is about. Deploy refuses a verdict for a different build. */
  checksum: string;
  reasons: string[];
  checks: Outcome['checks'];
}

export const POLICY_FILE = path.join(PKG, 'gate.policy.json');

// Reads results/tests.json and results/scan.json, asks the Release Gate, writes results/gate.json and gate.md.
export async function decideRelease(ctx: Context, policyFile = POLICY_FILE): Promise<Verdict> {
  const { adapters, gate } = await releaseGate();
  fs.rmSync(path.join(resultsDir(ctx), 'gate.json'), { force: true });
  const policy = readJson<Policy>(policyFile);
  const manifest = readJson<Manifest>(path.join(distDir(ctx), 'manifest.json'));
  const results = resultsDir(ctx);
  let tests: Adapted;
  let scan: Adapted;
  try {
    tests = adapters.fromPlaywright('service-tests', readJson(path.join(results, 'tests.json')));
    scan = adapters.fromCheck('scan', readJson(path.join(results, 'scan.json')));
  } catch (err) {
    if (err instanceof StageError) throw new StageError(`gate: ${err.message}; run the test and scan stages first`);
    throw err;
  }
  const outcome = gate.decide(policy, [tests, scan]);
  const verdict: Verdict = { decision: outcome.decision, version: manifest.version, checksum: manifest.checksum, reasons: outcome.reasons, checks: outcome.checks };
  writeJson(path.join(results, 'gate.json'), verdict);
  const md = gate.formatMarkdown(outcome, { version: manifest.version });
  fs.writeFileSync(path.join(results, 'gate.md'), md);
  return verdict;
}
