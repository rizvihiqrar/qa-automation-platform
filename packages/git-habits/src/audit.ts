import fs from 'node:fs';
import { auditRepo } from './repo.ts';
import { checkProtection, type Protection, type Result } from './rules.ts';

export class InputError extends Error {}

export function readProtection(file: string): Protection {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    throw new InputError(`cannot read ${file}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new InputError(`${file} is not valid JSON`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new InputError(`${file} must hold one JSON object (the answer of the branch protection API)`);
  return data as Protection;
}

export type Options = { repo?: string; protection?: string };

export function audit(options: Options): Result[] {
  if (!options.repo && !options.protection) throw new InputError('give --repo <folder>, --protection <file>, or both');
  const results: Result[] = [];
  if (options.repo) results.push(...auditRepo(options.repo));
  if (options.protection) results.push(...checkProtection(readProtection(options.protection)));
  return results;
}

export function format(results: Result[]): string {
  const failed = results.filter((r) => r.status === 'FAIL').length;
  return [...results.map((r) => `${r.status} ${r.id}  ${r.text}`), `${results.length} habits: ${results.length - failed} pass, ${failed} fail`].join('\n') + '\n';
}
