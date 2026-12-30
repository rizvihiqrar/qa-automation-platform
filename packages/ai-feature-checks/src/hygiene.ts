// Check 3 (A226): an experiment record names everything a second person needs to repeat the run, and the repeat gives the same results.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { InputError, isObj, sha256 } from './common.ts';
import type { Obj } from './common.ts';

export type Code = 'record-unreadable' | 'missing-field' | 'model-not-pinned' | 'seed-missing' | 'commit-not-a-hash' | 'bad-value' | 'file-missing' | 'prompt-changed' | 'data-changed' | 'results-changed' | 'not-reproducible';
export interface Finding { code: Code; message: string }
export interface ExperimentReport { name: string; findings: Finding[]; passed: boolean }

const FIELDS = ['experiment', 'date', 'model', 'temperature', 'seed', 'code_commit', 'prompt_file', 'prompt_sha256', 'data_file', 'data_sha256', 'results_file', 'results_sha256'];
// A pinned model name carries a date or a version, so "latest" cannot quietly become a different model.
const PINNED = /(\d{4}-\d{2}-\d{2}|\d{8}|-v\d+(\.\d+)*|@\d+(\.\d+)*)$/;

// The stand-in model: the same prompt, row, temperature and seed always give the same score, so a run can be repeated exactly.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function mockScores(prompt: string, rows: string[], temperature: number, seed: number | null): { row: string; score: number }[] {
  const noise = mulberry32(seed ?? Math.floor(Math.random() * 2 ** 32));
  return rows.map((row) => {
    const h = crypto.createHash('sha256').update(`${prompt}\n${row}`).digest().readUInt32BE(0) / 4294967296;
    return { row, score: Math.round((h + temperature * (noise() - 0.5)) * 1000) / 1000 };
  });
}
export const canonical = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

const read = (file: string): string | undefined => {
  try { return fs.readFileSync(file, 'utf8'); } catch { return undefined; }
};

export function checkExperiment(dir: string): ExperimentReport {
  const name = path.basename(dir);
  const findings: Finding[] = [];
  const add = (code: Code, message: string) => findings.push({ code, message });
  const text = read(path.join(dir, 'record.json'));
  let rec: Obj | undefined;
  try { const p: unknown = JSON.parse(text ?? ''); if (isObj(p)) rec = p; } catch { /* reported below */ }
  if (!rec) { add('record-unreadable', 'record.json is missing or is not a JSON object'); return { name, findings, passed: false }; }
  for (const f of FIELDS) {
    const v = rec[f];
    const empty = v === undefined || (typeof v === 'string' && v.trim() === '');
    // A seed of null is allowed to be missing only when the run has no randomness (temperature 0), checked below.
    if (empty && f !== 'seed') add('missing-field', `${f} is missing`);
  }
  const model = typeof rec.model === 'string' ? rec.model : '';
  if (model && !PINNED.test(model)) add('model-not-pinned', `model "${model}" has no date or version, so it can change under the experiment`);
  // A value of the wrong type is a finding of its own, never a quiet way past the seed check and the repeat.
  if (rec.temperature !== undefined && !(typeof rec.temperature === 'number' && Number.isFinite(rec.temperature) && rec.temperature >= 0)) add('bad-value', 'temperature must be a number, 0 or more');
  const temperature = typeof rec.temperature === 'number' && Number.isFinite(rec.temperature) && rec.temperature >= 0 ? rec.temperature : undefined;
  if (rec.seed !== undefined && rec.seed !== null && !(typeof rec.seed === 'number' && Number.isInteger(rec.seed) && rec.seed >= 0)) add('bad-value', 'seed must be a whole number, 0 or more, or null');
  const seed = typeof rec.seed === 'number' && Number.isInteger(rec.seed) && rec.seed >= 0 ? rec.seed : null;
  if (temperature !== undefined && temperature > 0 && seed === null) add('seed-missing', `temperature is ${temperature} but no seed is recorded, so the run cannot be repeated`);
  if (typeof rec.code_commit === 'string' && !/^[0-9a-f]{7,40}$/.test(rec.code_commit)) add('commit-not-a-hash', 'code_commit is not a git commit hash');

  const files: { key: 'prompt' | 'data' | 'results'; changed: Code }[] = [{ key: 'prompt', changed: 'prompt-changed' }, { key: 'data', changed: 'data-changed' }, { key: 'results', changed: 'results-changed' }];
  const content: Partial<Record<'prompt' | 'data' | 'results', string>> = {};
  for (const { key, changed } of files) {
    const file = rec[`${key}_file`], want = rec[`${key}_sha256`];
    if (typeof file !== 'string' || typeof want !== 'string') continue;
    // A record may only point at files beside it, never at a path that climbs out of its folder.
    if (path.isAbsolute(file) || file.split(/[\\/]/).includes('..')) { add('file-missing', `${key}_file must be a file beside record.json`); continue; }
    const got = read(path.join(dir, file));
    if (got === undefined) { add('file-missing', `${file} is not there`); continue; }
    content[key] = got;
    if (sha256(got) !== want) add(changed, `${file} no longer matches the hash in the record`);
  }
  // Run it again with the recorded settings. Only possible when the pieces exist and the record can be repeated at all.
  if (content.prompt !== undefined && content.data !== undefined && content.results !== undefined && typeof rec.results_sha256 === 'string' && temperature !== undefined && !findings.some((f) => f.code === 'seed-missing')) {
    const rows = content.data.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim() !== '');
    const again = sha256(canonical(mockScores(content.prompt.replace(/\r\n?/g, '\n').trim(), rows, temperature, seed)));
    if (again !== rec.results_sha256) add('not-reproducible', 'running it again with the recorded prompt, data, temperature and seed gives different results');
  }
  return { name, findings, passed: findings.length === 0 };
}

export function checkAll(root: string): ExperimentReport[] {
  let names: string[];
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch (e) {
    throw new InputError(`Cannot read ${root}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
  }
  if (names.length === 0) throw new InputError(`${root} has no experiment folders`);
  return names.map((n) => checkExperiment(path.join(root, n)));
}
