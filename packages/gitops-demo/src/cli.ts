#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { heal, readLive } from './cluster.ts';
import { sleep } from './kube.ts';
import { checkSync, compare, format, isHealthy, isSynced, namespacesOf, readGit, SyncError, type K8sObject, type RuleResult } from './sync.ts';

export const USAGE = 'usage: gitops-sync [--dir FOLDER] [--kubeconfig FILE] [--live FILE] [--heal] [--wait SECONDS] [--watch SECONDS] [--cycles N]';
const APP = 'desk-queue';

interface Options {
  dir: string;
  kubeconfig?: string;
  live?: string;
  heal: boolean;
  wait: number;
  watch?: number;
  cycles: number;
}

export function parseArgs(argv: string[], cwd: string): Options | string {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const o: Options = { dir: path.join(root, 'repo', 'apps', 'desk-queue'), heal: false, wait: 90, cycles: Infinity };
  for (let n = 0; n < argv.length; n += 1) {
    const arg = argv[n]!;
    if (arg === '--heal') {
      o.heal = true;
      continue;
    }
    if (!['--dir', '--kubeconfig', '--live', '--wait', '--watch', '--cycles'].includes(arg)) return `unknown option ${arg}\n${USAGE}\n`;
    const v = argv[n + 1];
    if (v === undefined || v.startsWith('--')) return `${arg} needs a value\n`;
    n += 1;
    if (arg === '--dir') o.dir = path.resolve(cwd, v);
    else if (arg === '--kubeconfig') o.kubeconfig = path.resolve(cwd, v);
    else if (arg === '--live') o.live = path.resolve(cwd, v);
    else {
      const num = Number(v);
      if (!Number.isInteger(num) || num < 1) return `${arg} needs a whole number of 1 or more\n`;
      if (arg === '--wait') o.wait = num;
      else if (arg === '--watch') o.watch = num;
      else o.cycles = num;
    }
  }
  if (o.live !== undefined && (o.heal || o.watch !== undefined)) return '--live reads a saved cluster, so it cannot be used with --heal or --watch\n';
  if (o.cycles !== Infinity && o.watch === undefined) return '--cycles only makes sense with --watch\n';
  return o;
}

function loadLive(file: string): K8sObject[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new SyncError(`${file} cannot be read as JSON: ${(e as Error).message}`);
  }
  const items = (parsed as { items?: unknown }).items;
  if (!Array.isArray(items)) throw new SyncError(`${file} is not a saved cluster: it needs an items list`);
  return items as K8sObject[];
}

function snapshot(o: Options, desired: K8sObject[]): K8sObject[] {
  return o.live !== undefined ? loadLive(o.live) : readLive({ kubeconfig: o.kubeconfig }, desired);
}

// One pass: read Git and the cluster, compare. With --heal, fix what is wrong and wait until the rules pass.
export async function syncOnce(o: Options): Promise<{ results: RuleResult[]; healed: string[]; before: number }> {
  const desired = readGit(o.dir);
  let live = snapshot(o, desired);
  let results = checkSync(desired, live);
  const before = compare(desired, live).length;
  const healed: string[] = [];
  if (o.heal && before > 0) {
    healed.push(...heal({ kubeconfig: o.kubeconfig }, desired, compare(desired, live), live));
    for (let waited = 0; waited <= o.wait; waited += 2) {
      live = snapshot(o, desired);
      results = checkSync(desired, live);
      if (results.slice(0, 4).every((r) => r.pass)) break;
      await sleep(2000);
    }
  }
  return { results, healed, before };
}

// Exit 0: every rule passed. 1: a rule failed. 2: a file or the cluster could not be read, or the options are wrong.
export async function run(argv: string[], cwd: string, write: (s: string) => void = () => undefined): Promise<{ code: number; out: string }> {
  const o = parseArgs(argv, cwd);
  if (typeof o === 'string') return { code: 2, out: o };
  let out = '';
  const emit = (s: string): void => {
    out += s;
    write(s);
  };
  try {
    if (o.watch === undefined) {
      const { results, healed, before } = await syncOnce(o);
      const desired = readGit(o.dir);
      emit(`Git: ${desired.length} objects in ${(path.relative(cwd, o.dir) || '.').split(path.sep).join('/')}; namespaces ${namespacesOf(desired).join(', ')}\n`);
      if (healed.length > 0) emit(`Found ${before} difference${before === 1 ? '' : 's'}, then ${healed.join(', ')}.\n`);
      emit(format(results, APP));
      return { code: results.every((r) => r.pass) ? 0 : 1, out };
    }
    let last = 0;
    for (let cycle = 1; cycle <= o.cycles; cycle += 1) {
      try {
        const { results, healed, before } = await syncOnce(o);
        const status = `${isSynced(results) ? 'Synced' : 'OutOfSync'}, ${isHealthy(results) ? 'Healthy' : 'Degraded'}`;
        const extra = healed.length > 0 ? `; found ${before} difference${before === 1 ? '' : 's'}, ${healed.join(', ')}` : '';
        emit(`cycle ${cycle}: ${status}${extra}\n`);
        for (const r of results) if (!r.pass && !(r.id === 'GD-4' && healed.length > 0)) emit(`  FAIL ${r.id}: ${r.detail}\n`);
        last = results.every((r) => r.pass) ? 0 : 1;
      } catch (e) {
        // One failed read or apply must not end the watch: the next cycle tries again, as Argo CD does.
        if (!(e instanceof SyncError)) throw e;
        emit(`cycle ${cycle}: error: ${e.message.split('\n')[0]}\n`);
        last = 2;
      }
      if (cycle < o.cycles) await sleep(o.watch * 1000);
    }
    return { code: last, out };
  } catch (e) {
    if (e instanceof SyncError) return { code: 2, out: `${out}${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let streamed = 0;
  const r = await run(process.argv.slice(2), process.cwd(), (s) => {
    streamed += s.length;
    process.stdout.write(s);
  });
  if (r.code === 2) process.stderr.write(r.out.slice(streamed));
  process.exitCode = r.code;
}
