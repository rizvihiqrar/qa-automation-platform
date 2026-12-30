import crypto from 'node:crypto';

// Bad input (a file that cannot be read, an unknown setting, a run that does not match) is exit 2, never a pass or a fail.
export class InputError extends Error {}

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function obj(v: unknown, where: string): Obj {
  if (!isObj(v)) throw new InputError(`${where} must be an object`);
  return v;
}
// A setting that is not in the list is an error, so a typo can never look like a pass.
export function onlyKeys(o: Obj, allowed: string[], where: string): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) throw new InputError(`${where}: unknown setting ${k}. Use ${allowed.join(', ')}.`);
}
export function str(v: unknown, where: string): string {
  if (typeof v !== 'string' || v.trim() === '') throw new InputError(`${where} must be a non-empty string`);
  return v;
}
export function whole(v: unknown, where: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new InputError(`${where} must be a whole number, 0 or more`);
  return v;
}
export function num(v: unknown, where: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new InputError(`${where} must be a number, 0 or more`);
  return v;
}
export function arr(v: unknown, where: string): unknown[] {
  if (!Array.isArray(v)) throw new InputError(`${where} must be a list`);
  return v;
}
export function strList(v: unknown, where: string): string[] {
  return arr(v, where).map((x, i) => str(x, `${where}[${i}]`));
}

// Plain-text matching: case and punctuation do not matter, a phrase must match whole words.
export const words = (s: string): string => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
export const hasPhrase = (text: string, phrase: string): boolean => words(text).includes(words(phrase));
export const wordCount = (s: string): number => words(s).trim().split(' ').filter(Boolean).length;

// Line endings are set aside so a file hashes the same on Windows and on Linux.
export const sha256 = (text: string): string => crypto.createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('hex');

// Options come in pairs. A name is looked up in a list, never as a key on an object, so --constructor is only unknown.
export function parseArgs(argv: string[], known: string[]): Map<string, string> {
  const got = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i] ?? '';
    if (!known.includes(name)) throw new InputError(`Unknown option ${name}. Use ${known.join(', ')}.`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new InputError(`${name} needs a value`);
    if (got.has(name)) throw new InputError(`${name} was given twice`);
    got.set(name, value);
  }
  return got;
}
