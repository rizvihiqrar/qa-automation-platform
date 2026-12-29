import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Result {
  code: number;
  out: string;
  err: string;
}

export function terraform(dir: string, args: string[], timeoutMs = 300000): Result {
  const cache = path.join(os.tmpdir(), 'terraform-stack-plugin-cache');
  fs.mkdirSync(cache, { recursive: true });
  const r = spawnSync('terraform', args, { cwd: dir, encoding: 'utf8', timeout: timeoutMs, env: { ...process.env, TF_IN_AUTOMATION: '1', TF_PLUGIN_CACHE_DIR: cache, NO_COLOR: '1' } });
  return { code: r.status ?? 1, out: (r.stdout ?? '').trim(), err: ((r.stderr ?? '') + (r.error ? String(r.error) : '')).trim() };
}

export function terraformAvailable(): boolean {
  const r = spawnSync('terraform', ['version'], { encoding: 'utf8', timeout: 60000 });
  return r.status === 0;
}

// Drops the parts of a plan that change from run to run or with the Terraform release, so saved plans only change when the stack does.
export function normalizePlan(plan: Record<string, unknown>): Record<string, unknown> {
  const copy = structuredClone(plan);
  delete copy.timestamp;
  delete copy.terraform_version;
  const prior = copy.prior_state as Record<string, unknown> | undefined;
  if (prior) delete prior.terraform_version;
  return copy;
}

// A scratch copy of a stack folder, so no test writes state or plugins next to the committed files.
export function scratchCopy(from: string): string {
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'tfstack-'));
  // Only the top-level .terraform and out folders and the state files are left behind.
  fs.cpSync(from, to, { recursive: true, filter: (src) => !['.terraform', 'out'].includes(path.relative(from, src)) && !/^terraform\.tfstate(\.backup)?$/.test(path.basename(src)) });
  return to;
}

// init, plan to a file, and the plan as JSON.
export function planJson(dir: string, extra: string[] = []): { code: number; json: string; err: string } {
  const init = terraform(dir, ['init', '-input=false', '-no-color']);
  if (init.code !== 0) return { code: init.code, json: '', err: init.err || init.out };
  const plan = terraform(dir, ['plan', '-input=false', '-no-color', '-out=tfplan', ...extra]);
  if (plan.code !== 0) return { code: plan.code, json: '', err: plan.err || plan.out };
  const show = terraform(dir, ['show', '-json', 'tfplan']);
  return { code: show.code, json: show.out, err: show.err };
}
